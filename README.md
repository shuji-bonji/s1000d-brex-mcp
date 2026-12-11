# @shuji-bonji/s1000d-brex-mcp

**English** | [日本語](./README.ja.md)

An MCP server that lets an LLM read S1000D® BREX (Business Rules Exchange) data modules and check data modules against a BREX. It returns, in a form people can read, what a project or organisation has written in its BREX: which elements and attributes may be used, which values are allowed and what they mean, what the standard numbering system (SNS) codes mean, and which illustration formats may be used. It also reports whether a data module follows those rules, with the location of each violation.

> [!IMPORTANT]
> This is a personal project and is not affiliated with ASD (Aerospace, Security and Defence Industries Association of Europe). S1000D® is a registered trademark of ASD.
> The S1000D specification, XML schemas, default BREX and official samples are not included in any package or repository, because their terms of use do not grant redistribution. Obtain them from [s1000d.org](https://s1000d.org/) and point the `S1000D_SPEC_DIR` environment variable at the extracted folder.

## What it does

| Tool | Description |
|---|---|
| `explain_brex` | Lists the rules of a BREX. Returns the target (XPath), whether it may be used (forbidden, required or optional), the allowed values and their meaning, the severity level and the schemas the rule applies to. Narrow the list with `kind`, `context` and `search`, and read it in parts with `offset` and `limit` |
| `lookup_sns` | Returns what a standard numbering system (SNS) code refers to, from a DMC or a code |
| `lookup_value` | Returns what an element or attribute value means in the project, and which values are allowed |
| `list_notations` | Returns the illustration and multimedia formats that may be used, split into the base set (`baseSet`), exclusions from the base set (`baseExcluded`) and the per-schema redefinitions and exclusions (`perContext`). With `context`, it returns how that schema is restricted in `effectiveFor.mode` (`closed` = only `allowed` may be used, `open` = only `excluded` are forbidden, `unrestricted` = this BREX does not restrict notations). A BREX with exclusions only is `open` |
| `check_against_brex` | Checks a data module against a BREX and returns each violation with its location (XPath and line number), actual value, rule ID, description and severity level. By default it follows the `brexDmRef` chain (project BREX → … → default BREX) and checks each layer separately. A publication module (PM), a comment, a DML, a DDN, a data update file (UPF), an ICN metadata file (IMF) or a SCORM content package can also be checked; the `brexDmRef` in the status part of each is followed. `target` tells which document was checked: its code (`dmc`, `pmc`, `commentCode`, `dmlCode`, `ddnCode`, `updateCode`, `imfCode` or `scormContentPackageCode`) and its `issue` |

## What it does not do

> [!WARNING]
> - **It does not validate against the XML schema (XSD).** Schema errors can hide BREX violations or create false ones. Run schema validation with `validate_schema` / `verify_data_module` in `s1000d-verify-mcp`.
> - **It does not judge conformance to S1000D.** `passed: true` from `check_against_brex` means only that no machine-checkable BREX rule was violated in every layer that could be resolved. `nonContextRules` (rules written as prose) are returned as `manualChecks`, and a person makes the judgement.
> - It does not interpret the meaning of severity level codes (`brsl01` to `brsl99`). The project defines them, so they are returned as they are.

> [!NOTE]
> The absence of a rule in one BREX does not mean the absence of a restriction. A higher BREX (followed through `brexDmRef`, ending at the S1000D default BREX) or a business rules document written for people may restrict it. `check_against_brex` reports the layers it could not find in `unresolvedBrex`. Treat a result in which this field is not empty as incomplete.

## Configuration

| Environment variable | Description |
|---|---|
| `S1000D_SPEC_DIR` | The folder where the S1000D distribution you obtained is extracted. The default BREX (`DMC-S1000D-*-04-10-0301-00A-022A-D_*.XML`) is searched for under it. Extract the inner zip files as well |
| `S1000D_CSDB_DIR` | The folder that holds the project's data modules. Several folders can be given, separated by `:` (`;` on Windows). A BREX given by DMC, and the layers of the chain, are searched for here |
| `S1000D_DEFAULT_ISSUE` | The default S1000D issue (written like `"4.2"`). It decides which issue's default BREX is used when both `brex` and `issue` are omitted. In the config file it is `defaultIssue`. Without it, Issue 7 |
| `S1000D_INPUT_DIRS` | Input folders: folders outside the CSDB whose files tools may read (`path` and `brex` given as a file path). Read only. Several folders can be given, separated by `:` (`;` on Windows). It can also be set with `inputDirs` in the config file |
| `S1000D_HTTP_TOKEN` | The token required when started with `--http` (at least 16 characters). When set, requests to the MCP endpoint must carry `Authorization: Bearer <token>`. It is required when `--host` is not a loopback address |

The default BREX is the data module that holds the rules of one issue of the specification, and its DMC differs by issue (`S1000D-J-04-10-0301-00A-022A-D` for Issue 7, `S1000D-F-…` for Issue 4.2). When distributions of several issues sit side by side under `S1000D_SPEC_DIR`, pass the issue of the data module in question in the `issue` argument of `explain_brex`, `lookup_sns`, `lookup_value` and `list_notations`. When both `brex` and `issue` are omitted, the default BREX of the configured issue is used, or of Issue 7 when nothing is configured. When the default BREX of only one issue is present, that one is used. `_notes` says which default BREX was used.

`check_against_brex` does not check the default BREX of another issue than the document's (it returns `issueMismatch`, and `passed` is `false`). When the chain does not reach a default BREX, `defaultBrexReached` is `false`.

When a `brexDmRef` gives an issue number (`issueInfo`), the document is checked against that issue of the BREX. In `layers[]`, `issue` is the issue that was used and `requestedIssue` is the issue that the `brexDmRef` names. `requestedIssueNotFound` is added when the named issue was not found and another issue was used, `newerIssue` when a newer issue exists, and `inWork` when an in-work issue was used. None of these three changes `passed`.

When a document has no `brexDmRef` and `brex` is not given, no layer is checked. `layers` is empty and `passed` is `false`: nothing was checked, which is different from a violation. `noBrexDmRef` is added in that case. `optional` is an IMF (the XML schema lets an IMF omit `brexDmRef`), and `not-in-schema` is a document other than a data module in Issue 4.0 (its XML schema has no place for `brexDmRef`); neither is an error. `missing` is a document whose XML schema requires `brexDmRef`. To check an IMF that has no `brexDmRef`, name a BREX in `brex`.

When the same BREX is present at several issues, `explain_brex`, `lookup_sns`, `lookup_value` and `list_notations` use the largest issue. To read the rules of the issue that a document was checked against, pass the `issue` value of that layer in `layers[]` (for example `"004-00"`) in the `brexIssue` argument. If the named issue is not found, the result is `not-found`; another issue is not used in its place. When `brexIssue` is omitted, `_notes` gives the issue that was used and the other issues present. `brexIssue` is the issue of the BREX data module itself. It is a different argument from `issue`, which takes the S1000D issue.

There is no tool argument for folders: the CSDB and the input folders are set only here (or in the config file). Since 0.15.0, passing `csdbDirs` returns `argument-removed`. Path arguments (`path` and `brex` given as a file path) take an absolute path or a path relative to an input folder or the CSDB (for example `dm/DMC-….XML`), and must be inside one of them. When neither is set, every call that takes a path is refused with `locations-not-set`, and the server says so at startup and at the top of its instructions; calls that pass the document as `xml` still work. CSDB folders that do not exist are skipped and listed in `_notes` of the response. There is no tool that lists or searches the input folders: the LLM uses paths the user gives, or that a manual names.

A mistake that the caller can fix by changing an argument is returned not as a tool failure (`isError`) but as `error: { code, path, detail }`, the same shape as the other S1000D Stack servers. `code` is one of `file-not-found` (no such file), `not-found` (the BREX given by DMC, or the default BREX, was not found) and `input-error` (an argument is malformed or missing), and `path` names the argument to fix (`/brex`, `/path` and so on).

### Config file (when environment variables are not passed, as with plugins in Claude Desktop)

If `S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` are not set, the server reads the config file `~/.config/s1000d-stack/config.json` (under `XDG_CONFIG_HOME` if it is set; `S1000D_CONFIG` changes the location). Claude Desktop does not pass environment variables to servers installed as plugins, and does not substitute `${VAR}` written in the plugin's `env`. When you install the server as a plugin, write the folders here.

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/your/csdb"]
}
```

Environment variables take precedence when they are set. Paths that start with `~/` are accepted. The config file is read again on every call, so the server does not need to be restarted after you edit it.

#### Where the server reads and writes (`csdbDirs`, `inputDirs`)

Each location is set for one purpose, at startup or in the config file, never in a tool argument.

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/project/csdb"],
  "inputDirs": ["/path/to/project/input"]
}
```

