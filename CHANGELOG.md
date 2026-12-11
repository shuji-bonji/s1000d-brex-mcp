# Changelog

## 0.15.0 (2026-12-12)

場所の設定を目的ごとに分けた `@shuji-bonji/s1000d-core` 0.32.0 に合わせました。依存を `^0.32.0` に上げました。**破壊的な変更です。**

- ツールの引数 `csdbDirs` を廃止しました。渡すと `argument-removed` を返します。DMC で指した BREX は、設定の CSDB（`S1000D_CSDB_DIR`・`csdbDirs`）と `S1000D_SPEC_DIR` から探します。
- `brex` をファイルのパスで渡すとき（`.xml` で終わる、パスの区切りを含む、またはそのパスがある）と、`check_against_brex` の `path` は、入力の置き場所（`S1000D_INPUT_DIRS`・`inputDirs`）か CSDB の中に限ります。相対パスはその中を基準に解きます。外は `outside-locations`、未設定は `locations-not-set` です。
- 場所を設定していないときは、起動時の標準エラーと instructions の先頭で知らせます。
- どのツールにも `annotations`（`readOnlyHint: true`・`openWorldHint: false`）を付けました。
- `src/allowed-dirs.test.ts` を `src/locations.test.ts` に置き換えました。

### 移行の手順

1. CSDB を設定します。環境変数 `S1000D_CSDB_DIR`、または設定ファイル `~/.config/s1000d-stack/config.json` の `"csdbDirs": ["/absolute/csdb"]`。ツールの引数 `csdbDirs` に渡していたフォルダーを、ここに書きます。
2. CSDB の外のファイル（下書きの JSON・マニュアル・素材・レビューを頼まれた DM の写しなど）をツールに読ませるなら、入力の置き場所を設定します。`S1000D_INPUT_DIRS`（OS のパスの区切り文字で区切る）、または `"inputDirs": [...]`。読むだけの場所で、writer はここへ書き戻しません。
3. verify の `verify_csdb` でレポートをファイルに書き出すなら、レポートの出力先を設定します。`S1000D_REPORT_DIR`、または `"reportDir": "/absolute/reports"`。引数は `reportPath`（パス）から `reportFile`（出力先の中のファイル名。例 `2026-12-12/csdb.json`）に変わります。
4. `S1000D_ALLOWED_DIRS` と設定ファイルの `allowedDirs` を消します。もう読みません（残っていると、起動時と instructions の先頭で知らせます）。
5. MCP クライアントを起動し直します。

設定ファイルの相対パスは、設定ファイルのあるフォルダーを基準に解きます。環境変数と設定ファイルの両方にあれば、環境変数が勝ちます。

## 0.14.0 (2026-12-11)

依存の `@shuji-bonji/s1000d-core` を `^0.31.0` に上げました。

- `--http` で起動したとき、環境変数 `S1000D_HTTP_TOKEN`（16 文字以上）があれば、`/mcp` への要求に `Authorization: Bearer <トークン>` を求めます。`--host` をループバック以外にするときはトークンが必須で、無ければ起動しません。これまでは、ループバック以外に束縛すると `Host`・`Origin` の検査も外れ、認証なしで全ツールを呼べました。
- 環境変数 `S1000D_ALLOWED_DIRS`（または設定ファイルの `allowedDirs`）を設定したとき、ツールの引数のパス（`path`・`brex`（ファイルのパスのとき）・`csdbDirs`）は、実際のパスがそのフォルダーの中に無ければ、読み書きせずに `{"error": {"code": "outside-allowed-dirs", "path": "/<引数>", "reason": "OUTSIDE_ALLOWED_DIRS", "allowedDirs": [...]}}` を返します。設定しないときは今までどおりで、起動時の標準エラーに 1 行で知らせます。
- `src/allowed-dirs.test.ts` と、`src/http.test.ts` の認証の 3 件を足しました。

## 0.13.0 (2026-12-04)

