/**
 * BREX の所在を解決する。
 *
 * 探索そのもの（ファイルのパス・DMC・省略＝配布物の既定 BREX）は s1000d-core の `locateBrex` が行う
 * （0.2.0 で core に移した。s1000d-verify-mcp と同じ探索を共有するため）。
 * ここに残すのは、環境変数（S1000D_SPEC_DIR / S1000D_CSDB_DIR）の解釈と、見つからなかったときの案内文だけ。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  assertPathAllowed,
  resolveAllowedDirs,
  BrexLocateError,
  baseIssueOfPatch,
  compareIssueInfo,
  createDirectoryBrexResolver,
  findDefaultBrex as coreFindDefaultBrex,
  findDefaultBrexes,
  formatDmc,
  locateBrex as coreLocateBrex,
  resolveBuildIssue,
  type BrexDocument,
  type BrexResolver,
  type IssueInfo,
  type LocatedBrex,
} from '@shuji-bonji/s1000d-core';
import { ENV, csdbDirs, specDir, stackConfig } from '../config.js';
import { ToolInputError, type ToolErrorCode } from '../errors.js';

export type { LocatedBrex };

/** 見つけた BREX と、どの BREX を使ったかの注記（既定 BREX を、S1000D の版で選んだときなど。無ければ空） */
export type LocatedBrexWithNotes = LocatedBrex & { notes: string[] };

export interface LocatorOptions {
  /** ツール引数の csdbDirs */
  extraDirs?: string[];
  /** ツール引数の issue。`brex` を省いたとき、どの S1000D の版の既定 BREX を使うか */
  issue?: string;
  /**
   * ツール引数の brexIssue。BREX のデータモジュール自身の発行番号（`issueInfo`）。S1000D の版（`issue`）とは別のもの。
   * 渡すと、同じ DMC の BREX のうち、その発行番号のものを使う。無ければ not-found（別の発行番号で代用しない）
   */
  brexIssue?: IssueInfo;
}

const isDir = (d: string) => existsSync(d) && statSync(d).isDirectory();

/**
 * CSDB として指定されたフォルダーの並び。ツール引数の `csdbDirs` を渡したときはそれだけを使い、
 * 設定（S1000D_CSDB_DIR・設定ファイルの csdbDirs）は使わない。渡さないときは設定を使う
 */
function requestedCsdbDirs(options: LocatorOptions): string[] {
  if (options.extraDirs !== undefined && options.extraDirs.length > 0) {
    // ツールの引数で渡したフォルダーは、許可したフォルダー（S1000D_ALLOWED_DIRS）の中に限る。設定の CSDB は確かめない
    const allowed = resolveAllowedDirs();
    options.extraDirs.forEach((d, i) => assertPathAllowed(d, `csdbDirs/${i}`, allowed));
    return options.extraDirs;
  }
  return csdbDirs();
}

/** 検索対象のフォルダー（ツール引数の csdbDirs があればそれ、無ければ設定の CSDB。最後に配布物） */
export function searchDirs(options: LocatorOptions = {}): string[] {
  const dirs = [...requestedCsdbDirs(options)];
  const spec = specDir();
  if (spec) dirs.push(spec);
  return [...new Set(dirs.filter(isDir))];
}

/** 使わなかったフォルダー（存在しない、またはフォルダーでない）の注記。無ければ空 */
export function missingCsdbDirsNotes(options: LocatorOptions = {}): string[] {
  const missing = [...new Set(requestedCsdbDirs(options).filter((d) => !isDir(d)))];
  if (missing.length === 0) return [];
  const from =
    options.extraDirs !== undefined && options.extraDirs.length > 0
      ? 'the csdbDirs argument'
      : `${ENV.csdbDirs} / the config file`;
  return [
    `These CSDB folders from ${from} do not exist or are not folders, and were not searched: ${missing.join(', ')}`,
  ];
}

export function makeResolver(options: LocatorOptions = {}): BrexResolver {
  return createDirectoryBrexResolver(searchDirs(options));
}

/** 配布物の中の既定 BREX を探す。無ければ undefined。 */
export function findDefaultBrex(): { path: string; brex: BrexDocument } | undefined {
  const spec = specDir();
  if (!spec || !existsSync(spec)) return undefined;
  return coreFindDefaultBrex([spec]);
}

/** core の理由コードを、環境変数の設定方法を含む案内文にする */
function hint(e: BrexLocateError, options: LocatorOptions): string {
  switch (e.reason) {
    case 'default-not-found':
      return `No BREX specified and no S1000D default BREX found. Set ${ENV.specDir} to the folder where the S1000D distribution (containing the default BREX, DMC-S1000D-*-04-10-0301-00A-022A-D) is extracted, or pass "brex" as a file path or DMC.${specDir() ? '' : ` ${ENV.specDir} is not set and the config file ${stackConfig().configPath} has no specDir.`}`;
    case 'dmc-not-found':
      return `${e.message}. Pass "csdbDirs" or set ${ENV.csdbDirs} / ${ENV.specDir}. Searched: ${searchDirs(options).join(', ') || '(no folders configured)'}.`;
    case 'invalid-spec':
      return `"brex" must be a file path or a DMC: ${e.message}`;
    default:
      return e.message;
  }
}