| Location | Environment variable | Config file | Use |
|---|---|---|---|
| CSDB | `S1000D_CSDB_DIR` | `csdbDirs` | Read and write. The first folder is where writer writes |
| Input folders | `S1000D_INPUT_DIRS` | `inputDirs` | Read only. Drafts, manuals, assets and copies of data modules kept outside the CSDB |
| Report folder | `S1000D_REPORT_DIR` | `reportDir` | Reports of s1000d-verify-mcp `verify_csdb` (`reportFile` is a file name inside it; subfolders are created) |

- A path argument is compared by its real location (symbolic links resolved). A path outside the CSDB and the input folders is neither read nor written (`outside-locations`), and the server does not tell whether the file exists. A sibling folder that only shares the beginning of the name is outside.
- A relative path is resolved against the input folders, then the CSDB. When it is found in more than one, the call is refused with `ambiguous-path` and the `candidates`; pass an absolute path.
- When neither the CSDB nor an input folder is set, every call that takes a path is refused (`locations-not-set`). This replaces the old behaviour, where paths were not restricted unless `allowedDirs` was written.
- `S1000D_ALLOWED_DIRS` and `allowedDirs` are no longer read. When one is still set, the server says so at startup and in its instructions; remove it and set the locations above.
- Relative paths in the config file are resolved against the folder of the config file. The config file is read again on every call; restart the client to see the startup notice again.

