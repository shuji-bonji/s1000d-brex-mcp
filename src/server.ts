/**
 * s1000d-brex-mcp の組み立て。index.ts は起動だけを担い、テストからはこの関数を直接叩く。
 */
import { McpServer, fromJsonSchema } from '@modelcontextprotocol/server';
import { ENV, PACKAGE_INFO, SERVER_INFO } from './config.js';
import { tools } from './tools/definitions.js';
import { toolHandlers } from './tools/handlers.js';
import {
  CSDB_DIRS_ARGUMENT_REMOVED,
  LOCATIONS_INSTRUCTIONS,
  LocationError,
  locationsInstructionsPrefix,
  rejectRemovedArguments,
} from '@shuji-bonji/s1000d-core';
import { ToolInputError } from './errors.js';
import { missingCsdbDirsNotes } from './services/brex-locator.js';

/**
 * `initialize` の応答としてクライアントへ返す説明。README やツール説明より早く読まれる。
 *
 * 潰したい誤解:
 * 1. このサーバが XSD 検証も行う「完全な検証器」だと読まれること。BREX の照合だけを行う。
 * 2. `check_against_brex` が合格と言えば S1000D 準拠だと読まれること。合格は「BREX の機械で検査できるルールに
 *    違反が無い」ことだけで、nonContextRules（手動確認）と XSD は含まれない。
 * 3. 「このルールは無い」と「この BREX には無い」の混同。上位の BREX やビジネスルール文書にあることがある。
 */
const INSTRUCTIONS = `This server READS S1000D BREX (Business Rules Exchange) data modules and CHECKS data modules against them. It is not a schema validator and not a judge of S1000D conformance.

It does NOT do the following:
- It does not validate against the S1000D XML schemas (XSD). Run schema validation separately (s1000d-verify-mcp, planned); schema errors can hide or cause BREX findings.
- It does not decide conformance. "passed: true" from \`check_against_brex\` means only that no machine-checkable BREX rule was violated in any resolved layer. nonContextRules are returned as \`manualChecks\` and must be judged by a person.
- It does not interpret severity codes (brsl01..brsl99); they are project-defined and are passed through.
- It does not ship any S1000D specification, schema or default BREX. The user must download the S1000D distribution from s1000d.org and set ${ENV.specDir} to the extracted folder (or write {"specDir": "/absolute/path"} to ~/.config/s1000d-stack/config.json, for hosts that do not pass environment variables to plugins); project data modules are found via ${ENV.csdbDirs} or "csdbDirs" in that config file (there is no argument for it); the S1000D default BREX is searched under ${ENV.specDir}. Folders that do not exist are skipped and listed in \`_notes\`.\n\nAn input the server cannot use comes back as {"error": {"code": "...", "path": "/brex", "detail": "..."}} (not as a tool failure), in the same shape as the other S1000D Stack servers. code is "file-not-found" (the file at that argument does not exist), "not-found" (the BREX DMC, or the default BREX, was not found in the folders) or "input-error" (the argument is malformed or missing). path names the argument to fix. Fix it and call again.
- It does not treat the default BREX of one S1000D issue as the rules of another. The default BREX differs by issue (its DMC carries another system difference code). When "brex" is omitted, explain_brex / lookup_sns / lookup_value / list_notations use the default BREX of the "issue" argument, else of the default issue the user set (${ENV.defaultIssue} or "defaultIssue" in the config file), else of Issue 7; pass the issue of the data module in question. check_against_brex does not check the default BREX of another issue than the document's: it returns "issueMismatch" and "passed": false. "defaultBrexReached": false means no S1000D default BREX was among the layers checked.

${LOCATIONS_INSTRUCTIONS}

Reading results: a rule that is absent from a BREX means "this BREX does not restrict it", NOT "it is unrestricted" — a parent BREX (followed via brexDmRef; the chain ends at a BREX whose brexDmRef points to itself or is absent — usually the S1000D default BREX, but a project BREX can also end the chain) or a human-readable business rules document may restrict it. \`check_against_brex\` reports \`unresolvedBrex\` when a layer could not be found; treat such a result as incomplete.

Costly options: \`explain_brex\` without \`kind\`/\`context\`/\`search\` on the default BREX returns hundreds of rules; use \`limit\`/\`offset\` or narrow by \`context\` (schema name such as "descript").

Every response ends with "_server": {"name", "version", "core"}: the package name and version of the server that answered, and the version of @shuji-bonji/s1000d-core it has loaded. They describe the running process, not what is installed on disk. If they differ from the versions you expect (for example, a version published after the host was started), the host is still running an older process and must be restarted.`;

/**
 * 応答の本文を JSON の文字列にする。最後の項目に、答えたサーバーの名前と版、読み込んだ core の版を足す（D-38）。
 * 成功・想定内の失敗・想定外の失敗のすべての応答がここを通る。
 */
function responseText(body: unknown): string {
  const obj =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : { result: body };
  return JSON.stringify({ ...obj, _server: SERVER_INFO }, null, 2);
}

export function buildServer(): McpServer {
  const server = new McpServer(
    { name: PACKAGE_INFO.name, version: PACKAGE_INFO.version },
    // 場所が未設定なら、先頭に IMPORTANT — NOT CONFIGURED を置く（接続ごとに設定を読み直す）
    { instructions: locationsInstructionsPrefix() + INSTRUCTIONS },
  );
  for (const tool of tools) {
    const handler = toolHandlers[tool.name];
    if (!handler) throw new Error(`No handler registered for tool: ${tool.name}`);
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        annotations: tool.annotations,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
      },
      async (args) => {
        try {
          // 廃止した引数は、黙って無視せずに断る（別の CSDB を読んだ・書いたと気づかれないため）
          rejectRemovedArguments(args as Record<string, unknown>, {
            csdbDirs: CSDB_DIRS_ARGUMENT_REMOVED,
          });
          const result = await handler(args as Record<string, unknown>);
          // 使わなかった CSDB のフォルダーを _notes で知らせる
          const missing = missingCsdbDirsNotes();
          if (
            missing.length > 0 &&
            result &&
            typeof result === 'object' &&
            !Array.isArray(result)
          ) {
            const r = result as Record<string, unknown>;
            r._notes = [...(Array.isArray(r._notes) ? r._notes : []), ...missing];
          }
          return { content: [{ type: 'text' as const, text: responseText(result) }] };
        } catch (error) {
          // 呼び出し側が直せる、想定内の失敗は isError にせず、他の 3 本と同じ形で返す
          // ツールの引数のパスが、設定した場所の外・未設定・廃止した引数。読み書きする前に断っている
          if (error instanceof LocationError) {
            const body = {
              error: {
                code: error.code,
                path: `/${error.argument}`,
                detail: error.detail,
                ...error.extra,
              },
            };
            return { content: [{ type: 'text' as const, text: responseText(body) }] };
          }
          if (error instanceof ToolInputError) {
            const body = { error: { code: error.code, path: error.path, detail: error.detail } };
            return { content: [{ type: 'text' as const, text: responseText(body) }] };
          }
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [{ type: 'text' as const, text: responseText({ error: message }) }],
            isError: true,
          };
        }
      },
    );
  }
  return server;
}