/**
 * `brex` を省いたときの既定 BREX を、S1000D の版で選ぶ（shuji-bonji/s1000d-stack#34）。
 *
 * 既定 BREX は、その版の仕様書の決まりを書いたもので、版ごとに DMC が違う。版の違う配布物を並べて置いたフォルダーでは、
 * 既定 BREX が複数見つかるので、先に見つかったものにせず、次の順で版を決める:
 * ツール引数 `issue` → 利用者の設定（S1000D_DEFAULT_ISSUE・設定ファイルの defaultIssue）→ 組み込みの既定（Issue 7）。
 * 引数で名指しした版の既定 BREX が無ければ not-found。設定か組み込みの既定の版のものが無いときは、
 * 見つかった既定 BREX が 1 つの版だけならそれを使い、複数の版があれば not-found にして、`issue` を渡すよう案内する。
 * 既定 BREX が 1 つも無ければ undefined（呼ぶ側が、これまでと同じ案内を返す）。
 */
function locateDefaultBrex(options: LocatorOptions): LocatedBrexWithNotes | undefined {
  const dirs = searchDirs(options);
  const all = findDefaultBrexes(dirs);
  if (all.length === 0) return undefined;
  const baseOf = (issue: string) => baseIssueOfPatch(issue) ?? issue;
  const present = [
    ...new Set(all.flatMap((f) => (f.brex.specIssue ? [baseOf(f.brex.specIssue)] : []))),
  ];
  const wanted = resolveBuildIssue(options.issue, stackConfig());
  const from =
    wanted.source === 'argument'
      ? '"issue"'
      : wanted.source === 'env'
        ? `the default issue the user set in ${ENV.defaultIssue}`
        : wanted.source === 'config'
          ? `the default issue the user set as "defaultIssue" in ${stackConfig().configPath}`
          : 'the built-in default (no "issue" was passed and no default issue is set)';
  const describe = (f: { brex: BrexDocument }) =>
    `the S1000D default BREX of Issue ${f.brex.specIssue ?? '(unknown)'} (${formatDmc(f.brex.dmCode)})`;
  const found = coreFindDefaultBrex(dirs, undefined, { issue: wanted.issue });
  if (found) {
    // 既定 BREX が 1 つの版だけで、版を名指ししていないときは、これまでと同じ応答にする（注記を足さない）
    const quiet = wanted.source === 'default' && present.length <= 1;
    return {
      brex: found.brex,
      source: 'default',
      path: found.path,
      notes: quiet
        ? []
        : [
            `brex: "brex" was omitted, so ${describe(found)} was used, chosen by ${from}.${present.length > 1 ? ` Default BREX of Issue ${present.join(', ')} are present; pass "issue" to use another.` : ''}`,
          ],
    };
  }
  const list = present.length > 0 ? `Issue ${present.join(', ')}` : 'an unknown issue';
  if (wanted.source === 'argument' || present.length > 1) {
    throw new ToolInputError(
      'not-found',
      wanted.source === 'argument' ? '/issue' : '/brex',
      `No S1000D default BREX of Issue ${wanted.issue} was found (Issue ${wanted.issue} comes from ${from}). Default BREX of ${list} are present under ${ENV.specDir} / the CSDB folders. A default BREX holds the rules of its own issue, so another issue's default BREX is not used in its place: pass "issue" with one of the issues present, or pass "brex" as a file path or DMC.`,
    );
  }
  // 見つかった既定 BREX は 1 つの版だけ。設定か組み込みの既定の版とは違うが、ほかに選びようが無いので使い、そう知らせる
  const only = coreFindDefaultBrex(dirs);
  if (!only) return undefined;
  return {
    brex: only.brex,
    source: 'default',
    path: only.path,
    notes: [
      `brex: "brex" was omitted, so ${describe(only)} was used: it is the only default BREX present. Issue ${wanted.issue}, from ${from}, has no default BREX here.`,
    ],
  };
}

const formatIssueInfo = (i: IssueInfo) => `${i.issueNumber}-${i.inWork}`;

/**
 * 見つけた BREX を、発行番号（`brexIssue`）で選び直す（shuji-bonji/s1000d-stack#38）。
 *
 * `check_against_brex` は `brexDmRef` が指した発行番号の BREX に照合する（#37）。その層のルールを説明するときに、
 * 同じ発行番号の BREX を引けるようにする。
 * - `brexIssue` があり、DMC か既定 BREX で探したとき: 同じ DMC の、その発行番号の BREX を使う。無ければ not-found。
 *   照合の側（#37）は別の発行番号で代用して知らせるが、説明の側は代用しない（指した版と違う版のルールを説明しないため）
 * - `brexIssue` があり、ファイルのパスで渡したとき: そのファイルの発行番号と違えば input-error
 * - `brexIssue` が無く、同じ DMC の BREX が複数の発行番号で置かれているとき: 使った発行番号と、ほかにある発行番号を注記する
 */