`check_against_brex` の `target` に、照合した文書の識別がすべての種類で入るようになりました（[shuji-bonji/s1000d-stack#41](https://github.com/shuji-bonji/s1000d-stack/issues/41)、D-51）。依存の `@shuji-bonji/s1000d-core` を `^0.30.0` に上げました。

これまで、DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージの `target` は、`schema` と `schemaLocation` だけでした。XML を文字列で渡すと、どの文書の結果かを応答から読み取れませんでした。

欄が増えるだけで、いまある欄の値は変わりません。

- `target` に、文書の種類ごとのコードを文字列で返します。
  - `dmlCode`（例: `S1000DBIKE-B6865-S-2026-00001`）
  - `ddnCode`（例: `S1000DBIKE-B6865-B6865-2026-00001`）
  - `updateCode`（例: `UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D`。先頭は `updateCode/@objectIdentCode` の値です）
  - `imfCode`（例: `C0419-S1000D0360-001-01`。`imfCode/@imfIdentIcn` に書かれた値のままです）
  - `scormContentPackageCode`（例: `S1000DBIKE-06RT9-00001-00`）
- `target` に `issue` を足しました。照合した文書の発行番号（`issueNumber`-`inWork`）です。データモジュールとパブリケーションモジュールでも入ります。DDN と comment は、識別に `issueInfo` が無いので入りません。
- コードは、ファイル名ではなく、文書の識別の要素から読みます。コードの要素が無い、または属性が欠けている文書では、その欄を付けません。
- `followChain: false` のときの `target` に、`pmc` と `commentCode` も入るようになりました（これまでは `dmc` だけでした）。

### テスト

- 自作のテストを 3 件足しました（`src/server.test.ts`）。

## 0.12.0 (2026-12-03)

`check_against_brex` が、データモジュール・パブリケーションモジュール・コメント以外の文書も、状態部の `brexDmRef` を読んで照合するようになりました（[shuji-bonji/s1000d-stack#39](https://github.com/shuji-bonji/s1000d-stack/issues/39)、D-50）。依存の `@shuji-bonji/s1000d-core` を `^0.29.0` に上げました。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **DML・DDN・データ更新ファイル（UPF）・ICN メタデータファイル（IMF）・SCORM コンテンツパッケージで、`brexDmRef` を持つ文書。** これまでは、状態部の `brexDmRef` を読んでおらず、`layers` は空で、`passed` は `true` でした。これからは、データモジュールと同じように連鎖をたどって照合します。
> - **照合した層が 1 つも無いときの `passed`。** これまでは `true` でした。これからは `false` です。`brexDmRef` が無く、`brex` も渡していない文書が当たります。違反が見つかったのではなく、何にも照合していないためで、`_notes` にそう書きます。

### 追加

- **`noBrexDmRef`**（`check_against_brex` の応答）。文書に `brexDmRef` が無かったときだけ付きます。
  - `optional`: IMF。XSD は、`imfStatus` の `brexDmRef` を省くことを認めています。誤りではありません。
  - `not-in-schema`: Issue 4.0 系の、データモジュール以外の文書。XSD に `brexDmRef` を置く場所がありません。誤りではありません。
  - `missing`: それ以外。XSD は `brexDmRef` を求めています。
- 照合した層が 1 つも無いとき、`_notes` に「BREX には照合していない」ことと、その理由を書きます。

### 変更

- `brexDmRef` の無い IMF は、既定 BREX に照合しません。どの BREX に従うかはプロジェクトの決定です。照合するには、`brex` で BREX を名指しします。
- `check_against_brex` の説明文に、受け取れる文書の種類（DML・DDN・UPF・IMF・SCORM コンテンツパッケージ）を足しました。

### テスト

- 自作のテストを 3 件足しました（`src/server.test.ts`）。

## 0.11.0 (2026-12-03)

説明する BREX の発行番号を、引数 `brexIssue` で選べるようにしました（[shuji-bonji/s1000d-stack#38](https://github.com/shuji-bonji/s1000d-stack/issues/38)、D-49）。

0.10.0 から、`check_against_brex` は `brexDmRef` に書かれた発行番号の BREX に照合します。一方、`explain_brex` などは、同じ DMC の BREX のうち発行番号のいちばん大きいものを説明していました。CSDB に `004-00` と `005-00` があり、文書が `004-00` を指しているとき、照合は `004-00`、説明は `005-00` になります。`brexIssue` に `004-00` を渡せば、照合したのと同じ発行番号の BREX を説明します。

> [!NOTE]
> ここでの「発行番号」は、BREX のデータモジュール自身の `issueInfo`（`004-00` の形）です。S1000D の Issue（`"7"`・`"4.2"`）を渡す引数 `issue` とは別のものです。

> [!IMPORTANT]
> `brexIssue` を省いたときに説明する BREX は、これまでと同じです（発行番号のいちばん大きいもの）。照合と説明の発行番号をそろえるには、呼ぶ側が `check_against_brex` の `layers[].issue` を `brexIssue` に渡す必要があります。省いたまま、同じ DMC の BREX が複数の発行番号で置かれているときは、`_notes` に、使った発行番号と、ほかにある発行番号を書きます。
>
> Issue 4.2 の配布物に Patch 4.2.B を重ねて置いている環境では、既定 BREX（`S1000D-F-04-10-0301-00A-022A-D`）が `001-00` と `002-00` の 2 つあるので、`explain_brex` などの `_notes` に 1 文増えます。説明する BREX は変わりません（`002-00`）。

### 追加

- **引数 `brexIssue`**（`explain_brex`・`lookup_sns`・`lookup_value`・`list_notations`）。`"004-00"` の形で、説明する BREX の発行番号を渡します。`check_against_brex` の `layers[].issue` の値を、そのまま渡せます。桁をそろえなくても同じに扱います（`"4-0"` は `"004-00"` と同じ）。`brex` を DMC で渡したときと、省いたとき（既定 BREX）に使えます。
- **指した発行番号の BREX が無いときは、`not-found` を返します**（`path` は `/brexIssue`）。`detail` に、置かれている発行番号を書きます。別の発行番号では代用しません。照合の側（`check_against_brex`）は別の発行番号で照合して知らせますが、説明の側で代用すると、指した発行番号と違うルールを説明することになるためです。
- **`brex` をファイルのパスで渡し、そのファイルの発行番号が `brexIssue` と違うときは、`input-error` を返します。**
- **説明した BREX の発行番号を、応答に返します。** `lookup_sns`・`lookup_value`・`list_notations` の応答に `brexIssue` が増えます。`explain_brex` は、これまでどおり `brex.issue` に返します。
- **`check_against_brex` の引数 `brexIssue`。** `brex` で名指しした BREX の発行番号を選びます。`brex` と一緒に渡します。`brexDmRef` の連鎖でたどる層の発行番号は変えません（`brexDmRef` の指した発行番号に従います）。

### 変更

- `check_against_brex` の `_notes` のうち、「照合に使った版より新しい版がある」（`newerIssue`）の文を直しました。その層の違反の `objectUse` が照合に使った発行番号の文であることと、`explain_brex` などで同じ層のルールを読むときに渡す `brexIssue` の値を書きます。新しい版に意図して照合する方法は、「ファイルを `brex` に渡す」から「`brex` と `brexIssue` を渡す」に変えました。

### テスト

- 自作のテストを 8 件足しました（`src/server.test.ts`）。Issue 4.2 の配布物（元の `001-00` と Patch 4.2.B の `002-00`）でも、`brexIssue` で既定 BREX を選べることを確かめました。

## 0.10.0 (2026-12-02)

既定 BREX を、S1000D の Issue に合わせて扱うようにしました（[shuji-bonji/s1000d-stack#34](https://github.com/shuji-bonji/s1000d-stack/issues/34)、D-47）。依存の `@shuji-bonji/s1000d-core` を `^0.20.0` から `^0.28.0` に上げました。

> [!IMPORTANT]
> 既存の結果が変わります。
>
> - **`brex` を省いたときに使う既定 BREX。** Issue の違う配布物を `S1000D_SPEC_DIR` の下に並べて置いているとき、これまでは、先に見つかった既定 BREX を使っていました（Issue 4.0・4.1・4.2・7 を並べたフォルダーでは、Issue 4.0 の `S1000D-A-…`）。これからは、引数 `issue`、設定（`S1000D_DEFAULT_ISSUE`・設定ファイルの `defaultIssue`）、Issue 7 の順で決めた Issue の既定 BREX を使います。その Issue の既定 BREX が無く、ほかの Issue のものが複数あるときは、`not-found` を返します。
> - **`check_against_brex`。** 文書か、連鎖の中の BREX が、文書と違う Issue の既定 BREX を `brexDmRef` で指しているとき、その既定 BREX には照合しません。`passed` は `false` になり、`issueMismatch` が付きます。
> - `check_against_brex` の応答に `defaultBrexReached` が増えます。
>
> - **`check_against_brex` で、`brexDmRef` が、いちばん新しい版でない BREX を指している文書。** これまでは、`brexDmRef` の発行番号（`issueInfo`）を見ずに、同じ DMC の BREX のうち発行番号のいちばん大きいものに照合していました。これからは、書かれた発行番号の BREX に照合します（[shuji-bonji/s1000d-stack#37](https://github.com/shuji-bonji/s1000d-stack/issues/37)、D-48）。発行番号が無い文書と、書かれた発行番号の BREX が無い文書は、これまでどおりです。
>
> 配布物を 1 つの Issue だけ置いていて、`brexDmRef` に発行番号を書いていない環境では、使う既定 BREX も、照合の結果も変わりません。

### 追加

- **`check_against_brex` の層ごとの発行番号（#37）。** `layers[]` に、照合に使った BREX の発行番号 `issue`（`004-00` の形）と、`brexDmRef` が指した発行番号 `requestedIssue` を返します。指した版が無く別の版で照合したときは `requestedIssueNotFound`、照合に使った版より新しい版があるときは `newerIssue`、作業中の版で照合したときは `inWork` が付き、`_notes` にも書きます。`passed` は、この 3 つでは変えません。連鎖の 2 層目以降にも同じ決まりを当てます。`brex` で名指しした層には付きません。
- **引数 `issue`**（`explain_brex`・`lookup_sns`・`lookup_value`・`list_notations`）。`brex` を省いたときに、どの Issue の既定 BREX を使うかを渡します（`"7"`・`"4.2"`。パッチの `"4.1.A"` は、元の Issue の既定 BREX を選びます）。`brex` を渡したときは使いません。
- **設定 `defaultIssue`（環境変数は `S1000D_DEFAULT_ISSUE`）を読みます。** `issue` を省いたときの Issue です。s1000d-writer-mcp と同じ設定です。
- どの既定 BREX を使ったかを `_notes` に書きます（Issue で選んだとき）。既定 BREX が 1 つの Issue のものだけで、`issue` も設定も無いときは、これまでと同じ応答です。
- **`check_against_brex` の `defaultBrexReached` と `issueMismatch`。** `defaultBrexReached` は、照合した層の中に S1000D の既定 BREX があるか。連鎖が、自分自身を参照する自作の BREX で終わるときは `false` で、`passed` は変えません。`issueMismatch`（`{ documentIssue, brexIssue, brex }`）は、違う Issue の既定 BREX に照合しなかったときだけ付きます。どちらも `_notes` に文を書きます。

### 変更

- Issue は、パッチを外した元の Issue で比べます（`S1000D_4-1` を宣言した文書と、`S1000D_4-1-A` を宣言する既定 BREX は同じ Issue）。比べるのは既定 BREX だけで、プロジェクトの BREX が文書と違う Issue のスキーマで書かれていても、照合します。
- `check_against_brex` の `brex` で名指しした層は、Issue を比べずに照合します。違う Issue の既定 BREX に、意図して照合したいときに使えます。
- core を 0.20.0 から 0.27.0 に上げたことで、英字の付いたパッチの Issue（`S1000D_4-1-A`）を `4.1.A` と読むようになります。

### テスト

- 自作のテストを 5 件足しました（`src/server.test.ts`）。

## 0.9.1 (2026-11-29)

依存の `@shuji-bonji/s1000d-core` を `^0.20.0` に上げました。ツールの引数と応答の形は変わりません。S1000D Issue 4.2・4.1・4.0 の配布物で動かして見つかった問題（[shuji-bonji/s1000d-stack#14](https://github.com/shuji-bonji/s1000d-stack/issues/14)）のうち、次の 2 つが直ります。

### 修正

- **`brex` を省いた `explain_brex`・`lookup_value`・`list_notations` が、同じ DMC の既定 BREX のうち、発行番号がいちばん大きいものを使います。** Issue 4.2 の配布物には、元の `001-00` と Patch 4.2.B の `002-00` があり、これまでは `001-00` を使っていました。`check_against_brex` が DM の `brexDmRef` をたどって使う `002-00` と、見ている版が食い違っていました。既定 BREX が 1 つだけの配布物（Issue 7）では、結果は変わりません。
- **先頭に BOM（U+FEFF）がある XML を読めます**（[shuji-bonji/s1000d-stack#23](https://github.com/shuji-bonji/s1000d-stack/issues/23)）。これまでは、`check_against_brex` が誤りを返していました。Issue 4.0 の Bike data set は、XML 195 件のうち 126 件が BOM で始まります。

## 0.9.0 (2026-11-24)

Grok Build の試用（2026-11-05）の所見のうち、未確認だった F-13 を直しました（hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md`）。

### 追加

- **`explain_brex` に引数 `includeCommonInfo`（既定は `true`）を足しました。** ヘッダー（`brex`）の `commonInfo` は BREX の `commonInfo` の全文で、`limit` を 1 にしても毎回入ります（Issue 7 の既定 BREX では約 1,400 文字）。`includeCommonInfo: false` を渡すと、`commonInfo` の代わりに文字数の `commonInfoLength` を返します。同じ BREX の続きのページを読むときに使えます。渡さなければ、応答はこれまでと同じです。
- `explain_brex` の説明に、ヘッダーが `limit` と関係なく `commonInfo` の全文を持つことを書きました。

### テスト

- 自作の BREX で、`includeCommonInfo: false` のときに `commonInfo` が無く、`commonInfoLength` が元の文字数と同じであることを確かめるテストを足しました。

## 0.8.1 (2026-11-24)

### 修正

- **BREX の連鎖の終端の BREX では、親の BREX を見るよう案内しないようにしました。** `brexDmRef` が無いか、自分自身を指す BREX（既定 BREX や、自分自身を指して連鎖を終える自作の BREX）について、`list_notations`・`lookup_value`・`lookup_sns` の注記は「Check the parent BREX」「a parent BREX may have rules」のように親の BREX を案内していました。今後は「This BREX ends the BREX chain (it has no parent BREX)」と書きます。親のある BREX では、これまでどおりの文です（[#3](https://github.com/shuji-bonji/s1000d-brex-mcp/issues/3)、hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md` の F-14）。
- サーバーの instructions と `check_against_brex` の説明が、連鎖は「S1000D の既定 BREX で終わる」と書いていたのを、「自分自身を指す BREX で終わる。ふつうは既定 BREX」に直しました。

応答の項目は変わりません。

## 0.8.0 (2026-11-24)

### 変更（応答の項目名が変わります）

- **`explain_brex`・`lookup_sns`・`lookup_value`・`list_notations` の注記を、`_note`（文字列）から `_notes`（文字列の配列）にしました。** ほかの 3 本の MCP と、このサーバーの `check_against_brex` と同じ形です。これまでは、存在しない `csdbDirs` のフォルダーを渡すと、サーバーがその注記を `_notes` に足すため、`_note` と `_notes` が同じ応答に並んでいました。今後は、どちらの注記も `_notes` に入ります。`lookup_sns` で該当する SNS が見つかったときは、空の配列です（[#2](https://github.com/shuji-bonji/s1000d-brex-mcp/issues/2)、hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md` の F-10）。

## 0.7.0 (2026-11-24)

### 追加

- **すべてのツールの応答の最後に、`_server`（`name`・`version`・`core`）を足しました。** 答えたサーバーのパッケージ名と版、実際に読み込んでいる s1000d-core の版です。成功の応答、想定内の失敗（`{"error": …}`）、想定外の失敗（`isError: true`）のすべてに付きます。ホストが古いプロセスのまま動いているときに、応答から見分けるためです（hub の DECISIONS の D-38、Issue [shuji-bonji/s1000d-stack#12](https://github.com/shuji-bonji/s1000d-stack/issues/12)）。成功の応答の、これまでの項目と順番は変わりません。結果がオブジェクトでないときは `{"result": …, "_server": …}` にします。サーバーの instructions にも `_server` の意味を書きました。

依存の `@shuji-bonji/s1000d-core` を `^0.17.0` に上げました（`CORE_INFO` を持つ版です）。

## 0.6.4 (2026-11-17)

依存の `@shuji-bonji/s1000d-core` を `^0.13.0` に上げました。core 0.13.0 の変更は、既にあるデータモジュールの構造を変える編集（`editContent`）の追加です。このサーバーの動きは変わりません。

## 0.6.3 (2026-11-17)

依存の `@shuji-bonji/s1000d-core` を `^0.12.0` に上げました。core 0.12.0 の変更は、本文の読み取りと修正候補です。このサーバーの動きは変わりません。

## 0.6.2 (2026-11-16)

依存の `@shuji-bonji/s1000d-core` を `^0.11.0` に上げました。core 0.11.0 の変更は本文の読み取りです。このサーバーの動きは変わりません。

## 0.6.1 (2026-11-16)

依存の `@shuji-bonji/s1000d-core` を `^0.10.0` に上げました。core 0.9.0 と 0.10.0 の変更は、本文の読み取りと下書きの組み立てです。このサーバーの動きは変わりません。

## 0.6.0 (2026-11-06)

Grok Build の試用（hub の `eval/hosts/grok-build/reports/2026-11/FINDINGS.md` の F-02・F-03）を受けて s1000d-verify-mcp 0.7.0・s1000d-reader-mcp 0.8.0・s1000d-writer-mcp 0.2.0 で直した点を、このサーバーにも入れました。4 本で `csdbDirs` の扱いと誤りの返し方がそろいます。依存の `@shuji-bonji/s1000d-core` は `^0.8.2` のままです。

### 変更（動きが変わります）

- **ツール引数の `csdbDirs` は、設定を置き換えます。** これまでは、渡したフォルダーと `S1000D_CSDB_DIR`・設定ファイル（`~/.config/s1000d-stack/config.json`）の `csdbDirs` を足し合わせて BREX を探していました。引数で渡したときは、そのフォルダーだけを使います。渡さないときは、これまでどおり設定を使います。既定 BREX は、どちらの場合も `S1000D_SPEC_DIR` から探します。連鎖の途中の BREX（組織の BREX など）が設定のフォルダーにあるときは、そのフォルダーも引数に並べてください。
- **存在しないフォルダーは `_notes` で知らせます。** これまでは、何も知らせずに落としていました。
- **呼び出し側が直せる誤りは、`isError` ではなく `{"error": {"code", "path", "detail"}}` で返します**（他の 3 本と同じ形）。`code` は `file-not-found`（`path` の DM や `brex` のファイルが無い）・`not-found`（DMC で指定した BREX、または既定 BREX が見つからない）・`input-error`（DMC の形が違う、`target` や `path` が無い、`followChain: false` なのに `brex` が無いなど）。`path` は直す引数の場所（`/brex`、`/path` など）です。これまでの `{"error": "…"}`（文字列）と `isError: true` は、想定外の失敗（サーバーの障害）にだけ使います。

## 0.5.0 (2026-10-29)

依存を `@shuji-bonji/s1000d-core` `^0.8.2` に上げました。これまでの `^0.4.0` は 0.x の範囲指定のため 0.4.x しか受け付けず、s1000d-verify-mcp・s1000d-reader-mcp（core 0.8.2）と BREX の照合結果が食い違うことがありました（D-10 は、照合を core に置き、両方の MCP が同じ処理を呼ぶと決めています）。

### 変更

- `check_against_brex` に PM と comment を渡すと、`pmStatus` / `commentStatus` の `brexDmRef` から連鎖をたどるようになりました（core 0.8.0）。これまでは連鎖の起点が見つからず、層が 0 件になっていました。
- 応答の `target` に `pmc` と `commentCode` を足しました。PM・comment を渡したときは `dmc` の代わりにこちらが入ります。
- core 0.5.0〜0.8.2 の BREX まわりの修正（BREX の解決器を `CsdbIndex` から作る形への変更など）も入ります。ツールの引数は変わりません。

## 0.4.0 (2026-10-27)

### 追加

- Streamable HTTP での起動（`--http`。`--host` / `--port` / `--path` / `--allowed-host` / `--allowed-origin`。段階 2.5 の作業 4、D-19）。MCP SDK v2 の `createMcpHandler` を `node:http` に載せました。`GET /healthz` は名前と版を返します。loopback に束縛したときは `Host` と `Origin` を localhost 系に限り、それ以外では検査しません。認証・権限・マルチテナントは持ちません（製品側の責務）。既定の stdio は変わりません。

## 0.3.0 (2026-10-27)

### 追加

- `S1000D_SPEC_DIR` / `S1000D_CSDB_DIR` が無いときに、設定ファイル `~/.config/s1000d-stack/config.json`（`XDG_CONFIG_HOME` に従う、`S1000D_CONFIG` で変更可）の `specDir` / `csdbDirs` を読むようにしました（core の `resolveStackConfig`）。Claude Desktop が plugin で入れたサーバーに環境変数を渡さず、plugin の `env` の `${VAR}` も置き換えないためです。置き換えられずに渡った `${VAR}` は使わず、応答の `_notes` に理由を書きます。配布物の場所が決まらないときの案内にも、設定ファイルの場所を出します。
- `instructions` と README（英語・日本語）に設定ファイルの説明を足しました。

**core 0.4.0（`resolveStackConfig`）の公開後に依存を上げてから公開します。**

## 0.2.0 (2026-10-27)

依存を `@shuji-bonji/s1000d-core` `^0.3.0` に上げました（Issue #1）。

### 変更

- core 0.3.0 で BREX の NOTATION の照合が直りました。許可（`allowedNotationFlag="1"`）が 1 つも無く除外（`"0"`）だけの `notationRuleList` を持つ BREX を「使ってよい NOTATION が 0 件」と読み、使われているすべての NOTATION を違反にしていた誤りです（根拠は S1000D Issue 7 Chap 4.10.2.2 Para 2.2.2）。`check_against_brex` では、除外されたものだけが違反になります（Bike Samples では NOTATION の違反が 36 件 → 0 件）。
- `list_notations` の `effectiveFor` に `mode`（`closed` / `open` / `unrestricted`）と `excluded` を足しました。除外だけの BREX では、これまで `allowed: null` だけが返り除外したものが分かりませんでしたが、`mode: "open"` と `excluded` で返します。`allowed` の意味（`closed` のときの使ってよい集合、それ以外は `null`）は変わりません。
- `list_notations` の応答に `baseExcluded`（`rulesContext` の無い `contextRules` の中の除外）を足しました。これまでは基本セットの一覧から黙って落としていました。

## 0.1.1 (2026-10-27)

MCP Registry と claude-plugins marketplace に載せるための版。ツールと応答は 0.1.0 から変わっていません。

### 追加

- `package.json` に `mcpName`（`io.github.shuji-bonji/s1000d-brex-mcp`）、リポジトリ直下に `server.json`（MCP Registry 用。npm パッケージには同梱しない）、`.claude-plugin/plugin.json`（Claude Code の plugin 定義）
- `scripts/sync-plugin-version.mjs`: `npm version` のフックで `plugin.json` と `server.json` の版を `package.json` に揃える

## 0.1.0 (2026-10-26)

最初の版。段階 1 の s1000d-brex-mcp です（ROADMAP の段階 1、DECISIONS D-16）。

### 追加

- 5 ツール: `explain_brex` / `lookup_sns` / `lookup_value` / `list_notations` / `check_against_brex`
- `initialize` の `instructions` に「しないこと」（XSD 検証、S1000D への準拠の判定、重大度コードの解釈）を先に書く
- BREX の読み取りと照合は `@shuji-bonji/s1000d-core` 0.2.0（`readBrex` / `lookupSns` / `checkAgainstBrexChain` / `locateBrex`）を呼ぶだけ。`check_against_brex` は既定で `brexDmRef` の連鎖（プロジェクト BREX → … → 既定 BREX）をたどり、各層に個別に照合する。見つからなかった層は `unresolvedBrex` で返す
- `nonContextRules`（文章で書かれた取り決め）は `manualChecks` として返し、判断は人に任せる

### 注記

- BREX の所在（ファイルのパス・DMC・省略時は配布物の既定 BREX）の解決は、0.1.0 の公開前に core 0.2.0 の `locateBrex` へ移しました（s1000d-verify-mcp と共有するため）。
- XML スキーマ（XSD）による検証は行いません。`s1000d-verify-mcp` を使ってください。