### Example configuration for Claude Desktop / Claude Code

```json
{
  "mcpServers": {
    "s1000d-brex": {
      "command": "npx",
      "args": ["-y", "@shuji-bonji/s1000d-brex-mcp"],
      "env": {
        "S1000D_SPEC_DIR": "/path/to/s1000d/issue-7",
        "S1000D_CSDB_DIR": "/path/to/project/csdb"
      }
    }
  }
}
```

### Running over HTTP (embedding in a product)

The default is stdio. With `--http` the server starts over Streamable HTTP, so a CSDB product's server or a web application can call it over HTTP (the embedding foundation of stage 2.5).

```sh
npx -y @shuji-bonji/s1000d-brex-mcp --http                      # http://127.0.0.1:3000/mcp
npx -y @shuji-bonji/s1000d-brex-mcp --http --port 3100 --path /brex
```

| Argument | Default | Meaning |
|---|---|---|
| `--host` | `127.0.0.1` | Address to bind to |
| `--port` | `3000` | Port; `0` picks a free port |
| `--path` | `/mcp` | Path of the MCP endpoint. `GET /healthz` returns the name and version |
| `--allowed-host` | (see below) | Host names allowed in the `Host` header; comma-separated or repeated |
| `--allowed-origin` | (see below) | Host names allowed in the `Origin` header |

When `--host` is a loopback address (`127.0.0.1` / `::1` / `localhost`), `Host` and `Origin` are limited to localhost names (DNS rebinding protection). When bound to any other address they are not checked, so put the server behind the product's reverse proxy or authentication. Authentication, authorization and multi-tenancy are not part of this server. Environment variables and the config file work the same as with stdio.

When `--host` is not a loopback address (for example `0.0.0.0`), the environment variable `S1000D_HTTP_TOKEN` is required; without it the server does not start. When the token is set, requests to `/mcp` must carry `Authorization: Bearer <token>` whatever the address, and get 401 otherwise (`/healthz` answers without authentication, with the name and version only).

## Check rules

The check follows Chap 4.10.2 (BREX data module) and Chap 7.9 (Business rules processing) of S1000D Issue 7. See the README of [`@shuji-bonji/s1000d-core`](https://github.com/shuji-bonji/s1000d-core) for details.

| Item | Handling |
|---|---|
| `allowedObjectFlag` | `0` = a violation if the target is present, `1` = a violation if it is absent, `2` = if present, the value is checked against `objectValue` (single / range / pattern) |
| `rulesContext` | The blocks whose schema matches the target data module, and the common blocks, are applied |
| `notationRuleList` | A violation if a NOTATION declared in the DOCTYPE is not in the allowed set |
| Layers | Each layer is checked separately; the layers are not merged. `passed` only when no layer has a violation and no reference is unresolved |

## Development

```sh
npm install
npm run build
npm test            # runs on self-made test data only
npm run test:spec   # uses the S1000D distribution (set its location with S1000D_SPEC_DIR)
```

## License

MIT