async function selectBrexIssue(
  located: LocatedBrexWithNotes,
  options: LocatorOptions,
): Promise<LocatedBrexWithNotes> {
  const wanted = options.brexIssue;
  const dmc = formatDmc(located.brex.dmCode);
  const own = located.brex.issueInfo;
  if (located.source === 'file') {
    if (wanted && (own === undefined || compareIssueInfo(own, wanted) !== 0))
      throw new ToolInputError(
        'input-error',
        '/brexIssue',
        `"brex" is a file path, and that file is issue ${own ? formatIssueInfo(own) : '(unknown)'} of ${dmc}, not issue ${formatIssueInfo(wanted)}. Omit "brexIssue", or pass the file of issue ${formatIssueInfo(wanted)}, or pass "brex" as the DMC.`,
      );
    return located;
  }
  const resolver = makeResolver(options);
  const available: IssueInfo[] = [];
  for (const i of (await resolver.availableIssues?.(located.brex.dmCode)) ?? []) {
    if (!available.some((a) => compareIssueInfo(a, i) === 0)) available.push(i);
  }
  available.sort(compareIssueInfo);
  const list = available.map(formatIssueInfo).join(', ');
  if (wanted) {
    if (own !== undefined && compareIssueInfo(own, wanted) === 0) return located;
    const picked = await resolver({ dmCode: located.brex.dmCode, issueInfo: wanted });
    if (
      !picked ||
      picked.issueInfo === undefined ||
      compareIssueInfo(picked.issueInfo, wanted) !== 0
    )
      throw new ToolInputError(
        'not-found',
        '/brexIssue',
        `Issue ${formatIssueInfo(wanted)} of BREX ${dmc} was not found. Issues present: ${list || '(none)'}. Another issue is not used in its place, because its rules can differ. Pass one of the issues present as "brexIssue", or omit it to use the largest. Searched: ${searchDirs(options).join(', ') || '(no folders configured)'}.`,
      );
    return { brex: picked, source: located.source, notes: located.notes };
  }
  if (available.length > 1 && own !== undefined)
    return {
      ...located,
      notes: [
        ...located.notes,
        `brexIssue: BREX ${dmc} is present at issues ${list}. "brexIssue" was omitted, so issue ${formatIssueInfo(own)} was used. If this is about a check_against_brex result, pass the "issue" of that layer (layers[].issue) as "brexIssue"; the rules can differ between issues of a BREX.`,
      ],
    };
  return located;
}

export async function locateBrex(
  spec: string | undefined,
  options: LocatorOptions = {},
): Promise<LocatedBrexWithNotes> {
  // brex がファイルのパスのとき（core の locateBrex と同じ判定: .xml で終わるか、そのパスが存在する）は、
  // 許可したフォルダー（S1000D_ALLOWED_DIRS）の中に限る。DMC で渡したときは CSDB から探すので確かめない
  if (spec !== undefined && spec.trim() !== '') {
    const trimmed = spec.trim();
    if (/\.xml$/i.test(trimmed) || existsSync(trimmed)) assertPathAllowed(trimmed, 'brex');
  }
  try {
    let located: LocatedBrexWithNotes | undefined;
    if (spec === undefined || spec.trim() === '') located = locateDefaultBrex(options);
    located ??= { ...(await coreLocateBrex(spec, { dirs: searchDirs(options) })), notes: [] };
    return await selectBrexIssue(located, options);
  } catch (e) {
    if (e instanceof BrexLocateError) {
      const code: ToolErrorCode =
        e.reason === 'file-not-found'
          ? 'file-not-found'
          : e.reason === 'default-not-found' || e.reason === 'dmc-not-found'
            ? 'not-found'
            : 'input-error';
      throw new ToolInputError(code, '/brex', hint(e, options));
    }
    throw e;
  }
}

/** データモジュールの入力（パスか XML 文字列）を XML 文字列にする。 */
export function loadDataModuleXml(
  input: { path?: string; xml?: string },
  maxBytes: number,
): string {
  // path は、許可したフォルダー（S1000D_ALLOWED_DIRS）の外なら、有無も確かめずに断る。xml と一緒に渡されたときも
  // 確かめる（writer は path へ書き戻すため）
  if (input.path !== undefined && input.path.trim() !== '') assertPathAllowed(input.path, 'path');
  if (input.xml !== undefined && input.xml.trim() !== '') {
    if (Buffer.byteLength(input.xml, 'utf8') > maxBytes)
      throw new ToolInputError('input-error', '/xml', `Inline XML exceeds ${maxBytes} bytes`);
    return input.xml;
  }
  if (input.path !== undefined && input.path.trim() !== '') {
    if (!existsSync(input.path))
      throw new ToolInputError(
        'file-not-found',
        '/path',
        `Data module file not found: ${input.path}`,
      );
    return readFileSync(input.path, 'utf8');
  }
  throw new ToolInputError(
    'input-error',
    '/path',
    'Either "path" or "xml" of the data module is required',
  );
}
