# @shuji-bonji/s1000d-brex-mcp

[English](./README.md) | **日本語**

S1000D® の BREX（Business Rules Exchange）データモジュールを LLM が読み、データモジュールを BREX に照合できるようにする MCP サーバーです。プロジェクトや組織が BREX に書いた「使ってよい要素・属性」「許可する値とその意味」「システム番号（SNS）の意味」「使ってよい図の形式」を人が読める形で返し、データモジュールがそれに従っているかを箇所付きで報告します。

> [!IMPORTANT]
> このサーバーは ASD（Aerospace, Security and Defence Industries Association of Europe）とは無関係の個人プロジェクトです。S1000D® は ASD の登録商標です。
> S1000D の仕様書・XML スキーマ・既定 BREX・公式サンプルは、利用条件により再配布できないため、このパッケージには含まれていません。既定 BREX を使うには、利用者ご自身で [s1000d.org](https://s1000d.org/) から配布物を入手し、展開したフォルダーを環境変数 `S1000D_SPEC_DIR` で指定してください。

## できること

| ツール | 内容 |
|---|---|
| `explain_brex` | BREX のルールを一覧にします。対象（XPath）、使用可否（禁止・必須・任意）、許可する値とその意味、重大度、適用されるスキーマを返します。`kind`・`context`・`search` で絞り、`offset`・`limit` で分けて読めます |
| `lookup_sns` | DMC またはコードから、システム番号（SNS）が何を指すかを返します |
| `lookup_value` | 要素・属性の値がプロジェクトで何を意味するか、どの値が許可されているかを返します |
| `list_notations` | 使ってよい図・マルチメディアの形式を、基本セット（`baseSet`）・基本セットからの除外（`baseExcluded`）・スキーマ別の再定義と除外（`perContext`）に分けて返します。`context` を渡すと、そのスキーマでの扱いを `effectiveFor.mode` で返します（`closed` = `allowed` だけ使える、`open` = `excluded` だけ禁止、`unrestricted` = この BREX は制限しない）。除外だけの BREX は `open` です |
| `check_against_brex` | データモジュールを BREX に照合し、違反を箇所（XPath と行番号）・実際の値・ルール ID・説明・重大度付きで返します。既定では `brexDmRef` の連鎖（プロジェクト BREX → … → 既定 BREX）をたどり、各層に個別に照合します。パブリケーションモジュール（PM）・comment・DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージも照合でき、それぞれの状態部の `brexDmRef` をたどります。`target` には、照合した文書のコード（`dmc`・`pmc`・`commentCode`・`dmlCode`・`ddnCode`・`updateCode`・`imfCode`・`scormContentPackageCode` のどれか）と発行番号（`issue`）が入ります |

## できないこと

> [!WARNING]
> - **XML スキーマ（XSD）による検証は行いません。** スキーマの誤りは BREX の違反を隠したり、逆に生んだりします。スキーマ検証は `s1000d-verify-mcp` の `validate_schema` / `verify_data_module` で行ってください。
> - **S1000D への準拠を判定しません。** `check_against_brex` の `passed: true` は「解決できたすべての層で、機械で検査できる BREX のルールに違反が無かった」ことだけを意味します。`nonContextRules`（文章で書かれた取り決め）は `manualChecks` として返し、判断は人が行います。
> - 重大度コード（`brsl01`〜`brsl99`）の意味は解釈しません。プロジェクトが定めるものなので、そのまま返します。

> [!NOTE]
> ある BREX にルールが無いことは「制限が無い」ことではありません。上位の BREX（`brexDmRef` でたどる。終端は S1000D の既定 BREX）や、人が読むビジネスルール文書に制限があることがあります。`check_against_brex` は見つからなかった層を `unresolvedBrex` で報告します。この項目が空でない結果は不完全なものとして扱ってください。

## 設定

| 環境変数 | 内容 |
|---|---|
| `S1000D_SPEC_DIR` | 利用者が入手した S1000D の配布物を展開したフォルダー。既定 BREX（`DMC-S1000D-*-04-10-0301-00A-022A-D_*.XML`）をこの下から探します。内側の zip も展開しておいてください |
| `S1000D_CSDB_DIR` | プロジェクトのデータモジュールが置かれたフォルダー。`:`（Windows は `;`）区切りで複数指定できます。BREX を DMC で指定したときや、連鎖をたどるときにここから探します |
| `S1000D_DEFAULT_ISSUE` | 既定の S1000D の Issue（`"4.2"` のように書きます）。`brex` と `issue` を省いたときに、どの Issue の既定 BREX を使うかを決めます。設定ファイルでは `defaultIssue` です。無ければ Issue 7 |
| `S1000D_ALLOWED_DIRS` | ツールの引数で渡したパス（`path`・`csdbDirs` など）を読み書きしてよいフォルダー。`:`（Windows は `;`）区切りで複数指定できます。設定したときは、シンボリックリンクを解いた実際のパスがこの中に無ければ、読まず・書かずに `outside-allowed-dirs` を返します。設定しないときは制限しません（起動時の標準エラーに 1 行で知らせます）。設定ファイルの `allowedDirs` でも決められます。環境変数・設定ファイルに書いた `S1000D_CSDB_DIR`・`S1000D_SPEC_DIR` は確かめません |
| `S1000D_HTTP_TOKEN` | `--http` で起動したときに求めるトークン（16 文字以上）。設定すると、MCP のエンドポイントへの要求に `Authorization: Bearer <トークン>` を求めます。`--host` をループバック以外にするときは必須です |

既定 BREX は、その Issue の仕様書の決まりを書いたデータモジュールで、Issue ごとに DMC が違います（Issue 7 は `S1000D-J-04-10-0301-00A-022A-D`、Issue 4.2 は `S1000D-F-…`）。Issue の違う配布物を `S1000D_SPEC_DIR` の下に並べて置いているときは、`explain_brex`・`lookup_sns`・`lookup_value`・`list_notations` の引数 `issue` で、調べたいデータモジュールの Issue を渡してください。`brex` も `issue` も省くと、設定の Issue、設定も無ければ Issue 7 の既定 BREX を使います。既定 BREX が 1 つの Issue のものだけなら、それを使います。どの既定 BREX を使ったかは、`_notes` に書きます。

`check_against_brex` は、文書の Issue と違う Issue の既定 BREX には照合しません（`issueMismatch` を返し、`passed` は `false`）。連鎖が既定 BREX に届かないときは、`defaultBrexReached` が `false` になります。

`brexDmRef` に発行番号（`issueInfo`）が書かれていれば、その発行番号の BREX で照合します。`layers[]` の `issue` が照合に使った発行番号、`requestedIssue` が `brexDmRef` の指した発行番号です。指した版が無く別の版で照合したときは `requestedIssueNotFound`、もっと新しい版があるときは `newerIssue`、作業中の版で照合したときは `inWork` が付きます。この 3 つでは `passed` は変わりません。

文書に `brexDmRef` が無く、`brex` も渡していないときは、どの層にも照合しません。`layers` は空で、`passed` は `false` になります。違反が見つかったのではなく、何にも照合していないためです。このとき `noBrexDmRef` が付きます。`optional` は IMF（XSD が `brexDmRef` の省略を認めています）、`not-in-schema` は Issue 4.0 系のデータモジュール以外の文書（XSD に `brexDmRef` を置く場所がありません）で、どちらも誤りではありません。`missing` は、XSD が `brexDmRef` を求めている文書です。`brexDmRef` の無い IMF を照合するには、`brex` で BREX を名指ししてください。

`explain_brex`・`lookup_sns`・`lookup_value`・`list_notations` は、同じ DMC の BREX が複数の発行番号で置かれているとき、発行番号のいちばん大きいものを説明します。照合に使った発行番号の BREX を説明させるには、`layers[]` の `issue` の値（`"004-00"` の形）を、引数 `brexIssue` に渡してください。指した発行番号の BREX が無ければ `not-found` を返し、別の発行番号では代用しません。`brexIssue` を省いたときは、使った発行番号と、ほかにある発行番号を `_notes` に書きます。`brexIssue` は BREX のデータモジュール自身の発行番号で、S1000D の Issue を渡す `issue` とは別の引数です。

ツールの引数 `csdbDirs` でフォルダーを指定することもできます。引数で渡したときは、そのフォルダーだけを使い、`S1000D_CSDB_DIR` と設定ファイルの `csdbDirs` は使いません（足し合わせません）。既定 BREX は、これまでどおり `S1000D_SPEC_DIR` から探します。存在しないフォルダーは使わず、応答の `_notes` に書きます。BREX は、ファイルのパス、DMC（`DMC-` 接頭辞は任意）、省略（既定 BREX）のどれでも指定できます。

引数を直せば済む誤りは、ツールの失敗（`isError`）ではなく、他の S1000D Stack のサーバーと同じ `error: { code, path, detail }` で返します。`code` は `file-not-found`（ファイルが無い）・`not-found`（DMC で指定した BREX、または既定 BREX が見つからない）・`input-error`（引数の形が違う、必要な引数が無い）のどれかで、`path` は直す引数（`/brex`、`/path` など）です。

### 設定ファイル（Claude Desktop の plugin など、環境変数が渡らないとき）

`S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` が無いときは、設定ファイル `~/.config/s1000d-stack/config.json`（`XDG_CONFIG_HOME` があればその下、`S1000D_CONFIG` で場所を変更可）を読みます。Claude Desktop は、plugin で入れたサーバーに環境変数を渡さず、plugin の `env` に書いた `${VAR}` も置き換えません。plugin で入れたときは、こちらに書いてください。

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/your/csdb"]
}
```

環境変数があれば、そちらが優先します。`~/` で始まるパスも使えます。設定ファイルは呼び出しのたびに読み直すので、書き換えたあとにサーバーを再起動する必要はありません。

#### 読み書きしてよいフォルダー（`allowedDirs`）

ツールの引数で渡すパス（`path`・`csdbDirs` など）を、決めたフォルダーの中に限れます。LLM が読んだ文書の中の指示に従って、関係のないファイルを読んだり書いたりすることを防ぐためのものです。plugin で入れたときは、設定ファイルに書きます（環境変数では `S1000D_ALLOWED_DIRS`）。

```json
{
  "specDir": "/path/to/s1000d/issue-7",
  "csdbDirs": ["/path/to/project/csdb"],
  "allowedDirs": ["/path/to/project"]
}
```

- 書かないときは制限しません。サーバーは起動時に、そのことを標準エラーへ 1 行で書きます。
- 書いたときは、シンボリックリンクを解いた実際のパスがこの中に無い引数を、読み書きせずに `outside-allowed-dirs` で断ります。ファイルがあるかどうかも答えません。
- CSDB のフォルダーと、データモジュールを読み書きするフォルダーを含めてください。上の例では、CSDB を含むプロジェクトのフォルダーを書いています。
- 設定ファイル・環境変数に書いた `specDir` と `csdbDirs` は確かめません。ツールの引数で `csdbDirs` を渡したときは確かめます。
- `brex` にファイルのパスを渡したときも確かめます（DMC で渡したときは確かめません）。
- 存在しないフォルダーと相対パスの項目は使いません（設定ファイルでは、`~/` で始まるパスと、設定ファイルのフォルダーからの相対パスを使えます）。使える項目が 1 つも無いときは、パスの引数をすべて断ります。
- 設定ファイルは呼び出しのたびに読み直すので、書き足したあとにサーバーを再起動する必要はありません。

### Claude Desktop / Claude Code の設定例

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

### HTTP で起動する（製品への組み込み）

既定は stdio です。`--http` を付けると Streamable HTTP で起動し、CSDB 製品のサーバーや Web アプリから HTTP で呼べます（段階 2.5 の組み込み基盤）。

```sh
npx -y @shuji-bonji/s1000d-brex-mcp --http                      # http://127.0.0.1:3000/mcp
npx -y @shuji-bonji/s1000d-brex-mcp --http --port 3100 --path /brex
```

| 引数 | 既定 | 内容 |
|---|---|---|
| `--host` | `127.0.0.1` | 束縛するアドレス |
| `--port` | `3000` | ポート。`0` で空いているポート |
| `--path` | `/mcp` | MCP のエンドポイントのパス。`GET /healthz` は名前と版を返します |
| `--allowed-host` | （下記） | `Host` ヘッダーに許すホスト名。カンマ区切りか複数回 |
| `--allowed-origin` | （下記） | `Origin` ヘッダーに許すホスト名 |

`--host` が loopback（`127.0.0.1` / `::1` / `localhost`）のときは、`Host` と `Origin` を localhost 系に限ります（DNS rebinding 対策）。それ以外のアドレスに束縛したときは検査しないので、製品側のリバースプロキシや認証の後ろに置いてください。認証・権限・マルチテナントはこのサーバーでは持ちません。環境変数と設定ファイルの扱いは stdio と同じです。

`--host` をループバック以外（`0.0.0.0` など）にするときは、環境変数 `S1000D_HTTP_TOKEN` が必須です。無ければ起動しません。トークンを設定すると、束縛するアドレスによらず、`/mcp` への要求に `Authorization: Bearer <トークン>` を求め、一致しなければ 401 を返します（`/healthz` は認証なしで名前と版だけを返します）。

## 照合の規則

S1000D Issue 7 の Chap 4.10.2（BREX data module）と Chap 7.9（Business rules processing）に沿っています。詳細は [`@shuji-bonji/s1000d-core`](https://github.com/shuji-bonji/s1000d-core) の README を参照してください。

| 項目 | 扱い |
|---|---|
| `allowedObjectFlag` | `0` = 対象があれば違反、`1` = 無ければ違反、`2` = あれば値を `objectValue`（single / range / pattern）と照合 |
| `rulesContext` | 対象データモジュールのスキーマに一致するブロックと、共通のブロックを適用 |
| `notationRuleList` | DOCTYPE で宣言された NOTATION が許可された集合に無ければ違反 |
| 階層 | 各層に個別に照合し、層の統合はしない。どの層にも違反が無く、未解決の参照も無いときだけ `passed` |

## 開発

```sh
npm install
npm run build
npm test            # 自作のテストデータだけで動く
npm run test:spec   # S1000D の配布物を使う（S1000D_SPEC_DIR で場所を指定）
```

## ライセンス

MIT
