# CHANGELOG

## [0.76.0] - 2026-12-21

**郵便番号から住所を入れる組み込みの連携 `postal-jp` を追加しました。** 郵便番号が前回から変わったときだけ住所を引くので、欄へ Tab で入っただけで番地が消えることはありません。CSP モードと従来の方式の両方で同じです。

### Added

- **`data-enhance="postal-jp"` を追加しました**（仕様「`postal-jp`（郵便番号から住所を補完）」）。登録は不要です。
  - 欄の目印は YubinBango と同じクラス名です（`p-postal-code`・`p-region-id`・`p-region`・`p-locality`・`p-street-address`・`p-extended-address`）。`data-enhance-new="YubinBango.MicroformatDom"` を書き換えるだけで移れます。
  - 郵便番号の欄の `input` / `change` で、値を 7 桁の数字へそろえ（全角数字を半角へ直し、ハイフンなどを除く）、前回引いた郵便番号と違うときだけ引きます。値の変わらない操作（フォーカスの出入り、Ctrl+A・Ctrl+C、矢印キー）では引きません。
  - 適用したとき、再同期（リセットや Haori による値の書き込みの後）、郵便番号の欄へフォーカスが入ったときの値を「前回引いた郵便番号」とみなします。保存済みの値を復元したダイアログで番地が消えません。
  - 都道府県は `<select>`（値か表示の文字が都道府県名、または値が都道府県コードの選択肢）と入力欄の両方へ入れます。1 つの欄に複数の目印を付けた 1 行の欄へは、都道府県から順につないで入れます。
  - 入れた欄には `change` を起こし、双方向バインディングと送信値に載せます。応答を待つあいだに郵便番号が変わった場合は応答を使わず、手で直した欄は上書きしません。
  - 住所データは `yubinbango.github.io/yubinbango-data` から `fetch` で取り、スクリプトとして実行せず JSON として読みます。上 3 桁ごとに覚えます。取得に失敗した場合は `warn` ログを出し、次の入力で取り直します。

## [0.75.1] - 2026-12-16

**`data-if` で隠した分岐の中の入力欄が、初期化などで `disabled` を失わないようにしました。外部のスクリプトが付け直した要素の属性を、古い値へ書き戻さないようにしました。** CSP モードと従来の方式の両方で同じです。

### Fixed

- **非表示の `data-if` の分岐の中から再評価を始める入口で、配下を再評価していた不具合を直しました**（仕様「data-if の動作」の「配下は再評価しない」）。
  - 該当する入口は 3 つです。`data-{event}-reset` の対象、`Core.setBindingData()` でバインドデータを入れた要素、`data-{event}-click` の対象です。
  - 対象が非表示の分岐の中にあると、`data-attr-disabled` などが評価し直されていました。評価結果が `false` だと、`data-if` が付けた `disabled` が外れました（印 `data-haori-if-disabled` は残ったまま）。
  - `data-{event}-click` では、`disabled` が外れて見えない対象が押されることがありました。
  - これからは再評価を飛ばし、分岐が表示へ戻った時点でまとめて評価します。初期化による値のクリアとメッセージの消去は、これまでどおり行います。
- **外部のスクリプトが外して付け直した要素で、付け直した直後に変えた属性を、付け直す前の値へ書き戻していた不具合を直しました**（仕様「監視対象」）。
  - Bootstrap のモーダルを閉じてから開き直すと、背景（`.modal-backdrop`）に足した `show` が消え、2 回目以降は背景が暗くなりませんでした。
  - 付け直しの走査が、通常の属性の値を走査の開始時に読み取り、その後に取り込んだ外部の変更を上書きしていました。これからは各属性を適用する時点の宣言を使います。

## [0.75.0] - 2026-12-15

**失敗の文言を Haori が自動表示したかを、画面から参照できるようにしました。** 本文を読めない失敗のために置いた固定の文言を、Haori が文言を自動表示しなかった失敗でだけ出せます。注入先を複数の手続きで共有し、一部の手続きだけが自動表示を止めている画面でも書き分けられます。CSP モードと従来の方式の両方で同じです。

### Added

- **`_fetch.messageShown` を追加しました**（仕様「`data-fetch-state` / `data-{event}-fetch-state`」）。真偽の値です。
  - HTTP エラー応答（4xx/5xx）で、本文の文言、または文言が無い場合の `${status} ${statusText}` を自動表示したときに `true` です。
  - ダウンロードの保存の失敗で `ファイルを保存できませんでした` を自動表示したときも `true` です。
  - `-error-no-message`（ステータスごとの組と、非イベントの `data-fetch`・`data-poll-*` の宣言を含む）で止めたとき、`-error-bind` でバインドしたとき、通信の例外、`loading` / `success` では `false` です。
  - `<p data-if="!!(_fetch?.error && !_fetch?.messageShown)">通信できませんでした。</p>` のように、自動表示が無かった失敗にだけ固定の文言を出せます。

## [0.74.0] - 2026-12-06

**エラーの `key` を受け取る宣言を、送るフォームの外からも探せるようにしました。** 一覧を、送るフォームとは別のカードに置く画面で、サーバが返す `rules[1].name` のような `key` のメッセージを、その行に出せます。CSP モードと従来の方式の両方で同じです。

### Added

- **`data-{event}-message-scope` を追加しました**（仕様「`data-{event}-message-scope`」）。値は CSS セレクタです。
  - `data-message-key` / `data-message-key-prefix` の宣言を、振り分けの起点の子孫に加えて、セレクタに一致したすべての要素の子孫から探します。優先の順（当たる入力欄、完全一致、最も長い前方一致、フォーム全体）は変わらず、起点と範囲の宣言を合わせて比べます。
  - 入力欄の振り分けは、起点の中だけです。範囲の中にあるほかのフォームの入力欄へは振り分けません。
  - 前回の表示を消すのは、起点と、範囲の中の宣言をした要素だけです（エラー応答、`data-{event}-fetch-download` の保存の失敗、`data-{event}-clear-messages`）。範囲の中のほかのフォームの表示には触れません。
  - `data-{event}-scroll-error` は、起点と範囲の中の宣言のうち、文書の中で最初にあるエラーへスクロールします。
  - 一致する要素が無い場合は警告を出し、起点だけで振り分けます。宣言しない手続きの動きは変わりません。
  - 属性名は `data-prefix` の接頭辞に従います。イベントを伴わない `data-fetch` では使えません。

### Fixed

- **ほかの文字と混ぜた `{{{ }}}` が、エラーを出したうえで HTML として描かれていた不具合を直しました**（仕様「`{{{ expression }}}`」）。`本文 {{{html}}}` のように同じテキストに文字や別のプレースホルダがあるときは、エラーの文言どおり `{{ }}` と同じく文字として描きます。`<img onerror>` のような値が HTML として差し込まれることはありません。
  - 前後が空白（スペース・タブ・改行）だけの `{{{ }}}` は、これまでどおり HTML として描きます。この形ではエラーも出さなくなりました。

## [0.73.0] - 2026-12-06

**利用者の入力を差し込む枠を、式として評価しないように宣言できるようにしました。** サーバ側のテンプレートで利用者の入力を HTML として差し込むページで、入力に含まれる `{{ }}`・`{{{ }}}` が評価されないようにできます。CSP モードと従来の方式の両方で同じです。

### Added

- **`data-no-eval` を追加しました**（仕様「`data-no-eval`」）。
  - 宣言した要素自身と子孫の、文字と属性値にある `{{ }}`・`{{{ }}}` を評価せず、書かれたとおりに残します。HTML としてエスケープしても `{{{'<img src=x onerror=…>'}}}` は式として評価されるため、エスケープだけでは防げませんでした。
  - 宣言した要素自身と子孫に書いた `data-*` の宣言は働きません。配下に書かれた属性を宣言として書き換えたり消したりもしません。配下の入力欄はバインドせず、フォームの値として集めません。開発モードの警告も出しません。
  - 配下で起きたクリックは、宣言した要素の外側にある `data-click-*` へ届きます。外側の束縛とイベントは変わりません。
  - 判断するのは走査したとき（読み込みのとき、要素を差し込んだとき）です。後から属性を付け外ししても扱いは変わりません。配下の DOM の変化も扱いません。
  - 属性名は `data-prefix` の接頭辞に従いません。
- 文書: 仕様「XSS対策」の「0. 脅威モデル（前提）」とガイド・README に、利用者の入力を差し込む枠へ `data-no-eval` を付ける使い方を足しました。

## [0.72.0] - 2026-12-03

**当たる入力欄が無いエラーの `key` を、入力欄でない要素で受け取れるようにしました。** 一覧を入力欄にせず `data-each` の行として表示する画面で、サーバが返す `rules[1].name` のような `key` のメッセージを、その行に出せます。CSP モードと従来の方式の両方で同じです。

### Added

- **`data-message-key` と `data-message-key-prefix` を追加しました**（仕様「`data-message-key` / `data-message-key-prefix`」）。
  - `data-message-key` は `key` と完全に一致したとき、`data-message-key-prefix` は前方一致したときに受け取ります。前方一致は、`key` が値と同じ場合と、値の直後が `.` か `[` の場合だけです（`rules[1]` は `rules[10].name` に一致しません）。
  - 値には `{{...}}` を書けます。例: `<div data-message-key-prefix="{{'rules[' + i + ']'}}">`（`data-each-index="i"` の行）。
  - 振り分けの優先は、当たる入力欄（これまでどおり）、`data-message-key` の完全一致、`data-message-key-prefix` のうち最も長いもの、フォーム全体の順です。当たる入力欄がある `key` の振り分けは変わりません。
  - 属性名は `data-prefix` の接頭辞に従いません。
- **`Haori.addMessage()` / `Haori.addErrorMessage()` は、この宣言をした要素を渡すと、親要素ではなくその要素自身に `data-message` を付けます**（仕様「`data-message` / `data-message-level`」）。`Haori.clearMessages()` にこの要素を渡したときは、親要素の表示を消しません。

### Changed

- 文書: ガイド「サーバーのバリデーションエラーをフィールドに表示する」の「トップレベルが配列の形式は未対応」という古い補足を直しました。配列の形式は以前から振り分けています。

## [0.71.1] - 2026-12-02

**押したときに評価する `data-{event}-clipboard` と、使用する直前に評価する属性（`data-{event}-toast` など）に、描画のときに警告が出ないようにしました。** 開発モードの警告だけの修正で、動きは変わりません。CSP モードと従来の方式の両方で同じです。

### Fixed

- **描画のときにキーがまだ無くても、反映を見送った警告（`Attribute … was not applied`）を出さないようにしました**（仕様「`data-attr-*`」）。
  - 対象は、仕様「バインド後に実行するアクションの評価タイミング」の表の属性（`data-{event}-toast`・`-error-toast`・`-redirect` など）と、`data-{event}-clipboard` です。これらの値は手続きが押した時点や使用する直前に評価し直すため、描画のときにキーが無いのは正常です。
  - これまでは、`data-click-clipboard="{{dialog?.id}}"` を `dialog` がまだ無い画面に置くと、読み込み時に警告が出ていました。
  - 属性はこれまでどおり外します。手続きは宣言した値を評価するため、押したときの動きは変わりません。
- **`data-{event}-clipboard` の描画のときの評価を、未解決参照の診断に記録しないようにしました**（仕様「未解決参照の診断」）。押した時点の評価は、これまでどおり診断します（打ち間違いは押したときに報告します）。

## [0.71.0] - 2026-12-02

**同じ HTML を、静的ファイルサーバ上のデモと本物の API を持つサーバの両方から返せるようにしました。** `data-runtime="demo"` に `data-runtime-demo-hosts` を添えると、開いたページのホストによって `demo` と `embedded` を切り替えます。CSP モードと従来の方式の両方で同じです。

### Added

- **`data-runtime-demo-hosts` を追加しました**（仕様「demo にするホストの指定」）。
  - 値は空白で区切ったホストの一覧です。開いたページの `location.host`（ポート付き）か `location.hostname`（ポート無し）と一致する項目があれば `demo`、無ければ `embedded` になります。
  - ポートを書かない項目はどのポートにも一致します。大文字・小文字は区別しません。
  - 例: `<script src="haori.iife.js" data-runtime="demo" data-runtime-demo-hosts="localhost:3000">` は、`localhost:3000` で開いたときだけ送信をクエリ付き GET へ正規化し、それ以外のホストでは本来のメソッドで送ります。
  - `data-runtime="demo"` が無い場合はこの属性を無視します。この属性を書かなければ、動きはこれまでと同じです。
  - 決まった実行モードは、これまでどおり `Haori.runtime` と `haori:fetchstart` の `runtime` で確かめられます。

## [0.70.1] - 2026-11-16

**開発環境と CI の更新だけで、ライブラリの動作は 0.70.0 と同じです。** 配布するファイルの中身は版数の表記だけが変わります。

### Internal

- CI の Playwright を 1.65.0 に上げ、実行環境を `ubuntu-latest` に戻した。
- GitHub Actions を Node.js 24 で動く版（`actions/checkout`・`actions/setup-node` は v7）へ上げ、CI の Node を 24 に揃えた。
- vitest を 4、`@vitest/coverage-v8` を 4、jsdom を 31 に上げた。
- ベンチマーク（`npm run bench`）が、従来の方式と CSP モードを正しく比べられるようにした。CSP モードの計測がスタックを使い切って失敗し、従来の方式の式も組み立てに失敗していた。

## [0.70.0] - 2026-11-13

**`data-{event}-refetch` が、同じ手続きで走った自動の取得と同じ取得を繰り返さないようにしました。** 条件を変えて「表示」を押すと集計の取得が 2 回続けて走る、という問題を直しました。CSP モードと従来の方式の両方で同じです。

### Changed

- **自動の取得が走った要素は、`data-{event}-refetch` で取り直さなくなりました**（仕様「`data-{event}-refetch`」）。
  - 手続きがバインド（処理順序の 9）へ進んだ後に、対象の要素で、今の実行シグネチャの自動の取得が始まった場合は、取り直しません。手続きのバインドで `data-fetch` の条件を変え、同じ要素を取り直す画面では、これまで同じ条件の取得が 2 回続けて走っていました。
  - 自動の取得が実行中なら、その完了を待ってから判断します。手続きはその間も終わりません。
  - バインドより前に始まった取得は数えません。`data-{event}-fetch` で保存してから一覧を取り直す画面では、これまでどおり取り直します。
  - 自動の取得が走らなかった場合（条件を変えずに押した場合など）と、取得が始まった後に条件が変わった場合は、これまでどおり取り直します。

### Fixed

- **取り直しの結果をバインドした後に、同じ条件の取得がもう 1 回走らないようにしました**（仕様「`data-fetch`」の「未解決参照と再評価」）。取り直した実行シグネチャを、自動の取得の比較にも使います。これまでは、取得に集めるフォームの欄を変えてから取り直すと、同じ条件で 2 回取得していました。

### Docs

- 仕様「バインド後に実行するアクションの評価タイミング」の注意書きを、実装に合わせて直しました。`data-{event}-refetch` の取り直しは完了を待ちます。待たないのは `data-{event}-click`（`data-{event}-click-await` を除く）です。

### Internal

- `tests/click-refetch-managed-fetch.test.ts` と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/click-refetch-managed-fetch.spec.cjs`）を足した。

## [0.69.0] - 2026-11-07

**別々のボタンで、`click` 手続きの実行中のロックを共有できるようにしました。** CSP モードと従来の方式の両方で使えます。あわせて、`data-prefix` の値の規則を決めました（互換性を壊す変更です）。

### Added

- **`data-click-lock="名前"`**（仕様「`data-click-lock`」）。同じ名前を持つ要素で、`click` 手続きの実行中のロックを 1 つ共有します。
  - どれかの手続きが実行中の間は、同じ名前のほかの要素を押しても手続きを実行しません。`data-click-run` が返す Promise を待つ間も含みます。
  - ロックの間は、同じ名前の要素に `disabled` を付けます（`data-click-no-disabled` を付けた要素と、すでに `disabled` の要素には付けません）。終わると、各要素の `data-attr-disabled` の評価結果へ揃えます。
  - 同じものを書き換える別々のボタン（「休憩開始」と「退勤」など）を、遅い応答を待つ間に続けて押しても、両方の手続きが走らなくなります。
  - 名前は文書全体で共有します。値には `{{式}}` を書けます（`data-click-lock="punch-{{id}}"` で行ごとに分けるなど）。名前を付けない要素は、今までどおり要素ごとのロックです。
  - この属性だけを持つ要素は、クリックの起点として数えません（`data-click-passive` と同じです）。

### Changed

- **`data-prefix` の値は、末尾を除いてハイフンを含められなくなりました**（仕様「接頭辞の規則」）。**互換性を壊す変更です。**
  - `hx`・`haori-` は今までどおり使えます。`data-x`・`data-haori` のように途中にハイフンを含む値は使えません。
  - 使えない値を書いた場合は、開発モードに限らず `error` ログを出し、既定の `data-` で動きます。該当するページは、接頭辞と宣言を書き直してください。
  - エンジンが付ける属性（`data-haori-ready`・`data-haori-click-lock` など）と、利用者の宣言が同じ名前になるのを防ぐためです。たとえば `data-prefix="data-haori"` では、`data-click-lock` の宣言がエンジンの実行中の印と同じ名前になり、その要素が一度も動かなくなります。

### Internal

- `tests/click-lock-shared.test.ts` と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/click-lock-shared.spec.cjs`）を足した。`tests/env.test.ts` に接頭辞の規則のテストを足した。

## [0.68.0] - 2026-10-26

**利用者が入力した値が、関係のない取得の応答で既定値へ戻らないようにしました。** 初期化が終わるまでに入力した値も守ります。CSP モードと従来の方式の両方で同じです。

### Changed

- **取得の応答の反映が、ユーザー編集の印を外す範囲を絞りました**（仕様「ユーザー編集と宣言バインドの権威」の「取得の応答で値が決まる欄」）。
  - 外すのは、宣言バインドがその応答のキーを参照する欄だけです。対象の宣言は `value` / `checked` の式と `data-attr-*` です。`option` の `selected` の式は、所属する `<select>` の印を外します。
  - 応答と関係のない宣言の欄（定数の既定値や、別のデータを参照する式）に入力した値は、既定値へ戻りません。これまでは、反映先の配下にあるすべての欄の印を外していました。そのため、`data-attr-value="{{ '2026-10-06' }}"` の欄に入力した後で別の一覧を取り直すと、入力した値が既定値へ戻っていました。
  - 一覧を取り直したときの行の欄は、これまでどおり取り直した値になります。`data-each` の式が応答を参照していれば、行の変数を参照する宣言も応答を参照するものとみなします。
  - 取得のやり直しで既定値へ戻すことを期待していた構成では、戻らなくなります。戻すには `data-{event}-reset` を使ってください。

### Fixed

- **初期化が終わるまで（`data-haori-ready` の付与前）に入力した値が、初回の取得の応答の反映で既定値へ戻っていた不具合を直しました**（仕様「初期スキャン中に発火したイベントの扱い」）。
  - 初期化中は、`input` / `change` を受けても、編集の印まで初期化の完了まで保留していました。今は受けた時点で印を付けます。手続きの実行と内部値の同期は、これまでどおり初期化の完了後に行います。
  - 入れ子の `data-fetch` では取得が順に行われるため、症状の出るあいだが取得の回数ぶん長くなっていました。
- **初期化中に選んだラジオボタンが、宣言バインドの初回の評価で外れていた不具合を直しました**（仕様「ユーザー編集と宣言バインドの権威」）。操作で外れた欄へ `checked` 属性を書いても、群の選択を書く前の状態へ戻します。

### Internal

- `tests/init-input-protection.test.ts`・`tests/fetch-response-edit-scope.test.ts` と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/init-input-protection.spec.cjs`）を足した。

## [0.67.0] - 2026-10-24

**クリップボードへ書けなかったことを、トーストで知らせる宣言を足しました。** CSP モードと従来の方式の両方で使えます。

### Added

- **`data-{event}-clipboard-error-toast` / `data-{event}-clipboard-error-toast-level`**（仕様「`data-{event}-clipboard`」の「書けなかったことを知らせる」）。`data-{event}-clipboard` が書けずに止まったときに、その文言のトーストを表示します。
  - 表示するのは、値が空の場合、未解決参照を含む場合、`navigator.clipboard` が無い場合、書き込みが拒まれた場合です。
  - レベルの省略時は `info` です。文言とレベルには式を書けます。どちらも表示直前に評価します。評価結果の扱いは `data-{event}-toast` と同じです。
  - トーストを表示しても、手続きは失敗のまま終えます。後続のアクションは実行しません。
  - 取得の失敗時のアクション（`data-{event}-error-toast` など）とは別です。どちらも、相手の失敗では動きません。
  - 例: `data-click-clipboard="{{userId}}" data-click-toast="コピーしました" data-click-clipboard-error-toast="コピーできませんでした" data-click-clipboard-error-toast-level="error"`。書けたかどうかを知らせるためのインラインの `<script>` が不要になります。

### Internal

- `tests/clipboard.test.ts` と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/clipboard-payload-transform.spec.cjs`）にテストを足した。

## [0.66.0] - 2026-10-24

**値をクリップボードへ書く宣言と、送信データを式で変換する宣言を足しました。** どちらも CSP モードと従来の方式の両方で使えます。

### Added

- **`data-{event}-clipboard`**（仕様「`data-{event}-clipboard`」）。値（`{{式}}` を書けます）を押した時点で評価し、クリップボードへ書きます。書き終わってから後続のアクションへ進むため、`data-click-toast="コピーしました"` は書けたときだけ出ます。
  - 書き込みは `data-{event}-run` の直後、`await` を挟まずに始めます（ブラウザは利用者の操作の直後でないと書き込みを拒むことがあるため）。確認ダイアログはその後です。
  - 値が空（`null` / `undefined` / `false` / `NaN` / 空文字）の場合、未解決参照を含む場合、`navigator.clipboard` が無い場合、書き込みが拒まれた場合は、手続きを止めます（後者 2 つは開発モードで `warn` ログ）。`0` は `"0"` を書きます。
  - 0.65.0 から CSP モードの `*-run` の本文にはグローバル（`navigator`）と `{{...}}` を書けないため、`data-click-run="navigator.clipboard.writeText('{{id}}')"` の移す先になります。
- **`data-{event}-payload-transform`**（非イベント: `data-fetch-payload-transform`。仕様「`data-{event}-payload-transform`（非イベント: `data-fetch-payload-transform`）」）。送信データを `payload` として式で変換してから送ります。応答を変換する `data-{event}-bind-transform` と対になります。
  - 例: `data-click-payload-transform="({...payload, items: payload.items.filter(r => r.qty != null)})"` で、値が空の行を送らない。
  - 本文（JSON・urlencoded・multipart）や GET のクエリへ直す前、`data-{event}-before-run` より前に適用します。`haori:fetchstart` の `payload` も変換した後の値です。
  - 入力欄の値をフォームへ写す処理には適用しません。変換で行を除いても、画面の行と入力した値は残ります。
  - 式が評価できない場合、未解決参照を含む場合、戻り値が配列ではないオブジェクトにならない場合は送らず、手続きを止めます。

### Internal

- 単体テスト（`tests/clipboard.test.ts`・`tests/payload-transform.test.ts`）と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/clipboard-payload-transform.spec.cjs`）を足した。

## [0.65.1] - 2026-10-24

**開発モードの未解決参照の診断が、正常な構成に出していた誤った警告を直した版です。表示・送信値・本番の動作は変わりません。**

### Fixed

- **まだ描かれていない入れ子の `data-each` の行テンプレートで、行スコープの名前が「一度も供給されなかった」と警告されていた**（仕様「未解決参照の診断」、`src/form.ts`）。`data-each` ＋ `data-form-list` の行の中で、`data-if` が偽の中にある入れ子の `data-each` の入力欄が `data-attr-value="{{o.id}}"` を宣言していると、画面を開いただけで `o` が報告されていた。行への値の反映が、宣言が解決しているかを確かめる評価を外側の行のスコープで行い、診断に記録していたため。この確認の評価を記録しないようにした。描かれた行の中の打ち間違いは従来どおり報告する。
- **使用する直前に評価し直す属性が、描画のときと手続きの開始時の評価で警告されていた**（仕様「未解決参照の診断」、仕様「バインド後に実行するアクションの評価タイミング」、`src/fragment.ts`・`src/procedure.ts`）。
  - 自要素の `data-click-fetch-state` の `_fetch.responseMessage` を `data-click-error-toast` に使うボタンが 2 つ以上あると、片方を押した後に描き直されたもう片方が「別のスコープでは供給されている」と警告されていた。
  - 仕様の例の `data-click-redirect="{{nextAction === 'pay' ? redirectUrl : '/complete.html'}}"` が、押す前に「一度も供給されなかった」と警告されていた。
  - 対象は `-dialog` / `-toast` / `-toast-level` / `-error-toast` / `-error-toast-level`（ステータスごとの組を含む）/ `-history` / `-scroll` / `-redirect` / `-redirect-replace` / `-redirect-return-param`。使用する直前の評価は従来どおり診断するため、`fetch-state` の注入先を兄弟要素にした取り違えは、失敗の後の評価で報告する。
- 上の 2 つの評価では、`data-strict-bind` の `error` も出さないようにした。

### Internal

- 診断に記録せずに評価する `Expression.withoutDiagnosis()` を足し、型の食い違う厳密比較の診断もこれを使うようにした。
- 単体テスト（`tests/row-template-diagnosis.test.ts`・`tests/late-attribute-diagnosis.test.ts`）と、従来の方式・CSP モードの両方で確かめる E2E（`playwright/diagnosis-false-positive.spec.cjs`）を足した。

## [0.65.0] - 2026-10-24

**CSP モードを既定にした版です。`data-csp` を書かなくても、式を `new Function` を使わずに評価し、CSP に `'unsafe-eval'` を書かないページでもそのまま動きます。`*-run` 系の本文を JavaScript として実行する従来の方式は、`<script>` に `data-csp="false"` を書いて選びます。**

### Breaking Changes

- **既定の方式を、従来の方式（`new Function`）から CSP モードへ変えた**（仕様「CSP モード」、`src/env.ts`）。`data-csp` を書いていないページも CSP モードで動く。
  - **動かなくなる書き方**: `data-{event}-run` / `-before-run` / `-after-run` / `data-each-rendered-run` の本文に、グローバルの関数（`window.foo()`・`Plans.save()`・`console.log()` など）・`this`・文（`return false`・`;` で区切った複数の文・`if` 文）・`{{...}}`・`arguments` を書いたもの。これらは実行せず、`warn` ログを出す（仕様「CSP モードでの `*-run`」）。
  - **すぐに前と同じに動かすには**: 読み込む `<script>` に `data-csp="false"` を書く（ESM では、最初の式の評価より前に `Haori.setCsp(false)` を呼ぶ）。従来の方式は CSP に `'unsafe-eval'` が要る。
  - **CSP モードへ移すには**: 関数を `Haori.handlers.register()` で登録し、`data-click-run-handler="名前"` と `data-click-run-args="[式]"` で呼ぶ。本文が 1 つの式なら、登録した関数をそのまま呼べる（`data-click-run="save(row)"`）。手順は仕様「従来の方式からの移行」を参照。
  - `{{式}}` と `data-*` の式（`data-if`・`data-each`・`data-attr-*` など）は、どちらの方式でも同じ結果になる（仕様「CSP モードの式評価」）。
  - 0.63.0・0.64.0 で書いた `data-csp` は、そのままで CSP モード。

### Changed

- CSP モードで評価しなかった `*-run` の `warn` に、`-handler` への移行と並べて、従来の方式（`data-csp="false"`）を案内するようにした（`src/run_attribute.ts`）。
- 従来の方式で `new Function` が CSP に拒否されたときの `error` の案内を、`data-csp="false"` を外す形にした（`src/expression.ts`）。

### Docs

- 仕様の「CSP モード」「Content Security Policy (CSP)」「従来の方式からの移行」を、CSP モードが既定の形に改めた。`*-run` 系の各節に、既定（CSP モード）の書き方と、本文の例が従来の方式の書き方であることを書いた。
- ガイドの `*-run` 系の例を、登録した関数（`-handler` / `-args`）で書き直した。
- README に、既定が CSP モードであることと、従来の方式の選び方を書いた。

### Internal

- 単体テストの設定を入れ替えた。`npm test` は CSP モード（本体からの `Function` / `eval` を拒否）で、新しく足した `npm run test:legacy` は従来の方式で全単体テストを流す。CI も両方を流す。`npm run test:csp` は無くした。
- デモの `data-click-run` / `data-click-before-run` / `data-click-after-run` を、登録した関数で書き直した。
- 実ブラウザの E2E は、`'unsafe-eval'` の無い CSP を付けたページを既定（`data-csp` を書かない）で、従来の方式のページを `data-csp="false"` で読み込むようにした。
- ミューテーションテストで落ちなかった CSP モードの評価器の書き換え 9 件に対応し、100% に戻した。5 件はテストを足して確かめた（`CR` の改行・記号の直後の正規表現・`1 constructor 2`・`f(1 2)`・`await`）。1 件は使われない判定を削った。3 件は結果を変えない書き換えのため、理由を書いて対象から外した。
- E2E の配信の直下に空の `favicon.ico` を置いた。ブラウザが自動で取りに行くファビコンの 404 が、コンソールの `error` を数えるテストへ入るのを防ぐ。

## [0.64.0] - 2026-10-23

**認証ガードの 401 / 403 の遷移を、取得ごとに切り替えられるようにした版です。画面を開いた時点の確認の取得だけを遷移させ、開いた後の操作の失敗は画面内に出す、という使い分けを宣言で書けます。あわせて、`data-fetch` が通信の例外で終わると、その要素の子孫が構築されないまま残る不具合を直しました。**

### Added

- **取得ごとの認証ガードの切り替え**（仕様「取得ごとの切り替え」）。取得の要素に `data-fetch-forbidden-redirect` / `data-{event}-forbidden-redirect` / `data-import-forbidden-redirect`（401 は `-unauthorized-redirect`）を書くと、その取得の応答では `<body>`／`<html>` の宣言ではなく取得の要素の宣言に従う（`src/auth_guard.ts`）。
  - URL を書けば、`<body>` に宣言が無くてもその URL へ遷移する。空を書けば遷移せず、失敗時のアクションと応答本文の表示へ進む。宣言の無い取得は従来どおり `<body>`／`<html>` の宣言に従う。
  - 値の `{{...}}` は取得の要素のスコープで評価する。戻り先クエリ（`-return-param`）も取得の要素に書く。
  - 取得の無い要素に書いたイベントの宣言（`data-click-forbidden-redirect` など）は、開発モードで `warn` を出す。

### Fixed

- **`data-fetch` が通信の例外（ネットワーク断・接続の拒否など）で終わると、その要素の子孫の式が評価されないまま残るのを直した**（`src/core.ts`）。`<body>` に置いた場合は、初期化で「Failed to build body fragment」が出ていた。HTTP の失敗と同じく子孫を構築し、失敗は `_fetch` と失敗時のアクションで伝える。値の変化による取り直しが通信の例外で終わった場合も、ほかの要素の再評価が止まらない。

### Docs

- 仕様の「`data-fetch`」に「取得の失敗と子孫の構築」を、「認証ガード」に「取得ごとの切り替え」を足した。

### Internal

- `tests/data-fetch-network-failure.test.ts`（5 件）と `tests/auth-redirect-per-fetch.test.ts`（13 件）を足した。回帰と付けたテストは、いずれも修正前の本体で落ちる。
- 実ブラウザの E2E（`playwright/fetch-network-failure.spec.cjs`・`playwright/auth-per-fetch.spec.cjs`）を足した。どちらも従来の方式と CSP モード（`'unsafe-eval'` の無い CSP）の両方で確かめる。
- CI で、CSP モードでも全単体テストを流すようにした（`npm run test:csp`）。

## [0.63.0] - 2026-10-23

**CSP（Content Security Policy）に `'unsafe-eval'` を書かなくても動かせる CSP モードを足した版です。読み込む `<script>` に `data-csp` を書くと、式を `new Function` を使わずに評価します。`data-click-run` などの `*-run` 系からは、登録した関数を `-handler` と `-args` で呼べるようになりました。既定は従来の方式のままで、既存のページの動きは変わりません。**

### Added

- **CSP モード**（仕様「CSP モード」「CSP モードの式評価」）。式を自前の構文解析と評価器で評価し、`new Function` を使わない（`src/expression_parser.ts`・`src/expression_interpreter.ts`）。評価の結果・危険な値の検査・未解決参照・ログと診断は従来の方式と同じ。
  - 有効にするには、読み込む `<script>` に `data-csp` を書く（`false` / `off` / `0` は無効）。ESM では最初の式の評価より前に `Haori.setCsp(true)` を呼ぶ。`Haori.csp` で今のモードを読める。
  - 書ける構文は従来の方式と同じ。文を本体にする関数（`x => { … }` と、オブジェクトのメソッド・getter・setter）だけは書けない。
  - 従来の方式のまま `'unsafe-eval'` の無いページで動かすと、`data-csp` を案内する `error` を 1 回だけ出す。これまでは式ごとの「コンパイル失敗」しか出ず、原因が分からなかった。
- **登録した関数（`Haori.handlers`）**（仕様「登録した関数（`Haori.handlers`）」）。`Haori.handlers.register(名前, 関数)` で登録し（ESM では `import {handlers} from 'haori'`）、`*-run` 系の宣言から名前で呼ぶ。両方の方式で使える。
  - `data-{event}-run-handler` / `-before-run-handler` / `-after-run-handler` / `data-each-rendered-run-handler`（`data-intersect-*`・`data-on-*` も同じ）。
  - `this` は宣言を書いた要素。引数は従来の本文の引数（`event` / `fetchUrl`, `fetchOptions` / `response`）の後ろに、`-args` の式（`data-click-run-args="[ruleI, '#form']"`）の値を並べる。値をコードへ埋め込まないため、`{{...}}` を本文へ結合する書き方の XSS の心配が無い。
- **CSP モードでの `*-run`**（仕様「CSP モードでの `*-run`」）。本文が 1 つの式なら haori の式として評価する（`data-click-run="save(row)"`）。式から参照できるのは、従来の本文の引数・要素のスコープ・登録した関数。式として読めない本文（`return false` や複数の文）と `{{...}}` を含む本文は評価せず、`-handler` への移行を `warn` で案内する。

### Performance

- 300 行の一覧（`npm run bench:browser`、ヘッドレスの Chrome、7 回の中央値）で、2 つの方式の差は 0〜10% ほど。

  | 方式 | スコープ | 開く | 状態を 1 つ変える | 行を 1 件足す |
  | ---- | -------- | ---- | ----------------- | ------------- |
  | 従来の方式 | 狭い | 298 ms | 105 ms | 109 ms |
  | CSP モード | 狭い | 313 ms | 106 ms | 115 ms |
  | 従来の方式 | 広い（キー +40） | 329 ms | 121 ms | 155 ms |
  | CSP モード | 広い（キー +40） | 360 ms | 133 ms | 159 ms |

- 評価器を同梱するため、`haori.iife.js` は約 245 KB から約 271 KB になった（gzip で約 75 KB）。

### Docs

- 仕様の「Content Security Policy (CSP)」を書き直した。方式ごとに要るもの、推奨する CSP（パスで絞った CDN と SRI、`connect-src`、`object-src 'none'`、`base-uri 'none'`、style 属性の注意）、従来の方式からの移行の手順、CSP モードで守れないもの。WebAssembly への移行を検討中という一文は削った。
- README とガイドに CSP モードの短い節を足した。
- ガイドの「グローバル関数を使った値の整形」が、`window` の関数を式から呼べると書いていたのを直した（呼べない。仕様「バインドに無い識別子の扱い」）。関数を `Haori.Core.setBindingData()` でバインドデータへ入れる例に改めた。

### Internal

- 禁止識別子などの名前の一覧を `src/expression_rules.ts` の 1 か所にまとめ、2 つの方式で共有するようにした。
- `npm run test:csp` で、全単体テストを CSP モードで流す（`Function` と `eval` を拒否した状態）。`*-run` 系の本文を JavaScript で書いたテストと、2 つの方式を比べるテストは既定の設定で流す。
- 評価器のテスト（パーサーと評価器の網羅、従来の方式との一致を 1480 件の式と乱数で組み立てた式で比べるもの、遮断のすり抜けの試み）を足し、`npm run test:mutation`（Stryker）でミューテーションテストを行うようにした（100%）。
- 実ブラウザで `'unsafe-eval'` の無い CSP を付けたページの E2E（`playwright/csp-mode.spec.cjs`）を足した。`playwright/data-attr-demo.spec.cjs` は、ファビコンの 404 を数えないようにした。

## [0.62.3] - 2026-10-23

**描画と式の評価を速くした版です。300 行の一覧（Chrome）で、開くのが約 670 ms から約 240 ms、状態を 1 つ変えるのが 197 ms から約 85 ms、行を 1 件足すのが 197 ms から約 110 ms になります。描画の処理は次のフレームを待たずに始まり、背面のタブでも進みます。あわせて、引数を丸括弧で囲んだ async のアロー関数と、`public` のような名前のキーがあるスコープの式が評価できなかった不具合を直しました。**

### Changed

- **描画のキューを、次のフレームを待たずに次のタスクで処理するようにした**（`src/queue.ts`）。1 回の更新の中でもキューは何度も空になってから再開するため、再開のたびに次のフレーム（`requestAnimationFrame`）を待つと、その待ち時間が積み重なっていた。
  - 次のタスクへの受け渡しには `MessageChannel` を使う（無い環境では `setTimeout(0)`）。8ms ごとに区切って入力の処理と描画に譲る点は変わらない。
  - 背面のタブでも処理が進む。これまでは背面のタブでは次のフレームが来ないため、表示に戻るまで描画が止まっていた。
- **呼び出しもスプレッドも無い式では、評価のたびに `Object.prototype` と `Function.prototype` を書き換えないようにした**（`src/expression.ts`）。この遮断が守るのは、標準組み込みのメソッドなど式の外のコードが `constructor` などを読む経路で、呼び出しもスプレッドも無い式（`r.id`・`r.stock > 0` など）では結果が変わらない。
  - そうした式の評価中に、バインド値のゲッターなど式の外のコードが `constructor` を読んだ場合は、本来の値が返る。
- **評価関数の引数と Proxy のラップを、式が参照する名前に限った**（`src/expression.ts`）。スコープの全キーを渡していたため、スコープのキーが多い画面ほど遅くなっていた（キーを 40 個足したスコープで、状態の変更が 329 ms から約 95 ms）。
- 危険なパターンの検査など、式の文字列だけで決まる判定を式ごとに控えるようにした（`src/expression.ts`）。

### Fixed

- **引数を丸括弧で囲んだ async のアロー関数（`async (x) => x`）が評価できなかったのを直した**（`src/expression.ts`）。暗黙のオプショナルチェーンへ変換するときに `async (` を呼び出しとみなし、`async?.(` に書き換えて構文エラーになっていた。`async(2)` のように `async` という名前の関数を呼ぶ式は、従来どおり暗黙のオプショナルチェーンになる。
- **スコープに `public` のような strict モードだけの予約語のキーがあると、そのスコープの式がすべて評価できなかったのを直した**（`src/expression.ts`）。開発モードでは、このキーも式から参照できないキーとして警告する。

### Docs

- 仕様の「評価メカニズム」「バインドキーと識別子（`name` の命名）」「暗黙のオプショナルチェーン」「7. Queue (queue.ts)」「1 回あたりの処理時間の制限」に追記した。ガイドと README の、属性の反映が「1 フレーム」遅れるという書き方を、キューで非同期に反映されるという書き方に改めた。

### Internal

- `tests/expression-referenced-scope.test.ts`（9 件）、`tests/queue-next-task.test.ts`（4 件）、`tests/expression-async-arrow-params.test.ts`（5 件）を追加し、`tests/binding-key-identifier.test.ts` に 2 件を足した。回帰と付けたテストは、いずれも修正前の本体で落ちる。
- `tests/click-lock-fetch.test.ts` の 2 件は、反映の途中を観測するためにキューを止める形にした。`playwright/demo-display.spec.cjs` は、ブラウザが自動で取りに行くファビコンの 404 を数えないようにした。

## [0.62.2] - 2026-10-22

**式の遮断をすり抜ける書き方を 2 つ塞いだ版です。`{{Math++}}` のような式がページ全体の標準組み込みを書き換えなくなり、配列などで書いた計算プロパティ名（`""[["constructor"]]`）も遮断します。**

### Security

- **式の中で標準組み込みへ増減演算子を書いても、ページの値を書き換えないようにした**（`src/expression.ts`）。標準組み込み（`Math`・`JSON`・`parseInt` など）はグローバルへ解決していたため、`{{Math++}}` がページ全体の `Math` を `NaN` に書き換えていた。
  - 式が参照する標準組み込みを評価関数の中で `const` として宣言する。書き換える式は `TypeError` になり、結果は `null`（`error` ログを出力する）。
  - バインドのキーに同じ名前がある場合は従来どおり、その評価の中だけで値を書き換える。
- **計算プロパティ名を、プロパティのキーへ変換してから検査するようにした**（`src/expression.ts`）。名前が文字列のときだけ検査していたため、`""[["constructor"]]` のように配列などで書いた名前が検査をすり抜け、`String` などのコンストラクタへ届いていた。
  - 変換は 1 回だけ行う（`toString()` の呼ばれる回数は変わらない）。シンボルのキーは従来どおり。

### Docs

- 仕様「バインドに無い識別子の扱い」に「標準組み込みは書き換えられません」を、仕様「評価メカニズム」の 7 に文字列以外で書いた名前も遮断することを書き足した。

## [0.62.1] - 2026-10-21

**編集できる明細行（`data-each` ＋ `data-form-list`）の途中の行で行を足すと、足した行の `data-form-object` 配下に、直下の行の選択が残っていた不具合を直した版です。**

### Fixed

- **行単位の値反映で、要素データに無い `data-form-object` / `data-form-list` の配下の入力欄を空にするようにした**（`src/form.ts`）。`data-each-key` の無い行は位置で DOM を使い回すため、途中の行の `data-{event}-row-add` で足した行（要素データは `{}`）に、直下の行の select の選択が残り、送信値にも同じ値が入っていた。
  - 行の削除・並べ替えや、応答による行の置換で、キーの無い要素データ（`null` などオブジェクト・配列でない値を含む）を受け取った行も同じ。
  - 宣言バインドで値が決まる入力欄は従来どおり空にしない。フォーム全体への逆方向同期では、従来どおり無いキーの値を保つ。

### Docs

- 仕様「`data-each` で生成された行への値反映」に、行の中の `data-form-object` / `data-form-list` の配下も「要素データに無いキーの入力欄は空になります」の対象であることを書き足した。

## [0.62.0] - 2026-10-21

**値がコードになる経路を 3 つ塞いだ版です。遷移先の `javascript:` で遷移しなくなり、URL 属性の `javascript:` が属性ごと外れ、イベントハンドラ属性（`on*`）の `{{ }}` を評価しなくなります。`on*` 属性に `{{ }}` を書いていた画面は、`data-{event}-run` などへ書き換えてください。**

### Security

- **`data-{event}-redirect` / `data-{event}-redirect-replace` と認証ガード（`data-unauthorized-redirect` / `data-forbidden-redirect`）で、遷移先のスキームを検査するようにした**（`src/procedure.ts`・`src/auth_guard.ts`・`src/url.ts`）。応答や URL パラメータの値が `javascript:...` だと、遷移の代わりにそのページの権限でコードが動いていた。
  - `http:`・`https:`・現在ページと同じスキームのときだけ遷移する。相対 URL と外部の `https:` の URL へは従来どおり遷移する。
  - それ以外（`javascript:`・`data:`・`vbscript:`・`blob:`・`mailto:` など）と、解析できない URL では `Log.error` で報告して遷移しない。
- **URL 属性の `{{ }}` を評価した結果が `javascript:` / `vbscript:` なら、属性を外すようにした**（`src/fragment.ts`）。対象は `href`・`src`・`action`・`formaction`・`xlink:href`・`poster`・`data`・`cite`・`background` で、`data-attr-*` で書いた場合も含む。
  - 先頭の空白・制御文字と途中のタブ・改行を除き、大文字と小文字を区別せずに判定する。
  - 式を含まない宣言（`href="javascript:void(0)"`）と、`data:` / `blob:` には触らない。

### Changed

- **イベントハンドラ属性（`on` で始まる属性と `data-attr-on*`）の `{{ }}` を評価しないようにした**（`src/fragment.ts`）。中身は JavaScript なので、値を差し込むと値がそのままコードになっていた。
  - `data-bind` と同じく、書いたとおりの文字のまま扱う。`data-attr-onclick="..."` は書いた文字をそのまま `onclick` へ写す。
  - 開発モードでは、`{{` を書いた宣言を属性と値の組ごとに一度だけ警告する。

### Added

- **開発モードで、`data-fetch`・`data-{event}-fetch`・`data-import` の URL のパスに埋め込んだ値が送り先を変える場合に警告するようにした**（`src/fragment.ts`）。値は URL エンコードしないため、`../admin` のような値で同じオリジンの別のパスへ送られる。
  - 書いた文字の後ろで、`?`・`#` より前に埋め込んだ値が対象。`/`・`\`・`?`・`#` を含むか、値そのものが `.`・`..`（`%2e` を含む）のときに警告する。

### Docs

- 仕様の「XSS対策」に「7. 遷移先のスキーム」「8. 属性へ書いた値」「9. URL に埋め込む値」を足した。`srcdoc` と `style` は塞がないため、信頼できる値だけを入れるよう明記した。
- 仕様の「プレースホルダ解決規則」に URL 属性と「評価しない属性」を、`data-{event}-redirect`・認証ガード・`data-fetch`・`data-import` に注記を足した。

## [0.61.1] - 2026-10-21

**開発モードの誤った警告を 3 つ直し、`data-{event}-if` で止めたことのログを情報に下げた版です。本番での振る舞いは変わりません。**

### Changed

- **`data-{event}-if` が偽で手続きを止めたことのログを、警告から情報（`console.log`）に下げた**（`src/procedure.ts`）。宣言どおりの停止のため。参照が解決できずに実行しない場合は、従来どおり警告する。

### Fixed

- **予約キー（`_fetch` / `_poll` など）を判定する式に、「別のスコープでは供給されている」警告が出ていたのを直した**（`src/expression.ts`）。別の要素に `_fetch` が注入されていると、まだ注入されていない要素の `{{!!_fetch.error}}` に警告が出ていた。
  - 結果が真偽値になった評価に限り、予約キーを報告しない。値を求める式（`{{_fetch.responseMessage ?? '…'}}`）と、予約キーではないキーは、従来どおり報告する。
- **宣言の無い入力欄を変えるたびに、`data-validity` の「検証は行われません」警告が出ていたのを直した**（`src/procedure.ts`）。値をバインドへ反映するだけの暗黙の手続きを、検証を書き忘れた手続きと区別していなかった。`data-change-fetch` などを宣言した入力欄では、従来どおり警告する。
- **demo ランタイムで、POST と `multipart/form-data` を宣言した File の送信に警告が出ていたのを直した**（`src/procedure.ts`）。正規化で置き換えた後の GET で判定していた。宣言した方法と `Content-Type` で判定する。

### Docs

- 仕様の「未解決参照の診断」「`input[type=file]` の値収集」「`data-{event}-if`」「`data-validity` / `data-validity-message`」に追記した。

## [0.61.0] - 2026-10-20

**行の多い `data-each` の描画を速くした版です。300 行の一覧で、開くのが約 7 分の 1、状態 1 つの変更が約 10 分の 1、行を 1 件足すのが約 40 分の 1 になります。危険な値の検査が式の参照する名前の値に限られる点と、`haori:rowadd` の発火の時点が、振る舞いとして変わります。**

### Changed

- **危険な値の検査を、式が参照する名前の値に限った**（`src/expression.ts`）。これまでは式を評価するたびにスコープ全体を調べていたため、行のスコープへ継承された一覧の全体を行の式の数だけ調べ直し、時間が行数の 2 乗で増えていた。
  - 式は参照しない名前の値へ届かないので、式へ渡る危険な値はこれまでどおりすべて止まる。参照しない名前の値に危険な値があっても、その式の評価は拒否しなくなった。
  - `haori.data` を参照する式は、これまでどおりスコープ全体を調べる。
- **ストレージを値の同一性ではなく種類（`instanceof Storage`）で判定するようにした**（`src/expression.ts`）。検査のために `localStorage` / `sessionStorage` を読まない。この読み出しが式の評価の時間の 1 割を超えていた。
- **行の外を参照するテンプレートでも、行スコープの名前だけを参照する部分は評価し直さないようにした**（`src/core.ts`）。要素データが同値の行では、行スコープの名前だけを参照する要素とテキストの評価を省く。
  - 名前を差し替え得る `data-*`（`data-bind`・`data-derive`・`data-each`・手続きなど）を持つ要素の配下と、表示へ切り替わった `data-if` の配下は省かない。
- **差分更新で、そのまま使う既存の行の再評価を 1 行ずつ待たずに行うようにした**（`src/core.ts`）。行ごとに描画のフレームを待っていたため、300 行の一覧へ 1 件足すだけで約 10 秒かかっていた。
  - 行の追加と移動は従来どおり 1 行ずつ行う。`haori:eachupdate` は全行の描画の後に発火する。
  - 新しい行の `haori:rowadd` は、その行の描画の後に発火するが、ほかの既存の行の再評価が終わるのは待たない。
- 配列の経路と `data-each-key` の宣言の照合を、1 回の更新の中で経路の形ごとに 1 度だけ行うようにした（`src/core.ts`）。行ごとの入れ子の配列で照合し直していたため、状態の変更の時間が行数の 2 乗で増えていた。
- 許可構文の検証の結果を、式ごとに控えるようにした（`src/expression.ts`）。

### Fixed

- **循環参照のある値で、危険な値を見逃すことがあったのを直した**（`src/expression.ts`）。A→B→A の循環で A だけが危険な値を持つとき、B を「危険な値なし」と控えていたため、同じ microtask の中で B を起点に調べると見逃していた。打ち切った部分の「危険な値なし」は控えない。
- **ストレージを参照しただけで例外になる環境で、先に取り出されたストレージを持ち込めていたのを直した**（`src/expression.ts`）。読めないストレージを照合の対象から外していたため。

### Docs

- 仕様の「評価メカニズム」「data-each の差分更新アルゴリズム」「`Core.setBindingData(element, data, options?)`」「`haori:eachupdate`」「`haori:rowadd`」に追記した。

### Internal

- `tests/forbidden-binding-values.test.ts`（12 件）、`tests/each-row-local-fragments.test.ts`（6 件）、`tests/each-key-arg-lookup.test.ts`（1 件）、`tests/expression-syntax-cache.test.ts`（2 件）、`tests/each-reused-rows-parallel.test.ts`（2 件）を追加した。回帰と付けたテストは、いずれも修正前の本体で落ちる。

## [0.60.0] - 2026-10-17

**改行区切りの値を配列で送る `data-value-type="lines"` と、成功の応答で前回の失敗の表示を消す `data-{event}-clear-messages` を足した版です。ラジオボタンへのエラーが同じ文で重なる不具合と、`data-{event}-scroll-error` が表示を差し替えたライブラリの枠へスクロールしない不具合も直しました。**

### Added

- **`data-value-type="lines"`**（`src/fragment.ts`、`src/form.ts`）。`<textarea>` の値を改行で分け、各行の前後の空白を除き、空の行を捨てた配列で収集する。GET のクエリでは同じ名前のキーの繰り返し（空の配列ではキーを送らない）、JSON の本文では配列になる。1 欄に書いた複数の値を、配列を受ける API へ送れる。
  - バインドの配列は改行でつないで欄に書く。欄の内容が同じ配列を表している場合は書き換えないため、利用者が書いた空の行や空白は残る。
  - `<textarea>` 以外へ宣言した場合は無視し、開発モードで警告する。
- **`data-{event}-clear-messages`**（`src/procedure.ts`）。取得が成功したときに、前回の失敗の表示を消す。範囲は失敗の表示と同じ（フォーム、無ければ対象要素、それも無ければ `document.body`）で、入力欄の値とバインドデータには触れない。検索の条件を残したまま、前回の失敗の文言だけを消せる。
  - 消すのはバインドの前。`data-{event}-fetch-download` では保存に成功した後。
  - 宣言しない手続きは、今までどおり成功の応答では消さない。

### Fixed

- **同じ名前のラジオボタンへのサーバのエラーが、ラジオの数だけ同じ文で表示されていたのを直した**（`src/form.ts`）。キーに一致したラジオのそれぞれへメッセージを渡していたため、haori-bootstrap ではグループの 1 つの枠に同じ文が重なり、haori 単体ではラジオごとの親要素に同じ文が付いていた。
  - ラジオは最初の 1 つにだけ渡す。haori 単体では最初のラジオの親要素に 1 回だけ付く。チェックボックスと、ほかの入力欄への振り分けは変わらない。
- **`data-{event}-scroll-error` が、ボタンの直後に置かれたエラーの枠へスクロールしなかったのを直した**（`src/procedure.ts`）。スクロール先を表示先の要素自身・親要素・子孫からしか探していなかったため、ボタンなど中へ表示を入れられない要素の直後に枠を置く表示の実装（haori-bootstrap）では見つからなかった。直後の兄弟も探す。
  - haori-bootstrap と併用する場合は、エラーの枠と赤枠の入力欄に `data-message-level="error"` を付ける版（0.5.64 以降）が必要。

### Docs

- 仕様の「エラーハンドリング」「`data-value-type`」に追記し、「`data-{event}-clear-messages`」を足した。ガイドと README（英日）にも追記した。

### Internal

- 失敗の表示先を解決する処理を `Procedure.resolveMessageScope()` へ切り出した。
- `tests/value-type-lines.test.ts`（10 件）、`tests/clear-messages-on-success.test.ts`（3 件）、`tests/radio-message-once.test.ts`（5 件）、`tests/scroll-error-adjacent.test.ts`（2 件）を追加した。回帰と付けたテストは、いずれも修正前の本体で落ちる。

## [0.59.5] - 2026-10-15

**外部のスクリプトが DOM に追加した要素を、監視の取り込みで外して付け直していたのを直した版です。`Haori.toast()` と `data-{event}-toast` のトーストが表示されるようになります。**

### Fixed

- **外部のスクリプトが DOM に追加した要素を、監視の取り込みのたびに DOM から外して同じ位置へ付け直していたのを直した**（`src/core.ts`、`src/fragment.ts`）。要素を DOM から外すと、追加の直後に開いた popover は閉じ、`showModal()` で開いた `<dialog>` はモーダルでなくなり、フォーカスは外れていた。
  - `Haori.toast()`、`data-{event}-toast`、`data-{event}-error-toast` のトーストも、開いた直後に閉じて表示されていなかった。取り込みで付け直す処理は最初の版からあり、0.56.0 でも同じく起きることを確かめた。
  - 取り込みでは内部の木へつなぐだけにし、DOM は動かさない。走査は今までどおり行う。

### Docs

- 仕様の「監視対象」に追記した。

### Internal

- `ElementFragment.insertBefore()` から、木へつなぐ処理を `linkChild()` へ切り出し、DOM を動かさない `attachObserved()` を足した。
- `tests/observed-add-keeps-dom.test.ts`（4 件）と `playwright/observed-add-keeps-state.spec.cjs`（実ブラウザ 5 件）を追加した。回帰と付けたテストは、いずれも修正前の本体で落ちる。

## [0.59.4] - 2026-10-08

**入力欄の手続きが止まったときの値のコミット、`{{{ }}}` の追従、`data-bind` の値の中の `{{ }}`、要素を動かしたときの宣言の扱いを直した版です。`data-bind` の修正はセキュリティにかかわります。**

### Security

- **`data-bind` の値に含まれる `{{ }}` を式として評価しないようにした**（`src/fragment.ts`）。`data-bind` 属性への書き出しと走査が、通常の属性と同じく値をテンプレートとして評価していたため、利用者の入力や API の応答に含まれる `{{ }}` が式として実行されていた（危険な式は遮断の仕組みで止まっていたが、仕様の脅威モデルはこれを防御の境界にしていない）。内部の値は文字のままでも属性だけが評価済みになり、要素を DOM の中で移すと評価済みの属性から作り直されて値が書き換わっていた。
  - `data-bind` 属性は値を文字のまま扱い、常に内部の値と一致する。ほかの属性の `{{ }}` は今までどおり評価する。

### Fixed

- **入力欄に置いた `data-{event}-if` が偽のとき、入力した値がフォームのバインドデータへ入らなかったのを直した**（`src/procedure.ts`）。`data-{event}-confirm` のキャンセルと `data-{event}-validate` の失敗で止まった場合も同じだった。画面には選んだ値が出ているのに、バインドデータと、それを読む `{{ }}` や `data-if` が古いまま残っていた。
  - 止めるのは手続きのアクション（`-run` / `-click` など）だけで、入力欄の値のコミットは行う。条件は今までどおりコミットの前に入力した値で評価する。
  - `-fetch` を伴わずに `-bind` だけを置いた入力欄（値をバインド先へ写す構成）は、止まった場合はどこへも写さない。
- **`data-change-fetch` / `data-input-fetch` を置いた入力欄で、入力した値がフォームのバインドデータへ入らなかったのを直した**（`src/procedure.ts`）。取得の直前にフォームへ写す。応答のバインド先（既定は自要素、`-bind` があればその先）は変わらない。ボタンの `data-click-form` と `data-click-fetch` は今までどおりフォームへ写さない。
- **`{{{ }}}` が、初期表示で偽の `data-if` の配下や読み込みの後に差し込んだ要素の中で、表示した後の更新に追従しなかったのを直した**（`src/fragment.ts`）。監視が動いている間に初めて描画すると、`innerHTML` の書き換えを監視が取り込み、式を持つテキストの断片が木から外れていた。書き換えの間だけ、外すノードと挿入したノードを監視の除外に登録する。挿入した HTML の中は走査しない。
- **`{{{ }}}` の評価結果が `undefined`・`false`・未解決参照のとき、その文字列を挿入していたのを直した**（`src/fragment.ts`）。`{{ }}` と同じく空にする。
- **走査した要素を外部のスクリプトが DOM の中で移したり、外して後で戻したりすると、宣言が失われていたのを直した**（`src/core.ts`、`src/fragment.ts`）。取り外しを観測した時点で内部の木を捨て、描画済みの DOM から作り直していたため、`{{ }}` は描いた結果のまま更新に追従せず、`data-each` は行が増えていた。`data-external` と同じく内部の木を保って付け直す。外部ライブラリ連携は今までどおり `destroy` の後に `init` が呼ばれる。

### Docs

- 仕様の「双方向バインディングの自動更新」「`data-{event}-validate`」「`data-{event}-if`」「`data-{event}-confirm`」「`{{{ expression }}}`」「`data-bind`」「監視対象」に追記した。ガイドと README（英日）の `data-{event}-if` の説明にも追記した。

### Internal

- 双方向コミットを `Procedure.commitFormValues()` へ切り出した。
- `tests/event-gate-two-way-commit.test.ts`（15 件）、`tests/raw-expression-rerender.test.ts`（11 件）、`tests/data-bind-literal-braces.test.ts`（7 件）、`tests/observed-move-preserve.test.ts`（5 件）を追加した。回帰と付けたテストは、いずれも修正前の本体で落ちる。

## [0.59.3] - 2026-10-07

**画面を開いた直後などに入力すると、宣言バインドの書き込みで入力した値が既定値へ戻っていたのを直した版です。**

### Fixed

- **宣言バインド（`value="{{式}}"` / `data-attr-value` / `data-attr-checked` / `data-attr-selected` など）の評価結果を、書き込みを待つ間に確定した入力の上へ書き込まないようにした**（`src/fragment.ts`）。上書きしてよいかを評価の時点でだけ判定し、書き込みは描画キューで後から行っていたため、その間に確定した入力が評価結果へ戻っていた。`data-attr-value="{{ haori.today(-1) }}"` のような既定値を入れた欄で、画面を開いた直後に入力すると起きていた。送信値も戻った値になっていた。
  - 評価した時点の編集の通し番号を控え、書き込む時点で比べる。`setValue` の経路と同じ判定。
  - 値を供給した直後（供給による書き込みを待つ間）に確定した入力も残る。供給より前に確定した入力は、今までどおり供給した値で上書きする。
  - `readonly` の欄は今までどおり保護の対象外。
- **編集済み（または操作中）の `<select>` で、選択肢の `selected` 属性を書き換えると選択が戻っていたのを直した**（`src/fragment.ts`）。利用者が選んでいない `option` へ `selected` 属性を付け外しすると、ブラウザがその `option` を選び直すため。書き込みを待つ間に限らず、評価の時点で編集済みの場合にも起きていた。属性は書き、`<select>` の選択を書く前の状態へ戻す。

### Docs

- 仕様「ユーザー編集と宣言バインドの権威」に `option` の `selected` 属性の扱いを、「反映待ちの間に起きた変化」に宣言バインドの書き込みの扱いを足した。

### Internal

- `tests/attr-value-pending-write-user-edit.test.ts` を追加した（7 件）。うち 5 件は修正前の本体で落ちる。

## [0.59.2] - 2026-10-06

**差分更新で新しく作った行の中にある `data-each` の、固定要素とコンテナ直下のテキストが式のまま表示されていたのを直した版です。**

### Fixed

- **差分更新で新しく作った行の中の `data-each` コンテナで、`data-each-before` / `data-each-after` の固定要素とコンテナ直下のテキストノードを描くようにした**（`src/core.ts`）。新しい行の初期化は `data-each` を持つ要素で子へ降りないため、これらが行のテンプレートを複製したときの式（`{{row.label}}` など）のまま残っていた。行そのものがコンテナの入れ子の繰り返し（表の行の見出しを `data-each-before` で出す形など）で起きていた。
  - 行には今までどおり降りず、固定要素は通常の初期化に通し、コンテナ直下のテキストノードは評価する。固定要素に書いた `data-if` なども初期化される。
  - 行そのものがコンテナの場合に限らず、行の中のどこにあるコンテナでも、3 段以上の入れ子でも同じ。
  - 初期表示（走査）と、入れ子でない繰り返しの動きは変わらない。

### Internal

- `tests/each-nested-fresh-row-fixed.test.ts` を追加した（8 件）。うち 6 件は修正前の本体で落ちる。
- E2E（`playwright.config.mjs`）が失敗したときだけ、trace とスクリーンショットを `test-results/` に残すようにした。まれにしか落ちないテストの原因を追うため。

## [0.59.1] - 2026-10-06

**祖先へ別のキーだけを反映する取り直しの通信中に入力すると、通信より前の未保存の入力が消えていたのを直した版です。**

### Fixed

- **祖先へのフェッチの応答の反映で、応答が `data-form-arg` のキーを含まないのに、通信中の編集をそのキーへ重ねていたのを直した**（`src/procedure.ts`）。編集フォームのレコードを祖先が持ち、その祖先へ `-bind-merge`（または別のキーへ `-bind-arg`）で一覧などを取り直す構成で起きていた。重ねるとキーの値が変わってフォームへの流し込みが起き、通信より前に確定した未保存の入力（フォームのコピーにだけある値）が、祖先の値で入れ直されていた。
  - 応答がキーを含むかは、既存データへ混ぜる前の応答（`-bind-transform`・`-bind-params` を適用した後。`-bind-arg` では指定したキーだけ）で判定する。これまでは混ぜた後のデータで判定していたため、既存の値を応答の値と取り違えていた。
  - 応答がキーを含む場合（`-bind-arg="detail"` で詳細を取り直すなど）とポーリングの扱いは変わらない。

### Docs

- 仕様書の「祖先が所有するレコードの反映（`data-form-arg`）」に、祖先へのフェッチの応答の反映では、応答がそのキーを含むときだけ通信中の編集を重ねることを書いた。

### Internal

- `tests/form-arg-ancestor-response-keys.test.ts` を追加した（6 件）。うち 4 件は修正前の本体で落ちる。

## [0.59.0] - 2026-10-06

**ダウンロードの保存の失敗にも、表示を止める宣言と失敗時のアクションが効くようにした版です。** `data-{event}-fetch-download` に `-error-no-message` や `-error-toast` などを宣言している画面では、保存の失敗の扱いが変わります。何も宣言していない画面の動きは変わりません。

### Changed

- **`data-{event}-fetch-download` の保存の失敗を、失敗時のアクションではステータスの無い失敗として扱うようにした**（`src/procedure.ts`）。受信中に接続が切れたなどで保存に失敗すると、これまでは `-error-no-message` を宣言しても `ファイルを保存できませんでした` を必ず表示し、`-error-toast` なども実行しなかった。HTTP の失敗をトーストへ回した画面でも、保存の失敗だけが画面のエラー枠に出ていた。
  - `-error-no-message` を宣言すると表示しない。前回の表示は消す。
  - `-error-click` / `-error-close` / `-error-toast` を実行する。
  - 通信の例外と同じく、`-error-status` を宣言した場合は表示を止めず、アクションも実行しない。ステータスごとの組（`-error-{ステータス}-*`）は使わない。
  - `-error-bind` は、本文を読めないため使わず、表示する。
  - `haori:fetcherror` は今までどおり発火しない。成功したときの後続のアクションも、今までどおり実行しない。

### Docs

- 仕様書に、保存の失敗で `_fetch.message` に `ファイルを保存できませんでした` が入ることを明記した（`_fetch.responseMessage` は `null`）。保存の失敗だけを書き分けるときに使える。
- 利用ガイドの `data-click-fetch-download` に、HTTP の失敗と保存の失敗をトーストへ回す例を足した。

### Internal

- `tests/fetch-download-error-actions.test.ts` を追加した（9 件）。`tests/fetch-download.test.ts` の仕様の引用を、今の文言に合わせた。

## [0.58.0] - 2026-10-05

**要望 5 件（BM・BN・BO・BP・BW）に対応した版です。** `data-{event}-click` に複数の対象をカンマで区切って書いた場合の、**押す順序が変わります**。下の「Changed」を確認してください。

### Added

- **非イベントの `data-fetch` と `data-poll-*` でも、応答本文の自動表示を止められるようにした**（要望 BM、`src/procedure.ts`）。`data-fetch-error-no-message` / `data-poll-error-no-message` と、その `-error-status`、ステータスごとの `-error-{ステータス}-no-message` を読む。画面を開いたときの取得の失敗を `_fetch` で画面が出し分ける構成で、自動表示が重ならない。`data-{event}-refetch` で再実行した取得も、再実行される要素の宣言に従う。クリック・閉じる・トーストの `-error-*` は、今までどおり読まない。
- **失敗した応答の本文をバインドする `data-{event}-error-bind` を足した**（要望 BN、`src/procedure.ts`）。本文は `data-{event}-bind` と同じ規則でバインドし、自動表示はしない。手続きは失敗のままで、`_fetch` への `error` の注入・`haori:fetcherror`・失敗時のアクションは従来どおり。ステータスごとの組の `-error-{ステータス}-bind` も使える。
- **`data-on` に、発火元で絞り込む `data-on-target` を足した**（要望 BW、`src/event_dispatcher.ts`）。指定した要素（とその子孫）から発火したイベントでだけ手続きを実行する。Bootstrap の `hidden.bs.modal` で、特定のモーダルが閉じたときだけ状態を戻せる。

### Fixed

- **URL に式を含む `data-fetch` ＋ `data-fetch-form` が、初回の取得でフォームの初期値の反映を待たないことがあったのを直した**（要望 BO、`src/core.ts`）。初期化では `<head>` と `<body>` の走査が並行して走る。待ち合わせの相手を 1 つの変数で持っていたため、先に終わった `<head>` の走査が `<body>` の待ち合わせを消していた。式を含む取得は起動が 1 フレーム遅れるため、`<body>` の後続の要素が多く走査が長いページでは、`data-attr-value` の初期値が入る前の空の条件で 1 回目を送っていた。走っているすべての走査の反映を待つようにした。
- **haori 単体で、フォームの外の要素への失敗の表示が、次の取得で消えなかったのを直した**（`src/haori.ts`）。`Haori.addMessage()` はフォーム以外の要素を渡すと親要素へ表示を付けるが、`Haori.clearMessages()` は渡した要素とその子孫だけを消していた。一覧の行のボタンや `data-fetch` の状態ホストで、`-error-no-message` で表示を止めた失敗や、ほかの文言の失敗の後も、前回の表示が残っていた。`Haori.clearMessages()` は、`Haori.addMessage()` が付ける位置（フォーム以外を渡した場合は親要素）の表示も消すようにした。haori-bootstrap は表示を要素の中に入れるため、影響を受けない。

### Changed

- **`data-{event}-click` と `-error-click` の複数の対象を、カンマ区切りの各セレクタを書いた順に押すようにした**（要望 BP、`src/procedure.ts`、`src/selector.ts`）。仕様書は「宣言した順」と定めていたが、実装は文書順に押していた。1 つのセレクタに一致した複数の要素は、その中で文書順。`data-click-click="#b, #a"` のように、書いた順と文書の順が違う宣言では押す順序が変わる。ほかのセレクタを取る属性（`-refetch`・`-close` など）は文書順のまま。

### Internal

- テストを 5 ファイル追加した（`tests/click-target-order.test.ts`・`tests/fetch-error-no-message-non-event.test.ts`・`tests/fetch-error-bind.test.ts`・`tests/custom-event-target.test.ts`・`tests/clear-messages-recipient.test.ts`）。修正前にそれぞれ 8 件・7 件・5 件・3 件・3 件が落ちる。要望 BO の回帰テスト（`tests/fetch-form-initial-values-concurrent-scan.test.ts` と、実ブラウザの `playwright/fetch-form-placeholder-initial-values.spec.cjs`）も、修正前に落ちることを確かめた。足した行は 1 つずつ外し、落ちるテストがあることを確かめた。
- 「非イベントの `data-fetch` と `data-poll-*` では `-error-no-message` を読まない」ことを確かめていた 2 件を、仕様の変更に合わせて削り、新しいファイルへ移した。

## [0.57.1] - 2026-10-05

**開発モードの診断の不具合を直し、注入前の `_fetch` を参照する書き方を文書にした版です。** 利用者が見る画面の動きは変わりません。

### Fixed

- **`{{_fetch.loading === true}}` のような判定する式が、開発モードで未解決参照として警告されていたのを直した**（`src/expression.ts`）。仕様「未解決参照の診断」は、判定する式として結論が出た場合は報告しないと定めている。`!!_fetch.loading` では出ないのに、`=== true` では出ていた。
  - 原因は、型の食い違う厳密比較の診断。評価結果が偽の `===` について両辺を評価し直し、その評価（`_fetch.loading`）が未解決参照・別スコープの診断に記録されていた。厳格バインドモード（`data-strict-bind`）ではエラーになり、別スコープで供給されたキーでは宣言に無い式を名指しする警告が増えていた。
  - 診断のための評価は記録しないようにした。型の食い違いの診断そのものは今までどおり出る。

### Changed

- **注入前の `_fetch` を参照する書き方を文書にした**（仕様「`data-fetch-state` / `data-{event}-fetch-state`」、利用ガイド）。クリックで取得する構成では、取得の前に描画が落ち着くため、開発モードで警告が出る。`data-if="_fetch.loading"` には未解決参照の警告、属性に書いた `{{_fetch.loading}}` には反映を見送った警告も出る（属性では `?.` を付けても出る）。`{{!!_fetch.loading}}` と `!!` で真偽へ揃えると判定する式になり、どちらも出ない。
- 仕様「判定する式と値を求める式」の表に `{{_fetch.loading}}` と `{{!!_fetch.loading}}` の行を足した。
- 仕様「プレースホルダ解決規則」に、文字列属性は `true` を `"true"`、`0` を `"0"` として書き込むことと、未解決参照で属性を削除した宣言を開発モードで警告するのはすべての通常属性であることを明記した（これまで `data-attr-*` の節にだけ書いていた）。

### Internal

- **回帰テスト 5 件を追加した**（`tests/strict-comparison-diagnosis-side-effects.test.ts`）。修正前に 4 件が落ちる。残りの 1 件は、型の食い違いを今までどおり報告することを守る対照。足した行は 1 つずつ外し（4 か所）、落ちるテストがあることを確かめた。
- 文書に書いた `_fetch` の挙動を守るテスト 10 件を追加した（`tests/fetch-state-boolean-normalization.test.ts` ほか 2 ファイル）。未解決参照の集約警告はファイル内で状態を共有するため、「警告されない」と「警告される」の確認を別のファイルに分けた。
- `_poll` は、ポーリングの登録時に初期化の直後に注入されるため、`data-poll-state` を参照する宣言は開発モードでも警告されないことを確かめた（文書の変更なし）。

## [0.57.0] - 2026-10-02

**取得の失敗時のアクションを、失敗のステータスごとに書き分けられるようにした版です。** 「取り直しが 404 なら閉じて検索し直す。それ以外は閉じずにサーバのメッセージを出す」を、中継の隠しボタンなしで 1 つのボタンに書けます。トーストのレベルにも式が使えます。利用側からの機能要望です。

### Added

- **ステータスごとの組（`data-{event}-error-{ステータス}-*`）を追加した**（`src/procedure.ts`）。`-click` / `-click-await` / `-close` / `-toast` / `-toast-level` / `-no-message` の 6 つを、`data-click-error-404-close` のようにステータスを付けて書く。これまで失敗時のアクションは手続きごとに 1 組で、ステータスで動きを変えるには中継ボタンと `data-click-if` が要った。
  - 失敗したステータスの組があれば、その組の属性だけを使う。ステータスの付かない属性で補うことはしない。
  - `-error-status` は組の無い失敗にだけ効く。組を宣言したステータスでは、列挙していなくても組を実行する。
  - 通信の例外はステータスが無いため、ステータスの付かない属性を使う。
  - 組を宣言しない手続きの挙動は変わらない。`data-poll-*` と、非イベントの `data-fetch` では読まない。

### Changed

- **`data-{event}-toast-level` と `data-{event}-error-toast-level` に式を書けるようにした**（`src/procedure.ts`）。メッセージと同じく表示の直前に評価するため、`{{_fetch.statusCode === 409 ? 'warning' : 'error'}}` のように応答でレベルを変えられる。評価結果が `info` / `warning` / `error` / `success` のどれでもなければ `info`。生値だけを書いた宣言の結果は変わらない。
- 仕様の「失敗時のアクション」・`data-{event}-toast`・評価タイミングの節に記載し、利用ガイドに「失敗のステータスで動きを書き分ける」の例を足した。

### Fixed

- 仕様書の `data-{event}-toast` の節で、「`\n` 表記」の `\n` が実際の改行になって表示が崩れていたのを直した。

### Internal

- **単体テスト 23 件を追加した**（`tests/fetch-error-status-groups.test.ts`）。追加前に 9 件が落ちる。残りは、組の無いステータス・通信の例外・ポーリング・非イベントの取得で今までどおり動くことと、組として扱わない属性名を守る対照。
- 足した行は 1 つずつ外して（19 か所）、落ちるテストがあることを確かめた。セレクタ属性の対象の解決を 1 つの関数にまとめ、ステータスの付かない組とステータスごとの組を同じ形で扱うようにした。

## [0.56.0] - 2026-10-02

**取得が失敗したときに、応答本文のメッセージをトーストなどで使えるようにした版です。** 一覧の行のボタンの操作が 409 で失敗したとき、サーバが本文で返す理由を利用者へ伝えられます。利用側からの機能要望です。

### Added

- **`_fetch.responseMessage` を追加した**（`src/procedure.ts`）。HTTP エラー応答の本文から、自動表示（エラーハンドリング）と同じ規則で文言を取り出し、表示する順に改行で連結して入れる。これまでトーストの式から読めたのは `_fetch.message`（`statusText`、例 `"Conflict"`）だけで、本文を参照する手段が無かった。
  - JSON の `message`・`messages`・`errors`・トップレベルの配列・`key: 値` の各形式に対応し、フィールドへ振り分ける文言も含む。JSON 以外は前後の空白を除いた本文。
  - 本文が空・JSON から文言を取り出せない・解析できない・読めない場合は `null`（自動表示は今までどおり `${status} ${statusText}` を出す）。`??` で代わりの文言を書ける。
  - 読み込み中・成功・通信の例外・ダウンロードの保存の失敗では `null`。
  - `_fetch.message` の意味は変えていない。
- **`data-{event}-error-no-message` を追加した**（`src/procedure.ts`）。失敗時のアクションを実行する失敗に限り、応答本文の自動表示を止める。フォームの外にある行のボタンでは本文がボタンの中に表示され、ボタンが横に伸びていた。
  - `-error-status` を宣言した場合は、列挙したステータスでだけ止め、想定外の失敗は今までどおり表示する。
  - 前回の失敗の表示は今までどおり消す。宣言しない手続きの挙動は変わらない。
  - `data-poll-*` と、非イベントの `data-fetch` では読まない。
- 仕様の `_fetch` の表・「失敗時のアクション」・エラーハンドリングの節に記載し、利用ガイドに「一覧の行の操作が失敗した理由をトーストで伝える」の例を足した。

### Internal

- **単体テスト 19 件を追加した**（`tests/fetch-response-message.test.ts`）。追加前に 15 件が落ちる。残りは、宣言しない手続き・ポーリング・非イベントの取得で今までどおり表示することと、前回の表示を消すことを守る対照。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。応答本文の解析と表示を 1 か所にまとめ、`-error-status` の判定を失敗時のアクションと表示の停止とで共通にした。

## [0.55.0] - 2026-10-01

**取得が失敗したときにだけ行うアクションを宣言できるようにした版です。** 操作の結果として取得先が無くなる画面で、「取り直しが 404 なら、ダイアログを閉じ、一覧を検索し直し、トーストで知らせる」を JavaScript なしで書けます。利用側からの機能要望です。

### Added

- **失敗時のアクション（`data-{event}-error-click` / `-error-click-await` / `-error-close` / `-error-toast` / `-error-toast-level` / `-error-status`）を追加した**（`src/procedure.ts`）。取得が失敗したら、`haori:fetcherror` の発火・応答本文の表示・`_fetch` への `error` の注入に続けて、クリック → ダイアログを閉じる → トーストの順に実行する。これまでは `data-{event}-click-await` で「失敗したら止める」は宣言できたが、「失敗したらこれをする」は宣言できず、利用者が古い内容のダイアログに取り残されていた。
  - 実行しても手続きは失敗のまま終わる。処理順 8 以降（バインドなど）へは進まず、`data-{event}-click-await` で待っている呼び出し元も後続を止める。
  - `-error-status`（例: `404&410`）を省略すると、2xx 以外の応答と通信の例外のすべてで実行する。宣言すると列挙したステータスだけで実行し、通信の例外は対象外になる。認証ガードで遷移する 401 / 403 では実行しない。
  - `-error-close` の値を省略すると、最も近い祖先の `<dialog>` を閉じる。`-error-click` の値は必須（自要素を押すと失敗した取得を繰り返すため）。`-error-click-await` の規則は `data-{event}-click-await` と同じ。
  - `-error-toast` は表示直前に評価するため、`_fetch.statusCode` を文言に使える。
  - `data-poll-*`（失敗のたびに繰り返されるため）と、非イベントの `data-fetch` では読まない。
- 仕様「処理順序」に失敗時の流れを、仕様「失敗時のアクション」を新設し、利用ガイドに「取り直しが失敗したらダイアログを閉じる」の例を足した。

### Internal

- **単体テスト 22 件を追加した**（`tests/fetch-error-actions.test.ts`）。追加前に、実行する側の 13 件が落ちる。残りは、成功時・対象外のステータス・認証ガードの遷移・確認のキャンセル・ポーリングと非イベントの取得で実行しないことを守る対照。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。`data-{event}-click` のクリックの直列実行と完了待ちを共通の関数にし、`-error-click` でも使う（既存の `data-{event}-click-await` のテストはそのまま通る）。

## [0.54.1] - 2026-10-01

**バインド更新に伴う `data-fetch` / `data-import` の再評価の範囲を直した版です。** 祖先の取得の応答で、まだ走査していない子孫の取得が空の条件で 1 回余分に走る問題と、`data-if` の非表示分岐の配下の取得が走る問題です。利用側からの不具合報告で判明しました。あわせて、`data-if` 属性の書き換えで表示へ戻した `data-each` が行を描き直さない問題も直しました。**非表示分岐の配下の取得が、表示へ戻るまで走らなくなる**ため、下の「Changed」を確認してください。

### Fixed

- **祖先の `data-fetch` の応答で、子孫の `data-url-param` や `data-bind` が反映される前の空の条件のまま、子孫の取得が 1 回余分に走る問題を修正した**（`src/core.ts`、`src/fragment.ts`）。祖先の応答は子孫を走査する前に届くが、再評価がまだ走査していない子孫まで降りていた。`data-import` も同じだった。再評価の対象を走査（初期化）を済ませた要素だけにした。自分の取得や取り込みの応答を待っている要素は走査を済ませた要素として扱うため、待つあいだに祖先の値が変われば、変わった条件で取り直す。
- **`data-if` の非表示分岐の配下で、取得と取り込みが走る問題を修正した**（`src/core.ts`）。仕様では非表示のあいだ配下を再評価しないが、取得と取り込みの再評価だけは配下へ降りていた。初期から非表示の分岐でも、祖先の応答を受けて走っていた。再評価は非表示分岐の配下へ降りないようにし、表示へ戻った時点で再評価する。`data-if` を宣言した要素自身の取得は、仕様どおり非表示のあいだも再評価する。
- **`data-if` と `data-each` を同じ要素へ宣言し、`data-if` 属性の書き換えで表示へ戻すと、行が描き直されない問題を修正した**（`src/core.ts`）。バインド更新の経路では `data-if` の評価に行の描画が続くが、属性を書き換える経路では続かなかった。非表示のあいだに変わった配列や値が行へ反映されず、行の中の取得と、コンテナへの外部ライブラリ連携の `init` も行われなかった。

### Changed

- **非表示分岐の配下の `data-fetch` / `data-import` は、表示へ戻るまで走らなくなった。** これまでは祖先の値が変わるたびに非表示のまま取得していた。非表示のあいだに配下の取得の応答を `data-fetch-bind` で分岐の外へ寄せていた構成では、表示へ戻るまで値が届かなくなる。
- 仕様「`data-fetch`」「`data-import`」「`data-url-param`」「data-if の動作」「`data-if` と `data-each` の同一要素への宣言」に再評価の対象と表示へ戻したときの扱いを、「`data-each`」の `data-each-rendered-run` に初回の描画での実行回数を明記した。利用ガイドの条件分岐と URL パラメータの節にも書き足した。

### Internal

- **単体テスト 16 件と E2E 2 件を追加した**（`tests/reactive-fetch-unscanned-and-hidden.test.ts`、`tests/if-each-attribute-show.test.ts`、`playwright/ancestor-fetch-url-param.spec.cjs`、`playwright/if-each-attribute-show.spec.cjs` と再現ページ）。修正前に単体 9 件と E2E 2 件が落ちる。残りは、応答を待つあいだの値の変化、非表示の要素自身の取得、初期表示の描画回数、`data-each` の無い要素などの境界を守る対照。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。差の出なかった判定（非表示のまま `data-if` を書き換えた場合を除く判定）は削った。走査済みの印は、初期化の非同期の段を足さずに付けている（段を足すと `<title>` の補間などが描かれなくなる）。

## [0.54.0] - 2026-09-30

**ダウンロード（`data-{event}-fetch-download`）へ 2 つの機能を足した版です。** 受け取っている間の進み具合を画面から参照できるようにし、応答をメモリへ載せずにファイルへ書き出す宣言を追加しました。どちらも利用側からの機能要望です。

### Added

- **受け取ったバイト数を `_fetch` から参照できるようにした**（`src/procedure.ts`）。`data-{event}-fetch-download` で受け取っている間、受け取った量を `_fetch.receivedBytes` へ、応答全体の量を `_fetch.totalBytes` へ入れる。数百 MB のエクスポートは受け取りに数分かかるため、`loading` だけでは止まっているのか進んでいるのかが利用者に分からなかった。全体の量は応答のヘッダーを受け取った時点で入り、`Content-Length` が無い場合と圧縮された転送では `null` になる（圧縮後のバイト数と展開後のバイト数は突き合わせられないため）。更新は 100 ミリ秒を下限に間引き、受け取りの完了時には必ず最終値が入る。
- **`data-fetch-download-folder` / `data-{event}-fetch-download-folder` を追加した**（`src/procedure.ts`）。宣言すると手続きの始めに保存先のフォルダを利用者へ選ばせ、応答本文をメモリへ載せずに受け取りながらファイルへ書き出す。ファイルではなくフォルダを選ばせるのは、応答の `Content-Disposition` を受け取ってからファイル名を決めるため。ファイル 1 つを選ばせる方式では名前を先に確定させることになり、サーバが決めた名前を使えない。選んだフォルダはページが開いている間だけ覚え、2 回目以降は選択を求めない。同じ名前のファイルがある場合は上書きを確認し、取り消したときは保存せずに手続きを終える。保存に失敗したときは書きかけを捨て、この宣言で新しく作ったファイルだけを取り除く。対応していないブラウザ（Chromium 系以外）や、利用者の操作の直後ではないとして断られた場合は、今までどおりメモリへ載せて保存する。

### Changed

- **応答本文の受け取りを、一括の読み取りから読み進める形へ変えた**（`src/procedure.ts`）。受け取ったチャンクはそのつど `Blob` へ移すため、JavaScript 側が応答の全量を抱えることはない。保存されるファイルの中身も、失敗したときの画面表示も変わらない。

### Internal

- 単体テスト 29 件と E2E 2 件を追加した（`tests/fetch-download-progress.test.ts`、`tests/fetch-download-folder.test.ts`、`playwright/fetch-download-progress.spec.cjs`、`playwright/fetch-download-folder.spec.cjs` と再現ページ）。実ブラウザでは 1 MB の応答が分割して届く経路で、数え上げた合計と、応答の名前で書き出されることを確かめている。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。守るテストを書けなかった 2 件（一定量ごとの畳み込み、受け取り完了時の重複した注入）は実装から外した。

## [0.53.0] - 2026-09-19

**交差監視トリガー（`data-intersect-*`）の 3 件を直した版です。** 抑止の間に来た交差を捨てたまま拾い直さない問題と、再同期のたびに監視を作り直してしまう問題、作り直したときに多重実行の抑止と監視の解除が効かない問題です。利用側からの改修依頼で判明しました。**抑止が解けた時点で手続きが始まるようになる**ため、下の「Changed」を確認してください。

### Fixed

- **前回の手続きが実行中の間に来た交差を捨てたまま、拾い直さない問題を修正した**（`src/intersect.ts`）。`IntersectionObserver` は交差状態が変化したときにしか通知しないため、短い一覧の末尾に置いた番兵のように表示され続ける要素では、一度取りこぼすと二度と発火せず、一覧が空のまま止まっていた。抑止した交差を覚えておき、実行が完了した時点でまだ交差していれば、あらためて手続きを開始するようにした。`data-intersect-disabled` が真の間に来た交差も同じく、偽へ変わった時点で拾い直す。
- **再同期のたびに監視を作り直し、多重実行の抑止も覚えている交差も失われる問題を修正した**（`src/intersect.ts`）。設定が変わっていないかどうかを `IntersectionObserver` から読み戻した値で判定していたが、`rootMargin` は `0px` を `0px 0px 0px 0px` のように正規化して返すため、実ブラウザでは常に食い違っていた。その結果、属性が書き換わるたびに監視を作り直し、作り直した監視が現在の交差状態を通知して、実行中でも手続きが重ねて始まっていた。判定の相手を、監視を作ったときに決めた設定に変えた。
- **設定が変わって監視を作り直したとき、実行中の印が失われて手続きが重なり、`data-intersect-once` が作り直した監視を解除し損ねる問題を修正した**（`src/intersect.ts`）。作り直しでは実行中かどうかを引き継ぎ、手続きの後始末は開始時の登録ではなくその時点の登録に対して行うようにした。

### Changed

- **抑止の間に来た交差は捨てずに覚え、抑止が解けた時点で拾い直すようになった。** 実行中に来た交差はその実行の完了時に、`data-intersect-disabled` が真の間に来た交差は偽へ変わった時点で開始する。拾い直すのは覚えている交差 1 回につき 1 回だけで、抑止が解けた時点で交差していなければ開始しない。`data-intersect-once` で監視を解除した後は拾い直さない。
- 仕様「交差監視トリガー (`data-intersect-*`)」に「抑止の間に来た交差」の節を追加し、`data-intersect-disabled` の項と利用ガイドにも明記した。

### Internal

- **単体テスト 10 件と E2E 2 件を追加した**（`tests/intersect.test.ts`、`playwright/intersect-pending-retry.spec.cjs` と再現ページ）。単体は修正前に 6 件が落ち（新規 5 件と、既存の「設定が変わらない再同期では監視を作り直さない」）、E2E は 2 件とも落ちる。残りは境界（交差していない通知、抑止が続く間、`once` 解除後、取りこぼしの無い完了）を守る対照。
- テストの模擬 `IntersectionObserver` が `rootMargin` を実装と同じく 4 要素へ正規化するようにした。これにより「設定が変わらない再同期では監視を作り直さない」が実ブラウザと同じ条件で検査される。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。

## [0.52.0] - 2026-09-14

**外部ライブラリ連携の初期値にかかわる 1 件を直した版です。** 初期表示で閉じている編集欄やタブ（`data-if` が偽の分岐）の中の要素へ、描画と初期値の反映の前に `data-enhance` の `init` が呼ばれ、Choices.js などが `data-each` の雛形や初期値が入る前の選択を取り込む問題です。0.51.0 の調査で見つかった問題で、利用側からの報告はありません。**`data-if` の分岐の中の要素へ `init`（`data-enhance-new` の `new`）を呼ぶ時点が変わる**ため、下の「Changed」を確認してください。

### Fixed

- **`data-if` の分岐の中の要素へ、描画と初期値の反映の前に `data-enhance` の `init` が呼ばれる問題を修正した**（課題 55、`src/core.ts`、`src/enhance.ts`）。初期表示で偽の分岐の中では、分岐がまだ描画されていない時点で `init` が呼ばれ、表示の後もやり直されなかった。そのため `<option>` を引き取る連携は、`data-each` の雛形（`{{p}}`）や初期値が入る前の選択を取り込み、開いた後も初期値がウィジェットに出なかった。`data-if` と `data-each` を同じ要素に宣言した場合、表示の前にフォームをリセットした場合、`data-each` の行の中、入れ子の `data-if` でも同じだった。初期表示で真の分岐の中でも、分岐の外の祖先のフォームが初期値を与える構成では、`init` が初期値の反映の前に呼ばれていた。分岐が表示へ切り替わり、分岐の中の描画と、揃った選択肢への値の載せ直しが済んでから `init` を呼ぶようにした。

### Changed

- **`data-if` が偽の分岐の中の要素（`data-if` を宣言した要素自身を含む）には、`init` と `data-enhance-new` の `new` を呼ばなくなった**（課題 55）。初期スキャン、後から追加されたノード、`data-each` の新規行、`register()` の遡り、フォームのリセットのどの契機でも同じで、分岐が表示へ切り替わった後に呼ぶ。非表示のあいだに `init` が済んでいることを前提にした画面では、`init` が表示の後に来るようになる。適用済みの要素への `refresh` と、非表示にしても `destroy` を呼ばない扱いは従来どおり。
- 仕様「`data-enhance`」の契機の表と挙動、仕様「`data-enhance-new`」、仕様「data-if の動作」に、非表示の分岐の中の扱いを明記した。利用ガイドの契機の表も改めた。

### Internal

- **単体テスト 13 件と E2E 2 件を追加した**（`tests/enhance-if-branch-init.test.ts`、`playwright/enhance-if-branch-init.spec.cjs` と再現ページ）。うち単体 12 件と E2E 2 件は修正前に落ちる。残り 1 件は対照（非表示にした分岐へ後から足した要素）。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。外しても落ちるテストが無かった分岐 1 つは削った。

## [0.51.0] - 2026-09-14

**URL の検索条件と外部ライブラリ連携の初期値にかかわる 2 件を直した版です。** 同じ名前の URL パラメータが複数あると `data-url-param` が最後の 1 つしか取り込まず複数選択の条件が 1 件に潰れる問題と、`<option>` を引き取る連携（Choices.js など）で `data-each` が描く `<select>` の初期値がウィジェットに出ない問題です。いずれも利用側からの報告に基づきます。**`data-url-param` が取り込む値の型と、`data-each` の描画確定での `init` の扱いが変わる**ため、下の「Changed」を確認してください。

### Fixed

- **同じ名前の URL パラメータが複数あると、`data-url-param` が最後の 1 つしか取り込まない問題を修正した**（課題 53、`src/url.ts`、`src/procedure.ts`）。`?msel=P&msel=Q` を開くと複数選択の `<select>` は `Q` だけになり、送信値も 1 件になっていた。`data-{event}-history-form` は配列を同じ名前の繰り返しで書き、0.49.0 からはその直後に読み直すため、**既定の選択のまま検索するだけで条件が 1 件に潰れ**、その条件で取得し直していた。同じ名前が複数あれば出現順の配列として取り込み、書いた URL を読み直すと同じ配列に戻るようにした。
- **`<option>` を引き取る連携で、`data-each` が描く `<select>` の初期値がウィジェットに出ない問題を修正した**（課題 54、`src/core.ts`、`src/enhance.ts`）。0.50.0 の修正（課題 44）は値が入った時点で `refresh` を呼ぶ形で、`<option>` を引き取らない連携にしか効いていなかった。`init` が描画の確定（フォームの初期値が載る前）に呼ばれていたためで、URL で復元した検索条件が Choices.js などに出なかった。`init` を初期値の反映の後に呼ぶようにした。

### Changed

- **`data-url-param` は、同じ名前が複数あるパラメータを出現順の配列として取り込むようになった**（課題 53）。名前が 1 つだけなら従来どおり文字列。`data-url-arg` で取り込んだ値（`{{params.tag}}` など）も、同じ名前が複数あれば配列になる。単一値の欄（テキスト系の `<input>`、`<textarea>`、単一選択の `<select>`）に同じ名前が複数届いた場合は、最後の値ではなく、カンマで連結した文字列（`"a,b"`）が入る。名前が `__proto__` のパラメータは取り込まない。
- **`data-{event}-history-data` / `data-{event}-history-form` の配列は、ベース URL などにある同じ名前のパラメータを置き換えるようになった**（課題 53）。従来は既存のパラメータの後ろに足していた。空の配列は、同じ名前のパラメータを消す。
- **`data-each` の描画確定では、未適用の要素へ `init` を呼ばなくなった**（課題 54）。`init` は走査や行の追加の最後（初期値の反映の後）に呼ぶ。適用済みの要素への `refresh` は従来どおり。
- 仕様「`data-url-param`」に同じ名前のパラメータが複数ある場合の扱いを、仕様「`data-{event}-history`」の URL 組み立て規則に配列の書き方と置き換えを明記した。仕様「`data-enhance`」からは `data-each` で選択肢を描く `<select>` を例外とする記述を削り、契機の表を改めた。利用ガイドにも反映した。

### Internal

- **単体テスト 14 件と E2E 4 件を追加した**（`tests/url-param-repeated-names.test.ts`、`tests/enhance-late-value-refresh.test.ts`、`playwright/` の再現ページ 2 組）。うち単体 11 件と E2E 3 件は修正前に落ちる。残りは対照（名前が 1 つだけの URL、行の追加での `init`、URL に値が無い場合）と、今回の変更で起こりうるプロトタイプの差し替えの見張り。
- 既存テスト 4 件の期待値を新しい仕様に合わせた。`data-each` の `<select>` で初期値の後に `refresh` が呼ばれることを見ていた 2 件、`init` の時点の初期値を確かめていなかった 1 件、同じ名前の最後の値を期待していた 1 件。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。
- 調査で見つかった修正前からの問題を 1 件起票した。初期表示で `data-if` が偽の分岐の中にある要素に、描画と初期値の反映の前に `init` が呼ばれる問題（課題 55）。

## [0.50.0] - 2026-09-13

**内部の取り込み・取り外しの取りこぼしを 5 件直した版です。** まとめて追加した入力欄が送信から落ちる、`data-external` なしで入力欄を包む連携で値が保存されない、`data-each` で選択肢を描く `<select>` の初期値が外部ウィジェットへ伝わらない、初期表示の取得がフォームの初期値を待たない、取り外しで子の断片が半分残る、の 5 件です。いずれも以前の調査で起票していたものです。**外部ライブラリ連携の再同期の契機が 1 つ増え、初期表示の取得の時点が変わる**ため、その 2 点は下の「Changed」を確認してください。

### Fixed

- **監視の開始後にまとめて追加したノードが、2 つめ以降取り込まれない問題を修正した**（課題 47、`src/core.ts`、`src/fragment.ts`）。`innerHTML` の差し替えや `append(a, b)` のように 1 回の操作で複数のノードを足すと、**2 つめ以降が断片の木へ繋がらず**、画面には出るのにフォーム値の収集から落ちていた（入力値が黙って送信されない）。エンジン自身が出し入れしている最中かどうかを親ごとに見ていたため、同じ記録の 2 つめ以降が巻き添えになっていた。判定をノード単位に改めた。
- **`data-external` を併用せずに入力欄を包む連携で、包まれた入力欄の双方向バインディングと再評価が働かない問題を修正した**（課題 46、`src/fragment.ts`）。生成コンテナの断片が既知の入力欄の断片を取り込む一方、元の親の子の一覧は直していなかったため、入力欄からは祖先のバインドデータが見えなくなっていた（変更しても保存されない、`data-attr-*` が再評価されない）。取り込んだ子が元の親で占めていた位置を、生成コンテナの断片が引き継ぐようにした。仕様どおり `data-external` を併用する構成の扱いは変わらない。
- **`data-each` で選択肢を描く `<select>` の初期値が、外部ライブラリ連携へ伝わらない問題を修正した**（課題 44、`src/enhance.ts`、`src/fragment.ts`）。`init` は描画の確定で呼ばれるため、フォームの初期値の反映が `init` の後になる。`init` の時点の選択を自分の管理へ取り込む連携（`<option>` を移すものなど）では、**後から入った値がウィジェットに出ない**（URL で復元した検索条件が表示されない）。値が入った時点で `refresh` を呼ぶようにした。
- **初期表示の取得が、フォームの初期値の反映を待たない問題を修正した**（課題 52、`src/core.ts`）。`data-url-param` などが運ぶ値は走査の最後に入力欄へ載るため、`data-fetch-form` の取得はその前に走ると**空の条件で 1 回目を送っていた**。再評価が起きない画面では、URL の条件が効かない一覧のまま残る。フォームを収集する取得は、初期値の反映を待ってから走るようにした。
- **フラグメントの取り外しで、子が 1 つおきにしか外れない問題を修正した**（課題 45、`src/fragment.ts`）。子の取り外しが親の子配列を縮めるため、配列をそのままたどると半分が残り、状態を保ったままキャッシュに残っていた。要素を付け直したときにどの子が作り直されるかが、空白のテキストノードの有無で変わっていた。

### Changed

- **外部ライブラリ連携の再同期の契機に「Haori が入力欄へ値を書き、値が実際に変わったとき」を追加した**（課題 44）。対象はその入力欄で、未適用の要素では呼ばない。`refresh` は軽く・何度呼ばれても同じ結果になる実装にしてください（従来からの前提）。
- **初期表示では、`data-fetch-form` を宣言した取得がフォームの初期値の反映を待つようになった**（課題 52）。走査の後に追加した宣言は従来どおり待たない。空の条件で走っていた 1 回目の取得が無くなるため、初期表示の通信が 1 回減る画面がある。
- 仕様「`data-enhance`」の契機の表と、仕様「`data-{event}-form`」に上の 2 点を明記した。利用ガイドの契機の表にも反映した。

### Internal

- **単体テストを 16 件追加した**（課題 47 に 4 件、課題 45 に 2 件、課題 46 に 2 件、課題 44 に 5 件、課題 52 に 3 件）。**うち 11 件は修正前に落ちる**（順に 3・2・2・3・1 件）。残りは対照（宣言の無い場合、1 つずつ追加した場合、`data-fetch-form` を持たない取得など）の見張り。
- 既存テスト 2 件の期待値を実態と仕様に合わせて直した。`<head>` の `<title>` は、これまで課題 47 の不具合で**処理されず**プレースホルダが文字のまま残っていた（修正後は未解決参照として空になる。仕様「バインドに無い識別子の扱い」）。課題 50 の E2E は、課題 52 の修正で空の条件の取得が無くなったため、すべての取得で URL の値が送られることを見る形にした。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。落ちるテストが無かった 1 行（取り込み位置の引き継ぎでの `setMounted()`）は採用していない。待ち直しの再入を防ぐ判定は、jsdom では落ちず実ブラウザの E2E だけが落ちるため、E2E を根拠に残している。

## [0.49.0] - 2026-09-13

**宣言した状態が、エンジンの都合で消えたり届かなかったりする経路を 4 つ直した版です。** 押したボタンだけが `data-attr-disabled` の結果を失う、リセットした欄が空のまま残る、マークアップの `<option selected>` が URL から取り込んだ選択を打ち消す、URL を書き換えても `data-url-param` が古いまま、の 4 件です。いずれも利用側からの報告に基づきます。**マークアップの `selected` / `checked` の扱いと `data-url-param` を読む契機が変わる**ため、その 2 点は下の「Changed」を確認してください。

### Fixed

- **クリック手続きのロック解除が、起点要素の `data-attr-disabled` の評価結果を消す問題を修正した**（課題 48、`src/procedure.ts`）。押下の手続きが自身の非活性条件を真にするボタン（編集欄を開くあいだ非活性にするボタン、端に着いたら非活性になる上下移動ボタンなど）で、**押したボタンだけが活性のまま残り**、その間に押すと手続きがもう一度走っていた。二重実行を防ぐロックが付けた `disabled` を、終了時に宣言を見ずに外していたため。手続きの終了時は、その時点の宣言（`data-attr-disabled` または `disabled="{{式}}"`）の評価結果へ揃えるようにした。宣言を持たない起点要素は従来どおり活性へ戻る。`data-if` の非表示分岐が「利用者が指定した `disabled` は維持する」としているのと同じ扱いになる。
- **リセットした入力欄が、`data-derive` の配下では空のまま残る問題を修正した**（課題 49、`src/core.ts`、`src/form.ts`）。`data-derive` の要素がフォームを包む構成で、`data-{event}-reset` / `data-{event}-reset-before` の後に**値が入れ直されなかった**。`data-derive` は配下へ公開するデータが前回と同じなら配下の再評価を省くが、リセットは DOM を直接空へ揃えるため、その前提が崩れていた。DOM を書き換えた側が省略の記録を破棄するようにした。非表示のうちにリセットしてから同じ値で開き直す構成（`data-if` の内側に `data-derive` がある編集欄）で目立つが、`data-if` が無くても起きる。
- **マークアップの `<option selected>` / `<input checked>` が、供給された値を打ち消す問題を修正した**（課題 50、`src/fragment.ts`）。`data-url-param` などで供給した選択が、走査の途中で**いったんマークアップの既定へ戻される**窓があり、その間に `data-fetch-form` などが収集すると、画面は供給された値なのに**送信内容は既定値**になっていた。検索条件を URL へ載せる画面で、その URL をリロード・共有すると選択肢の条件だけが効かない、という形で現れる。既定（式を含まない宣言）は `<input>` の `value` 属性と同じ扱いにし、DOM プロパティへの同期は式のときだけ行うようにした。

### Changed

- **`data-url-param` を読む契機を「URL が変わったとき」へ広げた**（課題 51、`src/core.ts`、`src/procedure.ts`、`src/event_dispatcher.ts`）。従来は要素を走査したときの 1 回だけで、`data-{event}-history` で URL を書き換えても取り込んだ値は古いままだった。検索条件を URL へ載せる画面で、**画面の検索欄と取り込んだ値が食い違う**（戻る操作でも URL と食い違う）。`pushState()` の直後と、再読み込みを伴わない戻る・進む操作でも読み直すようにした。再評価では読み直さない（`data-url-arg` を省いた宣言は要素のバインドデータを全置換するため）。他のスクリプトが直接 History API を呼んだ場合は検知しない。
- **マークアップに書いた `selected` / `checked` は既定値になった**（課題 50）。供給された値（`data-bind` からの復元、`data-url-param`、フェッチ応答の反映）を打ち消さない。`data-{event}-reset` とネイティブの `form.reset()` の戻り先としては従来どおり使われる。選択・チェックを式で決める場合は `data-attr-selected` / `data-attr-checked`（`selected="{{式}}"` / `checked="{{式}}"`）を使う。`data-attr-selected="selected"` のように式を含まない定数を書いた場合も既定値の扱いになる。
- 仕様「`data-{event}-fetch`」に、クリックのロックが付けた `disabled` を終了時に宣言の評価結果へ揃えることを明記した。仕様「`data-click-no-disabled`」には、本属性を付けた要素では揃え直しを行わないことを書いた。
- 仕様「`data-url-param`」に取り込みの契機の表を足し、仕様「`data-{event}-history`」に `data-url-param` との関係と戻る・進む操作（`popstate`）の扱いを明記した。「値の供給ではないため印を解除しない更新」の説明も実態に合わせた。
- 仕様「初期 `data-bind` からの入力欄復元」と仕様「`data-attr-*`」に、マークアップの既定と供給された値の優先関係、DOM プロパティを同期するのは式を含む宣言のときだけであることを明記した。利用ガイドにも同じ内容を追記した。

### Internal

- **単体テスト 23 件と E2E 11 件を追加した**（`tests/click-lock-attr-disabled.test.ts`、`tests/reset-derive-subtree.test.ts`、`tests/markup-default-vs-supplied-value.test.ts`、`tests/url-param-refresh.test.ts`、`playwright/` の再現ページ 4 組）。うち単体 12 件と E2E 6 件は修正前に落ちる。残りは対照（宣言が偽のとき・供給が無いとき・リセットしないときの挙動）の見張り。
- 足した行は 1 つずつ外して、落ちるテストがあることを確かめた。落ちるテストが無かった 2 つ（ロック解除を呼び出し側で待つ、走査対象から外れた起点要素への再適用を止める防御）は採用していない。
- 報告の見立てと実測が食い違った 2 件を、実測に基づいて起票し直した。課題 50 は「再評価のたびに再適用される」ではなく「初期適用が供給より後」、課題 49 は `data-if` が原因ではなくリセットが原因だった。
- 調査で見つかった修正前からの問題を 1 件起票した。`data-url-param` の取り込みより先に、別の要素の `data-fetch` が走る問題（課題 52）。

## [0.48.1] - 2026-09-11

**`data-external` の配下で外部ライブラリが生成した入力が、フォーム値に収集される問題を直した版です。** Choices.js の絞り込み欄（`search_terms`）のような生成入力が、`Haori.enhancers.register()` を `<body>` 内に置いた場合や、`data-external` の要素を付け直した場合に送信値へ載っていました。同じ規則を破る経路を調べる中で、`destroy` で DOM を戻す連携では `data-external` の要素を移動すると**ウィジェットが消えたままになり、書いた `<select>` も収集から落ちる**問題が見つかり、あわせて直しています。`data-external` と `data-enhance`（`data-enhance-new` を含む）を使っていない画面には影響しません。

### Fixed

- **`data-external` の配下で外部ライブラリが生成した DOM が、Haori の管理に入る問題を修正した**（課題 42、`src/enhance.ts`、`src/fragment.ts`）。仕様は配下の変更を無視すると定めているが、走査の時点に無かった配下の DOM が木へ入る経路が 3 つあった。
  - `register()` を `<body>` 内に置くと、`init` が初期スキャンより前に走り、生成物が書いたマークアップとして走査されていた。`data-each` の行では生成物が雛形に焼き込まれ、複製した行でもう一度 `init` が走っていた。`register()` が遡って適用する先を Haori の適用処理が通った要素に限り、`init` は置き場所によらず走査の後に呼ぶようにした。
  - 初期化の最後に全要素を走査する処理が生成コンテナの断片を作り、その断片が既知の `<select>` の断片を自分の子として奪っていた。同じ `data-external` の内側では、他の親に属する断片を奪わないようにした。
  - `data-external` の要素を外して付け直すと、配下を DOM から組み立て直し、生成物ごと取り込んでいた。外れても配下の断片の木を保つようにした。
- **`destroy` で DOM を戻す連携で `data-external` の要素を移動すると、`init` が呼ばれず、書いた入力も収集から落ちる問題を修正した**（課題 43、`src/observer.ts`）。`data-external` の要素、またはそれを含むフォームを同じタスク内で移動した場合に起きていた。`destroy` が配下で起こした変更の記録は、処理の時点で対象の生成コンテナが切り離されているため配下と判定されず、書いた `<select>` の断片を木から外していた。`data-external` 内の断片に対する、親の食い違う古い取り外しの記録を捨てるようにした。移動では仕様「`data-enhance`」の契機の表どおり `destroy` の後に `init` が呼ばれる。
- **初期スキャン中に連携が `data-external` の外へ生成した宣言が、初期表示で処理されない問題を修正した**（`src/observer.ts`、`src/enhance.ts`、`src/core.ts`）。初期スキャンの途中は DOM を監視していないため、`<head>` 内で登録した連携が `init` で生成した `{{式}}`・`data-*`・`data-each` の行は、後から追加した要素と違って処理されなかった。初期スキャン中の連携の呼び出しが起こした変更を取り込み、その処理を初期化の完了（`data-haori-ready` の付与）より前に終えるようにした。上の修正で `<body>` 内で登録した場合も `init` が走査の後になるため、同じ取り込みで処理される。
  - 既にある要素の取り外しと、既にある要素を生成した要素で包む追加は取り込まない。`data-external` なしで要素を動かす・包むライブラリを使った画面で、初期表示で書いた要素を失ったり `data-form-list` の値を二重に収集したりしないため。包んだ生成要素の中の宣言は、初期表示では処理しない。

### Changed

- 仕様「`data-external`」に、配下で走査の時点に無かった DOM はフォーム値の収集を含め管理に入らないこと、その扱いが `register()` の置き場所や付け直しで変わらないこと、要素ごと移動しても書いた要素は収集されること、走査より前に生成された DOM は書いたマークアップと区別できないこと、ネイティブの submit は配下の名前付きの入力をそのまま送ることを明記した。
- 仕様「`data-enhance`」の登録の記述を「`document.body` 配下を遡って適用」から「保留した要素へ遡って適用」に改め、Haori がまだ走査していない要素には走査の最後に適用することを明記した。`data-each` で選択肢を描画する `<select>` では、フォームの初期値が `init` の後に反映されることがある点も書いた（課題 44）。
- 仕様「`data-enhance`」「`data-enhance-new`」に、連携の呼び出しが `data-external` の外で起こした変更を初期スキャンの途中でも取り込むこと、既にある要素の取り外しと包む追加は取り込まないことを明記した。仕様「`data-enhance`」には、`data-external` の要素ごと移動したときも `destroy` の後に `init` が呼ばれることを書いた。
- 利用ガイドと README に、`data-external` の配下で連携が生成した入力は収集されないこと、連携が `data-external` の外に生成した DOM は初期表示の途中でも取り込まれることを追記した。利用ガイドには、ネイティブの submit で送らせたくない生成入力は `name` を外すことも書いた。

### Internal

- **単体テスト 30 件と E2E 19 件を追加した**（`tests/enhance-register-before-scan.test.ts`、`tests/external-subtree-lifecycle.test.ts`、`playwright/external-subtree.spec.cjs` と再現ページ 4 つ）。うち単体 17 件と E2E 11 件は修正前に落ちる。残りは、修正前から正しく動いていて修正で壊しやすい構成（`destroy` を持たない連携の移動、`data-external` なしで要素を動かす・包む連携など）の見張り。要素を動かす連携と入力欄を包む連携の見張りは、初期スキャン中の取り込みを絞る前の途中の実装で落ちることを確認した。
- 初期表示を jsdom で再現するときの注意を `docs/ja/testing.md` に書いた。`src/observer.ts` は読み込まれた時点で初期化を始めるため、`<body>` を差し替えて初期化し直してもブラウザの初期表示とは別の木になる。モジュールの読み込み直しと `readyState` の切り替えで、ブラウザと同じ順を再現する。
- 設計を `docs/ja/外部管理サブツリーの設計書.md` にまとめた。
- 足した行は 1 つずつ外して落ちるテストがあることを確かめた。落ちるテストが無い「監視の開始後は取り込まない」条件だけは、二重の処理と描画の処理への再入を避けるために残した。
- 調査で見つかった修正前からの問題を 4 件起票した。`data-each` で選択肢を描画する `<select>` の初期値が `init` の後に反映され `refresh` も呼ばれない問題（課題 44）、`ElementFragment.remove()` が子の断片を 1 つおきにしか外さない問題（課題 45）、`data-external` なしで入力欄を包む連携を使うと、包まれた入力欄で双方向バインディングと属性の再評価が働かない問題（課題 46）、監視の開始後に既存の要素へ複数のノードを一度に追加すると 2 つめ以降が取り込まれない問題（課題 47）。

## [0.48.0] - 2026-09-09

**画面個別の JavaScript を書かずに済ませるための宣言を 3 つ足した版です。** 応答をファイルとして保存する `data-{event}-fetch-download`、複数の更新を直列に送って失敗で打ち切る `data-{event}-click-await`、フォームのリセットを契機とする `data-enhance` の再同期です。いずれも利用側から要望として挙がっていたもので、回避策として書かれていた JavaScript を不要にします。

### Added

- **応答をファイルとして保存する `data-fetch-download` / `data-{event}-fetch-download` を追加した**（課題 39、`src/procedure.ts`）。CSV のエクスポートや PDF のダウンロードを宣言だけで書けます。これまではブラウザのダウンロード（`type="submit"` と `formaction`）に委ねるしかなく、その経路は Haori のエラー振り分けを通らないため、**失敗しても画面に何も出ませんでした**。
  - ファイル名は応答の `Content-Disposition`（RFC 5987 の `filename*` を優先）→ 属性値 → URL 末尾の順で決めます。パス区切りと制御文字は取り除きます。
  - 保存するのは 2xx だけで、それ以外は通常のフェッチと同じエラーの振り分け（フィールドエラー・全体エラー）に載ります。送信の組み立て（`data-{event}-form` / `-data`）と状態表示（`data-{event}-fetch-state`）はそのまま使えます。
  - 本文は 1 度しか読めないため、応答はバインドしません（既定 self-bind も補いません）。`data-{event}-fetch` と併せて宣言していない場合は、宣言を無視して記録します。
  - 保存そのものに失敗した場合（本文を読めない・`Blob` の URL を作れない環境）も画面へ失敗として出し、以降のアクションを実行しません。
- **クリックの完了待ち `data-{event}-click-await` を追加した**（課題 40、`src/procedure.ts`、`src/event_dispatcher.ts`）。`data-{event}-click` でクリックした対象の手続きを宣言した順に 1 件ずつ待ち、**いずれかが失敗した時点で後続を止めます**。一覧の並べ替えで「移動元と移動先の 2 件を順に更新し、前段が失敗したら後段を送らない」構成が宣言で書けます。
  - 失敗は HTTP エラー・通信の例外・検証エラー・確認ダイアログのキャンセルです。`data-{event}-if` が偽でスキップされた対象は失敗として扱いません。
  - 止めた場合は呼び出し元の後続アクション（ダイアログ・トースト・リダイレクト）も実行しません。
  - 対象自身が `data-{event}-click-*` を持たず、祖先への委譲で起動する構成でも待ちます。手続きが同期に起動しない対象（`data-click-defer`、クリックが発火しない `disabled` 要素）は待てず、その旨を記録します。
- **`data-enhance` の再同期の契機に、フォームのリセットを追加した**（課題 41、`src/event_dispatcher.ts`、`src/form.ts`）。`data-{event}-reset` とネイティブの `form.reset()` の両方で `refresh` を呼びます。既定の選択状態を保持しない外部ウィジェット（select 拡張など）が、リセット後に候補も選択も失う問題を宣言だけで解消できます。
  - 呼び出しは**値の復元が終わった後**です。`reset` イベントは値が戻る前に発火するため、そのままでは使えません。`data-{event}-reset` は内部でネイティブのリセットも起こしますが、再同期はどちらか一方だけが行います。

### Changed

- 仕様「`data-enhance`」の契機の表にリセットを追加し、呼び出しの時点と重複しないことを明記した。
- 仕様「`data-{event}-click`」の「呼び出し元は子の取得完了を待たない」という記述に、`data-{event}-click-await` を併用する場合の例外を追記した。

### Internal

- **単体テスト 33 件と E2E 5 件を追加した**（`tests/fetch-download.test.ts`、`tests/click-await.test.ts`、`tests/enhance.test.ts`、`playwright/fetch-download.spec.cjs`、`playwright/click-await.spec.cjs`、`playwright/enhance.spec.cjs`）。
- リセットの再同期は、マイクロタスクでは早すぎることを実ブラウザで計測した。ブラウザは `reset` の既定動作（値の復元）をリスナーの後に行い、マイクロタスクはその手前で走る。jsdom は既定動作を同期に走らせるため、この違いは単体テストでは出ない。
- 手続きの結果を成功・失敗・スキップの 3 通りで返す入口（`runWithOutcome()`）を足した。完了待ちが「失敗」と「実行しなかった」を見分けるために必要で、ディスパッチャはこちらを呼ぶ。

## [0.47.6] - 2026-09-03

**未解決だった 3 件を直した版です。** `Content-Type` の既定値が `data-{event}-fetch-headers` の指定を上書きしていた問題、`fetch()` が同期的に例外を投げる実装で取得状態が `loading` のまま固まる問題、非表示のあいだに外部から `style.display` を書き換えると要素が見えてしまう問題を修正しています。`Content-Type` については、報告のあった経路のほかに 2 つの侵入口が見つかったため、あわせて塞ぎました。

### Fixed

- **GET / HEAD / OPTIONS の既定 `Content-Type` が `data-{event}-fetch-headers` の指定を上書きしていた**（課題 34、`src/procedure.ts`）。既定値は宣言を補うものだが、GET 系だけ無条件に後勝ちしていた。メソッドで扱いを分けるのをやめ、`Content-Type` を宣言していないときだけ入れるようにした。同じ規則の侵入口が報告以外に 2 つあり、いずれも塞いだ。
  - `data-{event}-fetch-headers` に `content-type` と綴った指定を既定値が見落とし、`Headers` が結合した `text/plain, application/json` を送っていた。HTTP のヘッダー名は大小を区別しないため（RFC 9110）、綴りを問わず宣言として扱うようにした。
  - 明示した `data-{event}-fetch-content-type` も、綴りの違う指定と共存すると結合され、最優先のはずの明示が効かなかった。`Content-Type` の設定を 1 か所へ寄せ、綴りの違うキーを外してから設定するようにした。
- **`fetch()` が同期的に例外を投げる実装で、`_fetch` が `loading` のまま固まっていた**（課題 35、`src/procedure.ts`）。同期の throw では `.then` / `.catch` の連鎖が組まれないため、`_fetch` の error 注入と `data-fetch-error` の発火が丸ごと飛び、注入先は「まだ何も起きていない」状態のまま残っていた。同期例外をリジェクトへ寄せ、既存の失敗処理へ流すようにした。**標準の `fetch()` は該当しません**（WHATWG Fetch はリジェクトを返す）。効くのはテストのモック、ポリフィル、計測用のラッパーで差し替えている場合。
- **`data-{event}-fetch-headers` がオブジェクトでない場合に、宣言が黙って壊れていた**（`src/procedure.ts`）。JSON の配列を書くと、添字がヘッダー名になった `0: a` のようなヘッダーを送っていた。ヘッダーを設定せずに記録するようにした。
- **非表示のあいだに外部から `style.display` を書き換えると、要素が見えてしまっていた**（課題 38、`src/observer.ts`、`src/fragment.ts`）。DOM の監視は非表示のあいだの `style` を宣言として取り込まないが、取り込まないだけで追随結果の書き直しを行っていなかった。判定の基準は内部状態なので、書き直すようにした。`style` 属性ごと削除された場合も同じ経路で戻る。
  - 控えは取り直さない。外部の書き換えは宣言ではないため、取り直すと表示へ戻したときに宣言でない値が復元される。
  - すでに追随結果どおりなら書かない。エンジン自身の書き込みも同じ監視に乗るため、無条件に書くと書き込みが次の監視を呼ぶ繰り返しになる。

### Changed

- 仕様「`data-{event}-fetch-content-type`」に**優先順位**（明示 > `data-{event}-fetch-headers` の指定 > デフォルト値、ヘッダー名の大小は非区別）と、ボディを作る経路がその後にボディの形式へ合わせて `Content-Type` を決め直すことを明記した。
- 仕様「data-if の動作」に、非表示のあいだに外部から `style.display` を書き換えた場合は追随結果を書き直すこと、そのとき控えは取り直さないことを明記した。

### Internal

- **単体テスト 12 件を追加した**（`tests/fetch-content-type-default.test.ts`、`tests/fetch-state-binding.test.ts`、`tests/if-hide-external-style-write.test.ts`）。うち 10 件は修正前に落ちる。
- イベントありとなしで重複していた `data-{event}-fetch-headers` の解析処理を 1 か所へ抽出した。
- `Content-Type` を書く箇所は 5 つある。宣言と既定値の 2 つを `withContentType()` に集約し、残る 3 つ（`multipart/form-data` の境界、JSON 本体、demo ランタイムの GET 正規化）はボディや転送形式に合わせる書き換えとして仕様へ明記した。

## [0.47.5] - 2026-09-03

**`data-if` で隠したはずの要素が見えてしまう問題を直した版です。** `style` を宣言している要素（`data-attr-style` を含む）では、属性の再適用が `style` をまるごと宣言の値へ置き換えるため、`data-if-false` は付いているのに要素が見えたままになっていました。同じ経路で、非表示のあいだに宣言が変わると表示へ戻したときに宣言が失われる問題も直しています。あわせて、エンジンが判定の結果として DOM へ書いた属性（追随結果）を宣言として取り込まない範囲を広げました。Haori が出力した HTML を保存して再配信する構成、`innerHTML` でコピーした断片、`data-import` で取り込む断片が対象です。

### Fixed

- **`data-if` で隠した要素が `style` の宣言で見えてしまう問題を修正した**（課題 36、`src/fragment.ts`）。`style` 属性の再適用は属性ごと置き換わるため、非表示のために書いた `display: none !important` が宣言の内容にかかわらず捨てられていた。判定の基準は内部状態なので `show()` は何もせず、その要素は条件によらず見え続けていた。`display` の宣言だけでなく、`color` だけの宣言や空の `style` でも起きる。内部状態が非表示のあいだは追随結果を宣言より優先し、書き直すようにした。
- **非表示のあいだに宣言が変わると、表示へ戻したとき宣言が失われる問題を修正した**（課題 37、`src/fragment.ts`）。表示へ戻すときに書き戻す値を、隠した時点で固定していた。最初から非表示の構成では、非表示化が宣言の書き込みより先に走るため控えが空のまま残り、`style` が空になっていた。追随結果を書き直すたびに、その時点の宣言から控えを取り直すようにした。控えは値と優先度（`!important`）の組で戻す。
- **`data-each-done` を markup から持ち込むと、行を描いていない状態で描画完了を主張する問題を修正した**（課題 32、`src/fragment.ts`）。このマーカーは判定の結果であって宣言ではないため、フラグメントを作る時点で落とすようにした。`[data-each-done]` の出現を待つ外部テストや外部ウィジェットが、古い状態を完了と見なさないようにするため。
- **`data-importing` を markup から持ち込むと、読み込み中の見た目で固定される問題を修正した**（`src/fragment.ts`）。仕様が `[data-importing] { visibility: hidden }` を CSS フックとして案内しているため、残ると恒久的に隠れたままになる。`data-each-done` と同じ扱いで落とすようにした。
- **利用者が書いた `style="display: none"` が複製で剥がされる問題を修正した**（課題 31、`src/fragment.ts`）。複製時に非表示状態を正規化する処理が、`display: none` だけを根拠に追随結果と判定していた。「初期状態で隠しておく」ために書いた宣言も剥がしていたため、この処理を削除した。追随結果の除去はフラグメントの生成時に `data-if-false` の有無で判定するため、削除しても取りこぼしはない。

### Changed

- 仕様「data-if の動作」に、非表示時の `display: none` へ `!important` を付けること（クラスや外部 CSS の `!important` に負けないため）と、表示時に戻す値が**その時点の宣言**であること、控えが値と優先度の組であることを明記した。実装は以前からこの挙動だが、仕様が沈黙していた。

### Internal

- **単体テスト 15 件と E2E 3 件を追加した**（`tests/follow-up-artifact-intake.test.ts`、`tests/if-hide-with-display-declaration.test.ts`、`playwright/row-declaration-style.spec.cjs`、`playwright/if-hide-with-style.spec.cjs`）。優先度の観測点は、表示状態から `display: flex !important` で隠す順序にしないと検出力が出ないため、その前提をコメントに残した。
- 非表示化の不変条件（控えを取る、`display: none !important` を書く）を `captureAndHideDisplay()` の 1 か所へ寄せた。非表示化と `style` の再適用が同じ処理を別々に持っていたことが、課題 37 の原因だった。
- `clone()` が控えを引き継いでいた 2 行を削除した。複製は表示状態から始まり、控えを読む経路に至る前に取り直されるため、引き継いだ値は観測できない。
- `data-row` は描画で必ず上書きされるため、追随結果の除去の対象外とした。`data-haori-if-disabled` は印そのものが監視の除外の根拠でもあるため落とせない（分岐の中の要素だけをコピーすると入力欄が無効のまま残る制限は残る）。
- 非表示のあいだに外部が `style.display` を直接書き換えた場合は、追随結果を書き直さない。次にエンジンが `style` を書いた時点で自己修復するため、課題 38 として起票した。

## [0.47.4] - 2026-09-02

**祖先が一覧やレコードを持つ編集フォームで、入力すると `id` などが落ちていた問題を直した版です。** フォームへ `data-bind` を書かず、外側の要素で一覧を持つ構成（`data-form-arg` は宣言しない）で、入力を確定すると**編集していない行も含めて入力欄に対応しないフィールドが全行から消え**、行の表示が空になっていました。さらにその状態のフォームは、以降どれだけ一覧を再取得しても画面が変わらなくなっていました。仕様がこの構成を避けるよう案内していた記述も、動くようになったため差し替えています。

### Fixed

- **祖先が値を持つフォームの双方向コミットが、土台なしで置き換わる問題を修正した**（課題 33、`src/form.ts`、`src/core.ts`、`src/procedure.ts`）。収集値は**入力欄が表す部分だけ**なので土台へ重ねる規定だが、土台をフォーム自身の生バインドデータに限っていた。祖先からデータを継承しているフォームには土台が無いため置き換えになり、`id` や表示専用のラベルが落ちていた。
  - 収集したキーごとに、最も近い所有者の値を土台に解決するようにした。土台に使う値の型は問わない（`data-form-list` の収集キーは配列になる）。
  - 対象は `<form>` と `data-form` コンテナの両方。侵入口は `Haori.Core.changeValue()`・`change` / `input` の手続き・リセットの 3 つあり、いずれも塞いだ。
  - リセット（`data-{event}-reset`）は、祖先が所有するキーをフォーム自身へ書き戻さないようにした。書き戻すとコピーが復活して同じ状態へ戻る。
- **コミットが作ったコピーが解除されず、以降の更新が届かなくなる問題を修正した**（課題 33、`src/form.ts`）。仕様は「祖先が当該キーを更新したときに解除して入れ直すため、以降の更新が届かなくなることはありません」と定めているが、解除は `data-form-arg` を宣言したフォームだけを対象にしていた。**一度でも入力すると、そのフォームは再取得を受け付けない**状態だった。
  - 解除は**そのキーの値が実際に変わったとき**だけ行う。変わっていない更新で解除すると、利用者が確定した編集を巻き戻す。
  - 入力欄への流し込みは従来どおり `data-form-arg` を宣言した場合だけ。行の入力欄は解除後の再評価で `data-each` の行単位の反映が拾う。

### Changed

- **`data-form-arg` のキーをレコード以外で所有している構成を、開発モードで警告するようにした**（`src/form.ts`）。黙って退くと収集値がそのキーへ直接入り、配列を宣言していた場合は**型がオブジェクトへ変わる**。値が無い状態（`null` / `undefined`）は想定内の構成なので警告しない（一覧から選ぶまで未選択、という書き方）。
- 仕様「祖先が所有する値の反映（`data-form-arg` なし）」を新設した。あわせて `data-each-array` の節にあった「配列は収集する `<form>`（または `data-form`）自身の `data-bind` が持つようにしてください」を、動くようになったため差し替えた。

### Internal

- **単体テスト 12 件と E2E 2 件を追加した**（`tests/inherited-record-commit.test.ts`、`playwright/inherited-record-commit.spec.cjs`）。E2E は解除が `Core.setBindingData()` の更新チェーンに乗るため実ブラウザでも確かめている。`id` は編集前から正しい値なので、コミットの完了を待ってから判定する順序にしている（待たずに判定すると壊れる前に成立し、検出力が無い）。
- 解除の判定にキーごとのメモ化と参照比較の速い経路を入れて計測したが、フォーム 10・配列 200 件・更新 20 回で差が実行ごとのばらつきに埋もれたため置いていない。理由はコードのコメントに残した。

## [0.47.3] - 2026-09-02

**`data-if` の配下でフェッチの失敗が検知できなかった問題を直した版です。** `data-fetch-state` の注入先を `data-if` の配下に置くと、500 応答でも `_fetch.error` が立たず、**取得に失敗しているのに「該当なし」を表示して再読み込みの導線が出ない**状態でした。原因は `data-if` ではなく、`data-bind` 宣言の取り込みが `_fetch` / `_poll` を落としていたことです。既存の画面で挙動が変わるのは、`data-{event}-copy` がコピー先へ `_fetch` を運ばなくなる点です。

### Fixed

- **`data-if` の配下へ注入したフェッチ状態が消える問題を修正した**（要望 BB、`src/fragment.ts`）。`data-bind` の取り込みは内部バインドデータを属性の内容で丸ごと置き換えるが、`_fetch` / `_poll` は属性へ書き出さないため、取り込みのたびに落ちていた。`data-if` が真になったときは未スキャンの子を `scan` で初期化するため、フェッチ開始後にもう一度取り込みが走り、**注入直後の状態が毎回消えて**いた。
  - 報告にあった「`loading` は正しく遷移する」も実際は消えており、`_fetch` そのものが未定義になるため「読み込み中でもエラーでもない」と評価されていた。
  - 予約キー（`_` 始まり）は宣言の取り込みで落とさないようにした。侵入口は**走査での属性の再適用・外部からの `data-bind` 書き換え・`Haori.Core.setBindingData()`** の 3 つあり、いずれも `ElementFragment.setBindingData()` の 1 箇所で塞いだ。
  - 仕様「`data-bind`」へ「予約キー（`_` 始まり）は宣言の取り込みで落としません」を明記した。
- **`data-{event}-copy` がコピー先へ `_fetch` を運ぶ問題を修正した**（`src/procedure.ts`）。コピー元が `<form>` でない場合はその要素のバインドデータをそのまま使うため、フェッチ状態まで運ばれていた。コピー先で `data-if="_fetch.error"` を使うと、**別の要素の通信結果で表示が動く**。0.47.2 では `data-bind` 属性にまで書き出されていた。
  - 内部データが予約キーを保持するようになったぶん、出口の側でも取り除くようにした。対象は `data-bind` 属性へのミラーと `data-{event}-copy` のコピー元。`data-store` の保存と送信ペイロード（`Form.getValues()`）は従来どおり対象外。
  - 仕様「`data-bind`」へ「予約キーは宣言データとして外へ出しません」を明記し、4 つの出口を挙げた。

### Changed

- **ポーリング状態の後追い注入（`restoreStateIfCleared()`）を削除した**（`src/poll.ts`）。`data-poll-bind` の全置換で `_poll` が消えることへの対処だったが、原因を塞いだため役目を終えた。`_poll` が保持されること自体はテストで固定してある。
  - 仕様「`data-poll-state`」の「併用しない場合も `_poll` は書き戻されます」を「保持されます」へ改めた。実現手段が「消えたら戻す」から「消さない」に変わったため。
- 予約キーの判定を `ElementFragment` へ集約し、`Store` の保存対象の判定も委譲させた。

## [0.47.2] - 2026-09-02

**`data-if` と `data-each` のまわりで残っていた 4 件を直した版です。** 0.47.1 の調査で見つけた課題（26〜29）をまとめて修正しました。**ガイドが案内している「空のリストの場合のメッセージ」が動いていなかった**点（`data-each-after` に `data-if="items.length === 0"` を書く形）と、**`data-if` / `data-each` の宣言を外部スクリプトが書き換えても反映が 1 手遅れる**点が主なものです。既存の画面で挙動が変わるのは、これまで更新されなかった固定要素が更新されるようになる点です。

### Fixed

- **`data-each-before` / `data-each-after` の固定要素の中の式が再評価されない問題を修正した**（課題 26、`src/core.ts`）。行と行テンプレートは `data-each` が管理するため `evaluateAll` はコンテナの子へ降りない。固定要素は行ではないのに同じ扱いになっていたため、**バインドデータが変わっても初期の判定のまま固定**されていた。ガイドの「空のリストの場合のメッセージ」の例が、配列に要素が入っても「商品がありません」を出し続ける状態だった。
  - 固定要素とコンテナ直下のテキストノードを、コンテナのスコープで再評価するようにした。**行そのものの再評価は従来どおり省きます**（`data-each-arg` を宣言した一覧の行は、要素データが同値なら再評価しません）。
  - あわせて、固定要素を持つコンテナは「配列が同値なら走査ごと省略する」対象から外した。省略していると、配列が変わらないバインド更新（一覧の外の値だけが変わる場合）で固定要素が更新されない。
  - 仕様「`data-each`」へ「固定要素とコンテナ直下のテキストノードは行ではないため、コンテナのスコープで、バインドデータの更新のたびに再評価します」を明記した。
- **`data-if-false` を持った状態の markup を走査すると、条件が真でも表示に戻らない問題を修正した**（課題 27、`src/fragment.ts`）。`data-if-false` と非表示中の `style` は判定の結果（追随結果）であって宣言ではないが、フラグメントを作る時点で**宣言として取り込んでいた**。内部状態は「表示」なのに DOM は非表示という食い違いが残り、判定の基準は内部状態なので表示へ戻す処理が働かなかった。Haori が出力した HTML を保存して再配信する構成、`innerHTML` でコピーした断片、`data-import` で取り込む断片で起きる。
  - 属性を取り込む前に追随結果（`data-if-false` / `display: none` / `data-haori-if-disabled`）を落とすようにした。**利用者が書いた `style` の宣言（`color` など）は残します。** 追随結果が無い要素には触らないため、`style="display: flex"` のような宣言も壊しません。
  - 仕様「data-if の動作」の「追随結果は宣言として取り込みません」へ、対象が DOM の監視だけでなく**要素の内部状態を作る時点**（走査・複製）にも及ぶことを明記した。
- **非表示の `data-each` が `data-each-done` を付けたまま行数と配列がずれる問題を修正した**（課題 28、`src/core.ts`）。`data-if` が偽のコンテナでは描画を保留するが完了マーカーが残るため、保留中に配列が変わると**古い行数のまま「描画完了」を示し続けて**いた。`[data-each-done]` を待つ外部テストや外部ウィジェットが古い状態を完了と見なす。描画を保留した時点でマーカーを外し、表示へ戻って描き終えた時点で再付与するようにした。
  - 仕様「`data-each`」の `data-each-done` の発火保証へ「**非表示のあいだは外れます**」を明記した。
- **`data-if` / `data-each` の宣言を外部スクリプトが書き換えても、反映が 1 手遅れる問題を修正した**（課題 29、`src/core.ts`）。監視から取り込む書き換えは「DOM は新しい宣言・内部の属性マップは古い宣言」という状態で届くが、属性の反映と**並べて**評価していたため 1 つ前の宣言で判定していた。**書き換えが 1 回だけなら反映されない。** `data-fetch` と同じく、属性マップの更新より後に評価するようにした。
  - 課題 29 は `data-if` の報告だったが、原因が同一のため `data-each` も同時に直した（宣言を絞り込み式へ書き換えても、書き換え前の式で描いた行が残っていた）。
  - 仕様「監視対象」へ「宣言の属性が書き換えられた場合、その属性の処理は**更新後の宣言**で行います」を明記した。

### Internal

- **単体テスト 21 件と E2E 4 件を追加した**（`tests/each-fixed-children.test.ts`、`tests/if-false-markup-recovery.test.ts`、`tests/each-done-while-hidden.test.ts`、`tests/declaration-rewrite.test.ts`、`playwright/each-fixed-children-and-declarations.spec.cjs`）。宣言の書き換えは監視の経路を通るため、実ブラウザでも確かめている。行の再評価を巻き込まないことは仕様「パフォーマンス測定」の集計 API で評価回数を数えて固定した。デモは `demo/each/data-each-fixed-children-demo.html`、追随結果を含む markup のフィクスチャは `playwright/if-false-markup.html`。

## [0.47.1] - 2026-09-01

**`data-if` と `data-each` を同じ要素へ宣言できるようにした版です。** 同一要素へ宣言すると、行の中の `data-if` や `data-attr-*` が**全行で偽**のまま固定され、行を作り直しても戻らない不具合（要望 BA）を修正しました。回避のために表示条件を外側の要素へ分けていた場合、その包みはもう要りません（包んだままでも動きます）。**既存の画面で挙動が変わるのは、この組み合わせで壊れていた行の中の表示条件が効くようになる点だけです。**

### Fixed

- **`data-if` と `data-each` を同一要素へ宣言すると、行の中の表示条件が行スコープで評価されない問題を修正した**（`src/core.ts`）。`data-if` の表示分岐が `data-each` コンテナの子まで評価していたため、**まだ切り出していない行テンプレートをコンテナのスコープで評価**していた。行スコープの名前が解決できないまま `data-if` が偽になり、`hide()` が書いた `data-if-false` と `display:none` が `clone()` を通じて**行テンプレートの属性マップへ焼き付く**ため、行スコープで条件が真になっても表示へ戻らなかった（属性の再適用が非表示の状態を書き戻し、`show()` は内部状態が表示のままなので何もしない）。
  - 行と行テンプレートは `data-each` が管理する（`evaluateAll` も each コンテナでは子へ降りない）ため、`evaluateIf` からは評価しないようにした。**固定要素（`data-each-before` / `data-each-after`）とコンテナ直下のテキストノードは行ではないので、従来どおりコンテナのスコープで評価する。**
  - 一覧の表示条件の真偽・初期データの有無・`data-each-arg` の有無・行の中が `data-if` か `data-attr-hidden` か・入れ子かどうかにかかわらず起きていた（報告された 6 構成すべて）。
  - 仕様「`data-if` と `data-each` の同一要素への宣言」の節を新設し、コンテナの子は `data-each` が管理することを明記した。ガイドへ一覧そのものを条件で出し分ける書き方を追記した。
- **行テンプレートの中の `data-fetch` が、行の数より 1 回多く走っていた問題を修正した**（`src/core.ts`）。同じ原因で、行が 1 つも無い状態のテンプレートに対して取得が走り、その結果がテンプレートへ書き込まれていた（2 行の一覧で 3 回）。

### Internal

- **同一要素への宣言の単体テスト 15 件と E2E 1 件を追加した**（`tests/if-each-same-element.test.ts`、`playwright/if-with-each-same-element.spec.cjs`）。報告された 6 構成に加えて、余分な取得・固定要素の再評価・行操作・`data-form-list` との併用・非表示中の配列変更を固定した。デモは `demo/each/data-if-with-data-each-demo.html`。
- **調査中に見つかった隣接する 4 件は独立課題として起票した**（いずれもこの版の修正前後で挙動は同一）。`data-each-before` / `data-each-after` の中の式が再評価されない（課題 26）、`data-if-false` を持つ markup を走査すると条件が真でも表示に戻らない（課題 27）、非表示の `data-each` が `data-each-done` を付けたまま行数と配列がずれる（課題 28）、`data-if` の宣言を書き換えても表示状態の反映が 1 手遅れる（課題 29）。

## [0.47.0] - 2026-08-24

**フェッチ属性の条件式と、絞り込んだ一覧の収集を直した版です。** `data-{event}-fetch-method` の評価結果が数値になると例外で手続き全体が止まっていた不具合と、`data-{event}-fetch-content-type` が `null` に評価されると不正なヘッダを送って既定値を失っていた不具合を修正しました。あわせて、**`data-form-list` の収集が配列を画面の行数へ切り詰めていた**点を直しました。絞り込んだ一覧（`data-each="rules.filter(...)"`）や `data-if` で隠した行があると、画面に出ていない配列要素が保存値から丸ごと消えていました。**`data-if` で行を隠して保存件数を絞る書き方は動かなくなります**（隠した行も配列に残ります）。

### Fixed

- **`data-{event}-fetch-method` の評価結果が文字列以外のとき、`TypeError` で手続き全体が止まる問題を修正した**（`src/procedure.ts`）。属性値を単体の `{{式}}` にして数値に評価されると、送信直前の正規化が `(finalOptions.method || "GET").toUpperCase is not a function` で落ち、**フェッチも後続のアクションも実行されなかった**。0.46.2 で `data-{event}-confirm` を直したのと同じ性質の問題で、評価値を文字列と決めつけていたためである。
  - 仕様「`data-{event}-fetch-method`」へ評価結果の扱いを明記した。falsy（`null` / `undefined` / `false` / 空文字 / `0`）は**属性が無いものとして扱い**既定の `GET` になる。それ以外は文字列にしてメソッドにする（数値などを falsy 側へ落とすと、`POST` を要求したつもりの送信が黙って `GET` になるため）。
  - **メソッドの綴りを大文字へ揃えてから Content-Type の既定値を決めるようにした。** `data-{event}-fetch-method="get"` が「GET 以外」に倒れ、`application/x-www-form-urlencoded` ではなく `application/json` になっていた。
- **`data-{event}-fetch-content-type` が falsy に評価されたとき、不正なヘッダを送って既定値を失う問題を修正した**（`src/procedure.ts`）。`null` に評価されると `Content-Type: null`、空文字なら空のヘッダをそのまま送り、メソッドごとの既定値（`GET` は `application/x-www-form-urlencoded`、それ以外は `application/json`）が適用されなかった。falsy は属性が無いものとして扱い、既定値へ落とすようにした。「ファイルがあるときだけ `multipart/form-data`」のような条件付きの宣言が書ける。
- **`data-form-list` の収集が、画面に出ていない配列要素を落としていた問題を修正した**（`src/form.ts`）。収集値を配列へ重ねるとき、**収集した行だけで配列を組み立て直していた**ため、対応する行が画面に無い要素が丸ごと消えていた。収集値は入力欄が表す部分だけなので土台へ重ねる、という既存の原則を配列の要素にも適用し、収集した行に対応する位置だけを上書きするようにした。次の 4 つの経路が塞がる。
  - 絞り込んだ一覧（`data-each="rules.filter(...)"`）を `data-form-list="rules"` で収集する構成で、絞り込みで除かれた要素が保存値から消えていた。
  - 絞り込みの結果が 0 件のときに一覧の外の欄を確定すると、**配列が空になっていた**。
  - 画面の並びが配列の並びと違う構成（`sort` / `reverse` を含む式、`data-each-array` の行操作の直後）で、配列の並びが画面に合わせて動いていた。
  - **行そのものを `data-if` で隠すと、その配列要素が消えていた。** 隠した行の入力欄の値は従来どおり上書きしないが、要素は残る。**隠した行を保存値から外したい場合は、行操作（`data-{event}-row-remove`）で配列から取り除いてください。** 表示条件だけで件数を変えると、条件が変わるたびにレコードが消える。

### Added

- **`data-each-key` の無い派生一覧を `data-form-list` で収集したとき、開発モードで警告するようにした**（`src/form.ts`）。キーがインデックス由来になるため行と配列要素を出現順で対応付け、**画面の 2 行目の値が配列の 2 番目の要素（絞り込みで除かれた要素）へ書き込まれる**。収集値は画面のとおりに見えるので気づけない。`data-each` の式ごとに一度だけ報告する。

### Changed

- **仕様「派生配列の書き戻し先（`data-each-array`）」の注記を改訂した。** 「`data-form-list` との併用は避けてください」を「併用する場合は `data-each-key` を宣言してください」へ変えた。あわせて 2 つの制限を明記した。**送信データ（`data-{event}-form` が集める payload）には画面にある行だけが入る**（送信データは画面と一致させる決まりのため。絞り込んだ一覧を保存する場合は `data-{event}-data` にバインドデータを渡す）。**配列は収集する `<form>` 自身の `data-bind` が持つ必要がある**（祖先が持つ配列を収集すると、収集値がフォーム自身のバインドへ入って祖先を隠すため、重ね合わせの土台が無い）。
- **イベント側と非イベント側で重複していた `data-{event}-fetch-method` / `-fetch-content-type` の読み取りを 1 つにまとめた**（`src/procedure.ts`）。属性名だけが違う同じ処理が 2 組あり、片方だけ直す事故が起きやすかった。

### Internal

- **`data-each` の書き方の静的検査が、作業コピーが CRLF の文書を黙って読み飛ばしていた問題を修正した**（`tests/each-container-markup.test.ts`）。囲みの照合が言語名の直後の `
` を要求するため、CRLF のコピーでは 1 つもコードブロックを取り出せず、**`docs/ja/specs.md` は 0 件のまま検査が空振りしていた**（正規化すると 158 件）。改行を正規化してから照合し、「仕様書から一定数のブロックが取り出せていること」も検査へ足した。

## [0.46.2] - 2026-08-24

**表示メッセージの属性に条件式を書けるようにした版です。** `data-{event}-confirm` の評価結果が `null` になると例外で手続き全体が止まっていた不具合（要望 AZ）と、同じ性質の問題が `data-{event}-dialog` / `-toast` にも残っていた点を修正しました。あわせて **`data-{event}-confirm` が空文字に評価される場合（値を省略した宣言を含む）は、空のダイアログを出さず確認しない扱いになります**。

### Fixed

- **`data-{event}-confirm` の評価結果が文字列以外のとき、`TypeError` で手続き全体が止まる問題を修正した**（`src/procedure.ts`）。属性値を単体の `{{式}}` にして `null` に評価されると `Cannot read properties of null (reading 'replace')` を投げ、**同じボタンの `data-{event}-data` 以降（バインド・行操作・遷移）が一切実行されなかった**。`false`・数値でも同様に止まっていた（`replace is not a function`）。評価値を文字列と決めつけて `.replace()` を呼んでいたためで、同じ性質の `data-{event}-dialog` は既に型を確かめてから復元していた。
  - 仕様「`data-{event}-confirm`」へ評価結果の扱いを明記した。`null` / `undefined` / `false` / 空文字 / `0` / 未解決参照は**確認を出さずに手続きを続ける**（副作用属性の規則に合わせた扱い）。それ以外は文字列にしてメッセージにする（数値などを確認なし側へ落とすと、確認したい場面で確認が黙って飛ぶため）。
  - **空文字の扱いが変わります。** これまでは空のダイアログを出していたが、確認しない扱いになる。`data-{event}-confirm=""` や値を省略した宣言が該当する。
  - これにより「破棄されるものがあるときだけ確認する」構成を 1 つのボタンで書ける。従来は確認あり・なしのボタンを 2 つ用意して `data-if` で排他表示する必要があった。
- **`data-{event}-dialog` / `-toast` が、文字列以外に評価された式をそのまま表示 API へ渡していた問題を修正した**（`src/procedure.ts`）。コア単体では `window.alert()` と `textContent` が型変換するため無害だったが、`haori.dialog()` を差し替える実装では引数を文字列として扱うため例外になる（`haori-bootstrap` は改行の復元で `String.prototype.replace` を呼ぶため `message.replace is not a function` で落ちる）。`data-click-dialog="{{count}}"` のように数値へ評価される宣言が該当した。falsy は従来どおり表示しない。仕様「`data-{event}-dialog`」「`data-{event}-toast`」へ評価結果の扱いを明記した。

## [0.46.1] - 2026-08-24

**`data-each` の書き方の誤りを気づけるようにした版です。** ライブラリの描画の挙動は 0.46.0 と同じで、変わったのは開発モードの診断と文書です。コンテナに要素の子を 2 つ以上並べると 2 つめ以降が行に入らない（例外も警告も出ない）点を警告するようにし、この形になっていた**仕様書・ガイド・テストの例 9 箇所**を修正しました。

### Added

- **`data-each` コンテナに要素の子が 2 つ以上あるとき、開発モードで警告するようにした**（`src/core.ts`）。テンプレートになるのは最初の要素の子だけで、2 つめ以降は行に入らないが、これまでは例外も警告も無く無言で無視していた。残った子はコンテナへ居座るため、行スコープの名前を参照している式は解決できず（`{{r.label}}` がテキスト補間のまま画面に出る）、値を省略した行操作（`data-{event}-row-*`）のボタンは行に属さないため `Row fragment not found.` で失敗する（セレクタでコンテナを指定した `data-{event}-row-add` は行の外から使う宣言なので、この位置でも働く）。どちらも症状から原因へ辿りにくいので、コンテナと無視される子の数・種類を名指しする（仕様「`data-each`」の配置ルール）。
  - **仕様書とガイドの例 5 件がこの誤った形だった。** 行を 1 つの要素で包む形へ修正し、「誤り」として明記した。とくに仕様「行の対応付けと `data-each-key`」の例は `<input>` と `data-click-row-remove` のボタンを並べており、そのまま書くと行削除が動かなかった。E2E のフィクスチャ 2 件（`playwright/concurrent-edit-rollback-repro.html`、`playwright/row-checkbox-group-repro.html`）も同じ形で、テキスト補間が未展開のまま残っていたので修正した。
  - **追加した警告が、単体テストのフィクスチャ 2 件の誤りも検出した。** `tests/each-update-event.test.ts` は `data-each` を `<tr>` へ付けており（仕様が「誤り」として挙げている形そのもの）、25 行を確かめるはずのテストが 1 行の中の 25 セルを数えていた。`tests/each-checkbox-group-value.test.ts` は `<input>` と `<label>` を並べていた。どちらも `<tbody data-each>` ＋ `<tr>` と行ラッパの形へ直した。
  - 実ブラウザ（Chromium）でも警告が出ることと、この形では行削除が失敗する（セレクタ指定の行追加だけは働く）ことを `playwright/each-extra-children.spec.cjs` で確認している。
  - **描画されない文書の例は実行時の警告では拾えないため、静的な検査も足した**（`tests/each-container-markup.test.ts`）。`docs/ja/*.md` と `README*.md` の HTML コードブロック、`demo/**/*.html`、`playwright/*.html` を解析し、要素の子を 2 つ以上並べた `data-each` が無いことを確かめる。「誤り」として提示している例と描画結果を示す例だけを、理由を書いて除外している。

### Changed

- **行操作の書き戻し先を入れ子で解決できないときのエラーログを 1 本にまとめた**（`src/procedure.ts`）。外側の `data-each` が派生配列（`haori.groupBy(rules, 'c')` など）で書き戻し先を持たない構成では、祖先の事情を述べたログと、内側について「バインドデータの所有者が見つからない」というログが重なって出ていた。後者は原因を取り違えており（所有者ではなく祖先が解決できないのが原因）、どちらの `data-each` の話なのかも読み取れなかった。対象の宣言・行スコープ名の出どころ・回避策（`data-derive` で外側を組み立て、内側へ `data-each-array` を宣言する）を 1 本で報告するようにした。
- **`Template is not set for each element.` に対象と式を含めるようにした**（`src/core.ts`）。テンプレートが取れないのはコンテナに要素の子が無いことが原因なので、どのコンテナの話かが分からないと直せなかった。`data-each` の式と対象要素を出す。

## [0.46.0] - 2026-08-23

**式の中に正規表現リテラルを書けるようにした版です。** あわせて、`data-each-array` の行操作で画面の並びとバインドデータの並びが食い違う不具合と、`scan` と同じタスクで値を供給した一覧が一度も描画されない不具合を修正し、遅い操作の原因を画面側から名指しできる `report()` を追加しました。

### Added

- **`data-each-array` で、キーの値が重複していても行操作が使えることを仕様へ明記した**（`docs/ja/specs.md`）。未保存の行が `id: null` のまま複数並ぶ場合など、同じキーの行が複数あるときは同一キーの中の**出現順**で行と要素を対応付ける（仕様「`data-each`」の重複キーの規則と同じ）。動作は従来から変わらない。
- **式の中に正規表現リテラル（`/…/フラグ`）を書けるようにした**（`src/expression.ts`）。字句解析に正規表現リテラルの規則が無く `/` を常に除算演算子として読んでいたため、`\` や単独の `|`・`^` を含む正規表現はトークン化に失敗し、式全体が「危険なパターン」として `null` になっていた。文字列リテラルや数値リテラルと同じく 1 個のリテラルとして扱い、中身は解釈しない。`text.replace(/\[\/?(?:b|red)\]/g, '')` のような全置換や `/^\d+$/.test(code)` を宣言で書けるようになる（仕様「正規表現リテラル」）。
  - 本体は `\` エスケープと `[…]` 文字クラスを追跡して終端の `/` を判定する。文字クラスの中の `/` は終端にならない（`/[/]/` は 1 個のリテラル）。終端に続く英字はフラグとして同じトークンに含める。
  - `/` が正規表現リテラルの開始になるのは値が来る位置に限られる。直前が識別子・数値・文字列・正規表現リテラル・`)`・`]`・`}`・後置の `++` / `--` であれば従来どおり除算演算子として扱うため、`(a + b) / 2`・`items[0] / count`・`count++ / 2` の解釈は変わらない。

- **評価の集計に、重い宣言を順位付きで並べる `report()` を追加した**（`src/fragment.ts`）。`window.__HAORI_EVALUATION_PROFILE__.snapshot()` は要素ごとの生の集計なので、どの宣言が時間を使ったかを知るには集計する側でまとめ直す必要があった。`report(limit?)` は所要時間の合計が大きい宣言から順に、位置・元テンプレート・要素数・評価回数・割合を返し、同じ内容を表形式でコンソールへ出力する（既定 20 件）。遅い操作の原因を報告してもらうときに、手作業の集計を挟まずに済む（仕様「重い宣言の一覧（`report`）」）。
  - **まとめる単位は宣言で、要素ではない。** `data-each` の行テンプレートに書いた 1 つの宣言は行の数だけ要素に現れるため、要素単位のままでは同じ宣言が行の数だけ並び、いずれも `calls` が 1 になって「どの宣言が重いか」が読めない。同じ位置（属性名・テキストの子の位置）で同じテンプレートの宣言を 1 つにまとめ、`elements` に要素の数を載せる。
  - `calls` が `elements` を大きく超えている場合は、同じ宣言が 1 回の操作で何度も再評価されていることが分かる。行スコープの外を参照している行テンプレートの宣言が典型。
  - `where` はまとまりの代表として、所要時間の合計が最も大きい要素の位置を載せる（調べ始める先として意味があるのはその要素）。

### Changed

- **バインド値の Proxy ラップを冪等にした**（`src/expression.ts`）。すでにこの仕組みでラップした値をもう一度ラップの対象にしたとき、これまでは新しい層を重ねていた。式の評価結果はラップ済みの値なので、それが何らかの経路でバインドデータへ入ると次の評価で層が 1 つ増える。層が増えるとプロパティアクセス 1 回あたりのトラップ通過数が層の数だけ増えるため、操作を重ねるほど再評価が遅くなる。遮断の内容は層の数によらないので、重ねる意味はない（仕様「評価メカニズム」）。
  - 要望 AX（一覧を配下に持つホストへの `bind-merge` が繰り返すほど遅くなる）で報告された CPU プロファイル（`getOwnPropertyDescriptor` が支配的）と、操作 1 回あたり約 4 倍という増え方は、この層の重なりで説明できる形。**ただし当方では AX の増加そのものを再現できていない**ため、これが AX の修正であるとは確認できていない。

### Fixed

- **差分更新で再利用した行の子孫が再評価されず、画面の並びとバインドデータの並びが食い違う問題を修正した**（`src/core.ts`）。キーが一致して再利用した行は、要素データとインデックスが同値なら子孫の再評価を省略していたが、**省略できるのは行スコープの値だけで描画が決まるテンプレートに限る**。行の中で別の `data-each` が行外の配列を参照している構成では、要素データが同値でも行外データの更新で描画が変わるため、省略すると DOM が古い並びのまま残っていた。差分更新が不要なときの経路（`reevaluateEachRows()`）と同じ判定にそろえた（仕様「data-each の差分更新アルゴリズム」）。
  - 0.45.3 で追加した `data-each-array` の行操作で、**書き戻し先の配列がグループごとに連続していない**（グループが配列上で入れ違いの）場合に現れていた。移動でグループの初出順が変わると外側の行（グループ）は要素データが同値のまま位置だけ変わるため、内側の一覧が古い並びのまま残り、以降の行操作も効かなくなっていた。エラーも警告も出ていなかった。
  - この食い違いは不変条件 I3（行のリストキー == 配列要素から作るリストキー）が検出する。0.45.3 のテストがグループが入れ違いの配列を扱っていなかったため取りこぼしていた。
  - あわせて、**行操作の宣言（`data-{event}-row-add` / `-row-remove` / `-row-prev` / `-row-next`）を行スコープ判定で静的な属性として扱う**ようにした。値は空またはセレクタで、描画のたびに評価する式ではない（`{{...}}` を含む値は従来どおり行スコープと照合する）。列挙しないと行操作のボタンを置いただけで「行の外を参照している」と判定され、並べ替えのたびに全行を再評価していた。実測（200 行・1 行あたり宣言 31 個）では、行の移動が 48ms のまま変わらない。
  - **`data-each-arg` を指定していない一覧では、この再評価の省略が働きません**（要素データのキーが行スコープへ直接展開されるため、参照名を静的に決められない。仕様「data-each の差分更新アルゴリズム」）。同じ実測で 200 行の移動が 48ms から約 700ms へ増える。一覧が大きい場合は `data-each-arg` を指定して行の中を `{{r.name}}` の形で参照すると省略が働く。

- **`scan` の進行より先に値が供給された `data-each` が、一度も描画されないまま残る問題を修正した**（`src/core.ts`）。`scan` は属性を 1 つずつ非同期に初期化するため、コンテナの初期化が始まる前に値が供給されると（フェッチ応答や `Core.setBindingData()` が `scan` と同じタスクで走る場合）、差分更新の呼び出しがコンテナの内部マウント状態より先に届く。`evaluateEach()` はマウントされていないフラグメントを描画対象から外すため、この呼び出しを捨てていた。**捨てた後に呼び直す経路が無いため、一覧はテンプレートのまま永久に残り、同じ値を再供給しても復帰しなかった**（描画済みの署名と一致して差分更新が省略される）。マウント状態が false のときだけ DOM の実際の状態で取り直すようにした。
  - 実ブラウザ（Chromium）で、1 行あたり `{{}}` 27 個・`data-if` 12 個・`data-attr-*` 5 個・`data-click-*` 17 個の 7 行の一覧を組み立てて同じタスクで供給すると、**4 回に 1 回ほど**再現した。修正後は 40 回連続で再現しない。
  - 文書へ入れていない部分木は従来どおり描画しない（マウントされていないフラグメントを描画対象にしない判定は残す）。

- **正規表現リテラルが暗黙のオプショナルチェーンと計算プロパティ名のガードで書き換えられ、黙って別の正規表現に化ける問題を修正した**（`src/expression.ts`）。この 2 つの変換はトークン位置で式を書き換えるため、リテラルの中身が識別子や演算子として分解されていると内側へ挿入が起きていた。`/a[0-9]/g` は `/a?.[(_hk=>…)(0-9)]/g` へ、`/(a)(a)/` は `/(a)?.(a)/` へ書き換わり、警告も出ないまま結果が変わっていた（`'aab'.replace(/(a)(a)/, '$2$1')` が `"aab"` ではなく `"ab"` になっていた）。リテラルを 1 個のトークンにしたことで、中身は書き換えの対象から外れる。
- **正規表現リテラルを基点にした `constructor` へのアクセスが遮断されていなかった問題を修正した**（`src/expression.ts`）。`/a/["constructor"]` の `[` は直前が除算演算子とみなされていたため配列リテラルの開始に分類され、メンバーアクセスに対する禁止プロパティ名の検証を素通りして `RegExp` へ到達できていた（`""["constructor"]` を基点に含めているのと同じ問題）。正規表現リテラルもメンバーアクセスの基点に含めた（仕様「正規表現リテラル」）。
- **正規表現リテラルの中身が式の参照名として扱われる問題を修正した**（`src/expression.ts`）。`text.replace(/x|y/g, other)` の `x` / `y` / `g` が自由識別子として抽出されるため、`data-each` の行テンプレートが行スコープ外を参照していると判定され、要素データが同値でも行の再評価を省略できなくなっていた。

## [0.45.3] - 2026-08-23

### Added

- **派生配列を描画する `data-each` でも、`data-each-array` で書き戻し先を宣言すれば行操作を使えるようにした**（`src/procedure.ts`）。`data-each="rules.filter(...)"` のような式は結果の位置と元の配列の位置の対応が式によって決まるため、これまでは書き戻し先を決められずエラーログを出して何もしていなかった。`data-each-array="rules"` で書き戻し先の配列を宣言すると、行と要素を `data-each-key` のキーで対応付けて元の配列を書き換える（`data-each-key` の指定は必須）。`data-derive` でグループ見出しを作り、行をグループごとに絞り込む一覧で並び替えを宣言で書けるようになる（仕様「派生配列の書き戻し先（`data-each-array`）」）。
  - `data-{event}-row-prev` / `-row-next` は、対象の行を**表示上の前後の行が居る位置**へ移す。配列の上で隣り合っていない要素どうしでも表示された並びのとおりに入れ替わり、表示に出ていない要素（派生で除かれた要素）の順序は変わらない。表示の端では何もしない。
  - `data-{event}-row-remove` は対象の行に対応する要素を削除する。最後の 1 行を残す判定は書き戻し先の配列の件数で行う。`data-{event}-row-add` は対象の行に対応する要素の直後へ空のオブジェクトを挿入する（派生の条件を満たさない要素は表示には出ない）。
  - 書き戻し先は `data-each` と同じ規則で解決するため、行スコープ名を根に持つ宣言（`data-each-array="g.rules"`）も指定できる。セレクタでコンテナを指定した追加で絞り込みの結果が 0 件のときは、表示から位置を決められないため宣言した配列の末尾へ追加する。
  - `data-form-list` との併用は避けること（収集が表示中の行だけで配列を組み立てるため、派生で除かれた要素が失われる。`data-each-array` の有無によらない `data-form-list` の動作）。仕様へ注意を明記した。
- **書き戻し先を決められないときのエラーログで、`data-each-array` の宣言を案内するようにした**（`src/procedure.ts`）。従来は「単純な識別子パスが必要」とだけ出ており、次に何を書けばよいかが分からなかった。

## [0.45.2] - 2026-08-22

### Added

- **入れ子の `data-each` で外側の行スコープ名を根に持つ配列（`data-each="g.rules"`）でも行操作を使えるようにした**（`src/procedure.ts`）。行データは描画のたびに親配列から作り直す仮想スコープなので、行自身へ書き戻すと次の描画で消える。外側の `data-each` をたどって行データの実体である配列要素（`groups[i].rules`）まで遡り、そこへ書き戻すようにした。これまではエラーも出さずに何も起きなかった。入れ子は何段でも遡る。行の位置は `data-each-key` を指定していればキーで、指定していなければ描画順で対応付ける。外側が派生配列で書き戻せない場合は何もしない（仕様「行操作の共通仕様（`data-{event}-row-*`）」）。あわせて、行データを配列の所有者の候補から外した。行データは描画のたびに作り直す仮想スコープなので、書き戻すと DOM だけが入れ替わって画面とバインドデータが食い違ったまま残っていた。
- **`data-dev="false"` で開発モードを明示的に無効化できるようにした**（`src/env.ts`）。開発モードはローカルホストで自動的に有効になるため、これまではローカルで本番相当の性能を測れなかった。`false` / `off` / `0` を指定すると無効になる（仕様「環境検出」）。

### Changed

- **falsy な `data-if` の診断を、非表示へ切り替わった時点だけ出力するようにした**（`src/core.ts`）。`data-if` は再描画のたびに評価されるため、非表示のまま毎回報告するとスコープ全体の解決（`Core.dumpScope()`）と出力が再描画の回数だけ積み上がり、開発モードの再描画コストを支配していた。表示へ戻ってまた非表示になった場合は状態が変わったので再度出力する。実測では、宣言 39 個 × 7 行の一覧で診断が出る場合の 1 操作あたりのブロックが 18〜32ms から 20 サイクル後に 42〜54ms へ増え続けたのに対し、診断が出ない場合は 18〜22ms のまま一定だった（仕様「スコープ診断（開発モード）」）。
- **`data-if` の診断でスコープの内訳を二重に出さないようにした**（`src/core.ts`）。`Core.dumpScope()` の走査を出力しない内部関数へ分け、診断は自分で 1 行だけ出すようにした。`Core.dumpScope()` を手で呼んだときの出力は従来どおり。
- **式評価の所要時間の集計を、明示的に開始するまで行わないようにした**（`src/fragment.ts`）。集計は宣言 1 つごとに要素の識別子を組み立てる（祖先をたどり各段で兄弟の位置を数える）ため、開発モードで常に集計すると宣言の多い画面で再描画のコストを押し上げていた。`window.__HAORI_EVALUATION_PROFILE__.start()` / `.stop()` を追加した（仕様「パフォーマンス測定」）。

### Fixed

- **`data-{event}-reset-before` の対象要素の配下で `data-if` が再評価されない問題を修正した**（`src/observer.ts`）。リセットは非表示分岐の中のフォームも評価するため、まだ偽の `data-if` の配下ではその時点の評価結果（`data-if-false` と `display: none`）が分岐の子へ書かれる。この追随結果を `MutationObserver` が宣言として内部の属性マップへ取り込んでいたため、同じ押下の `data-{event}-bind` で外側が表示になると、未スキャンの子を `scan` で初期化する経路の属性再適用が非表示の状態を描画キュー経由で書き戻し、`show()` の後に着地して表示すべき分岐が非表示のまま残っていた。`data-if-false` と、非表示のあいだの `style` を取り込み対象から外した（仕様「data-if の動作」の「判定の基準は内部状態であり、`style.display` や `data-if-false` は追随結果として扱う」）。
  - `data-{event}-reset-before` は最短の引き金にすぎない。偽になった `data-if` は同じ焼き付きを起こすため、後から `scan` が走る経路（`data-import`、入れ子の `data-if`、行の再構築）でも同じ症状が出ていた。
  - 追随結果を取り込まないことを仕様「data-if の動作」へ明記した。

## [0.45.1] - 2026-08-21

**npm への公開を Trusted Publishing（OIDC）へ移行した版です。** ライブラリの挙動は 0.45.0 と同じで、変わったのは公開の仕組みだけです（0.45.0 は npm へ公開されていません）。

### Changed

- **npm 公開の認証を長期トークンから Trusted Publishing（OIDC）へ変更した**（`.github/workflows/publish-on-release.yml`）。GitHub Actions が発行する短命トークンで公開するため、`NPM_TOKEN` の管理と失効による公開失敗が無くなる。出自証明（provenance）も自動で付く。
  - Trusted Publishing は npm 11.5.1 以降でのみ利用できるため、公開ジョブでは公開に使う CLI だけ `npm@^11` へ入れ替える。依存の導入とビルドは CI と同じ Node（20.19.0）で行う。
  - パッケージ側に「どの repository のどの workflow から公開できるか」を登録しておく必要がある。

## [0.45.0] - 2026-08-21

**`data-each` の行の中の入力を編集したとき、その編集自身が保護を外して確定した値が消える不具合を修正した版です。** あわせて、原因になりやすい「型の食い違う厳密比較」を開発モードで警告するようにしました。

### Fixed

- **行の中で確定した編集が、そのコミット自身の再描画で失われる問題を修正した**（0.44.1 以前も同じ）。`data-form-list` の行の入力欄は `change` / `input` のコミットで**その行の要素データ**を書き換える。差分更新はそれを「別のレコードが入った再利用行」と見なして行内のユーザー編集の印を解除していたため、**編集するほど保護が外れる**状態になっていた。宣言バインドの評価が要素データと食い違う構成では、印が外れた直後の再評価で評価結果が適用され、確定した編集が画面と収集値から静かに消えていた（バインドデータだけが編集値を持つ、三者不一致の状態）。
  - 典型は行内の FK セレクト。選択肢の `id` は API 由来の**数値**、`name` 付き select の収集値は**文字列**なので、`data-attr-selected="{{opt.id === m.material.id}}"` は選択しても偽のままになる。全 `option` の選択が外れて先頭の空 `option` へ戻り、`required` を付けていなければ空の FK が送信されていた。`data-attr-checked` のチェックボックスでも同じことが起きていた。
  - 差分更新は印を解除しないようにした。解除は供給の側（`Core.setBindingData()`・`Form.reset()`・行への `data-{event}-copy`）が自分の操作の時点を基準に行う（仕様「ユーザー編集と宣言バインドの権威」へ明記）。0.30.0 で `data-{event}-bind` について直した「その編集自身が保護を外す」問題と同じ形が、`data-each` の経路に残っていた。
  - あわせて、行への `data-{event}-copy` が要素データを変えた場合も、コピー先の行の印を書き戻しの側で解除するようにした（従来は差分更新に頼っていた）。宣言バインドで値が決まる欄は行データ由来の書き戻しの対象外なので、コピーが届く経路は印の解除と再評価だけである。
- **行への `data-{event}-copy` が、コピーしていないキーの編集を巻き戻す問題を修正した**（0.44.1 以前も同じ）。コピー先が編集可能な行のとき、その行の編集の印を丸ごと解除していたため、コピーの対象外のキーまで宣言バインドの評価結果へ明け渡していた。行内の FK セレクトを選んだ後に同じ行の別の欄を確定させると、コピーが `flag` だけを書いたのに選択が空へ戻る、という形で現れる。解除する範囲を「書き戻す要素データと画面の状態が食い違うキーに属する入力欄」へ絞った（仕様「編集可能な行への書き込み」）。コピーしたキーは値が変わるため従来どおり届く。
  - 行操作（`data-{event}-row-add` / `-row-remove` / `-row-prev` / `-row-next`）では、`data-each-key` が無いときに**別のレコードを受け取る行**の印を解除するようにした（従来は差分更新が解除していた）。対象の行は、DOM の並び順ではなく行が保持しているリストキー（差分更新が行の再利用に使う識別子）で特定する。キーを指定している場合はレコードがキーと一緒に移動するため解除しない。
  - `data-poll` の応答や `data-{event}-bind` の行への書き戻しでも、行の要素データが変わっただけで印が解除されることが無くなった（どちらも仕様上は「解除しない」更新）。

### Added

- **型の食い違う厳密比較を開発モードで警告するようにした**（仕様「`data-attr-*`」）。`{{opt.id === m.material.id}}` のように `===` の両辺の型が違うと、値が同じでも比較は必ず偽になる。`data-attr-selected` / `data-attr-checked` では「選択やチェックが付かない」、その他の `data-attr-*` では「属性が消える」という形でしか現れず原因に辿り着けないため、属性名・テンプレート・両辺の型を名指しで報告する。報告するのは「単体のプレースホルダが単一の `===` の比較（`&& 追加` が続く形を含む）で偽になった」「両辺に未解決参照が無い」「型が違い、緩い比較なら真になる」をすべて満たす場合だけで、同じ宣言は一度だけ報告する。

### Documentation

- **FK セレクトで型を揃える必要があることをガイドへ追記した**（ガイド「レシピ: `name` 付き入力で「参照スコープ」と「書込スコープ」が違うとき」）。参照キーと書込キーを揃えても型が食い違えば厳密比較は偽になること、対処（`data-attr-selected` を使わない推奨①、`data-value-type="number"`、式の中で型を揃える）を載せた。
- 仕様「ユーザー編集と宣言バインドの権威」の解除表を、差分更新が解除しない前提へ書き換えた。行操作での解除と、`data-{event}-copy` が要素データの変化に関わらず解除することも明記した。

## [0.44.1] - 2026-08-18

**他の項目から算出した値を入力欄へ入れたとき、その欄がタブ移動の行き先になっただけで算出結果に追従しなくなる不具合を修正した版です。** 挙動が変わるのは `readonly` の入力欄だけで、編集できる欄の保護は従来どおりです。

### Fixed

- **`readonly` の入力欄が、フォーカス中は宣言バインド（`data-attr-value` / `value="{{式}}"`）の評価結果に追従しない問題を修正した**（0.44.0 以前も同じ）。同じフォームの他の項目から算出した値を入れる構成で、**Tab の移動先がその算出欄になっている**と、入力元を確定した瞬間に算出欄へフォーカスが移るため、値が更新されないまま残っていた（`value` 属性だけが更新され、`element.value` と送信値は古いまま）。次にどこか別の項目を変更するまで反映されないため、「1 リフレッシュ遅れ」に見える。その欄にフォーカスを置いたままなら、いつまでも古い値のままになる。
  - 原因は、フォーカス中の要素への再適用を止める保護が `readonly` の欄にも掛かっていたこと。この保護は**利用者の未コミット入力を守る**ためのもので、打鍵で値が変わらない `readonly` の欄には守るべき入力が無い。それでいて `readonly` の欄は `disabled` と違い**タブ移動の対象になる**ため、算出欄が保護に掛かりやすかった。
  - `readonly` の `<input>` / `<textarea>` を保護の対象外にした。フォーカス中でも、確定済みの編集の印があっても評価結果を反映する（仕様「`data-attr-*`」へ明記）。編集できる欄の保護は変えていない。
  - 仕様「ユーザー編集と宣言バインドの権威」は以前から「導出値を欄に入れたい場合はその欄を `readonly` にする」と案内していたが、**この保護のために案内どおりに動かなかった**。あわせて `type="hidden"` の欄（利用者が編集できずフォーカスも当たらない）を使う形も明記した。

### Documentation

- **他の項目から算出した値を送信データに載せる書き方を追加した**（ガイド「他の項目から算出した値を送る（`readonly` / `type="hidden"`）」）。算出欄は `readonly` か `type="hidden"` にすること、普通の入力欄にすると操作中は追従しないこと、`<select>` には `readonly` が無いことを載せた。

## [0.44.0] - 2026-08-17

利用画面からの要望 2 件（表示しない項目を型どおり送る手段、バインドキー名の使い分けの明記）に対応し、リセットで `data-fetch` の結果が失われる不具合を修正した版です。**既存の画面の挙動が変わるのは、`<form>` でない要素をリセットしたときに対象の要素を DOM から出し入れしなくなる点だけです**（リセット後の入力値は従来と同じ）。

### Added

- **`data-value-type` を追加した。** 入力欄の**収集値の型**を宣言する（`boolean` / `number` / `string`）。`input.value` は常に文字列のため、利用者に見せない項目（別の画面から引き継いだ真偽値など）を `type="hidden"` へ載せると、API が真偽値・数値を期待していても文字列で送られていた。宣言した型は収集値・バインドデータ・`data-store` の保存値・送信ボディのすべてに現れる（仕様「`data-value-type`」）。
  - 真偽値のために「表示しないチェックボックス」（`type="checkbox" value="true"` を `class="d-none"` で隠す）を置く回避が不要になる。
  - 判定できない値は `null`（`boolean` は空文字・`"1"` / `"on"` など、`number` は `type="number"` と同一規則）。**未入力を `false` として送らない**ため。
  - 正規化は `type="number"` と同じく DOM の値を読むすべての経路で行う（原則「収集は DOM を真とする」）。`type` より宣言が優先される。
  - `boolean` を宣言した欄では、`data-attr-value` / `value="{{式}}"` の評価結果が `false` でも属性削除にせず `"false"` を書く（`false` は「値が無い」ではなく送信すべき値のため）。
  - 対象は値を持つ入力（`<input>` のうち `checkbox` / `radio` / `file` を除くもの、`<textarea>`、単一選択の `<select>`）。それ以外へ宣言した場合は無視し、開発モードで警告する。
  - 宣言しない限り従来どおり（後方互換）。

### Fixed

- **`data-{event}-reset` / `-reset-before` と `data-{event}-bind` を同じバインドホストへ向けると、そのホストへ `data-fetch-bind` で寄せた取得結果が失われる問題を修正した**（0.43.1 以前も同じ）。原因は、`<form>` でない要素のリセットが**対象の要素を一時的な `<form>` へ移して `form.reset()` を呼び、元の位置へ戻していた**こと。要素が DOM から外れた時点でフラグメントと実行時のバインドデータが破棄され、同じ操作の後段の書き込み（`data-{event}-bind`）が空のバインドデータを土台にするため、`data-bind` 属性が全置換されて他のキーが消えていた。URL が同じ `data-fetch` は実行シグネチャが変わらないため再取得されず、参照側の式は未解決参照のまま復帰しない（権限判定の式が常に偽になり、権限があるのに入力欄が読み取り専用のままになる、など）。
  - リセットは**対象の要素を DOM から出し入れしない**ようにした。`<form>` 以外の要素では、DOM の構造を変えずに配下の入力欄を HTML 仕様のリセットと同じ既定値（`defaultValue` / `defaultChecked` / `defaultSelected`。既定の選択が無い単一選択の `<select>` は先頭の選択できる `<option>`）へ戻す。配下の `<form>` は従来どおり `form.reset()` で初期化し、`reset` イベントも発火する（仕様「`data-{event}-reset`」へ明記）。
  - `requestAnimationFrame` の実装差で破棄と書き込みの順序が入れ替わるため、**実ブラウザでのみ**現れる不具合だった（jsdom では再現しない）。報告どおりの最小構成を実ブラウザの E2E で固定した。
  - 副作用として、リセットでフォーカスが外れる・`data-enhance` の外部ウィジェットが破棄されるといった従来の巻き込みも無くなる。

### Documentation

- **`data-fetch-arg` と `data-fetch-bind-arg` の使い分けを明記した。** 推奨は `data-fetch-arg` で、`data-fetch-bind-arg` は同義の別名（**非推奨**。両方ある場合は `data-fetch-arg` を採用）。**キー名を指定するとバインド先の他のキーは保持される**ため `-bind-merge` は不要（併記しても無視される）。**キー名を指定しない bind は全置換**で、別の `data-fetch` が寄せたキーが消え、そのフェッチは再取得されないことも明記した。`data-fetch` の関連属性一覧に載っていなかった `-bind-merge` / `-bind-append` / `-bind-transform` も補った。

## [0.43.1] - 2026-08-06

**フォーカスがボタンへ移らない環境で、クリアが効かない不具合を修正した版です。** 挙動が変わるのはこの経路だけで、仕様の変更はありません（実装が仕様に反していました）。

### Fixed

- **欄から出ずに打鍵した直後にクリアを押すと、その値が初期化されない問題を修正した**（バージョン非依存）。`data-{event}-reset` / `-reset-before` を押した後、別の欄へ移った時点で初めて `change` が発火する環境（Safari の `<button>` のクリック、スクリプトからの `click()`）で起きる。**編集していない他の欄まで初期化が見送られ**、クリアが効かなかったように見える。収集値にも古い条件が残るため、そのまま検索・送信すると画面に出ていない条件で絞り込まれる。
  - 原因は、`change` が**既存の編集をより新しい通番で打ち直していた**こと。編集の時点は値が変わった時点（打鍵）だが、`change` はフォーカスを外すまで発火しないため、打ち直すと「クリアの要求より後の編集」に見え、クリアが保護対象として避けてしまう。
  - 直前の `change` より後に打鍵があれば、**その打鍵の時点**を編集の時点とするようにした（仕様「ユーザー編集と宣言バインドの権威」へ明記）。打鍵の無い `change`（外部ライブラリが `<select>` の値を差し替えたときなど）は従来どおりその時点を編集として記録する。
  - あわせて、双方向コミットが運ぶ値の権威を**経路ごとにその編集の時点**で判定するようにした（`editedPaths`）。フォーム全体の収集値を 1 つの通番で主張していたため、リセットより前の編集がリセットより後の権威を得ていた。
  - コミットの入力欄への書き戻しも、初期化と突き合わせる基準を「呼び出しの時点」から**「その入力欄の編集の時点」**へ改めた（仕様「`data-{event}-reset`」へ明記）。呼び出しの時点で比べると、リセット前の DOM を読んだ値が「リセットより後に始まった更新」として書き戻され、クリアした値が復活していた。判定は入力欄ごとなので、リセットより後の編集と、リセット後に始まった通常のコミットには影響しない。
  - 報告のタイミング（同一タスク・`setTimeout(0)`・`requestAnimationFrame` 1 回後・2 回後）すべてを実ブラウザの E2E で固定した（同一タスクは 20 反復）。リセットの各段の切れ目に割り込ませる単体テストも追加した。

## [0.43.0] - 2026-08-06

利用画面からの要望 1 件（履歴を置き換える遷移）に対応し、リセットに重なった入力が消える不具合を修正した版です。既存の画面の挙動が変わる変更はありません。

### Added

- **`data-{event}-redirect-replace` を追加した。** 履歴項目を**置き換えて**遷移する（`location.replace()` 相当）ため、遷移前のページは履歴に残らない。申込の確定のように一度きりの操作を終えた画面が履歴に残ると、完了画面から「戻る」で到達して同じ操作をもう一度実行できてしまう（申込 API が 2 回送信される）。従来は画面の宣言では止められず、履歴復元では初期スキャン・保存値の復元・再評価のいずれも走らないため `data-if` / `data-{event}-if` でも防げなかった。宣言 1 つでその経路そのものを無くせる。
  - 遷移先の評価タイミング（遷移直前）・`{{式}}` の扱い・処理順（20）・`data-{event}-redirect-return-param` の適用は `data-{event}-redirect` と同じで、違いは履歴の扱いだけ（仕様「`data-{event}-redirect-replace`」）。
  - `data-{event}-redirect` と**両方を宣言した場合はこちらを採用**し、`Log.warn` で報告する。どちらを優先するかを宣言側が選べる仕様にはしていない。
  - `data-{event}-history`（処理順 19）とは**併用しない**。置き換えの対象はその時点の履歴項目なので、`data-{event}-history` が先に追加した項目を置き換えるだけになり、**遷移前のページは履歴に残る**（履歴から外す目的は達成できない）。実ブラウザの E2E でこの注記を固定した。
  - フェッチを伴わない宣言だけ（`<button data-click-redirect-replace="/next.html">`）でも動作する。

### Fixed

- **クリア（`data-{event}-reset` / `-reset-before`）と同一タスクで別の欄へ入力すると、宣言バインドを持つ欄でその入力が消える問題を修正した**（0.41.4 以前も同じ）。リセットが冒頭でユーザー編集の印を解除するとき、解除範囲を**呼出時点の最新**にしていたため、クリックの後・リセットの開始前に打った文字の印まで消えていた。印が無くなると末尾の再評価（`Core.evaluateAll()`）が宣言バインドの評価結果でその文字を上書きする。
  - 解除範囲を**リセットの操作の通番まで**に限った。仕様「ユーザー編集と宣言バインドの権威」が「供給は、その供給を起こした操作が起きた時点までの編集を解除し、それより後の編集は残します」と定めているとおりの扱いで、他の供給（`Core.setBindingData()`）と同じ規則になる。仕様の変更はない（実装が仕様に反していた）。
  - 宣言バインド（`value="{{式}}"` など）を持たない欄では起きないため、同じ画面でも欄によって残る・消えるが分かれていた。

## [0.42.0] - 2026-08-06

第三者による評価で挙がった指摘を検証し、実在した不具合 5 件を修正した版です。うち 1 件は式評価の遮断を素通りできる問題（計算プロパティ名から `constructor` へ到達し、任意コードの実行まで成立することを実測で確認）で、残りは保存・送信の内容が画面と食い違う経路（二重送信、`data-form-detach` の無効化、チェックボックス群の収集と保護）です。

**次の 3 点は既存の画面の挙動が変わります。** `type="number"` が数値として採用する文字列を HTML の数値文法に限定したため、`"0x10"` は `16` ではなく `null` になります（画面に出ていない値が送信される状態の解消）。`click` 手続きのロックは応答が返るまで保持されます。コンテナへ付けた `data-form-detach` は配下すべてに効きます。

あわせて、仕様書の空白 8 件を人間の判断で埋め、テストの規則へ「足した行は、外すと落ちるテストで必要性を確かめる」を追加しました。仕様参照と文書内リンクの検査も常時実行に変えています。

### Fixed

- **送信中に同名チェックボックス・ラジオを操作すると、応答の反映で選択が壊れる問題を修正した**（バージョン非依存）。編集を保護する収集（`Form.getValuesEditedAfter`）が欄ごとに値を出していたため、3 つ選択済みのうち 1 つを操作した瞬間に「その 1 つだけが残った集合」が保護値になり、応答の反映で選択が潰れていた。チェックを外す操作は記録されないため、応答で復活していた。
  - 群は**群単位で**保護するようにした（仕様「反映待ちの間に起きた変化」へ追記）。群のいずれかの欄が要求より後に操作されていれば、その群の現在の選択集合をそのまま保護する。選択を 0 個にする操作も保護の対象。
  - あわせて、群の選択集合は「1 つのキーに対する完全な値」として応答データへ丸ごと重ねるようにした。位置合わせで要素ごとに混ぜると、応答に残っていた選択が重複して現れる（`["c"]` の保護が `["c","c"]` になる）。`data-form-list` の行の配列は従来どおり位置合わせで重ねる。
  - 群の範囲は**収集値の同じ階層**（`data-form-list` の行・`data-form-object`・最近傍のフォーム）に限る（仕様「反映待ちの間に起きた変化」へ追記）。範囲を取り違えると、行ごとに同名のチェックボックスを並べた表で、ある行の操作が他の行の選択を書き換えてしまう。収集の対象外の部分木（`data-form-detach`・非表示分岐）の欄は群に含めず、群の同一性は `name` 属性ではなく収集キー（`data-form-name` を含む）で判断する。

- **保存ボタンを素早く 2 回押すと POST が 2 回飛ぶ問題を修正した**（バージョン非依存）。`click` 手続きの多重実行防止ロック（`disabled` の付与と内部マーカー）が、フェッチの**応答が返る前に**解けていた。クリック直後の同期フレームでは効いているため、同期的な連続クリックは防げていたが、1 タスク境界を越えたあとの 2 度目のクリックは通ってしまい、重複送信になった。
  - 原因は、手続き本体が `async` 関数の `try` 内で Promise を `return` していたこと。この形では、返した Promise が解決する前に `finally`（ロック解除）が走る。ロックを保持したまま `await` する `data-{event}-run` の経路とは扱いが食い違っていた。
  - フェッチと反映を `await` してから戻すようにした（仕様「`data-click-no-disabled`」の「`click` 手続きの実行中は起点要素に `disabled` 属性が付与され、二重実行を防ぎます」）。フェッチを伴わない `click`（`data-click-reset` / `data-click-copy` など）も反映の完了までロックを保持する。
  - 挙動の変化: 応答が返るまでボタンは押せないままになる（従来は 1 タスク境界を越えた時点で押せていた）。通信が返らない間は押せないため、待たせたくない操作には `data-click-no-disabled` ではなくボタンを分ける設計を検討する。

- **計算プロパティ名から禁止プロパティへ到達できる問題を修正した**（バージョン非依存）。式の構文検証は文字列リテラルのトークンを 1 個ずつ照合するため、`obj["con" + "structor"]` のように**式で組み立てた名前**を検出できず、`constructor` / `__proto__` / `prototype` へ到達できた。`(async y=>y)["con"+"structor"]("…")()` の形で `AsyncFunction` を得ると、任意コードの実行・`Object.prototype` の汚染・`fetch` などのグローバル到達まで成立することを確認した。
  - 加えて、文字列リテラルを基点にした `""["constructor"]` は `[` を配列リテラルと誤って分類していたため、名前を組み立てずそのままでも素通りしていた。
  - 対策は 2 つ。(1) 文字列リテラルもメンバーアクセスの基点として分類する。(2) 計算プロパティ名を評価時に検査し、禁止プロパティ名なら名前を `undefined` へ差し替える書き換えをコンパイル時に挿入する（仕様「評価メカニズム」のレイヤー 7 として追記）。(2) は名前の作り方（連結・`String.fromCharCode`・`join`・Unicode エスケープ）に依存せず遮断する。
  - **到達には、式のテキストへ攻撃者のデータが届く必要があります。** `data-bind` の値として入る入力は従来どおり安全側です。
- **`data-form-detach` が効かず、除外したはずの入力値がバインドデータと送信ボディへ載っていた問題を修正した**（バージョン非依存）。仕様「`data-form-detach`」は「バインディングから除外します」「`getValues()` で取得されない」と定めているが、収集（`Form.getPartValues`）に判定が無く、書き戻し側の判定も `getAttribute` で行っていたため**属性値を省略した `data-form-detach` を見落としていた**（省略形は空文字を返すため「detach していない」と判定される）。送信しないつもりのパスワード欄の値が送信ボディに入るため、影響は表示だけに留まらない。
  - 収集側に判定を追加し、書き戻し側の判定を `hasAttribute` に改めた。すぐ上の `data-form-list` は同じ誤りを避けるため `hasAttribute` を使っており、その理由もコメントに書かれていた（同じ種類の誤りが別の属性で残っていた）。
  - この不具合は E2E（`data-form-detach` のデモ）が負荷によって落ちる原因でもあった。再描画が照会より先に届くかで勝敗が変わっていたため揺らいで見えていた。修正後は 15 回反復で 15 回合格する（修正前は 3 回）。
  - **コンテナへ付けても効かない問題も同時に修正した。** 判定が `name` を持つ要素自身に限られていたため、コンテナへ付けても配下の入力欄が収集・書き戻しされていた。配下すべてを収集と書き戻しの対象から外すようにした（仕様「`data-form-detach`」へ追記）。確認用の再入力欄などを 1 箇所の宣言でまとめて切り離せる。
  - 非表示分岐（`data-if` が偽）との併記でも、detach した欄のキーをバインドデータから落とさないようにした。detach した欄はバインディングの一部ではないため、非表示分岐の除外（仕様「`data-if-false` 分岐とフォーム送信」）の対象にならない。条件式のスコープでも、収集されない欄の宣言でバインドデータの値を隠さない。
- **`data-form-list` を併記した同名チェックボックス・ラジオが値を集めていなかった問題を修正した**（バージョン非依存）。チェック済みでも `[null, null, …]` のように未チェック相当の値が並び、選択内容が送信・保存されなかった。内部値を読んでいたためで、チェック状態と送信値は DOM から読むよう改めた（仕様「収集は DOM を真とする」）。あわせて未チェックの欄は詰め、0 個のときは `[]` にする（仕様「同名チェックボックス・ラジオの収集値の形」）。

### Changed

- **同名チェックボックス・ラジオの収集値の形を仕様へ明記した。** `name` のみのときは 0 個で `null`・1 個でスカラー・2 個以上で配列（従来どおり）、`data-form-list` を併記したときは選択数によらず常に配列。サーバ側の型を配列へ固定したい場合の宣言方法として使えます。
- **`type="number"` の入力で数値として採用する文字列を、ブラウザが受け付ける形に限定した。** 従来は `Number()` に通るものをすべて数値にしていたため、`"0x10"` が `16`、`"  12  "` が `12` になり、**画面には出ていない値が送信される**状態だった（ブラウザはこれらを空表示にする）。受理するのは省略可の `-`・数字列・省略可の小数部・省略可の指数部（先頭が `.` の小数も可）で、`"+5"` / `"5."` / `"1_000"` / 前後に空白のある数字 / `Infinity` / `NaN` は `null` になる。
- **`haori:eachupdate` の `detail` に `total` を仕様へ追記し、リストキーが重複したときの保証範囲を明記した。** `added` / `removed` はキーの集合なので重複時は正確にならず、`order` と `total` は行の並びと行数のとおり。行単位の増減が必要な場合は `haori:rowadd` / `haori:rowremove` を使う。

- **式評価のセキュリティの前提を仕様と README へ明記した。** 式のテキストは開発者が書くコード（信頼境界の内側）であり、遮断は事故を難しくする多層防御で、悪意ある式を防ぐ境界ではないことを「XSS対策」の脅威モデルとして追記した。HTML エスケープが式のエスケープではないこと（`&#39;` は属性値の解析時に `'` へ戻る）、CSP に `unsafe-eval` が必要であることも明記した。あわせて「セキュアな式評価」「セキュリティファースト」という表現を、実際に境界として機能している対策（表示の自動エスケープ、同一オリジン検証）の記述へ改めた。
- **`click` 手続きの「実行中」の範囲を仕様へ明記した。** フェッチを伴う手続きでは応答とその反映が終わるまで、伴わない手続きでは反映が終わるまでロックを保持することを「`data-click-no-disabled`」へ追記した。
- **`haori:bindcomplete` を仕様へ追加した。** 手続きによるバインドの反映と、対象配下の再評価（`data-if` の表示切り替え・`data-each` の行生成）が終わった後に、バインド先の要素で発火することを明記した。リスナーの中で行数や表示状態をそのまま読めるため、描画キューの完了を自分で待つ必要がない。対象は `data-{event}-bind` / `-bind-arg` に加え、**バインド先を指定しない `data-fetch` / `data-{event}-fetch`**（応答を自要素へバインドするため、その要素で発火する）。`Core.setBindingData()` を直接呼んだ場合は発火しない（`haori:bindchange` を使う）。行の中から起動された処理の書き戻しは待たないことと、行として解決できなかった場合の扱いも明記した。
- **`data-load-*` が `data-if` の表示でも発火することを仕様へ明記した。** 非表示から表示へ遷移した時点で 1 回実行する（表示のままの再評価では発火せず、いったん非表示へ戻って再表示されると改めて 1 回）。表示処理は手続きの完了を待たない。ネイティブの `load` が起きないボタンや `<div>` でも、条件で出し入れするパネルやタブを**開いたときの**初期化を宣言だけで書ける。**初期表示は遷移に当たらない**（最初から表示されている要素では発火せず、読み込み時に取得したい場合は `data-fetch` を使う）ことも明記した。

## [0.41.4] - 2026-08-05

回帰が繰り返される構造への対策として、不変条件の常時検査と入力手段の網を足した版です。その網が**報告される前に**見つけた不具合 1 件も直しています。

### Fixed

- **リセットの途中に打った文字・貼り付けた値が消える問題を修正した**（バージョン非依存）。`data-{event}-reset` を押してから完了までは非同期の段が続くが、その途中で `change` を伴わない入力（打鍵の最中、貼り付け、IME 確定）をすると、その値が画面からも収集値からも消えて欄が空になる。クリックから 0〜5 タスク境界後のいずれでも再現する。`change` を伴う編集は残っていたため、非 `change` の入力だけが落ちていた。
  - 原因は、リセットの 4 段目が呼ぶネイティブの `form.reset()`。DOM を直接書き戻すため、入力欄ごとの保護判定（編集の通し番号）をまったく経由しない。
  - ネイティブのリセットの直前に「要求より後に編集された欄」の状態を控え、直後に戻すようにした（仕様「反映待ちの間に起きた変化」の「反映を要求した時点より後の編集は…保護します」）。内部値は戻さない（内部値をバインドデータより先に進めない規則のため）。戻した値はリセットの最終段が収集してバインドデータへ載せる。

### Added

- **不変条件の常時検査へ I5「内部値はバインドデータより先に進まない」を追加した**（テスト基盤）。仕様「収集は DOM を真とする」が禁じている状態（バインドデータには載っていないのに内部値だけが新しい）を、すべての待機点で検査する。**0.41.2 のコードに対しては、報告 AG の回帰テストの中で落ちる** ——報告 AJ は作り込んだ時点で捕まる。除外はすべて仕様の記述に対応させてある。
- **入力手段の軸を網羅したテストを追加した**（`tests/input-method-authority.test.ts`、54 件）。`change` を伴う編集・打鍵・貼り付けと IME 確定・イベントを伴わない代入の 4 種を、供給手段 3 種と順序 2 通り、待機の有無 2 通りで組み合わせる。報告 AA・AG・AJ はいずれも**値の入り方**が軸で、供給手段の網だけでは別の入り方から同じ規則が破れていた。上のリセットの不具合はこの網が初回の実行で検出したもの。

### Changed

- **`data-bind` 属性の書き換えについて、要求した時点を仕様へ明記した。** 監視（`MutationObserver`）が変更を観測した時点が要求時点であり、同じマイクロタスクの中で行われた編集は「要求より前の編集」として供給が上書きする。属性へ代入した瞬間は観測できないためで、利用者の打鍵は必ず別のタスクで起きるため実際の操作は該当しない。
- **リセットと編集の関係を仕様へ明記した。** リセットを要求した後の編集はリセットを越えて残り、`change` の発火を待たないことを「`data-{event}-reset`」へ追記した。

## [0.41.3] - 2026-08-05

0.41.2 で作り込んだ回帰の修正版です。貼り付けや IME 確定のように打鍵を伴わない手段で入れた値が、行への書き戻しで消えていました。

### Fixed

- **打鍵を伴わない手段で入れた値が、行への書き戻しで消える問題を修正した**（0.41.2 で作り込んだ回帰。0.41.0・0.41.1 では起きない）。入れ子の `data-form-list`（行の中の行）の内側を編集した後、外側の行のテキスト入力へ**貼り付け・IME 確定・スクリプトからの代入**で値を入れると、その値が収集されず、次の書き戻しで入力欄からも消える。必須欄が空のまま検証で止まるため、利用者からは「入力したのに消えて進めない」状態になる。
  - 原因は、0.41.2 で報告 AG（反映待ちの書き込みが打った文字を消す問題）を直したときに、編集の通し番号の発番と一緒に**内部値の同期**（DOM → 内部値）を `input` の経路へ入れたこと。値がバインドデータへ載るのは `change` の双方向コミット以降なので、`input` から `change` までの間は「バインドデータには載っていないのに内部値だけが新しい」状態になる。仕様「収集は DOM を真とする」がこの状態を禁じており、続く逆方向同期が古いバインドデータと不一致とみなして入力欄を上書きすることも同節に書かれていた。
  - **`input` では通し番号の発番だけを行い、内部値は同期しない**ようにした。内部値を DOM から取り込むのは、値がバインドデータへ載る契機（`change` の双方向コミット、`data-{event}-form` の送信、`data-input-*` を宣言した要素の手続き）と同じ時点だけである。
  - **0.41.2 で直した挙動は維持している。** 反映待ちの書き込みからの保護は通し番号だけで成立し、収集は DOM を真として読むため、収集値も通し番号だけで正しくなる。同期の 1 行は不要だった。
  - 打鍵では消えにくかったのは偶然である。打鍵は 1 文字ごとに通し番号を発番するため、書き込みの要求より後の打鍵が書き込みを見送らせる。1 回の `input` で値が確定する入力手段では、その追い越しが起こらない。

### Changed

- **内部値とバインドデータの関係を仕様へ明記した。** 仕様「収集は DOM を真とする」へ、通し番号の発番が内部値を進めないこと（進めると何が起きるか）を追記し、「ユーザー編集と宣言バインドの権威」「イベント属性」の該当箇所も同じ規則へ揃えた。

## [0.41.2] - 2026-08-05

外部ライブラリが入れた値の書き戻しが、フォーカス直後に打った文字を消していた問題を修正した版です。打鍵を `change` の発火前から編集として扱うようにしました。

### Fixed

- **反映待ちの書き込みが、その後に打った文字を消す問題を修正した**（0.39.1 以前から存在。0.41.0 で頻度が上がった）。外部ライブラリ（郵便番号からの住所補完など）が値を入れた欄をクリックし、**その 25 ミリ秒以内に打鍵すると打った文字が消える**。実測では 20 反復のうち 13 件で欠落し（「千代田1-1」が「千代田」「千代田-1」「千代田1」になる）、書き戻しはクリックから 17〜25 ミリ秒後に着弾していた。利用者はクリックから打ち始めるまで通常 100 ミリ秒以上かかるため実操作では踏みにくいが、打鍵の速い自動テストでは頻繁に踏む。
  - 原因は、打鍵を「利用者の編集」として記録するのが `change`（フォーカスを外した時点）と、`data-input-*` を宣言した要素の `input` に限られていたこと。反映待ちの書き込みを見送るかどうかは編集の通し番号で判定するため、宣言の無い入力欄では打鍵中に通番が上がらず、要求より後の打鍵が「要求より前」と同じ扱いになっていた。
  - **`data-input-*` のオプトインが決めるのは手続きを起動するかどうかだけ**とし、編集の記録（内部値の同期と通番の発番）は宣言の有無に関わらず打鍵ごとに行うようにした。これにより「反映を要求した時点より後の編集は保護する」（仕様「反映待ちの間に起きた変化」）が打鍵中にも働く。
  - 手続きの起動条件は変えていない。`data-input-*` を宣言していない入力欄の打鍵では、従来どおり双方向コミットも収集も走らない。
  - 要求より**前**の編集は、従来どおり明示的な供給が上書きする（供給が権威）。
  - 上書きが起きるのは、供給の内容が打鍵より前の値である場合に限る。収集は DOM を真とするため、収集が打鍵より後に走れば供給値も打鍵後の値になり、書き戻しても値は変わらない。
  - 書き込みの直前に DOM の値の変化を見て見送る方法は採らなかった。`<select>` は `option` の増減で `element.value` が動くため編集と誤判定し、候補が揃ってからの載せ直し（0.39.x）が効かなくなる。

### Changed

- **打鍵が編集として扱われる範囲を仕様へ明記した。** 仕様「イベント属性」へ `data-input-*` のオプトインが手続きの起動だけを決めることを、「ユーザー編集と宣言バインドの権威」「反映待ちの間に起きた変化」へ印が打鍵ごとに付くことを追記した。

## [0.41.1] - 2026-08-04

`scroll-behavior: smooth` を指定したページで、画面外の入力欄の検証メッセージが表示されなかった問題を修正した版です。スクロールの挙動（指定・向き・最終位置）と `invalid` イベントの発火回数は変えていません。

### Fixed

- **画面外の入力欄で検証に失敗したとき、ネイティブの検証 UI（バブル）が表示されない問題を修正した**（バージョン非依存）。`scroll-behavior: smooth` を指定したページで起きる。`reportValidity()` を先に呼び、その後でスクロールしていたため、バブルが画面外の位置に固定されたまま要求され、ブラウザがアンカーを見失って表示を取り消していた（実測: 呼び出し時点の入力欄の `top` が -2185、その後 780 ミリ秒かけてスクロール）。「必須欄が空なのに何も表示されずに止まる」状態になり、原因が分からない。
  - 画面外にある場合は、**先にスクロールし、スクロールが止まってから**検証 UI を表示するようにした。静止は対象の欄の表示位置が変化しなくなったことで判定し、1 秒を過ぎたら静止を待たずに表示する。待機中に別の検証が失敗した場合は、後から始まった検証の欄だけを表示する。
  - **スクロールの挙動は変えていない。** 指定は従来どおり `behavior: smooth` / `block: nearest` で、`data-{event}-scroll-error` を指定した場合の最終位置は修正前と一致する（実測）。即時スクロールへ切り替える方法（`invalid` で `scroll-behavior` を一時的に `auto` にする等）は、スムーズスクロールを無効化してしまうため採らなかった。
  - `invalid` イベントの発火回数は修正前と同じである（先頭の不正な欄に対して、検出フェーズの `checkValidity()` と `reportValidity()` の 2 回）。表示を遅らせるために `reportValidity()` を 2 回呼ぶ方法は、`invalid` が増えるうえ、`preventDefault()` でバブルを抑止しているページの意図を壊すため採らなかった。
  - 画面内に収まっている欄の振る舞いは変えていない（その場で表示する）。`<form>` のネイティブ送信による検証には介入しない。

### Changed

- **検証 UI の表示タイミングを仕様へ明記した。** 仕様「`data-{event}-validate`」へ、画面外の欄では先にスクロールして静止後に表示すること、そのスクロールは `data-{event}-scroll-error` の指定に関わらず行うこと、静止待ちの上限を追記した。

## [0.41.0] - 2026-08-04

0.40.0 の公開後に受けた 3 件の報告のうち 2 件（別配列を繰り返す行リスト、`data-if` で隠した値の残留）を修正し、あわせて仕様書に残っていた空白を人間の判断で埋めた版です。空白を埋める過程で、`data-each-key` の値が重複したときに行が取り違えられる不具合と、交差監視の属性名の誤記も見つかったため同時に修正しています。

### Fixed

- **`data-each` の取得元と `data-form-list` の収集先が別の配列のとき、`data-each-key` を宣言すると行の収集と入力欄の値が失われる問題を修正した**（0.39.2 で発生）。行のリストキーは `data-each` の**取得元**の要素から作る（`data-each-key` は取得元の項目名）のに、それで**収集先**の配列の要素を引こうとしていた。取得元と収集先が別の配列なら、どの行のキーも収集先には無いため対応付けが全滅する。
  - 例: 候補一覧を繰り返して選択結果を別のキーへ集める構成（`data-each="candidates.content"` ＋ `data-form-list="options"`）で `data-each-key="id"` を宣言すると、0.39.2 では収集値が空配列になり（送信・保存から丸ごと消える）、0.40.0 では収集はされるものの入力欄への反映でチェックが外れていた。
  - 取得元と収集先が同じ配列かを**宣言だけ**で判定し（`data-each` の式の経路の末尾が `data-form-list` の名前と一致するか）、別の配列なら**出現順**で対応するようにした。あわせて、この構成では要素データを行の入力欄へ反映しないようにした（要素データは取得元の候補であって入力欄を表さないため、反映すると取得元に無い `name` の欄が空になる）。
  - 取得元＝収集先の構成（0.39.2 で行の挿入・削除のずれを解消した対象）の振る舞いは変わらない。経路として読めない式（関数呼び出しなど）も従来どおりリストキーで対応付ける。
  - **制限（今回は対応しない）**: 取得元と収集先が別の配列の構成では、収集先の配列に保存済みの値があっても、新しく生成された行の入力欄へは復元されない。修正前も取得元の要素データで上書きしていたため同じく空になっており、悪化はしていない。復元が必要な場合は行の入力欄を宣言バインドで組み立てる（仕様の「行の対応付けと `data-each-key`」を参照）。
- **`data-if` で非表示にした入力の値が、収集値の重ね合わせで保存値・送信データに残る問題を修正した**（0.39.2 で発生）。仕様の記述どうしが矛盾していた。`data-if-false` 配下は収集対象から除外され「非表示分岐の値との競合は発生しません」とされる一方、双方向バインディングは「収集値は現在のバインドデータへ**重ねます**（置き換えません）」としていたため、除外されたキーは土台の値のまま残っていた。
  - 例: 契約者区分を法人にして代表者氏名を入力し、一般家庭へ戻すと `ownerName` が残る。契約種別を動力にして力率を入れ、電灯へ切り替えると `powerFactor` が残る。**業務的に誤ったデータが API へ送られる。**
  - 重ね合わせが土台から引き継ぐのは「どの入力欄も表していないキー」だけに限定した（`id`、表示専用のラベル、`data-attr-value` へ渡す送信値など）。`data-if` が偽の分岐が宣言しているキーは、収集値に無ければ落とす。この区別は条件式の評価スコープ（`data-validity` / `data-{event}-if`）が使うものと同じである。
  - 除外されたキーの経路は、双方向コミットで**編集された経路**として扱う。非供給更新は「編集が確定した宛先へは適用しない」規則で棄却されるため、そうしないと削除が権威の解決に阻まれる。除外を引き起こしたのは利用者の編集（分岐の条件を変える操作）そのものである。
  - 落とす単位は、除外された部分木が宣言している**最上位の収集キー**である。`data-form-object` / `data-form-list` に囲まれている場合はそのキーごと落ちる（`data-form-object` 自身は表示されたままで、その配下の宣言がすべて非表示になった場合も同じ）。
  - 落ちるのは**収集が行われた時点**である。分岐を隠す操作そのものの収集は `data-if` の再評価より前に走るため、その時点ではまだ表示中の値を集め、次の収集（送信、別の欄の確定、保存など）で落ちる。表示へ戻す方向も同じで、戻す操作の収集ではまだ落ちたままになり、次の収集で戻る。送信データは押した時点で収集するため、いずれの向きでも送信内容は表示中の分岐と一致する。
- **`data-each-key` の値が配列の中で重複していると、行の表示と行数が配列と合わなくなる問題を修正した**（バージョン非依存）。行と配列要素の対応をキーで引いていたため、同じキーの行がすべて**最後の要素**のデータを受け取り、更新のたびに 1 行ずれた古い値が残っていた。行の残す・取り除くの判定もキーの集合で行っていたため、重複が減ったときに古い行が画面に残り、増えたときは行が足りなくなっていた（配列 4 件に対して行 3 件）。
  - キーは一意である前提だが（仕様「`data-each`」）、重複しても行の数・並び・各行の要素データが配列どおりになるよう、行と要素を**出現順**で対応させた。リストキー自体は変えていないため、収集と入力欄への書き戻し（もともと出現順で正しく動いていた）の振る舞いは変わらない。
  - あわせて、**行への書き込み**（`data-{event}-copy` / `data-{event}-bind` が行要素に解決した場合）が重複キーでは先に一致した要素へ寄っていた問題も修正した。2 行目のコピーが 1 行目のレコードへ入り、画面上も 1 行目の入力欄が書き換わっていた。こちらも同じキーの中で出現順に対応させた。
  - キーの重複を検出したときは、開発モードで項目名ごとに一度だけ警告する。重複するとキーによる行の識別（差分更新での行の再利用、`data-form-list` の行の対応付け、行イベントのキー）が働かないため、指定漏れに気づけるようにした。

### Changed

- **`_poll` を `data-bind` 属性へ書き出さないことを仕様へ明記した。** 実装は以前からそう動いていたが、明記があるのは `_fetch` だけで、`_poll` は `data-store` のミラー（ストレージ側）の規定しかなかった。不変条件 I1（属性ミラー一致）が `_poll` を除外する根拠が仕様に無い状態だったため、`data-poll-state` の節へ追記した。
- **JSON 形式の送信データ属性に書いたテンプレート式の扱いを仕様へ明記した。** 仕様が示す例はパラメータ形式（`page={{page + 1}}&q={{q}}`）だけで、JSON 形式に式を書いた場合の記述が無かった。**JSON の値の位置**（`{"n": {{count}}}`）では評価結果を JSON の値として埋め込み（数値・真偽値・配列・オブジェクトはその型のまま）、**文字列リテラルの中**（`{"s": "id-{{count}}"}`）では文字列にしてエスケープして埋め込むことを、仕様「`data-{event}-data`」へ追記した。実装は以前からそう動いていたが、値の位置の経路にはテストが 1 件も無かった。
- **`data-each-key` の値が一意である必要があることと、重複した場合の扱いを仕様へ明記した。** 仕様「`data-each`」と「行の対応付けと `data-each-key`」へ追記した。
- **交差監視の送信データ属性名を仕様書で訂正した。** 属性一覧が `data-intersect-fetch-data` / `data-intersect-fetch-form` と書いていたが、実装が読むのは `data-intersect-data` / `data-intersect-form` である（`data-{event}-data` / `data-{event}-form` と同じ命名で、`-fetch-` が入るのはメソッド・ヘッダー・Content-Type だけ）。誤った名前で書くと**本文の付かないまま送信される**ことを実測で確認したうえで、正しい名前へ直し、テストで固定した。

## [0.40.0] - 2026-08-04

値の供給（外部からの `data-bind` 書き換え、`Core.setBindingData()`、リセット）と利用者の編集がどちらが勝つかを、呼び出し箇所の規約ではなく構造で決めた版です。**すべての値の変化に発生順の通番と種別を持たせ、各宛先には最後に適用された通番より新しい書き込みだけを適用する**という 1 つの規則へ統一しました。設計は `docs/ja/値の供給と権威解決の設計書.md` を参照してください。

あわせて、`data-bind` 属性へのミラーが `MutationObserver` のループ保護に巻き込まれて取りこぼされる問題（権威の解決とは独立した不具合）も修正しました。**0.39.2 で連続して現れた 9 件の不具合はこれですべて解消しています。**

### Fixed

- **リセットを押した直後に別の値が供給されると、後から来た値がリセットの初期値で潰される問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1927 行の「最後に供給された値が残る」（後勝ち）に反していた。リセットは複数の段に分かれて非同期に進むため、開始が先でも**完了が最後**になり、途中で届いた新しい値をリセットの復元処理が上書きしていた。
  - 例: クリアを押した直後に他ライブラリが `data-bind` 属性を書き換える／`Haori.Core.setBindingData()` を呼ぶと、その値が画面にもバインドデータにも残らず初期値へ戻っていた。
  - リセットを「初期 `data-bind` 宣言の値を供給する 1 つの操作」として位置づけ、**クリックのハンドラ内で通番を発番**して各段の供給に持たせた。宛先へ既に新しい供給が載っている場合、リセットの値は書き込まない。
  - ユーザー編集の通番とリセットの通番を**単一の通番**へ統合した。系統が分かれていると「編集とリセットのどちらが先か」を比較できず、互いを見られないまま別々に判定することになる。
- **バインドデータの更新中に確定した編集が、その更新の書き戻しで巻き戻る問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1928 行の「反映を要求した時点より後の編集は保護する」に反していた。バインドデータの更新は `data-bind` 属性の書き込み（次フレーム）を待ってから入力欄へ書き戻すため、待っている間に入力を確定すると、その編集を更新側の古い値で上書きしていた。さらに巻き戻された内部値を次の入力操作が再収集して確定させるため、誤った値が最終的に残っていた。
  - 例: 一覧の再取得が走っている最中にテキスト入力を編集して離れると、入力した内容が消える。
  - 入力欄ごとに「最後に適用した値の通番と種別」を持たせ、それより古い供給は書き込まないようにした。
- **編集を確定した直後に値を供給すると、画面は供給された値になるのにバインドデータには編集値が残る問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1805 行の「外部からの書き換えは明示的な値の供給として扱う」に反していた。`change` の双方向コミットは非同期に進むため、供給の後にバインドデータへ到達して供給された値を編集値で上書きしていた。送信されるのは編集値なのに画面は供給された値、という食い違いが残る。
  - 例: 入力を確定した直後に他ライブラリが `data-bind` 属性を書き換える／`Haori.Core.setBindingData()` を呼ぶと、画面はその値になるが送信されるのは編集値だった。
- **リセットの直後に確定した編集が、リセットの初期値で消える問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1928 行に反していた。クリアを押した直後に入力を確定すると、リセットの後段の復元処理がその編集を初期値へ戻していた。
  - バインドデータの宛先を**経路単位**（`a.b.c`、行は `data-each-key` のリストキー）にし、変化した経路ごとに「最後に適用された通番と種別」と照合するようにした。双方向コミットは**実際に編集された経路だけ**を編集として扱うため、未編集の欄が後から届く応答を弾くことはない。
- **他ライブラリが `data-bind` 属性を書き換えた直後に `Haori.Core.setBindingData()` を呼ぶと、外部の値が残る問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1927 行の「最後に供給された値が残る」（後勝ち）に反していた。`MutationObserver` は非同期にしか通知しないため、実際には先に起きた外部の書き換えが後の通番を得て権威が逆転していた。
  - 例: 外部の select 拡張などが `data-bind` を書き換えた直後に `Haori.Core.setBindingData()` で値を入れると、入れた値が画面にもバインドデータにも残らなかった。
  - `Haori.Core.setBindingData()` の呼び出しは「呼び出し時点が操作の時点である」と解釈し、保留中の外部書き換えを先に番号付けしてから自分の通番を発番するようにした（DOM イベント起点の手続きと同じ処置）。
- **同じ要素の別の属性を書き換えている最中の更新が、`data-bind` 属性へミラーされない問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 1803 行の「更新のたびに最新の in-memory 値を `data-bind` 属性へミラーする」に反していた。`MutationObserver` による無限ループを避けるため、Haori は自身が書き込んでいる属性への書き込みを行わないが、その記録が**要素ごとに 1 つ**だったため、ある属性の書き込みを待っている間はその要素の**別の属性**への書き込みまで捨てていた。記録を属性名ごとに持つようにした。
  - 例: `data-fetch="/api/{{base}}/{{id}}"` のように URL に式を含む要素では、評価結果を `data-fetch` 属性へ書き込んでいる最中に応答のバインドが走るため、応答が `data-bind` 属性へ載らず、`Haori.Core.getBindingData()` の値と属性が食い違ったまま残っていた。属性を読んで状態を復元する構成（サーバ側レンダリングとの突き合わせ、外部スクリプトからの参照）で古い値が見え続ける。
  - 同じ属性名に対するループ保護は従来どおり働くため、`data-fetch` の二重発火などは起こらない。
  - **同じ属性への内部からの書き込みも捨てないようにした。** 先の書き込みの完了を待ってから改めて反映する（仕様 1945 行の「別の値の反映が要求されたら、後から来た値が載ります」と同じ規則）。値の書き込みは以前からこの形だったが、属性の書き込みだけが捨てる側に残っていた。捨てるのはオブザーバー由来の書き戻し（自分の書き込みのエコー。ここがループの断ち口）と属性の削除（待つあいだに他の経路が書いた値を消してしまうため）だけである。
- **古い値の供給が、まだ何も供給されていない経路まで巻き込んで棄却される問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 755 行の「適用の可否は宛先（入力欄とバインドデータの経路）ごとに、最後に適用された通し番号と種別との比較で決まります」に反していた。経路ごとの判定より**手前**に、要素ごとの粗い判定（その要素へ後の供給が載っていれば呼び出し全体を捨てる）が残っていたため、経路単位の解決へ到達していなかった。
  - 例: 一覧の再取得と検索条件の更新が前後した場合、片方が触っていないキーまで更新されずに残ることがあった。
  - 要素ごとの記録自体はリセットが使うため残している（リセットは値・行・メッセージを消すので、要素全体が宛先になる）。
- **実行時に付与した `data-fetch` / `data-import` が実行されない問題を修正した**（0.39.2 以前から。バージョン非依存）。仕様 2470 行は `<head>` への実行時バインドの手段として「対象要素自身への直接付与」を案内しているが、その付与が効かなかった。属性の反映（内部の属性マップの更新）より前に実行していたため、「宣言がまだ無い」と判断して取得を見送っていた。反映の後に実行するようにした。
  - 例: `document.title` のスコープを実行時に作るために `<title>` へ `data-fetch` を付与しても、何も起きなかった。
  - 宣言済みの要素（初期表示、`data-import` で挿入した部分、`data-each` の行）は従来どおり動く。属性値を書き換えた場合の再取得も従来どおり。
- **入れ子の `data-each` で `data-each-key` の宣言が見つけられず、権威の宛先が添字に退く問題を修正した**（0.39.2 以前から。バージョン非依存）。`data-each` の属性値は**式**なので経路と文字列比較できないが、そのまま比較していた。`data-each-arg="r"` の配下では `r.items` のように上位の行スコープの名前で書かれるため一致せず、リストキーが添字になっていた。宣言を絶対経路へ直してから比べるようにした。
  - 添字で対応させると、並べ替えを「同じ位置の値の変化」と誤って扱う。位置ごとに変化した経路だけが宛先として記録されるため、後から届いた古い供給と混ざり、**誰も供給していない並び**が残ることがあった。

### Changed

- **他スクリプトによる `data-bind` 属性の書き換えを、操作の通番を発番する直前に同期的に取り込むようにした。** `MutationObserver` は非同期にしか通知しないため、「属性を書き換えた直後に利用者がクリックした」場合に、実際には先に起きた外部の書き換えが後の通番を得て権威が逆転していた。`Observer.flushPendingMutations()` が保留中の変更を引き取り、先に番号付けする。
  - 同期で処理するのは `data-bind` 属性の書き換えだけで、ノードの追加・削除やテキストの変更は従来どおり非同期に処理する。同期で処理すると、他ライブラリが同一クリック中に行ったノード削除がその操作より前に適用され、手続きの前提が変わる。
  - 引き取りを行うのは **DOM イベントを起点とする手続き**だけで、`data-load-*` / `data-poll-*` / `data-intersect-*` と非イベント `data-fetch` の自動再評価は従来どおり非同期に取り込む。引き取りはバインドデータの更新まで同期的に進むため、バインドワークの内部から生成される手続きで行うと実行中のワークへ再入する。順序の逆転が問題になるのは「外部が書き換えた直後に利用者が操作した」場合だけである。
- **`Haori.Core.setBindingData()` の第 3 引数以降を、省略可能な 1 つのオブジェクトへまとめた。** `setBindingData(element, data, options?)` となり、`options` は `kind`（供給 / 編集 / 非供給更新）・`sequence`（その更新を起こした**操作の**通番）・`editedPaths`（利用者が実際に編集した経路）・`clearUserEdits`・`skipFragments`・`reentrant`・`reflectToAttribute` を受ける。**第 1・第 2 引数だけで呼ぶ通常の使い方は変わらない。**
  - 第 3 引数以降を位置引数で渡していた場合は書き換えが必要である（`setBindingData(el, data, skip, reentrant, reflect)` → `setBindingData(el, data, {skipFragments: skip, reentrant, reflectToAttribute: reflect})`）。
  - 「どの編集を解除するか」を数値で渡していた引数（`userEditBaseline`）は廃止した。**供給はその操作が起きた時点までの編集を解除し、それより後の編集は残す**という規則で決まるため、呼び出し側が範囲を選ぶ必要がなくなった。
- **`Haori.Core.setBindingData()` で `sequence` を省略したときの「保留中の外部書き換えの同期引き取り」を、バインドワークの実行中は行わないようにした。** 引き取りは同期的にバインドデータの更新まで進むため、ワークの内部で行うと実行中のワークへ再入する。以前は「イベント起点からだけ呼ぶ」という呼び出し側の規約で守っていたが、規約は強制されないため構造で防ぐようにした。順序の逆転が問題になるのは「外部が書き換えた直後に利用者が操作した」場合だけで、その時点でバインドワークが走っていることはない。
- 値を適用してよいかの判定を、**宛先（入力欄と、バインドデータの経路）の 1 か所**（最後に適用した通番と種別の台帳）へ集約した。書き戻しの経路を足したときに判定の足し忘れが起きないようにするためである。
  - あわせて、フェッチ応答の反映とコピーが持つ通番を**その操作**のものへ揃えた。応答が届いた時点で発番すると、飛行中に行われた編集より新しい番号を得てその編集を潰す。外部からは従来と同じ挙動（送信前の編集は応答で更新され、送信後の編集は残る）である。

## [0.39.2] - 2026-08-03

0.39.1 で入った回帰（クリアしても `<select>` の選択が戻る）を解消した版です。あわせて、この種の不具合が単体テストをすり抜けていた原因に対処し、実ブラウザのテストを CI で実行するようにしました。

### Fixed

- **`data-{event}-reset` / `-reset-before` でクリアしても、候補を `data-each` で流し込んだ `<select>` だけがクリア前の値へ戻る問題を修正した**（0.39.1 の回帰。検索条件のクリアが効かず、そのまま検索するとクリア前の条件で送信される）。バインドデータの更新は「`data-bind` 属性の反映 → 入力欄への書き戻し → 再評価（行生成）→ 載らなかった書き込みの載せ直し」を非同期に行うため、呼び出しの後もしばらく DOM を書き換え続ける。入力欄を離れた直後にクリアを押すと、その `change` による双方向コミットがまだ走っており、後段の書き戻しがリセットの途中へ割り込んでいた。リセットは開始時に通番を発番して対象部分木の各要素へ記録し、それより前に始まったバインドデータ更新については入力欄への書き戻しを行わないようにした。
  - 同じフォームのテキスト入力が正しくクリアされていたのは、割り込みの書き戻しの後に `form.reset()` が走る順序に助けられていたためで、`<select>` だけの問題ではなく順序依存の競合だった。0.39.1 で入った「候補が揃った時点での載せ直し」が、この競合を `<select>` で顕在化させていた。
  - 判定は宛先ごとに行い、自フォームへの書き戻し（`Form.syncValues()`）、祖先の更新から `data-form-arg` フォームへの流し込み（`Form.syncAncestorArgForms()`）、候補が揃った後の載せ直し（`ElementFragment.retryUnappliedValueWrites()`）の 3 経路すべてを対象とした。
  - リセットの後に始まった更新（フェッチ応答の反映など）は従来どおり反映される。リセット自身が行うデータの復元・再評価も影響を受けない。
  - 内部値のクリアで、載せ直し待ちの書き込みも併せて破棄するようにした。
- **`data-form-list` の行で 1 か所を編集して確定すると、入力欄に対応しない行のフィールドが失われる問題を修正した**（0.39.1 以前から。バージョン非依存）。双方向コミットは収集値でバインドデータを置き換えるが、収集値は入力欄が表す部分だけなので、行データの表示専用ラベル・`data-attr-value` へ渡す送信値・保存に要る `id` などが消えていた。実害は「行のラベルが編集のたびに空になる」「チェックボックスの送信値が既定の `on` に戻る」など。`data-form-arg` で定めている「土台に収集値を重ねる」規則を、収集値の重ね合わせ全体（`Form.mergeCollectedValues()`）へ広げた。
  - 行（配列）は**出現順**で対応させる。入力欄への書き戻しが同じ規則なので、収集 → 重ね合わせ → 書き戻しで対応がずれない。要素数は収集値に従うため、行の追加・削除もそのまま反映される。
  - 双方向コミット（`change` / `input`）、`Core.changeValue()`、リセット後のコミットの 3 経路へ適用した。
- **行を挿入・削除すると、その位置より後の行の入力欄がひとつずつずれた値になる問題を修正した**（0.39.1 以前から。バージョン非依存）。入力欄への書き戻し（逆方向同期）が行と配列要素を**位置**で組み合わせていた。書き戻しは `data-each` の行生成より**前**に走るため、行を挿入・削除した直後は「配列の要素数と画面の行数が食い違う」状態で走り、挿入なら後続の行が手前の行の値を受け取る。収集は DOM を真とするため、この後に編集を確定すると誤った値が配列へ載る。収集側と同じくリストキーで対応付けるようにした。
  - 例: 3 行（id 1/2/3）の 1 行目で行追加を押すと、id 3 の行の入力欄が id 2 の行の値になっていた。表示専用ラベル・リストキー・配列はいずれも正しく、入力欄だけが崩れる。
  - 対応する配列要素が無い行（これから取り除かれる古い行）は値を触らない。行がまだ無い配列要素は、行の生成時に `Form.syncRowValues()` が拾う（従来どおり）。
  - フェッチ応答の鮮度保護（`Form.getValuesEditedAfter()` の経路）は従来どおり位置合わせで対応付ける。
- **行の削除ボタンを押した直後に別の行を編集して確定すると、残った行が消えた行の値を受け取り、`id` を持たない行が増える問題を修正した**（0.39.1 以前から。バージョン非依存）。収集値の重ね合わせが行を**出現順**で対応させていたため、「配列と画面の行数・並びが一致している」前提に依存していた。行の削除は配列を先に更新して画面を描き直すため、描き直しの前に収集が走るとこの前提が崩れる。`data-each` が行へ付けたリストキーで配列要素へ対応付けるようにした。
  - 例: 3 行（id 1/2/3）の 2 行目を削除し、描き直しを待たずに 1 行目を編集して確定すると、`id` 3 の行が `id` 2 の行の入力値を受け取り、さらに `id` も表示専用ラベルも持たない 4 行目が増えていた。
  - **編集可能な行リストでは `data-each-key` を宣言すること。** 宣言しない場合はリストキーがインデックス由来になるため対応付けは出現順と同じで、行数のずれは解消されるが、どの行が消えたかは判別できない。
  - 配列に無いリストキーの行は取り込まない（行の増減は必ず配列を先に更新するため、配列に無い行は常に古い画面）。
  - `data-each` で描いていない行（静的に書いた行）はリストキーを持たないため、従来どおり出現順で対応する。
  - 収集値をたどって作り直す処理（`File` の正規化）が配列を複製する際に、行の識別情報を引き継ぐようにした。
  - 行の対応付けが出現順へ退いた場合、開発モードで理由ごとに一度だけ知らせるようにした。識別情報は収集した配列そのものを鍵に持つため、途中で配列を複製する処理が増えると黙って退いてしまうため。入力要素へ付けた `data-form-list`（`<input name="tags" data-form-list>`）が集めるスカラの配列と、`data-each` で描いていない静的な行は、出現順が正しい構成なので知らせない。
- **外部から `data-bind` 属性を書き換えても配下が再評価されない問題を修正した**（0.39.1 以前から。バージョン非依存）。監視（MutationObserver）経由の取り込みが内部データの差し替えだけで終わっていたため、`Haori.Core.getBindingData()` と `data-bind` 属性は新しい値を返すのに、画面（テキスト・`data-attr-*`・`data-if`・`data-each` の行・入力欄）は古いまま食い違っていた。取り込みを `Core.setBindingData()` と同じ経路へ載せ、再評価まで行うようにした。
  - スキャン経路（初期表示）は従来どおり。取り込んだ後に呼出側が配下を評価するため、二重に評価しない。
  - 外部からの書き換えは「明示的な値の供給」として扱い、配下の入力欄からユーザー編集の印を解除する。
  - Haori 自身の書き戻しは自己書き込みとして記録済みのため、そのエコーで取り込みが往復することはない（従来の抑止をそのまま使う）。
  - 属性を取り除かれた場合は空のデータを属性へミラーし直さない（取り除いた属性が `{}` として復活し、続く除去 → 取り込み → ミラーが循環するため）。この経路の `haori:bindchange` が発火しない点は従来どおり。
- **`localStorage` / `sessionStorage` の参照が例外になる環境で、画面上のすべての `{{...}}` が評価できなくなる問題を修正した**（0.39.1 以前から。バージョン非依存。`data-bind` の既定値まで空になる）。式評価は「バインド値に危険なホストオブジェクトが紛れ込んでいないか」を照合するため、その一覧を組み立てる際に両ストレージを読んでいたが、参照を try で囲んでいなかった。ここは全式評価の共通経路（`Expression.evaluateDetailed()`）のため、例外がそのまま各評価へ伝わっていた。読めない値は「その環境では入手できない値＝照合する必要も無い値」として候補から外すようにした。
  - `allow-same-origin` の無い `sandbox` iframe や、サイトデータをブロックした状態のクロスサイト iframe では、両ストレージは参照しただけで `SecurityError` になる。
  - `data-store` は同じ状況を以前から正しく処理しており（種別ごとに一度警告して保存・復元だけを止める）、影響は式評価に限られていた。
- **一度も編集していない `data-form-arg` フォームをリセットすると、祖先が所有するレコードへ戻らず空になる問題を修正した**（0.39.1 以前から。バージョン非依存）。編集済みのフォームは、双方向コミットが作ったフォーム自身のコピーを消す過程で祖先のレコードが書き戻されるが、コピーが無いフォームには戻す契機が無かった。再評価の後に、祖先のレコードを入力欄へ流し込み直すようにした。
  - 仕様書が掲げる「リセットは祖先が所有するレコードの内容へ戻す。空にはならない」が、編集していない場合にだけ満たされていなかった。
  - 再評価の後に行うため、候補を `data-each` で流し込む `<select>` でも選択が戻る（前に行うと該当する `<option>` がまだ無く、代入が無視される）。

### Security

- 収集値の重ね合わせで、`__proto__` / `constructor` / `prototype` を読み飛ばすようにした。入力欄の `name` はサーバ側の値から組み立てられることがあり、`__proto__` が現れるとバインドデータのプロトタイプが差し替わっていた（`Object.prototype` の汚染には至らない）。式評価はこれらをバインドキーとして受け付けないため、読み飛ばしても参照できる値は減らない。従来の `Object.assign` も同じ経路でプロトタイプを差し替えており、今回の重ね合わせで悪化したものではない。

### Changed

- 外部からの `data-bind` 書き換えを取り込む際、属性への反映を `Core.setBindingData()` の側に一本化した。従来は共通処理の属性反映と並行し、外部が書いた表記と正規化した表記のどちらが内部の属性マップへ残るかが解決順に左右されていた（実害は確認できていないが、順序依存を残さないため）。
- `Core.changeValue()` の `data-form-arg` 分岐が、生バインドデータを直接書き換えるのをやめて複製するようにした（`Procedure` の双方向コミットと同じ扱い）。直接書き換えると、`Core.setBindingData()` が控える「更新前の値」が更新後と同じ参照になる。
- CI で実ブラウザのテスト（Playwright / Chromium）を実行するようにした。あわせて `npm run test:e2e` を追加した。今回の回帰は単体テスト（jsdom）では再現せず実ブラウザでのみ失敗しており、描画タイミングに依存する不具合を公開前に捕まえるため。
- Playwright の webServer が、CI では直前のビルド成果物をそのまま配信するようにした（`CI` 環境変数で切り替え）。ローカルでは従来どおりビルドしてから配信する。

### Docs

- 技術仕様書の `data-{event}-reset` に、進行中のバインドデータ更新の書き戻しを無効化する手順を追加し、リセットの手順を 6 段階に整理した。通番で判定する 3 つの経路と、候補を `data-each` で流し込む `<select>` で問題が現れる理由も記載した。
- 技術仕様書の「収集は DOM を真とする」に、載せ直しがリセットをまたがないことを追記した。
- 技術仕様書の「祖先所有レコードの流し込み」に、リセットが編集の有無によらず祖先のレコードへ戻すことを明記した。

### Tests

- `tests/reset-late-option-select.test.ts` を追加（7 件、うち 1 件が修正前に失敗）。双方向コミットが進行中でもクリアが効くこと、候補は残したまま選択だけが既定値へ戻ること、テキスト入力も空へ戻ること、リセットの後に始まった更新（自フォーム宛・祖先宛）は従来どおり入力欄へ反映されることを検証する。
- `playwright/reset-late-option-select.spec.cjs` と repro ページを追加（2 件、いずれも修正前に失敗）。実ブラウザでクリア後の `<select>` の表示と、続く再取得の送信クエリが既定値であることを確認する。
- `tests/reset-each-render.test.ts` に、`reset-before` の後の `data-{event}-bind` が入力欄へ入ることの検証を追加した。書き戻しの抑止が正常な供給まで止めないことを固定する。
- `tests/form-arg-ancestor-scope.test.ts` に「編集していないフォームのリセットでも祖先のレコードへ戻る」を追加した（修正前に失敗）。
- **回帰防止のためテストを拡充した**（1251 → 1396 件、実ブラウザ 194 → 195 件）。これまでの回帰はいずれも「画面の値・収集値・バインドデータの三者が食い違う」同じ形で現れており、個別の再現テストだけでは次の組み合わせを守れないため、組み合わせを一覧にした不変条件のテストを置いた。
  - `tests/value-roundtrip-matrix.test.ts`（44 件）: 入力種別 11 種（text / number / textarea / hidden / boolean チェックボックス / チェックボックス群 / `data-attr-value` のチェックボックス群 / ラジオ群 / 単一 select / 複数 select / 候補を `data-each` で流し込む select）× 供給経路 4 つ（初期 `data-bind` / `setBindingData` / 利用者の操作 / リセット）で三者の一致を検証する。
  - `tests/row-value-roundtrip.test.ts`（10 件）: `data-each` と `data-form-list` の行について、行の追加・削除・行内編集・リセットを挟んでも一致が保たれることを検証する。
  - `tests/error-path-resilience.test.ts`（14 件）: 不正なセレクタ、失敗した描画タスク、危険な戻り先パスなど、異常な入力で全体が止まらないことを検証する。
  - `tests/visible_range.test.ts` に登録の同期と解除の 7 件を追加した（分岐網羅 66.7% → 81.9%）。
  - `tests/observer.test.ts` に DOM 変更の取り込み 4 件と、監視の異常系 9 件を追加した（文 77.4% → 99.4%、分岐 55.9% → 95.3%）。初期スキャンの失敗、`data-external` 配下・クリック抑止中の `disabled`・`data-attr-*` の実属性反映といった除外経路、取り込み中の例外、`MutationObserver` では作れない種別の記録の読み飛ばしを検証する。
  - `tests/row-identity.test.ts` を追加（9 件、うち 5 件が修正前に失敗）。削除の反映を待たない編集、`data-each-key` が無い場合の縮退、通常の削除・追加、行の挿入・削除で入力欄がずれないこと、`id` が未設定の行の混在、オブジェクトでない要素の混在、`data-each` で描いていない静的な行を検証する。
  - `tests/merge-collected-values.test.ts` を追加（15 件、うち 3 件が修正前に失敗）。出現順へ退いたときの開発モード通知も検証する（通知の記録は理由ごとに 1 回なので、モジュールを作り直して順序依存を断つ）。収集値の重ね合わせの規則（土台の保持、入れ子の階層ごとの重ね、危険キーの読み飛ばし）を画面を挟まずに固定する。リストキーを持たない場合の出現順対応と、その前提が崩れたときに何が起きるかも明示した。
  - `tests/observer.test.ts` に、解析中に読み込まれた場合は `DOMContentLoaded` を待って初期化することの検証を追加した（文 99.4% → **100%**、分岐 95.3% → 97.7%）。
  - `tests/external-bind-attribute.test.ts` を追加（6 件、うち 3 件が修正前に失敗）。外部からの `data-bind` 書き換えで配下が再評価されること、画面・収集値・バインドデータが一致すること、属性の除去でバインドデータが空になること、自己書き込みのエコーで取り込みが往復しないことを検証する。
  - `tests/expression-storage-unavailable.test.ts` を追加（4 件、いずれも修正前に失敗）。両ストレージの参照が例外になる環境でも、式の評価・`data-bind` の既定値の描画・危険値の持ち込み拒否が従来どおり動くことを検証する。
  - `playwright/rapid-checkbox-group.spec.cjs` を追加した。同名チェックボックス群を間隔なしで 20 回連続クリックし、画面のチェック状態と送信値が一致することを実ブラウザで確認する。
  - 網羅が手薄だった機能のテストを追加した。`tests/intersect.test.ts` に登録の判定と解除の 8 件（分岐 76.7% → 92.0%）、`tests/poll.test.ts` に設定値の解釈と監視解除の 6 件（82.0% → 85.4%）、`tests/auth_guard.test.ts` に URL 解決の 5 件（81.8% → 89.7%）、`tests/store.test.ts` に破棄失敗時とストレージが使えない環境の 3 件（83.8% → 87.2%）を追加した。
- `npm run test:coverage` を追加した（`@vitest/coverage-v8` / MIT を devDependency に追加）。網羅率を測ってから拡充先を決められるようにするため。文 89.4% → **90.7%**、分岐 89.0% → **90.4%**。

## [0.39.1] - 2026-08-03

入力値が黙って失われる経路をまとめて塞いだ版です。0.39.0 で入った回帰（続けて確定した入力が消える）を解消し、あわせて以前から残っていた 4 件（同名チェックボックス群のチェック落ち、条件評価のスコープ、候補が後から届く `<select>` の表示、反映待ちの間の値の取りこぼし）を修正しています。

### Fixed

- **`data-validity` があるフォームで、間隔を空けずに続けて確定した入力の値が消える問題を修正した**（0.39.0 の回帰。値は表示・収集値・保存値のすべてから失われ、`required` の欄なら以後の送信がブロックされる）。0.39.0 で「収集の直前に DOM の値を内部値へ取り込む」ようにしたが、収集は**バインドデータへ反映しない目的でも走る**（`data-validity` / `data-{event}-if` の条件評価は、バインド更新のたびに収集値でスコープを組み立てる）。そこで内部値を書き換えると「バインドデータには載っていないのに内部値だけが新しい」状態が生まれ、続く逆方向同期が古いバインドデータと不一致とみなして入力欄を上書きしていた。収集を読み取りに徹する形へ改め、内部値は書き換えないようにした（`ElementFragment.syncValueFromDom()` を `getValueForCollection()` へ置き換え）。
  - 収集が DOM を真とすることは変わらない（0.39.0 で解消した「外部ライブラリが代入した値の欠落」はそのまま）。DOM の値が内部値・バインドデータへ入るのは、収集結果がバインドへコミットされ、そこから書き戻される経路だけになる。
  - 消えるのは `data-validity` を宣言した欄とは限らず、同じフォームの無関係な欄。宣言があること自体が引き金で、式の内容や検証の実行有無には依存しない。
  - 人手の入力速度では踏みにくく、`fill()` のように間隔を置かずに確定を続けると表面化する。
- **`data-each` の行に置いた同名チェックボックス群で、2 つ目をチェックすると全部のチェックが落ちる問題を修正した**（0.37.1 以前から。バージョン非依存。画面上はチェックが付いているのに送信値が空になる）。チェック状態を決める送信値をフラグメントの属性マップから引いていたため、`data-attr-value` で値を与えた構成では属性マップに `value` が無く `null` になり、収集値（配列）と比較して常に不一致になっていた。`value` 属性の宣言が無い場合は DOM の `value`（= 実際の送信値）を使うようにした。
  - 1 つだけチェックした場合は収集値がスカラで内部値と一致し、書き戻し自体が起きない。そのため 2 つ目のチェックで初めて表面化していた。
  - 併せて、`value` 属性を持たないチェックボックス（送信値は HTML 既定の `"on"`）にも、バインドデータからチェック状態が反映されるようになった。
  - `data-each` の行に置いたラジオでも、`data-attr-value` で送信値を与えた場合に保存済みレコードの選択が復元されるようになった。
- **候補を `data-each` で流し込む `<select>` で、供給された値が画面に載らない問題を修正した**（保存済みの値が画面では別の候補に見え、送信内容と食い違う）。入力欄への書き戻しは行生成より前に走るため、代入した時点では該当する `<option>` がまだ無く、`<select>` は候補に無い値の代入を無視する。ブラウザが先頭の候補を自動選択するため、画面だけが別の値になっていた（0.39.0 では収集値を失わないことだけを担保していた）。候補が揃った時点（行生成の直後）で、DOM が受け付けられなかった書き込みを再試行するようにした。
  - 保存済みレコードと候補が同じ応答で届く構成（`data-fetch` の応答を `data-{event}-bind` で流し込む画面など）で、選択が正しく復元される。
  - 候補にその値が無い場合は書き込まない（現在の選択を消さないため）。収集値だけが供給された値を保つのは従来どおり。
  - 再試行の対象は `<select>` だけ。テキスト系の入力は同じ値を書き直しても結果が変わらない。
- **反映待ちの間に来た値の反映が黙って捨てられる問題を修正した**（潜在。同一フレームに 2 回反映が要求されると、後から来た値が画面にもバインドにも載らないまま失われる）。描画キュー待ちの間の要求を捨てず、先の書き込みの完了を待って改めて反映するようにした（後勝ち）。
  - あわせて、**反映待ちの間に利用者が確定した入力を、待っていた書き込みが上書きしないようにした**。反映を要求した時点より後の編集は「編集済みの印」と同じ理由で保護する（要求より前の編集は、明示的な供給が権威なので従来どおり上書きする）。チェック状態も同じ扱い。
- **フォームコンテナ自身に `data-form-object` / `data-form-list` を宣言すると、`data-validity` / `data-{event}-if` の条件が収集値ではなくバインドデータで評価される問題を修正した**。宣言キーの列挙が走査の起点（フォームコンテナ自身）の宣言を見ておらず、宣言キーは配下の `name`、収集値は入れ子という食い違いが起きていた。起点自身の宣言も見るようにした。
  - バインドデータへのコミットは非同期のため、**最後の欄を直してそのまま「次へ」を押す操作で 1 手前の値により誤判定**していた（不正な値の見逃し、または直した直後の誤ブロック）。仕様書が掲げる「クリック時点で最新なのは収集値」がこの構成でだけ効いていなかった。
  - 副次的に、配下の `name` が最上位の宣言キーとして扱われ、同名のバインドキーを未定義で隠すことがなくなった。
  - 入れ子の `data-form-object`（`<div data-form-object="…">`）、`data-form-arg`、宣言の無いフォームは従来どおり。

### Docs

- 技術仕様書の「収集は DOM を真とする」に「収集は読み取りに徹し、内部値は書き換えません」を追加した（バインドへ反映しない収集があること、書き換えると逆方向同期が古い値で上書きすること）。
- 技術仕様書の「初期 `data-bind` からの入力欄復元」に、チェック状態が送信値との一致で決まること、送信値は `value` 属性の宣言が無ければ DOM の `value`（既定は `"on"`）であることを追記した。
- 技術仕様書の「条件の評価スコープ」に、置き換えの単位が最上位の収集キーであること、宣言をフォームコンテナ自身へ書いた場合も同じであることを追記した。
- 技術仕様書の「収集は DOM を真とする」に、候補が揃った時点で書き込みを再試行すること、候補に無い値は書き込まないことを追記した。
- 技術仕様書の「ユーザー編集と宣言バインドの権威」に「反映待ちの間に起きた変化」を追加した（後勝ちの反映と、待機中の利用者編集の保護）。

### Tests

- `tests/collection-read-only.test.ts` を追加（3 件、いずれも修正前に失敗）。収集が内部値を書き換えないこと、収集の後に古いバインドデータで同期しても入力値が消えないこと、`data-validity` の条件評価が収集値（画面の値）を見ることを検証する。
- `tests/each-checkbox-group-value.test.ts` を追加（3 件、いずれも修正前に失敗）。`data-each` の行の同名チェックボックスを 2 つ選んでも落ちないこと、行のラジオへバインドデータの選択が反映されること、`value` を持たないチェックボックスへも反映されることを検証する。
- `playwright/consecutive-commit.spec.cjs` と repro ページを追加（1 件、修正前に失敗）。実ブラウザで 20 回連続、間隔を空けずに 5 欄を確定し、表示と送信値の双方が入力どおりであることを確認する。人手より速い入力で踏む不具合のため実ブラウザで押さえる。
- `playwright/row-checkbox-group.spec.cjs` と repro ページを追加（1 件、修正前に失敗）。実ブラウザで 2 つチェックした後もチェックが残り、送信値が `optionIds=11&optionIds=12` になることを確認する。表示より先に収集値が壊れるため、送信値でも確かめる。
- `tests/late-option-select-render.test.ts` を追加（4 件、うち 2 件は修正前に失敗）。値と候補を同じ更新で渡した場合と、候補が後の更新で届いた場合に画面へ値が載ること、利用者が選び直した後は巻き戻さないこと、候補に無い値は画面へ載せずに収集値を保つことを検証する。
- `tests/pending-value-write.test.ts` を追加（4 件、いずれも修正前に失敗）。反映待ちの間に来た値が後勝ちで載ること（2 回・3 回）、待機中の利用者編集を巻き戻さないこと（値とチェック状態）を検証する。
- `playwright/late-option-select.spec.cjs` と repro ページを追加（1 件、修正前に失敗）。実ブラウザで、応答で届いた保存済みの値が `<select>` の表示と送信値の双方に載ることを確認する。候補に無い値の代入時の挙動はブラウザ依存のため実ブラウザでも押さえる。
- `tests/condition-scope-container-key.test.ts` を追加（6 件、うち 3 件は修正前に失敗）。バインドデータと画面の値をずらしたうえで、フォームコンテナ自身の `data-form-object` / `data-form-list` でも収集値で条件が評価されること、入れ子の宣言・`data-form-arg`・宣言の無いフォームが従来どおりであること（回帰ガード）、配下の `name` が同名のバインドキーを隠さないことを検証する。

## [0.39.0] - 2026-08-02

宣言だけで完結させるための 3 点を解消した版です。外部ライブラリが書き込んだ入力値が保存されるようになり（画面へ JavaScript を戻さずに住所補完を使えます）、`data-import` で取り込んだ断片が取り込み側のバインドスコープを継承するようになりました。あわせて開発モードの誤警告を 1 件解消しています。

### Fixed

- **外部ライブラリがスクリプトから代入した入力値が収集されない問題を修正した**（保存値・送信データの欠落）。値収集は内部値（`ElementFragment` が保持する値）を読んでおり、その更新契機は `change` / `input` の委譲と宣言バインドの評価だけだった。外部ライブラリ（郵便番号からの住所補完など）やブラウザの自動入力は `element.value` へ直接代入してイベントを発火しないため、**画面には表示され `required` の検証も通るのに、収集値・保存値には載らない**欄ができていた（他の欄を編集して収集が走っても載らない）。収集の直前に DOM の値を内部値へ取り込むようにした（`ElementFragment.syncValueFromDom()`）。チェック状態（checkbox / radio）と `input[type=file]` がすでに DOM を真として収集しているのと扱いを揃え、値も画面の見たままを収集する。
  - `data-enhance-new="YubinBango.MicroformatDom"` で補完した都道府県・市区町村・町域が、そのまま送信・保存されるようになる。宣言だけで連携が完結する。
  - 取り込みは収集の契機（`change` の双方向コミット、`data-{event}-form` での送信など）で行う。代入した瞬間にバインドデータへ反映されるわけではない。
  - 外部からの代入は**ユーザー編集としては扱わない**（通し番号を発番しない）。代入の時点を観測できないため。送信中に書き込まれた値は応答の書き戻しで上書きされることがある。
  - 併せて、同名グループの checkbox / radio でチェック済みの値も DOM の `value` から収集するようにした。従来は内部値を使っていたため、イベントを伴わずにチェックされた要素の値が `null` として収集されていた（「チェック状態は DOM を真とする」という仕様の記述と食い違っていた）。
  - 副作用として、静的な `data-attr-value`（`{{式}}` を含まない値）で入った値も収集対象になる。
  - 次の 2 つの場合は DOM を取り込まない。DOM が内部値より古い、または内部値を表現できない状態で取り込むと供給された値を失うため。(1) Haori 自身の書き戻しが描画キュー待ちの間。(2) 直近の書き込みを DOM が受け付けなかった場合（`<select>` は該当する `<option>` が無いと代入が無視される。候補を `data-each` で流し込む構成では、入力欄への書き戻しが行生成より前に走るため起こり得る）。(2) を判定するため、書き込み結果を `ElementFragment` に記録するようにした。
- **`data-import` で取り込んだ断片が、取り込み側のバインドスコープを継承しない問題を修正した**。`data-import` は `innerHTML` で子を差し替えるが、フラグメント木がそれに追従していなかった。断片の要素は親を持たないフラグメントとして扱われ、祖先をたどれないため**評価スコープが空**になっていた（`{{...}}` が空表示になり、`data-if` が常に偽で非表示になる）。取り込み先要素自身に `data-bind` を書いても参照できず、断片へ値を渡す手段が無かった。差し込んだ子を取り込み先の子としてフラグメント木へ繋ぐようにした。取り込んだ断片は通常の子要素と同じスコープ解決になり、「共通マークアップ＋画面ごとの差分」を 1 ファイルへ集約できる。
  - あわせて、差し替えで DOM から外れた子をフラグメント木から落とすようにした。残していたため、再取り込みのたびに存在しないノードが積み上がり、以降の再評価がそれをたどっていた。
- **開発モードの診断が、行の中の式が参照する `data-each-arg` / `data-each-index` のキーを「別のスコープでは供給されているキー」と誤警告する問題を修正した**（0.36.0 で追加した診断。取得も評価も正しく、警告のみ）。`data-each` はコンテナが未マウント（または非表示）のあいだ差分更新を待つため、その間はテンプレートが切り出されず、行のマークアップが**コンテナのスコープ**で評価される。行スコープの名前はそこには無く、行が描画された後に供給されるため、「別のスコープでは供給されている」という報告条件を満たしてしまっていた。行スコープの名前はバインド先の取り違えでは供給されない名前のため、診断の対象から外した。
  - 行の中で `data-each-arg` のキーから `data-fetch` の URL を組み立てる構成（`data-fetch="{{c.optionsAgreed ? '…' : null}}"` のように、条件が成立するまで取得しない書き方）で警告が出ていた。
  - 報告条件は「その名前が別のスコープで一度でも供給されている」ことなので、同じ引数名を使う一覧が先に描画されている画面で表面化する。

### Changed

- **`data-import` の断片の評価を、初期化の前後で同じ経路にした**（上の修正に伴う堅牢化）。従来は初期化完了後（`data-haori-ready` 付与後）だけ監視（`Core.addNode`）へ委ねていたが、この経路は同じ変更通知で追加された 2 つ目以降のノードを取りこぼす（`insertBefore` が挿入のあいだ立てる抑止フラグに、同じ通知の後続の `addNode` が掛かるため）。取りこぼしが表面化するかどうかは監視の通知順序に依存し、実ブラウザでは通る一方で jsdom では断片が `{{...}}` のまま評価されなかった。取り込み側で常に走査するようにして依存を断ち、繋ぎ済みの子は `addNode` 側で除外するようにした。

### Docs

- 技術仕様書の「チェック状態の収集は DOM を真とする」を「収集は DOM を真とする」へ改め、値を持つ入力も対象になったこと、イベントを伴わない代入に追随すること、取り込みを見送る 2 つの場合、外部からの代入をユーザー編集として扱わないことを追記した。
- 技術仕様書の「外部ライブラリ連携」に「外部ライブラリが書き込んだ入力値」を追加した（住所補完の最小例と、反映の契機が収集時であること）。
- 利用ガイドの `data-enhance-new` の例に、補完された値がそのまま収集・送信・保存されることを追記した。
- `demo/enhance/data-enhance-demo.html` に「外部ライブラリが書き込んだ値も収集される」を追加した。郵便番号の入力で住所欄へ直接代入し（`keyup` のみ。`change` は発火しない）、フォーカスを外すと収集された値が表示に反映される。
- 技術仕様書の `type="number"` の説明から、`data-attr-value` は内部値を同期しないという記述を削除した（実装では `value` の宣言バインドとして同期・正規化される）。
- 技術仕様書の「条件の評価スコープ」の注記を、収集が DOM を真とすることに合わせて改めた（外部ライブラリの代入も含めて収集値が最新になる）。
- 技術仕様書の `data-import` に「評価スコープ」を追加した（取り込んだ断片は通常の子要素と同じスコープ解決になること、取り込み先要素自身の `data-bind` も参照できること、断片の中で宣言した場合の扱い、未解決参照になる場合）。
- 利用ガイドの `data-import` に「共通マークアップ＋画面ごとの差分」の実用例（ウィザードのステップインジケータ）を追加した。
- `demo/import/data-import-demo.html` と `demo/import/components/header.html` を、取り込み側のスコープを参照する構成へ更新した。断片の中は `data-if` で示している（断片は単体でも開けるようにテキストへ `{{...}}` を書かない。単体では本体を読み込まないため未展開のまま見えてしまう）。
- 技術仕様書の「未解決参照の診断」に、行スコープの名前を報告しないことと、その理由（行の描画より前のテンプレート評価では必ずスコープ外になる）を追記した。

### Tests

- `tests/external-value-collection.test.ts` を追加（10 件、うち 8 件は修正前に失敗）。スクリプトからの代入（`<input>` / `<select>` / `<textarea>` / `type="hidden"`）、値を空へ戻した場合、`data-form-list` の行の中、`type="number"` の数値化、`<select multiple>` の配列収集、双方向バインディングでバインドデータへ載ること、チェック状態の収集（回帰）を検証する。残る 2 件は非退行のガードで、書き戻しが描画キュー待ちの間に DOM の古い値を取り込まないこと、`<option>` が未描画の `<select>` へ供給された値を失わないことを確認する（どちらも修正前後で通る）。
- `playwright/external-value-collection.spec.cjs` と repro ページを追加（2 件、いずれも修正前に失敗）。実ブラウザで、`data-enhance-new` から適用した住所補完ライブラリ（`keyup` で入力欄へ直接代入する代役）が書き込んだ値が、そのまま送信ボディへ載ること、および他の欄の確定でバインドデータへ載ることを確認する。
- `playwright/enhance.spec.cjs` に 1 件追加。デモの住所補完でも、代入された値が収集されて表示へ反映されることを確認する。
- `tests/import-scope.test.ts` を追加（15 件、うち 14 件は修正前に失敗）。祖先・取り込み先要素自身の `data-bind` の継承、断片の中の `data-if` の評価（真・偽の両方）、入れ子の取り込み、`data-each` の行の中での行スコープの参照、取り込み後のバインド更新が断片へ届くこと、断片の中の `data-bind` がそこから下だけのスコープになること、断片の中の `data-each` / `data-fetch` が取り込み側の値で動くこと、断片の中の入力欄が外側のフォームの収集対象になること、空の断片・取り込み失敗・再取り込みでフラグメント木が壊れないことを検証する。
- `tests/import-scope-ready.test.ts` を追加（1 件、修正前に失敗）。初期化後に URL が確定した取り込みも評価されることを、実ページと同じ入口（`Observer` の初期化 → 走査 → ready → 監視開始）で検証する。`src/observer` は読み込みだけで初期化が走るためファイルを分けている。
- `playwright/each-done-stress.spec.cjs` と repro ページを追加（2 件）。同一バインドホストの配下に `data-each` が複数あるとき、描画完了マーカー（`data-each-done`）が確定しないことがあるという報告（0.24.0 で観測、以降は未再検証）の回帰ガード。実ブラウザで 20 回連続の再バインドと、確定を待たない重ね合わせ（タブ切り替えを含む）を実行し、その回のデータが描画されたうえで両方のマーカーが付くこと、JS エラーと `console.error` が出ないことを確認する。0.38.0 では jsdom・実ブラウザとも再現しない。
- `playwright/import-scope.spec.cjs` と repro ページを追加（3 件）。実ブラウザで、初期読み込みの継承（祖先・取り込み先自身の両方、`data-if` の真偽を含む）、取り込み後のバインド更新が断片へ届くこと、初期化後に URL が確定した取り込みの評価を確認する。監視の通知順序は実ブラウザでしか確かめられないため、jsdom と両方で押さえている。
- `tests/row-scope-identifier-diagnostics.test.ts` を追加（9 件、うち 4 件は修正前に失敗）。未マウント走査を経ても行スコープの名前を報告しないこと、その構成で行と行の中の `data-fetch` が正しく評価されること、引数名とインデックス名の両方を登録すること、接頭辞を変えたページと引数名を式で書いた構成でも外れること、同じ名前を使う別の式も報告しないこと、応答のバインド先を取り違えた宣言は従来どおり報告すること、本番（開発モード無効）では記録しないことを検証する。

## [0.38.0] - 2026-08-01

仕様書に記載がありながら実装や公開物が追いついていなかった 5 点と、不具合 4 件を解消した版です。不具合のうち 2 件は報告によるもの、2 件は同じ原因を追ううちに見つけた「編集可能な行への書き戻し」の隣接不具合です。

### Fixed

- **行への `data-{event}-copy` が、同じ手続きの起点になった入力の編集値を巻き戻す問題を修正した**（入力の消失）。行への書き戻しは配列を読み直してから行うが、`change` を起点にした手続きでは、起点になった入力の編集がまだ要素データへ確定していないことがある（収集の宣言を持つ `<form>` が外側に無い構成では確定の機会そのものが無い）。読み直した要素データをそのまま土台にしていたため、コピーしないキーの編集値が旧値へ戻り、画面表示だけでなく収集値・保存値からも消えていた。書き戻す土台に行の入力欄の編集値を重ねるようにした。
  - 「住所欄を編集したら『契約者住所と同じ』のチェックを外す」構成で、編集した住所が旧値へ戻っていた。
- **行への `data-{event}-bind-merge` でも、取得の起点になった入力の編集値が巻き戻る問題を修正した**（上と同じ原因）。行の中で「郵便番号を入れたら住所を引く」構成にすると、入力した郵便番号そのものが画面からも収集値からも消えていた。`data-fetch` を伴う手続きでは所有者への暗黙のコミットが走らないため、収集の宣言を持つ `<form>` がある構成でも起きる。書き戻す土台を行の入力欄の現在の状態まで進めるようにした。全置換（`data-{event}-bind`）では要素データに無いキーを空にするのが仕様のため、土台は使わない。
- **行への `data-{event}-bind` が、応答の内容が現在の要素データと一致するときに画面へ届かない問題を修正した**。要素データの内容が変わらないときは書き戻さない規則により差分更新が走らず、利用者が手で書き換えた欄が応答の値へ戻らないまま残っていた（画面と収集値が食い違う）。行の中の「再取得」ボタンのように、押しても要素データが変わらない構成で起きる。`data-{event}-copy` と同じく、この場合も行の入力欄へ反映するようにした。ただし編集の印は解除しない（解除すると送信後の編集の保護と `data-poll` の編集保護が壊れるため）。`data-{event}-bind-merge`・全置換・`data-{event}-bind-arg` のいずれも対象。
- **行への `data-{event}-copy` が、利用者が操作した入力へ届かない問題を修正した**。要素データの内容が変わらないときは書き戻さない規則（行の中の `data-fetch` の往復を止めるための規則）により差分更新が走らず、コピーした値が行の入力欄へ反映されなかった。コピーは明示的な値の供給なので、この場合も対象行の入力欄については編集の印を解除して値を反映するようにした。
  - 上と同じ構成で、住所を編集してもチェックが外れなかった。
- **開発モードの診断が、アロー関数の引数を「別のスコープでは供給されているキー」と誤警告する問題を修正した**（0.36.0 で追加した診断。式の評価結果は正しく、警告のみ）。`items.find(p => p.id === target)` の `p` はバインドで解決されるべき名前ではないため、診断の対象から外した。同じ名前を `data-each-arg` に使う兄弟要素があるだけで警告が出ていた。括弧付きの引数リストと分割代入も対象。引数の既定値の中で呼び出す関数の引数は束縛ではないため、従来どおり報告する。

### Added

- **`haori:rowadd` / `haori:rowremove` / `haori:rowmove` を実装した**。仕様書には記載があったものの発火箇所が無く、購読しても何も起きなかった。`data-each` の差分更新で行ごとに行要素で発火する（伝播するためコンテナや `document` でも購読できる）。
  - `rowadd` は行内容の描画と `data-form-list` 配下の入力欄への反映を終えてから発火するため、購読側から行内の DOM をそのまま参照できる。
  - `rowremove` は行が DOM から外れる**前**に発火する。外れた後では祖先へ伝播せず、コンテナで購読できないためである。
  - `rowmove` は行の位置が実際に変わったときだけ発火する。インデックスは `data-each-before` / `data-each-after` の固定要素を除いた行だけの並びで数える。
- **`haori:ready` を実装した**。こちらも記載のみで発火箇所が無かった。初期スキャン・初期フェッチの完了、`data-haori-ready` の付与、監視の開始、保留していた手続きの解除まで済んだ後に `document` で発火する（`detail.version`）。
- `demo/click/data-click-copy-demo.html` を追加した。`data-{event}-copy` で「フォーム → 確定パネル」と「一覧の行 → 行の外の共有パネル」を写す例で、後者はコピー元の指定を省いた場合の比較も含む。
- デモの整合性検査に「ライブラリの読み込み方が揃っていること」「固定版の CDN を読まないこと」の 2 件を追加した（`tests/demo-consistency.test.ts`）。
- バージョン表記の一致検査を追加した（`tests/version.test.ts`）。`package.json` を正として `src/version.ts`・`package-lock.json`・README・ガイド・技術仕様書・CHANGELOG の記載を突き合わせる。

### Changed

- **iife 配布物（`haori.iife.js`）のグローバル `Haori` を、モジュールの名前空間オブジェクトから `Haori` クラス本体へ変更した**。これまではクラス API を `Haori.Haori.addMessage(...)` と 2 段で取り出す必要があり、`window.Haori.setRuntime` などが存在しなかった。
  - `Haori.addErrorMessage(...)` のようにクラスの静的 API を直接呼び出せる。
  - `Core` / `Enhance` / `Env` / `Form` / `Fragment` / `Log` / `Queue` / `version` は同じグローバルのプロパティとして参照する（`Haori.Core.dumpScope(...)` など、従来から文書に載っていた書き方が実際に動くようになった）。
  - `Haori.Haori` と `Haori.default` は自己参照として残すため、0.37.1 以前の書き方も引き続き動作する。
  - iife だけエントリーポイントを分けたため（`src/global.ts` / `vite.config.iife.ts`）、`npm run build` は ES・CJS と iife の 2 回のビルドを実行する。ES / CJS 版の名前空間は変わらない。
- **公開デモサイト（GitHub Pages）でライブラリが読み込めなかった問題を修正した**。個別デモは `../../dist/haori.iife.js` を読み込むが、公開ビルドは `dist/demo/` 配下だけを配信するためリポジトリのルートを前提とした相対パスが解決できず、すべての個別デモが 404 になっていた。デモのビルドで本体を `dist/demo/lib/` へ複製し、HTML の参照を書き換えるようにした（書き換え漏れはビルドが失敗する）。
- `demo/click/repro-*-bootstrap-demo.html` が読み込む本体を、固定版の CDN（`haori@0.15.0`）からローカルのビルド成果物へ変更した。公開当時の版しか検証できず、現在のコードの回帰を捕まえられなかった。haori-bootstrap 側はバージョン指定を外し、常に最新の公開版との組み合わせを確かめる。
- `demo/message/data-message-demo.html` と `demo/fetch/data-fetch-runtime-demo.js` から、グローバルの形を吸収していた回避コードを削除した。
- `demo/event/haori-events-demo.html` の購読対象へ `ready` と行イベントを追加した。

### Docs

- **`data-{event}-copy` のコピー元が 0.33.0 で変わったことの移行注記を追加した**（技術仕様書・利用ガイド）。0.32.0 以前は祖先から継承した値もコピー元に含めていたため、`data-{event}-copy-source` を省いても行の値が写っていた。変更後は、コピー元の指定を省いた箇所がエラーも警告も出さずに何もコピーしなくなる。行の中のボタンから行の外へ写している箇所には `data-{event}-copy-source` の追記が必要である。
- 行イベントの発火対象・発火順序・インデックスの基準を技術仕様書へ明記した。`haori:eachupdate` との使い分けと、外部ライブラリ連携なら `data-enhance` を使えることも併記した。
- `haori:ready` の発火時点と、購読をライブラリの読み込みより前に登録する必要があることを明記した。
- ブラウザのグローバル `window.Haori` の形を技術仕様書・利用ガイド・README へ明記した。
- 技術仕様書の「エクスポート」節が古かったため、実際のエクスポート（`Enhance` / `enhancers` / `Enhancer` 型）に合わせ、`version` の固定値表記（`0.10.0`）を削除した。
- 技術仕様書の属性名の誤記を 2 件修正した。開発モードの有効化は `data-haori-dev` ではなく読み込み時の `<script data-dev>`、検証失敗時のスクロールは `data-{event}-scroll-on-error` ではなく `data-{event}-scroll-error` である。

### Tests

- 単体テストを追加した（行イベント 4 件、iife グローバル 7 件、バージョン一致 4 件、デモ整合性 2 件、行への書き戻しとユーザー編集 9 件、診断の誤警告 3 件、レビューで挙がった残存リスクの確認 5 件）。行への書き戻しの 9 件には、要素データが変わらない場合の画面同期 3 件と `data-poll` の編集保護の非退行 2 件を含む。
- Playwright を追加した（グローバルの形 2 件、`data-click-copy` 3 件、行への書き戻しとユーザー編集 2 件）。`haori:*` イベントデモのテストへ `ready` / `rowadd` / `rowremove` / `rowmove` の確認を追加した。
- 報告された構成の再現ページを `playwright/row-copy-user-edit-repro.html` として残した（収集の宣言がある構成と無い構成の 2 例）。

### Chore

- **`npm run format:check` が通るようにした**。20 ファイルで失敗していた。
  - うち 10 ファイルは改行コードだけの不一致だった。Prettier は `endOfLine: "lf"` を指定しているが、`.gitattributes` が無いため Windows（`core.autocrlf=true`）の作業ツリーでは CRLF に変換されていた。`.gitattributes` に `* text=auto eol=lf` を宣言し、作業ツリーの改行を LF に統一した（リポジトリに格納される内容は従来から LF のため、差分は生じない）。
  - 残る 10 ファイルは `npm run format` で整形した。処理の変更は無い。
  - Prettier と ESLint が両立しない指摘を解消した。`indent` は Prettier に委ねて検査を止め（三項演算子やメソッドチェーンの折り返しで結論が異なり両方を満たせない。幅は `max-len` で担保する）、`quotes` は `avoidEscape` を有効にした（文字列にシングルクォートを含む場合はダブルクォートを許す）。Prettier が 80 桁へ折り返せない 4 行は、変数の抽出・引数の見直し・行末コメントの移動で解消した。
- `npm test` の `posttest` へ `format:check` を追加した。整形漏れが CI（`npm run test` を実行）とローカルの両方で検知される。

## [0.37.1] - 2026-07-31

### Fixed

- **`data-prefix` で接頭辞を変えたページで `data-if` / `data-each` / `data-derive` の式が評価されない問題を修正した**。これらの属性は値に `{{}}` を書かずに式を渡すため「プレースホルダが無くても評価する属性」として名前で判定していたが、その判定が `data-` / `hor-` の固定リストだったため、`data-prefix="haori-"` のページでは属性値が文字列のまま扱われていた。`data-each` は `Invalid each attribute` でコンソールエラーになり、`data-if` は常に真（非空文字列）と評価されて条件が効かなかった。判定を実行時の `Env.prefix` から組み立てるようにした（既定の `data-` と旧称 `hor-` も引き続き有効）。

### Added

- デモの一覧を `demo/index.html` に追加した。`demo/` 配下のすべてのページをカテゴリ別に辿れる。
- 仕様書にあってデモが無かった機能のデモを追加した。
  - `demo/derive/data-derive-demo.html`（親の選択から子候補を導出する）
  - `demo/each/data-each-visible-demo.html`（スクロール中の可視行範囲）
  - `demo/external/data-external-demo.html`（外部ライブラリの生成 DOM を監視から外す）
  - `demo/click/data-click-run-demo.html`（宣言から任意の JS を実行し、既定動作を抑止する）
  - `demo/runtime/data-prefix-demo.html`（属性の接頭辞を変える）
  - `demo/runtime/data-dev-demo.html`（開発モードの診断）
  - `demo/bind/data-bind-nested-demo.html`（バインドの入れ子・継承と上書き）
  - `demo/event/haori-events-demo.html`（`haori:*` イベントの観測）

### Changed

- 実装に存在しない属性を使っていたデモを削除した（`demo/event/data-event-demo.html` の `data-event` / `data-event-arg`、`demo/event/event-test.html` の `data-haori` / `data-procedure-url` / `data-procedure-method`）。イベントの確認は `demo/event/haori-events-demo.html` へ置き換えた。
- 属性名と内容が一致していなかったデモを差し替えた（`demo/bind/data-bind-arg-demo.html` は存在しない `data-bind-arg` を名乗って `data-each` を見せていたため、`demo/bind/data-bind-nested-demo.html` へ置き換え）。
- 誤った書き方をしていたデモを修正した。
  - `demo/fetch/data-fetch-demo.html`: 禁止キーワード `typeof` を使った式を暗黙のオプショナルチェーンへ、`data-each-key="'id'"` を `id` へ
  - `demo/fetch/data-fetch-method-demo.html`: スクリプトの二重読み込みと `</body>` 後のスクリプトを整理し、`data-fetch-method` を実際に使う形へ
  - `demo/each/data-each-before-demo.html` / `data-each-after-demo.html`: 固定要素をループコンテナの直接の子へ移した（テンプレート内側に置くと行と一緒に複製される）
  - `demo/click/data-click-click-demo.html`: 存在しない JSON への取得と `alert` を廃止し、連鎖の結果を観測できる形へ
  - `demo/click/data-click-row-demo.html`: 行テンプレートを 1 要素にまとめた（複数の子を並べると最初の要素だけがテンプレートになる）
  - `demo/click/data-click-reset-refetch-demo.html`: 取得結果とリセット対象を表示するようにした
  - `demo/click/data-click-before-after-demo.html`: `alert` を記録表示に変え、`false` を返して中止する例を追加した
  - `demo/form/data-form*-demo.html`: 収集結果を表示するようにした（初期値は `data-bind` から入力欄へ反映する構成へ）
  - `demo/if/data-if-false-demo.html`: `<head>` に置かれていた本文要素を `<body>` へ移し、状態表示を属性の変化監視で更新するようにした
  - `demo/message/data-message-demo.html`: CSS による表示とスクリプトからの付け外しの例にした
  - `demo/row/data-row-demo.html`: `data-row` の説明を `data-each-key` との関係を含めて正した
  - `demo/components/header.html` / `demo/import/components/header.html`: 壊れたリンクと、断片に混ざっていた文書全体の記述を修正した
- `demo/vite.config.ts` のビルド入力を自動列挙にした。これまでは 4 ページを手書きで指定していたため、デモを追加しても公開ビルドに含まれず、削除した場合はビルドが失敗していた。

### Tests

- `playwright/demo-display.spec.cjs` の全ページ検査を強化した。可視領域に未展開の `{{式}}` が残らないこと（説明用の `code` / `pre` と `data-if` の非表示分岐は対象外）、Haori を読み込むページで `data-haori-ready` が付くこと、記述ミスを示す警告（禁止キーワード・属性値の解釈失敗）が出ないことを追加し、固定待ちを初期化完了とレンダリング完了の待機へ置き換えた。
- `tests/demo-consistency.test.ts` を追加（6 件）。デモが使う `data-*` 属性がすべて仕様書に載っていること、すべてのデモページが `demo/index.html` から辿れること、相対リンク・スクリプト・部分テンプレート・取得先の参照先が存在すること、セレクタ属性が指す id が同じページにあることを、ファイルの内容から検査する。
- デモの操作テストを追加した（Playwright、53 件）。`playwright/demo-bind-each-if.spec.cjs`（12 件）、`demo-form.spec.cjs`（5 件）、`demo-click.spec.cjs`（10 件）、`demo-fetch.spec.cjs`（10 件）、`demo-state.spec.cjs`（8 件）、`demo-advanced.spec.cjs`（8 件）。
- `tests/prefix-force-evaluation.test.ts` を追加（3 件）。接頭辞を変えても `data-each` が配列として、`data-if` が条件として評価されることを検証する（本修正の回帰ガード）。

### Docs

- `docs/ja/specs.md` の `data-each-before` / `data-each-after` に、ループコンテナの直接の子へ置く必要があること（テンプレート内側では固定要素にならないこと）を明記した。
- `docs/ja/specs.md` の `data-message` に、ライブラリは属性の付け外しだけを行い表示はページの CSS が担うこと、スクリプトからの付け外しの窓口と付与先の要素を明記した。

## [0.37.0] - 2026-07-31

### Added

- **外部ライブラリ連携の宣言 `data-enhance` / `data-enhance-new` を追加した**。DOM を走査して機能を付加する外部ライブラリ（Choices.js・郵便番号補完など）は、`data-each` の行追加や `data-if` の再表示で DOM が入れ替わるたびに再適用が必要になる。従来は `data-each-rendered-run` から画面側の JavaScript を呼び、適用対象の判定・冪等性・インスタンスの保持をアプリ側で持つ必要があった。
  - `data-enhance="名前"`: `Haori.enhancers.register(名前, {init, refresh, destroy})` で登録した連携を適用する（iife グローバルは `Haori.enhancers`、ESM は `import {enhancers} from 'haori'`）。契機は、初期スキャン・後から追加されたノード・`data-each` の新規行で `init`、`data-each` の描画確定（`data-each-done` 付与時）と `data-if` の非表示→表示で `refresh`（未適用なら `init`）、要素が DOM から外れたときに `destroy`。
  - 適用は**要素ごと・名前ごとに一度だけ**で、走査は宣言した要素の配下に限定される。空白区切りで複数の連携を宣言できる。
  - **登録はスクリプトの読み込み順に依存しない**。未登録の名前は適用を保留し、`register()` の時点で `document.body` 配下を遡って適用する（開発モードでは保留を一度だけ警告する）。
  - `init` / `refresh` / `destroy` の例外は `error` ログへ記録して続行する。1 つの連携の失敗で描画や他要素の適用を止めない。
  - `data-each` の描画確定では、`data-enhance` の `refresh` を `data-each-rendered-run` より前に実行する（外部ウィジェットの再同期を先に済ませる）。
  - `data-enhance-new="Global.Ctor"`: 登録なしでグローバル参照を `new` するだけの簡易形。値はドット区切りのグローバル参照だけを許し（属性値をコードとして実行しない）、対象要素を引数に渡して要素ごとに一度だけ呼ぶ。再同期と後始末は無いため、インスタンスの再同期が必要なライブラリは `data-enhance` を使う。
  - 引数を受け取らず自分で `document` 全体を走査するライブラリでは、Haori が担保できるのは呼び出し回数だけである（走査範囲の限定はライブラリ側の対応が必要）。
  - 外部ライブラリの生成 DOM は従来どおり `data-external` で監視対象から外せる（`data-enhance` と併用できる）。

### Tests

- `tests/enhance.test.ts` を追加（14 件）。初期スキャンでの適用、再スキャンでの二重適用の防止、空白区切りの複数指定、行追加で追加行にだけ適用すること、`data-each` の描画確定と `data-if` の再表示での再同期（`init` を繰り返さないこと）、行削除での `destroy`、描画より後の登録で遡って適用すること、未登録名の開発モード警告が一度だけであること、`data-enhance-new` がグローバル参照を要素ごと一度だけ `new` すること、式やコードを受け付けないこと、解決できない参照の警告と描画継続、`init` の例外でも描画が続くこと、`data-external` 配下でも適用されることを検証する。
- `tests/enhance-external-move.test.ts` を追加（2 件）。ライブ監視下で対象要素を生成コンテナへ再配置したとき、`data-external` を併用すればインスタンスが保持され、併用しないと `destroy` と再 `init` が走ることを検証する（併用が必要な理由の回帰ガード）。
- `playwright/enhance.spec.cjs` を追加（2 件）。実ブラウザで、適用・再同期（選択肢の追加に追随）・追加行だけへの適用・行削除での生成 DOM の片付け、および `data-enhance-new` の `new` を確認する。

### Docs

- `docs/ja/specs.md` に「`data-enhance`」「`data-enhance-new`」を追加し、`data-each-rendered-run` の説明から相互参照した。
- `docs/ja/guide.md` に「外部ライブラリを宣言で適用する（`data-enhance`）」を追加し、既存の Choices.js レシピを `data-each-rendered-run` を使う書き方として明示した。
- `README.md` / `README.ja.md` に項目を追加した。
- `demo/enhance/data-enhance-demo.html` を追加し、`demo/index.html` に 23 番のカードを追加した。

## [0.36.0] - 2026-07-31

### Fixed

- **`data-each` の行への値反映が、宣言バインドで決まる入力の値を潰す問題を修正した**。行の値反映は行の再評価（`Core.evaluateAll`）の直後に走るため、`data-attr-value="{{...}}"` で評価したばかりの値を収集値（多くは空文字）で上書きしていた。上書きされた空値は次の収集で行データへ焼き付くため、行の中で「取得した候補から選択中の 1 件を引いて hidden へ載せる」構成は永久に空になっていた（0.35.0 実測。同じ式を `data-attr-title` へ書いた場合は正しく反映されるため、値の同期経路だけで起きていた）。
  - 対象は行単位の値反映（`Form.syncRowValues`）で、宣言バインド（`data-attr-value` / `value="{{式}}"` / `data-attr-checked` / `<option>` の `selected`）の評価が**解決している**場合は、行データにキーがあっても上書きしない。フォーム全体への逆方向同期（`Form.syncValues`）の扱いは変更していない。
  - 評価が**未解決**の場合は従来どおり行データを反映する。保存済みレコードから復元した直後は候補が届くまで式が解決しないため、宣言バインドを権威にすると復元した値を失う。
  - 行データにキーが無い場合の扱い（宣言バインドの値を空にしない）は従来どおり。
  - 反映した値がバインディングデータ（`data-store` のミラーを含む）へ入るのは次の収集の時点。送信値は収集時に入力欄から読み直すため、選択した直後の送信でも評価結果が送られる。
  - **後方互換の注意**: 行データが持つ値で宣言バインドの評価結果が上書きされていた構成（`data-attr-value="{{token}}"` の入力に対して、サーバーが行ごとに `token` を返す構成など）では、表示と収集値が宣言バインドの評価結果へ変わる。行ごとの値を使いたい場合は、宣言バインドを外して行データに委ねるか、式を行データ参照（`{{c.token}}`）へ変更してください。

### Added

- **開発モードで「別のスコープでは供給されているキー」を参照している式を警告するようにした**。`??` や `?.` で既定値を書いた式は値のある結果になるため未解決参照にならず、応答のバインド先を兄弟要素にしてしまった宣言（バインドは対象要素とその子孫にしか見えない）が無言で既定値のまま表示され続けていた。描画完了後に集約して 1 回だけ報告し、同じ式でキーが解決した評価があれば報告しない（行ごとに応答を取得する構成では、ある行が先に解決している間だけ別の行が一時的にスコープ外になるため。誤検知より見落としを選ぶ）。本番（開発モード無効）では記録も出力も行わない。

### Tests

- `tests/row-declarative-value.test.ts` を追加（9 件）。選択に追随して hidden の値が入ること、その値が収集値へ載ること、選択を変えると追随すること、行の値反映（`Form.syncRowValues`）を直接呼んでも解決済みの宣言バインドを上書きしないこと、評価が未解決なら行データを反映すること、行データが同名キーを持っていても宣言バインドの評価結果が勝つこと（本変更の優先順位）、利用者が編集した行の値が巻き戻らないこと、宣言バインドの無い入力は従来どおり行データで上書きされること、行データにキーが無い宣言バインドは空にされないこと（既存仕様の回帰）を検証する。
- `tests/cross-scope-identifier-diagnostics.test.ts` を追加（5 件）。別スコープで供給されたキーの参照を警告すること、同じ式とキーは一度だけ報告すること、どこにも供給されていないキーは従来の集約警告に任せること、同じ式が後で解決した場合は報告しないこと、開発モード無効では出力しないことを検証する。
- `playwright/row-declarative-value.spec.cjs` を追加（2 件）。実ブラウザで、選択したプラン名が hidden に残り選択変更に追随すること、バインド先の外に置いた宣言は既定値のままになることを確認する。

### Docs

- `docs/ja/specs.md` の「`data-each` で生成された行への値反映」に宣言バインドと行データの優先順位（解決済みは宣言バインド優先、未解決は行データ優先、バインディングデータへ入る時点）を追記し、「未解決参照の診断」に別スコープ供給の警告を追加した。`data-fetch` の節に、行の中で取得した候補を行全体で使う書き方（行の内側のラッパへ `data-fetch-bind` で寄せる。行要素自身を指すと行データへの書き戻しになる）を追記した。
- `docs/ja/guide.md` に「行の中で候補から選択中の 1 件を引く」を追加した。
- `demo/form/row-declarative-value-demo.html`（＋候補の応答 JSON）を追加し、`demo/index.html` に 22 番のカードを追加した。

## [0.35.0] - 2026-07-31

### Changed

- **応答のバインドより後に実行するアクションの属性値を、使用する直前に評価するようにした**。従来は手続きの開始時（クリック時点）に評価した文字列を使っていたため、`data-{event}-redirect="{{redirectUrl || '/complete.html'}}"` と書いても応答の値が反映されず、遷移先が既定のままだった（バインドは処理順 9、リダイレクトは 20 で、応答は遷移前に確定していた。0.34.0 実測）。同じ原因で `data-{event}-dialog` / `-toast` のメッセージも応答の値が欠落していた。
  - 対象は `data-{event}-dialog` / `-toast`（17、表示直前）、`-history`（19、`pushState()` 直前）、`-scroll`（19 の後、スクロール直前）、`-redirect` / `-redirect-return-param`（20、遷移直前）。これにより `{{nextAction === 'pay' ? redirectUrl : '/complete.html'}}` のような応答による振り分けを属性だけで書ける。
  - 評価スコープは属性を宣言した要素のバインディングデータ（祖先からの継承を含む。`data-each` の行では行スコープ）。応答を参照するには `data-{event}-bind` の対象を**その要素自身または祖先**にする（兄弟要素などへのバインドはスコープに入らないため参照できない）。
  - 使用直前の評価で参照が解決できず、かつ手続き開始時には解決できていた場合は、開始時の値を使い開発モードで警告する。`data-{event}-bind` の全置換で参照キーが消える構成で、再評価結果（空）を採ると遷移や表示そのものが静かに止まるため。開始時から解決できない場合は従来どおり「指定なし」として扱う。
  - **後方互換の注意**: 応答に式が参照しているキーと同名のキーがある場合、遷移先やメッセージが応答の値へ変わる（これが本変更の目的）。開始時の値を使い続けたい場合は、参照するキーを応答が上書きしない位置（別のバインド先や `data-{event}-bind-arg`）へ分けてください。
  - 対象外は、バインドより前に使う属性（`-confirm` / `-fetch` / `-data` / `-form` など）、式を使えない生値（`-store-clear` / `-store-clear-type` / `-toast-level`）、検証失敗時に使う `-scroll-error`、および従来から実行時に解決している `-history-data` / `-history-form`（`-reset-before` 直後のスナップショット規則も現状維持）。
  - 反映されるのはその手続き自身が完了させた更新だけで、`-refetch` / `-click` が起動した別の手続きの完了は待たない。`data-store` のミラーはバインディングの確定と同期なので、遷移の前に必ず完了している（破棄と遷移は `-store-clear` → `-history` → `-redirect` の順）。
  - `ProcedureOptions` を直接渡す内部経路（属性を伴わない）では再評価せず、渡された値をそのまま使う。

### Tests

- `tests/late-attribute-evaluation.test.ts` を追加（19 件）。応答の値による遷移先の切り替えと振り分け、自要素へのバインド、非祖先バインドでは参照できないこと、参照が消えた場合の開始時の値へのフォールバックと警告、開始時から未解決なら遷移しないこと、`-redirect-return-param` の再評価、`data-each` の行スコープ、`-bind-arg` 配下の参照、`data-{event}-if` が偽なら評価も遷移も行わないこと、`data-store` のミラーが遷移前に完了していること、`-store-clear` が遷移より前に実行されること、`ProcedureOptions` 直接指定の不変、`-dialog` の `
` 復元、`-toast`（レベルは生値）、`-history` の URL、`-scroll` のセレクタ、`data-{event}-reset` と併用してもフォーム値を参照できること、同じ要素を 2 回操作しても毎回応答の値で切り替わること（属性の描画で DOM 上の値が評価結果へ置き換わっても、再評価は宣言に対して行う）を検証する。
- `playwright/late-attribute.spec.cjs` を追加（2 件）。実ブラウザで、応答の `nextAction` によって決済ページと完了ページへ振り分けられること、`-toast` と `-history` にも応答の値が入ることを確認する。

### Docs

- `docs/ja/specs.md` に「バインド後に実行するアクションの評価タイミング」を追加し（対象属性・評価スコープ・未解決参照の 4 象限・対象外・注意）、`-dialog` / `-toast` / `-redirect` / `-redirect-return-param` / `-history` の各節と処理順序・実行フローへ反映した。
- `docs/ja/guide.md` に「応答の値で遷移先やメッセージを決める」を追加した。
- `README.md` / `README.ja.md` に項目を追加した。
- `demo/form/late-attribute-demo.html`（＋遷移先 2 ページと応答 JSON 2 件）を追加し、`demo/index.html` に 21 番のカードを追加した。

## [0.34.0] - 2026-07-31

### Added

- **フィールド間の条件を宣言でブロックできるようにした**。従来、`data-attr-required` / `data-attr-disabled` と `data-if` のメッセージはフィールド間の条件を**表示**できたが、**押下のブロックには使えなかった**。属性値の反映はキュー（`requestAnimationFrame`）で行われるため、「最後の欄を直してそのまま次へを押す」操作ではクリック時点の属性が 1 フレーム古く、条件を満たしていない状態で手続きが走った（逆方向でも、直した直後は `disabled` が残っていてクリックが無視された。どちらも実測で再現）。ネイティブ検証（`data-{event}-validate`）はクリック時点の DOM を見るため確実だが、等値・いずれか必須はネイティブの制約では表現できなかった。
  - **`data-validity="{{式}}"` / `data-validity-message="…"`** を追加した。入力要素へ宣言し、条件が偽のとき `setCustomValidity()` にメッセージを設定する。ネイティブ検証に相乗りするため、バブル表示・フォーカス移動・`data-{event}-scroll-on-error`・CSS の `:invalid` がそのまま働く。メッセージを省略すると「入力内容を確認してください」を使う。
  - **`data-{event}-if="{{式}}"`**（非イベントは `data-fetch-if`）を追加した。条件が偽のときは以降のアクション（`-run` / `-confirm` / `-reset-before` / `-before-run` / `-fetch` / `-bind` / `-store-clear` / `-history` / `-redirect`）をすべて実行しない。停止するだけで、メッセージ表示は `data-if` / `data-message` と併用する（開発モードでのみ中断のログを出す）。表示制御の `data-if` とは別物であることを文書で明示した。
  - どちらも手続きの**実行時に同期評価**する。評価順は `data-{event}-validate` の後、`data-{event}-run` の前（ネイティブ検証で表現できるエラーを先に見せ、条件が偽なら run の副作用も起こさない）。
  - 評価スコープはバインディングデータ（継承込み）に、フォーム内で**宣言されている**収集キーを収集値で重ねた値。クリック時点で最新なのは収集値だけ（入力欄の内部値は `change` / `input` の委譲内で同期更新される）ため、直前に変更した入力が必ず条件に入る。収集値に現れないキーは未定義として扱い、`data-if` で非表示になった欄の古い値による誤判定を防ぐ。`data-form-arg` / `data-each-arg` の指定時はそのキー配下へ重ね、`data-form-list` の行ではその行の収集値を使う。
  - 参照が解決できない条件は「満たしていない」と扱い実行しない（ブロック目的の宣言なので安全側へ倒す）。警告ログに属性名と式を出す。
  - `data-fetch-if` は自動取得の再取得判定にも参加する（条件の真偽をシグネチャに含める）。含めないと、条件が偽で見送った後に条件だけが真へ変わっても再取得が起きない。
  - `data-{event}-validate` はフォームが解決できない手続きでは働かないため、`data-validity` が宣言されているのに検証されない構成を開発モードで警告するようにした。

### Changed

- **押下のブロックに `disabled` を使わない方針を文書化した**。HTML 仕様上、無効化されたフォーム部品はクリックイベントを発火しないため、「直したのに押せない」方向は実行時の判定では救えない。ブロックは `data-validity` / `data-{event}-if` で行い、`data-attr-disabled` は視覚的な合図に限る（または `data-attr-class` に置き換える）。
- `data-validity` / `data-validity-message` は評価結果を DOM 属性へ書き戻さない（属性には宣言したテンプレートが残る）。実行時は常に生値から評価する。この経路は共通の属性反映を通らないため、属性値を実行中に外部から書き換えても反映されない（`data-store` と同じく宣言は静的なものとして扱う）。

### Tests

- `tests/field-condition-validation.test.ts` を追加（18 件）。`data-{event}-if` は、一致→不一致に変えて即クリックしても実行されないこと、不一致→一致に直して即クリックすると実行されること、祖先が持つ古い値を非表示分岐の宣言キーがシャドーすること、偽のとき `run` / `confirm` / `redirect` が実行されないこと、中断後も再度押せること、未解決参照で実行しないこと、`data-form-arg` 構成、集約条件、非イベントの `data-fetch-if` を検証する。`data-validity` は、偽で止まりメッセージが設定されること、真で解除されること、既定文言、`data-{event}-validate` が無い場合の非検証と開発モード警告、非表示分岐の除外、いずれか必須、`data-form-list` の行ごとの判定、未解決参照、属性へ書き戻さないことを検証する。
- `playwright/field-condition.spec.cjs` を追加（3 件）。実ブラウザで、`data-validity` がネイティブ検証としてブロックすること、最後の欄を直してそのまま押すと通ること、`data-{event}-if` が条件を満たすまで止めること、条件を壊した直後に押しても送信されないことを確認する。
- `tests/procedure.test.ts` の疑似フラグメントに属性参照（`hasAttribute` / `getAttribute` / `getRawAttribute` / `getParent`）を補った。

### Docs

- `docs/ja/specs.md` に「フィールド間の条件」（`data-validity` / `data-validity-message` / 評価スコープ）と `data-{event}-if` を追加し、手続きの処理順序へ組み込んだ。`data-{event}-validate` の対象フォームの条件も明記した。
- `docs/ja/guide.md` に「フィールド間の条件でボタンを止める」を追加した。
- `README.md` / `README.ja.md` に両属性の項目を追加した。
- `demo/form/field-condition-demo.html` を追加し、`demo/index.html` に 20 番のカードを追加した。

## [0.33.0] - 2026-07-31

### Added

- **編集可能な行（`data-each` と `data-form-list` を併用したコンテナの行）を `data-{event}-copy` / `data-{event}-bind` / `data-fetch-bind` の対象にできるようにした**。従来これらの属性は対象要素のバインディングデータを更新するだけで、入力欄へ同期するのはコピー先が `<form>` のときだけだった。行の入力欄の値は配列の要素データが権威なので、行要素・行内の `<div>`・外側の `<form>` のいずれを指しても入力欄は変わらなかった（行フラグメントのバインディングデータは描画のたびに作り直される一時スコープで、書き込みは次の再描画で消える）。`data-form-list` を持つ外側の `<form>` が必要な構成では入れ子の `<form>` を置けず（HTML の制約）、「契約者住所と同じ」の複写のような処理を属性だけで書けなかった。セレクタが行要素に解決した場合は、行に対応する配列要素を書き換えて所有者へ書き戻すようにした。以降は `data-each` の差分更新から行の入力欄へ反映されるため、画面と収集値が常に一致する。
  - 対象は、コンテナが `data-each` と `data-form-list` の**両方**を持ち、セレクタが解決した要素がそのコンテナの**行要素自身**である場合だけ。行の内側の要素を指した場合と、`data-form-list` を持たない `data-each` の行は従来どおり（行内のスコープ用要素へのバインドを保つため）。
  - 書き込み内容は `copy` が浅いマージ、`bind` が既定で置換（要素データに無いキーの入力欄は空になる）、`-bind-merge` が浅いマージ、`-bind-arg="k"` が要素データの `k` キーへの格納。`data-each-arg` の包みは付けない（入力欄の `name` が要素データのキーと対応するため）。
  - 配列は**書き戻す直前に読み直す**。手続きの開始時点のコピーを使うと、送信から応答までの間に他の行で確定した編集を巻き戻す。同一コンテナの複数行が対象のときは 1 回の書き戻しにまとめる（行ごとに書き戻すと後の書き込みが前を消す）。
  - `data-each-key` の指定時は位置ではなく**キー**で配列要素を特定する（応答を待つ間の並べ替えや行の増減で別のレコードへ書かないため）。行だった要素は属性を読んだ時点で記録し、応答が届くまでに削除された場合は警告ログを出して書き込みを捨てる。
  - `data-{event}-bind` では、送信後に行った行の編集を応答へ上書きし直す（フォームへのバインドと同じ扱い）。行は `<form>` ではないため、従来の再上書き処理は行の入力欄を保護していなかった。
  - 実際の書き込み先は所有者になるため、`haori:bindchange` は所有者要素で発火する（`haori:bindcomplete` は従来どおりバインド先の行で発火）。
  - 要素データの内容が変わらないときは書き戻さない。書き戻すと所有者の再評価が走り、行の中の `data-fetch` が再発火して往復が止まらない（同じ値を書く二度目のコピーで無用な再描画を起こさないためでもある）。
  - 行の描画中に起動された処理（行の中の `data-fetch` など）からの書き戻しは、完了を待たずに次へ進む。描画ループ側はその行の初期化（= 当該処理）の完了を待っているため、書き戻しの完了を待つと相互に待ち合って `Core.scan()` が終わらない。バインディングデータは同期で確定し、描画は進行中のループが再実行で拾う。判定のため `Core.isEachUpdateRunning()` を追加した。所有者が実行中のバインドワークを持つ場合に reentrant 実行へ切り替える扱いは、`bindResult()` の各分岐と揃えた。
  - `data-each` の式が単純な識別子パスでない、配列の所有者が解決できない、要素データがオブジェクトでない（プリミティブの配列）、`data-each-before` / `data-each-after` の固定要素を指している場合は、いずれも警告ログを出してスキップする（手続きは止めない）。

### Fixed

- **`data-{event}-copy` が祖先から継承したキーまでコピーしていた問題を修正した**。コピー元・コピー先のどちらも継承済みのバインディングデータ（`getBindingData()`）を基底にしていたため、祖先が持つ無関係なキー（一覧の配列など）が転送・複製され、コピー先の生データへ焼き付いて以降その祖先の更新がシャドーされていた。どちらも**その要素自身の**バインディングデータだけを対象にした（フォームからの収集がその要素の入力欄だけを対象にしているのと扱いを揃えた。双方向コミットや `-bind-arg` が生データを基底にしているのと同じ理由）。行への複写ではこの継承分が配列の各要素へ入り込むため、修正なしでは要素データが壊れる。

### Tests

- `tests/row-write-copy-bind.test.ts` を追加（19 件）。非イベントの `data-fetch-bind`（行ごとの `data-fetch`）で `Core.scan()` が完了し、行ごとに別の手続きが同じ配列へ書き込んでも互いの結果を消さないことを含む。行を指した copy が対象行の入力欄と配列へ届き他の行を変えないこと、`-copy-params` の絞り込み、複数行の同時指定で互いの書き込みが消えないこと、`data-each-key` 併用時に並べ替え後も同じレコードへ届くこと、bind の全置換・`-bind-merge`・`-bind-arg` の各挙動、送信後の行編集が応答で消えないこと、祖先が `data-form-arg` のキーを所有する構成でも成立すること（全置換の規則が構成によらないこと）、行の内側の要素と `data-form-list` の無い行が従来どおりであること、祖先のキーが焼き付かないこと、識別子パスでない `data-each`・プリミティブ配列の行・`data-each-before` の固定要素・応答前に削除された行で警告してスキップすることを検証する。
- `playwright/row-copy-bind.spec.cjs` を追加（1 件）。実ブラウザで行要素へのコピーが入力欄と収集値へ届き、他の行が変わらないこと、行を追加した直後の行へも複写できること、複写後の編集が配列へ確定することを確認する。

### Docs

- `docs/ja/specs.md` に「編集可能な行への書き込み」を追加し、`data-{event}-copy` / `-copy-source` の基底を「その要素自身のバインディングデータ」に改めた。`ProcedureOptions` の `rowWriteTargets` と、ユーザー編集の印の解除範囲の表も更新した。
- `docs/ja/guide.md` の「繰り返し行の中で『その行の要素』を対象にする」に、`data-form-list` の行へ複写する書き方とフェッチ結果を行へ入れる書き方を追加した。
- `README.md` / `README.ja.md` に行への copy / bind の項目を追加した。
- `demo/form/row-copy-bind-demo.html` を追加し、`demo/index.html` に 19 番のカードを追加した。

## [0.32.0] - 2026-07-30

### Added

- **バインディングデータの指定キーをブラウザストレージへミラーする `data-store` を追加した**。従来、画面をまたいで入力状態を持ち回るには、フォーム値の退避・次画面の初期 `data-bind` への書き戻し・応答の一部の退避・破棄をすべて画面個別の JavaScript で行う必要があった（Haori の読み込み前に `data-bind` 属性を書き換える構成になりがちだった）。1 ストレージキーに 1 つの JSON レコードを持ち、宣言した要素のバインディングデータと双方向にミラーすることで、複数画面のウィザードを `<script>` なしで宣言できるようにした。
  - **復元**は優先属性として `data-bind` の直後に処理する（処理順は `bind` → `store` → `url-param`）。復元値は初期 `data-bind` と同じ扱いになるため、`data-if` の条件・`data-each` の配列・入力欄の初期値としてそのまま機能する。キー単位の差し替えで、レコードに無いキーは `data-bind` の既定値を保つ。復元は各要素の初回スキャン時のみで、`data-if` の再表示では繰り返さない（利用者の編集を初期値へ巻き戻さないため）。
  - **保存**は対象キーの値が変わったときに自動で行う。フォームの双方向コミット・`data-{event}-bind`・`data-fetch` の応答反映はいずれも `Core.setBindingData()` を通るため、**フェッチ応答の一部の退避**も宣言だけで成立する（明示的な保存属性は設けていない）。
  - 書き出しはバインディングデータの確定と**同期**で行う。`Queue`（`requestAnimationFrame`）へ遅延させると、`data-{event}-redirect` による遷移や背面タブで次フレームが来ず、遷移直前の保存を取りこぼすため。間引きは「直前の書き出し内容と変わらなければ書かない」だけで行い、まずキーごとの参照同一性で比較して直列化を省く。
  - 書き込みは宣言したキーだけを置換し、レコード内の他のキーは保持する。画面ごと・要素ごとに担当キーだけを宣言でき、他の画面が保存した値を壊さない。宣言したキーがその要素のバインディングデータに**存在しない**場合はレコードを変更しない（削除は破棄属性だけが行う）。復元より前には書き出さない（`data-bind` の既定値で保存済みの値を潰さないため）。
  - 対象キーの指定（`data-store-params` または `data-store-arg`）を**必須**にした。個人情報を含む状態を扱うため、保存範囲をマークアップ上で常に明示させる。`_fetch` / `_poll` などの予約キー（先頭が `_`）は常に対象外。
  - 対象は宣言した要素**自身**のバインディングデータ。フォームの双方向コミットはフォーム要素自身へ書き込むため、入力状態を保存するなら `<form>` に宣言する（祖先に宣言しても入力値は入らない）。
  - `data-each` の行の内側では無効（同一レコードへ全行が書き込むため）。`input[type=file]` は復元不可（バインディングデータにはファイル名しか入らない）。属性値に式は使用できない。他タブ同期は行わない。いずれも該当時は警告ログを出す。
  - ストレージが無効な環境・容量超過・保存済み JSON の破損・オブジェクトでないレコードは、警告ログを出して継続する（画面は壊さない）。
- **レコードを破棄する `data-{event}-store-clear` を追加した**（`-type` でストレージ種別を指定、非イベントは `data-fetch-store-clear`）。手続きの実行順は `data-{event}-history` の直前。破棄後もミラーは停止せず、宣言要素の書き出し基準を現在値へ更新して、以後は値が変わったときだけ再保存する。復元は破棄より先に済むため、保存した値を表示してから破棄できる。

### Changed

- **セレクタを値に取る属性で、テンプレート式（`{{}}`）を評価した結果をセレクタとして扱うようにした**。従来これらの属性は生の属性値をそのままセレクタとして扱っていたため、`data-change-bind="#plan-scope-{{i}}"` は `querySelectorAll` の例外になり、`data-each` の行の中から「その行の要素」をバインド先・コピー先に指定できなかった（`id` 属性は補間されるのに、それを指す手段が無かった）。行ごとのバインド（行スコープへのフェッチ結果の反映）や、契約者住所をその行の住所欄へ複写する処理（`data-{event}-copy` ＋ `data-{event}-copy-source`）が属性だけで書ける。
  - 対象は `data-{event}-bind` / `data-fetch-bind` / `data-{event}-fetch-state` / `data-fetch-state` / `data-{event}-form` / `data-fetch-form` / `data-{event}-history-form` / `data-{event}-copy` / `data-{event}-copy-source` / `data-{event}-reset` / `data-{event}-reset-before` / `data-{event}-refetch` / `data-{event}-click` / `data-{event}-open` / `data-{event}-close` / `data-{event}-adjust` / `data-{event}-row-*`。`data-{event}-scroll` / `data-intersect-root` / `data-each-visible-root` / `data-poll-state` は従来から評価済みで、扱いを揃えた。
  - `data-{event}-bind-arg` / `-bind-params` / `-copy-params` のようなキー名を並べる属性は対象外（セレクタ属性のみ）。
  - 単体プレースホルダが未解決参照になった場合は「値の指定が無い」ものとして扱う（通常属性の未解決参照を属性削除として扱う規則に合わせた）。値を省略したときの既定動作になる。
- **CSS セレクタとして不正な値で例外にせず、ログ出力してスキップするようにした**。従来は `querySelectorAll` の例外がそのまま手続きを止めていた。同じ手続きの後続のアクションは実行される。セレクタの照会を `Selector` へ集約し、`data-intersect-root` / `data-each-visible-root` / `data-poll-state` / `data-{event}-scroll` も同じ扱いにした。
- `data-url-param` を `data-url-arg` なしで `data-store` と併用した場合に警告ログを出すようにした。`data-url-arg` を省略した `data-url-param` は要素のバインディングデータを全置換するため、復元した値も消える（既存の「同一要素の `data-bind` で宣言した既定値が消える」と同じ理由）。

### Tests

- `tests/store.test.ts` を追加（41 件）。復元（式・`data-if`・`data-each`・`<form>` の text / select / checkbox・`data-form-arg` との併用・`params` と `arg` の併用・既定値の保持・不要なシャドーを作らないこと・`local` の読み取り・破損 JSON・非オブジェクト）、保存（フォーム値・`data-form-arg` 構成・部分更新・`arg` スロット内の保持・非宣言キーの除外・予約キーの除外・同値では書かないこと・宣言キー不在時にレコードを壊さないこと・祖先更新でコピーが解除された直後・フェッチ応答・初期スキャンで既定値が上書きしないこと）、破棄（クリック・`load`・再シード・破棄後の再保存・`local`・キー未指定）、無効条件と異常系（キー指定なし・`data-each` 行内・式を含むキー・不正な種別・容量超過・読み取り失敗）、`data-url-param` との優先順、`data-store` 属性の削除では復元しないこと、原因が複数あるときに種別ごとに警告することを検証する。
- `tests/selector-template.test.ts` を追加（14 件、うち 11 件は修正前に失敗）。行ごとのバインド先・コピー先・コピー元・フェッチ状態の注入先・行コンテナ・フォーム・値調整・リセット対象・ダイアログ・履歴フォーム・スクロール先を式で指定できること（他の行に影響しないこと）、報告の構成（`change` → フェッチ → 行スコープへバインド）が成立すること、不正なセレクタで例外にせず後続のアクションが実行されること、未解決参照のセレクタを指定なしとして扱うこと、静的なセレクタが従来どおり解決することを検証する。
- `playwright/store-wizard.spec.cjs` と 2 画面の HTML を追加（4 件）。実ブラウザで画面をまたいだ持ち回り（入力 → 遷移 → 復元、`data-if` と入力欄の初期値）、バインドと遷移が同一手続きでも応答の退避が間に合うこと、別画面で追加した配列の共存と往復、破棄後に復元されないことを検証する。

### Docs

- `docs/ja/specs.md`: 「ブラウザストレージ」節（`data-store` / `data-store-params` / `data-store-arg` / `data-store-type`）と `data-{event}-store-clear` の節、「セレクタを値に取る属性の解決」節、コアモジュールの `Store` を追加。属性処理の優先順位・プレースホルダ評価順・イベント属性の処理順序・ディレクトリ構造・モジュール依存関係も更新した。
- `docs/ja/guide.md`: 「画面をまたいで入力を持ち回る（`data-store`）」と「繰り返し行の中で「その行の要素」を対象にする」を追加した。
- `README.md` / `README.ja.md`: よく使う属性へ `data-store` と、セレクタ属性のテンプレート式評価を追加した。

## [0.31.0] - 2026-07-30

### Added

- **`data-form-arg` を指定したフォームへ、祖先の `data-bind` が持つ同名キーを反映するようにした**。従来、逆方向同期（バインドデータ → 入力欄）が走るのは `Core.setBindingData()` が**そのフォーム自身**を対象にしたときだけだった。そのため祖先がレコードを所有する構成では、フォーム内の式は `{{detail.name}}` を正しく解決できているのに**入力欄だけが空**という非対称が残り、`data-attr-value` を編集可能な入力へ使う以外にレコードを表示する手段がなかった。祖先が当該キーを所有していれば入力欄へ反映するようにし、参照キー（式が読むキー）と書込キー（`name` が書き込むキー）を構造的に一致させられるようにした。
  - 反映するタイミングは「初期スキャンの完了時」と「祖先のバインドデータ更新で**そのキーの値が実際に変わったとき**」の 2 つ。値が変わっていない更新（同じ祖先の別キーの更新など）では入力欄に触らない。同じ値でも書き戻すと、利用者が確定した編集を巻き戻すため。
  - 対象は祖先の `data-bind` が持つキーだけで、`data-each` の行データと `data-derive` の派生データは対象外。どちらも描画のたびに作り直される仮想スコープで、行単位の書き戻しは `data-form-list` が担う。
  - 同じキーを持つ祖先が複数ある場合は最も近い祖先が権威（式の識別子解決と同じシャドーの規則）。
  - 一覧で選んだ行を編集フォームへ出す構成では、祖先のキーを差し替えるだけで入力欄が入れ替わる。

### Changed

- **祖先が所有するキーについて、双方向コミットが祖先の値を土台に収集値を重ねるようにした**。従来は収集値で丸ごと置き換えていたため、入力欄に対応しないフィールド（`id` など）がフォーム自身のコピーから抜け落ち、そのコピーが祖先をシャドーする結果 **1 回目の編集以降 `{{detail.id}}` が参照できなくなっていた**（URL に使っている場合はリクエストが壊れる）。祖先が当該キーを更新したときはこのコピーを解除して入れ直すため、古い値が残り続けることはない。
  - フォーム自身が `data-bind` で当該キーを宣言している場合の扱いは変えていない（従来どおり収集値で置き換える）。
- **祖先が所有するキーのリセットは、祖先のレコードの内容へ戻すようにした**（フォーム自身に初期 `data-bind` 宣言が無い場合）。あわせて、リセット後にフォーム自身へ当該キーのコピーを作らないようにした。作ると以降その祖先を更新してもシャドーされて届かなくなる。
- **送信後に行われた編集の保護を、祖先へのバインドにも適用するようにした**。従来「入力欄への書き戻しはフォーム自身へのバインドでしか起きない」ことを前提に、上書きし直す対象を `<form>` へのバインドに限っていた。祖先の更新が入力欄へ流し込まれるようになったため、配下に `data-form-arg` フォームを持つ要素へのバインドも同じ扱いに揃えた。揃えないと、保存ボタンの応答が届くまでに入力した値が静かに消える。

### Tests

- `tests/form-arg-ancestor-scope.test.ts` を追加（9 件）。初期表示での反映、祖先の更新による入れ替え、シャドーの解除と式の一致、コミット後も入力欄に無いフィールドが参照できること、値が変わらない更新で編集を巻き戻さないこと、近い祖先が権威になること、`data-each` の行データが対象外であること、リセットの戻り先、送信後の編集が祖先へのバインド応答で巻き戻らないことを検証する。

### Docs

- `docs/ja/specs.md`: 「祖先が所有するレコードの反映（`data-form-arg`）」を追加。`data-form-arg` の属性説明と「送信後に行われた編集の保護」の対象範囲も更新した。
- `docs/ja/guide.md`: 「参照スコープと書込スコープが違うとき」のレシピに、祖先がレコードを所有したまま `data-form-arg` で編集する書き方（推奨③）を追加した。

## [0.30.1] - 2026-07-30

### Fixed

- **属性の削除がキューで実行されるまでの間に書き込まれた値を、あとから消してしまう不具合を修正**。`MutationObserver` は「DOM から属性が消えた」状態を観測すると内部の属性マップへ反映し、あわせて DOM の削除タスクをキューの**末尾**へ積んでいた。一方 `Haori.addMessage` / `addErrorMessage` などの直接書き込みはキューの**先頭**へ積まれるため、削除タスクが待機している間にメッセージを付与すると、付与のあとに削除が走って**値が消えたまま復帰しない終端状態**になっていた。DOM に属性が無い場合は削除タスクを積まないようにした（判定方式は属性設定側の「書き込み不要なら積まない」と同じ）。
  - 実害が出るのは**フェッチエラーの再試行**。`data-{event}-fetch` のエラー応答は描画前に対象スコープのメッセージを一度クリアするため、クリア → 観測反映（削除タスク）→ 最新応答のメッセージ付与 の順で必ずこの並びが起こる。競合が成立すると、**2 回目以降のエラーでフィールドのメッセージが 1 つも表示されない**（`data-message` が付かない）。バリデーションエラーの原因が画面に出ないため、利用者からは「送信できないのに理由が分からない」状態になる。
  - 発生はキューの実行タイミング依存（1 フレームの処理時間上限で分割された場合に成立しやすい）で、常には起きない。単体テストでは全体実行時に数回に 1 回再現していた。
  - `data-attr-*` の削除（生属性と反映先属性）も同じ経路のため同時に修正した。DOM に残っている属性の削除は従来どおり反映される（意味は変えていない）。

### Tests

- `tests/attribute-removal-echo-race.test.ts` を追加（3 件、うち 2 件は修正前に失敗）。DOM から消えた属性の観測反映が後から付与した値を消さないこと、DOM に残っている属性の削除は従来どおり反映されること、`data-attr-*` の別名属性でも成立することを、キューへの積み順を明示して検証する。
- `tests/fetch_error_array.test.ts`: 「再試行時に既存メッセージをクリアし、常に最新の1応答へ置き換える」が負荷時に不定に失敗していた原因は本修正の不具合そのものだった（テスト側の待機不足ではない）。判定内容は変更していない。

## [0.30.0] - 2026-07-29

### Fixed

- **`data-if` が偽の分岐配下の入力がバリデーション対象から外れない不具合を修正**。非表示分岐（`data-if-false`）の入力は値収集（`Form.getValues`）では除外されるのに、ブラウザの制約検証では対象に残っていた。そのため非表示分岐に `required` の入力があると、`data-{event}-validate` もネイティブの `checkValidity()` も通らず、**表示中の分岐だけを入力しても送信できなかった**。しかも `reportValidity()` は `display: none` の要素へフォーカスできないため、ブラウザは何も表示せずに止まり、利用者からは原因が分からない状態だった。非表示のあいだ配下のフォームコントロールへ `disabled` を付与し、収集と同じ基準で検証対象から外すようにした。
  - 付与した `disabled` にはエンジン管理の印（`data-haori-if-disabled`）を付け、表示へ戻すときに**印がある要素だけ**を復帰させる。利用者が指定した `disabled`（`data-attr-disabled` の評価結果を含む）は表示後も維持される。入れ子の `data-if` が偽の分岐へは踏み込まないため、外側だけが表示に戻っても内側の入力は検証対象外のままになる。
  - `data-{event}-validate` の走査（`findFirstInvalid`）でも `data-if-false` 配下をスキップするようにした。非表示になった後に差し込まれた要素を取りこぼさないための保険。
  - 値収集の挙動は変えていない。副次的に、`new FormData(form)` によるネイティブ直列化からも非表示分岐が除外され、`Form.getValues` と一致するようになった。
  - `data-if` が偽のあいだ配下が再評価されない（`data-attr-required` などで制約を解除できない）点は仕様どおりで変更していない。この修正により、その回避策は不要になった。
- **識別子として使えないバインドキーが 1 つあると、同じスコープのすべての式が評価できなくなる不具合を修正**。式は `new Function(...バインドキー, 本体)` として組み立てるため、バインドキーは関数の引数名になる。`<input name="customer.email">` のようにドットを含む `name` があると、そのキーがそのまま引数名に並んで**引数リスト自体が壊れ**、`Failed to compile expression`（`Arg string terminates parameters early`）となって**無関係な `{{…}}` や `data-if` まで巻き添えで壊れていた**。引数名にできないキーは式のスコープへ載せないようにした。
  - 対象は `name` 由来のキーだけではない。`data-fetch` 応答の JSON キーや `data-bind` の JSON キーも同じ経路でバインドキーになるため、`{"total-count": 5}` のような応答を受けた時点でその要素配下の全式が壊れていた。
  - **`a,b` のようにカンマを含むキーは、例外も警告も出さずに引数の位置をずらし、他のキーの値を壊していた**（そのキーより後ろのキーが `undefined` になる）。`{a}` / `a=1` のような引数パターンになる形も同様に除外する。
  - 載せなかったキーを式が参照した場合は**未解決参照**として扱う（表示は空、`data-attr-*` は属性削除）。収集値・送信形式は変えていない（`name="customer.email"` はフラットなキーとして収集され、クエリでも `customer.email=...` のまま）。
- **入力要素自身に付けた `data-{event}-bind` が、その編集自身の「編集済みの印」を解除する不具合を修正**。フェッチを伴わない `change` / `input` のバインドは、入力欄から収集した編集値をバインドデータへ写す双方向コミットであり、値の供給ではない。にもかかわらずフェッチ応答の反映と同じ経路を通り、**バインド先配下すべての印を解除していた**。参照キーと書込キーが別の構成（`data-attr-value="{{record.a}}"` の欄を `data-change-bind-arg="draft"` へ書き込む等）では、次の項目を編集した瞬間に、まだ更新されていない参照キーの評価結果（空）で前の項目が上書きされ、**画面表示だけでなく収集値とバインドデータも空になっていた**（実ブラウザで確認。入力したはずの値が空で登録される）。バインド先を指定しない暗黙のコミットと同じ扱いに揃え、印を解除しないようにした。
  - 0.29.0 の CHANGELOG で「印を解除する操作」に挙げた `data-{event}-bind` は、フェッチを伴う場合に限る。同版で案内した「参照キーと書込キーを揃える制約は編集値を守るためには不要」も、この修正で `data-{event}-bind` を使う構成へ正しく当てはまるようになった。
  - 挙動差が出るのは「利用者が手で編集した欄の値が、同じイベントの `data-{event}-bind` が書き込むキーから導出される」場合のみで、その欄は編集値が維持される（従来は導出値へ再計算されていた）。**手編集していない欄は従来どおり更新される**。常に追従させたい導出値の欄は `readonly` にする（編集できない欄には印が付かない）。バインド先を指定しない暗黙のコミットでは従来から編集値が維持されるため、両者の扱いが揃った。
- **`data-{event}-reset` / `data-{event}-reset-before` がフォーム配下の `data-each` の描画結果を消したまま復元しない不具合を修正**。リセットは `data-each` の複製行を削除し、その後の再評価で描き直す前提だったが、**「この要素データで描画済み」という記録（要素データの署名）を削除時に破棄していなかった**ため、続く再評価が差分更新を省略して行が復元されなかった。フォーム内に API 取得の選択肢を `data-each` で描く構成では、リセットを伴う操作の後に選択肢が 0 件のまま残り、要素データを同じ場所から供給し直しても（`data-{event}-refetch` を併用しても）署名が同値のため戻らなかった。複製行の削除時に署名を破棄し、リセット後の再評価で現在のデータから描き直すようにした。
  - 「ダイアログを開くボタンには必ず `data-{event}-reset-before` を付ける」という運用と、フォーム内の `data-each` 選択肢を併用できるようになった。回避策として選択肢の描画をフォームの外へ出す必要はない（送信値になる入力欄では外へ出せない）。
  - リセットの意味は変えていない。前回の選択状態は解除され、`data-form-list` の複製行はフォーム自身のバインドデータが初期宣言へ戻ることで初期件数へ戻り、要素データが空になっていれば行は復元されない。

### Added

- **識別子として書けないバインドキーを式から読むための `haori.data` を追加**。予約名前空間 `haori` に、そのスコープの解決済み要素データを載せる（例 `haori.data['customer.email']`）。ドットや記号を含む `name` 由来のキー、非 ASCII のキーが対象。従来の組み込みヘルパーと同じく**式が `haori` を参照している場合のみ注入**するため、他の式のコストは変わらない。読み取り用途の浅いコピーで、書き込んでもバインドデータは変わらない。
- **式のコンパイルに失敗した `data-if` を、falsy とは区別して報告するようにした**。コンパイル失敗の評価結果は `null`（= falsy）になるため、開発モードの診断が「参照スコープでは条件が真に見えるのに falsy で非表示」という矛盾した内容になり、原因に辿り着けなかった。コンパイルできなかったことを名指しで報告する。

### Docs

- `docs/ja/specs.md`: `data-if` の動作を実装に合わせて訂正した。非表示時に「子要素をDOMから除去 (unmount)」と記載していたが、**要素は DOM に残る**（本件の原因そのもの）。あわせて非表示時の `disabled` 付与と検証対象外、配下を再評価しないこと、表示時の復帰順序を明記し、`data-if-false` 分岐の節へバリデーションの扱いを追記した。
- `docs/ja/guide.md`: 「非表示にした入力はバリデーションにも含まれない」を追加し、構成例、利用者指定の `disabled` が維持されること、`data-attr-required` では解除できないこと、`fieldset` の `disabled` 併用が不要になったことを記載した。
- `docs/ja/specs.md`: 「バインドキーと識別子（`name` の命名）」を追加し、引数として載せるキーの条件、載せなかったキーの扱い（未解決参照）、収集値・送信形式が変わらないこと、開発モードの警告を表で明記した。組み込みヘルパーの節へ `haori.data` を追記した。
- `docs/ja/guide.md`: 「ドットを含む `name`（識別子として書けないキー）」のレシピを追加し、`haori.data` での参照、`data-form-object` へ変える場合の送信形式の違い、開発モードの警告を記載した。
- `docs/ja/specs.md`: 「ユーザー編集と宣言バインドの権威」の解除条件を、`data-{event}-bind` はフェッチを伴う場合のみ解除する形へ書き分けた。導出値の欄を常に追従させたい場合の書き方（`readonly` にする、明示的な供給を契機にする）も追記した。
- `docs/ja/guide.md`: 「参照スコープと書込スコープが違うとき」のレシピへ、入力要素自身の `data-change-bind` でも編集が保持されることと構成例、導出値の欄を `readonly` にする注意を追記した。
- `docs/ja/specs.md`: `data-{event}-reset` の手順に描画済み判定の破棄を追記し、`data-each` の行がリセットでどう扱われるか（要素データの置き場所で決まること）を明記した。
- `docs/ja/guide.md`: `data-click-reset` に、フォーム内の `data-each` 選択肢がリセット後も残ることと構成例を追記した。
- `docs/ja/specs.md` / `docs/ja/guide.md`: 見出しのバージョン表記が 0.11.1 のまま取り残されていたため、公開済みの 0.29.0 へ揃えた。

### Tests

- `tests/if-false-validation-exclusion.test.ts` を追加（7 件、うち 5 件は修正前に失敗）。非表示分岐の `required` が検証対象外になること、値収集は変わらないこと、表示中の分岐は従来どおり止まること、表示と非表示の往復に追随すること、利用者指定の `disabled` が維持されること、入れ子の `data-if` が独立して追随すること、`data-each` の行を含む分岐でも成立することを検証する。
- `playwright/if-false-validation.spec.cjs`（および repro HTML）を追加（2 件）。ネイティブの検証 UI とフォーカス可否は実ブラウザでしか確認できないため、実際に操作して `willValidate` / `checkValidity()` / 手続きの通過と収集値を確認する。
- `playwright/commit-bind-user-edit.spec.cjs`: 最後の項目の `change` コミットを待たずに収集していたため、負荷時に「DOM と収集値は正しいがバインドデータの最後の項目だけ空」を掴んで不定に失敗していた。バインドデータが揃うまで待つようにした。
- `tests/binding-key-identifier.test.ts` を追加（20 件、うち 16 件は修正前に失敗）。ドット・ハイフン・先頭が数字・空白・予約語・カンマ・分割代入の形・既定値の形の各キーが他の式を壊さないこと、カンマ入りキーが他のキーの値をずらさないこと、分割代入の形が同名のキーを遮蔽しないこと、`haori.data` で読めること、載せなかったキーが未解決参照になること、開発モードでキーごとに一度だけ警告し本番では警告しないこと、コンパイル失敗の `data-if` が falsy と区別して報告されることを検証する。
- `playwright/binding-key-identifier.spec.cjs`（および repro HTML）を追加（1 件、修正前に失敗）。実ブラウザで、ドットを含む `name` があっても同スコープの `data-if` と `{{…}}` が評価され、収集値がフラットなキーのまま変わらないことを確認する。
- `tests/commit-bind-user-edit.test.ts` を追加（6 件）。参照キーと書込キーが別でも順に編集した 3 項目が DOM / 収集値 / バインドデータのすべてで保持されること、同一 `name` ラジオの bind では `data-if` の依存欄が従来どおり切り替わること、手編集していない導出値の欄は更新されること、手編集済みの欄は維持されること、`readonly` の欄は常に追従すること、`data-{event}-reset` は従来どおり印を解除することを検証する。
- `playwright/commit-bind-user-edit.spec.cjs`（および repro HTML）を追加（2 件、1 件は修正前に失敗）。実ブラウザは dirty value flag を持ち値の権威の伝わり方が異なるため、実際に 3 項目を順に入力して DOM・収集値・バインドデータを確認する。修正前は 3 つすべてで前 2 項目が空になっていた。
- `tests/fetch_error_array.test.ts`: 「再試行時に既存メッセージをクリアし、常に最新の1応答へ置き換える」の待機条件がクリア直後の中間状態でも成立し、負荷時に「name が未反映」の瞬間を掴んで失敗していたため、最新応答の name が書き直されるところまで待つようにした。
- `tests/reset-each-render.test.ts` を追加（6 件、うち 4 件は修正前に失敗）。`reset-before` の後も選択肢が残ること、選択状態だけが解除されること、`reset` 単体でも復元されること、リセット後に同じ要素データを供給し直しても（再取得相当）復元されること、要素データが空なら復元しないこと、`data-form-list` の複製行は初期件数へ戻ることを検証する。
- `playwright/reset-each-options.spec.cjs`（および repro HTML / JSON）を追加（1 件、修正前に失敗）。実ブラウザで、フェッチで取得した選択肢がリセット後も `<select>` に残り、選択だけが解除されることを確認する。
- `tests/attr-value-collection.test.ts`: 0.29.0 で追加した「短絡で値が確定する式は未解決参照にならない」が、他ケースの後追い評価による警告を拾って不定に失敗していたため、判定対象を対象の式に限定した。

## [0.29.0] - 2026-07-28

### Changed

- **確定したユーザー編集を宣言バインドの再適用より優先するようにした（破壊的変更）**。宣言バインド（`value="{{式}}"` / `data-attr-value` / `checked="{{式}}"` / `data-attr-checked` / `option` の `selected="{{式}}"` / `data-attr-selected`）は再評価のたびに評価結果を入力欄へ書き戻していたため、**評価結果が変わっていない再評価でも編集値が上書きされていた**。利用者が `change` / `input` で確定した入力欄には「編集済みの印」を付け、明示的な値の供給を受けるまでその欄への再適用を抑止する。属性の反映は従来どおり行い、DOM の値・チェック状態と内部値（収集値）は編集値のまま保つ。
  - 印を解除する（= 宣言バインドが権威を取り戻す）操作は次のとおり。`data-fetch` / `data-{event}-fetch` の応答反映と `data-{event}-bind`（リクエストを組み立てた時点までの編集のみ。それより後の編集は 0.28.0 と同じく保持）、`data-{event}-reset` / `data-{event}-reset-before`、`data-{event}-copy`、`data-each` の行の再利用で要素データが入れ替わったとき（その行の中だけ）、`Core.setBindingData()` の直接呼び出し。
  - 解除しない更新は次のとおり。`change` / `input` の双方向コミット、`data-url-param` の再評価（再評価ごとに走るため）、`data-poll` の応答反映（利用者が要求していない自動取得なので、これまでの編集をすべて応答へ上書きし直す）、`_poll` / `_fetch` / 可視範囲などエンジン管理変数の更新。
  - これにより、0.27.0 で案内した「式が参照するキーと `name` が書き込むキーを揃える」という制約は、編集値を守るためには不要になった。揃えることは依然として推奨（再取得の応答で編集前の値へ更新される点と、画面とバインドデータが一致する点で素直）だが、揃っていない既存画面の書き換えは不要。
  - フォーカス中の要素へ再適用しない従来の規則は変更していない。今回追加したのは「フォーカスが外れた後の、確定済みの編集」の保護。
  - `Core.setBindingData()` に第 6 引数 `userEditBaseline` を追加した（既定は現在の通し番号 = すべて解除、`null` は解除しない）。外部から呼ぶ場合は既定のままで「明示的な供給」として扱われる。

### Fixed

- **`data-attr-value` で表示した編集フォームで、次の項目を編集すると直前の項目が取得時の値へ戻る不具合を修正**（上記 Changed による）。レコードオブジェクトを参照する式で値を表示し、入力欄は `name` で平坦キーへ書き込む構成（`<input name="name" data-attr-value="{{detail?.name || ''}}">`）で、3 項目を順に入力すると最後の 1 項目しか残らなかった。画面表示だけでなく収集値も古くなるため、保存すると**利用者が気付かないまま編集が失われる**状態だった。引き金は `change` の双方向コミットが起こす再評価に限らず、無関係なキーの更新など**あらゆる再評価**だった。
- **`change` / `input` の双方向コミットが、祖先のバインドデータをフォーム自身へ焼き付ける不具合を修正**。コミット先の土台に「祖先とのマージ結果」（`ElementFragment.getBindingData()`）を使っていたため、一度編集するとその時点の祖先のキーがフォーム自身の `data-bind` へコピーされ、**以降その祖先を更新してもフォーム自身の古いコピーにシャドーされて届かなくなっていた**。一覧を更新したのに詳細フォームの表示が古いまま残る、レコードを空にしても入力欄が前のレコードの値を表示し続ける、といった形で現れる。土台をフォーム自身のバインドデータ（`getRawBindingData()`）に限定した。
  - 併せて、マージ結果のキャッシュオブジェクトへ直接 `Object.assign` していた問題も解消した（キャッシュを書き換えるため、同じフラグメントを参照する後続の評価にも影響していた）。
- **`data-form-arg` を指定したフォームで、双方向コミットが平坦なキーへ書き込む不具合を修正**。`Core.changeValue()` と `Form.reset()` は指定キーの配下へ書いていたのに、`change` / `input` のコミットだけが平坦に書いていた。指定キーを参照する式（`data-attr-value="{{detail?.name}}"` など）から編集値が見えず、**参照キーと書込キーを揃える設定にしても揃わない**状態だった。コミットも指定キーの配下へ書くようにした。
- **`data-{event}-reset` で宣言バインド由来の値が空にならない不具合を修正**。`form.reset()` は `value` / `checked` / `selected` 属性を既定値として復元するが、宣言バインドは評価結果をこれらの属性へ書くため、**「前回の評価結果」が既定値として復元されていた**。復元された値は続く値収集と双方向コミットでバインドデータへ固定されるため、編集ダイアログを閉じて新規追加を開くと前回の全項目が残留した。リセット時に宣言バインドで値・状態が決まる入力の DOM 側を空へ揃え、その後の再評価で現在の評価結果を入れ直すようにした。
  - 併せて、リセットがフォーム自身のバインドデータを初期 `data-bind` 宣言（宣言がなければ空）へ戻すようにした。従来は宣言が無いフォームで何もしなかったため、リセット前のコミットで書かれた値が残り、そのキーを参照する式が古い入力値を復元していた。
  - 再評価とバインドデータ更新の順序を入れ替えた。従来の順序では、宣言バインドで値が決まる入力について「収集した空の値」をバインドデータへ書いた後に DOM だけが評価結果へ変わり、画面とバインドデータが食い違ったまま残っていた。

### Added

- **未解決参照により `data-attr-*` の反映を見送ったことを開発モードで警告するようにした**。未解決参照のときは属性を削除し値も空へ揃えるが、画面上は「なぜか空になる」ようにしか見えず、原因の宣言に辿り着けなかった。属性名とテンプレートを名指しで報告する（同じ宣言は一度だけ。再評価ごとには出さない）。評価結果が素直に `null` / `false` になった場合は宣言どおりの動作なので報告しない。

### Docs

- `docs/ja/specs.md`: `data-attr-*` に「ユーザー編集と宣言バインドの権威」節を追加し、印の解除条件を表で明記した。`data-form-arg` にコミット先の記述、`data-{event}-reset` に手順の記述を追加した。未解決参照の規則が `src` / `href` に限らずすべての `data-attr-*` 対象属性へ適用されること、`?.` / `??` / `||` / `&&` の短絡で値が確定する式は未解決参照にならないこと、上記の開発モード警告を明記した。
- `docs/ja/guide.md`: 「`name` 付き入力では参照スコープを書込スコープに揃える」レシピを現行仕様へ更新した。巻き戻りが起きないこと、それでも揃えることを推奨する理由を明記した。

### Tests

- `tests/user-edit-priority.test.ts` を追加（10 件）。順に編集しても前の項目が保持されること（DOM 値と収集値の双方）、未編集の欄は依存値の変化で更新されること、選択とチェック状態も巻き戻らないこと、明示的な供給では評価結果が反映されること、`data-{event}-reset` で空になること、フェッチ応答が送信前の編集を更新して送信後の編集を残すこと、ポーリングでは編集が保持されること、コミットが祖先を焼き付けないこと、`data-form-arg` の配下へ書くこと、再利用行で行データが入れ替わると反映されることを検証する。
- `playwright/user-edit-priority.spec.cjs` と `playwright/user-edit-priority-repro.html` を追加（2 件、いずれも修正前に失敗）。実ブラウザは dirty value flag を持ち、jsdom とは値の権威の伝わり方が異なるため、実際に 3 項目を順に入力して確認する。
- `tests/attr-value-collection.test.ts`: 未解決参照で反映を見送ったことを開発モードで警告すること（1 件、追加前に失敗）と、短絡で値が確定する式（`{{detail?.id || dialog?.id || id || ''}}`）は未解決参照にならず `''` が反映されること（1 件、対照）を追加した。

## [0.28.0] - 2026-07-28

### Changed

- **`data-each` の行が行外データの更新へ追従するようにした（破壊的変更）**。一覧（`data-each` の配列）が同値のときは行の再評価そのものを省略していたため、**行の中から行の外を参照している式が更新されなかった**。行内で別の一覧を `data-each` で描画する構成や、行内で親スコープの値を参照する構成（`{{row.amount}}{{unit}}`）が該当する。省略の判定を「一覧が同値」から「一覧が同値 **かつ** テンプレートが行スコープの名前だけを参照している」へ変更した。
  - 行スコープの名前とは `data-each-arg` と `data-each-index` で公開されるものを指す。判定できない場合はすべて「行の外を参照している」とみなして再評価する（テンプレート未確定、`data-each-arg` の無い構成、解析できない式、既知でない `data-*` 属性）。
  - この結果、行の外を参照するテンプレートでは、祖先のバインド更新のたびに行の子孫が再評価される。省略が効かなくなるぶん描画コストは増えるが、更新が届かない状態を優先して解消した。行スコープだけで完結するテンプレート（`data-each-arg` を指定し、行データのキーだけを参照する構成）では従来どおり省略される。
  - 判定はテンプレート単位で不変なため、一度求めた結果を保存して再利用する。

### Fixed

- **行内の `data-each` が後から届いた選択肢を描画しない不具合を修正**（上記 Changed による）。一覧を別途取得して行内の `<select>` へ流し込む構成（行ごとの外部キー選択肢）で、行の描画が先に終わっていると選択肢が空のままになり、利用者が選べないまま**空の外部キーが送信される**状態だった。実ブラウザで確認したところ、選択肢は 42 件届いてスコープからも見えているのに `<select>` は `data-each-before` の 1 件だけで、無関係な項目を編集して行の要素データが変わって初めて 43 件が描画されていた。
- **送信後に行ったユーザーの編集が、遅れて届いた応答で静かに巻き戻る不具合を修正**。フェッチの応答はリクエストを組み立てた時点の内容を反映したものなので、その後の編集より古い。それをそのままフォームへバインドしていたため、送信中に入力した値が画面からも収集値からも消えていた。応答を `<form>` へバインドする直前に、送信データを確定した後に編集された入力欄の値だけをバインドデータへ上書きし直すようにした。
  - 判定は入力欄ごとの「ユーザー編集の通し番号」で行う。番号は `change` / `input` の委譲で内部値を DOM から同期した直後に発番するため、利用者の操作だけが対象で、`Core.setBindingData()` やバインド由来の書き戻しでは発番しない。
  - 上書きはバインドデータの段階で行う。入力欄への書き戻し（`Form.syncValues`）と宣言バインドの再評価（`data-attr-selected` など）はどちらもバインドデータを基準にするため、この 1 か所で両方が整合する。書き込み側だけを止める方式では、宣言バインドで選択状態を決める `<select>` の巻き戻りを防げない。
  - 上書きするのは編集された入力欄のキーだけなので、編集していない項目には応答の値がそのまま反映される（サーバが計算した合計や整形済みコードなどの派生値は失われない）。送信のきっかけになった編集はリクエストに含まれているため、応答の値が権威となる。
  - ラジオボタンは、排他で未チェックになった同名の兄弟もまとめて保護する。起点要素だけを保護すると、グループの一部だけが巻き戻ってチェック状態が食い違う。
  - `data-form-list` の行は位置合わせで対応付ける。応答が返した行数が変わっている場合、対応する位置が無い編集は反映されない。

- **入力要素へ付けた `data-form-list`（同名リスト）が機能しない不具合を修正**。仕様書が示す `<input name="tags" value="js" data-form-list>` の形が、収集でも書き戻しでも配列として扱われていなかった。
  - 収集は属性値の有無で判定していたため、値を省略した宣言（仕様書の例そのもの）が配列にならず、同名の入力が互いを上書きして**最後の 1 件だけ**が残っていた（`{"tags":"ts"}`）。キーは `name` が決めるので、属性の有無で判定するようにした。
  - 書き戻しは配列をそのまま 1 つの入力へ渡していたため、カンマ連結された 1 つの文字列が**同名の入力すべてに複写**されていた（`["js,ts","js,ts"]`）。同じ収集キーの出現順に配列の要素を配るようにした。出現順は収集時の並びと同じなので、収集 → 書き戻しで値の対応が保たれる。要素数より入力欄が多い場合、余りの入力欄は空になる。出現順は `values` が切り替わる単位（`data-form-object` の中、`data-form-list` の行ごと）で数え直す。
  - チェックボックスグループと複数選択 `<select>` は例外とし、`data-form-list` を併記していても従来どおり配列そのものを選択状態として解釈する（位置で配ると選択状態を決められないため）。
  - これに伴い `Form.syncRowValues()` の第 3 引数（行のインデックス）を削除した。出現順で対応付けるようになり、行のインデックスは配布に使わなくなったため（仕様書のパブリック API 一覧には含まれていないメソッド）。

- **`<form>` の named access で開発モードのバインド更新が例外になる不具合を修正**。HTML 仕様の named access により、`<input name="id">` を含むフォームでは `form.id` が文字列ではなく input 要素を返す。診断用の識別子を組み立てる箇所が `target.id.trim()` を呼んでいたため `TypeError: id.trim is not a function` となり、`Core.setBindingData()` ごと reject していた。`id` 属性から直接読み取るようにした。
  - 条件は「開発モード（`<script data-dev>`）」かつ「`data-derive` を持つ要素の祖先に `name="id"` の入力を含む `<form>` がある」。本番モードでは診断が早期 return するため発生しない。`Core.dumpScope()` のラベルにも同じ読み取りがあり、こちらは `#[object HTMLInputElement]` と表示されるだけだった。
  - 0.27.0 で式の識別子解決を window から切り離したが、ソース内の直接的な DOM プロパティ読み取りは対象外だった。今回その残りを塞いだ。
- **入れ子データをテキストで送る経路で `[object Object]` になる不具合を修正**。`data-form-list` の行データのようなオブジェクトの配列を GET のクエリ・`application/x-www-form-urlencoded`・`multipart/form-data` で送ると、配列の要素だけ `String()` に任せていたため `materials=%5Bobject+Object%5D` となり、サーバ側で復元できなかった。単一のオブジェクト値は以前から JSON 文字列にしていたため、配列の要素も同じ規則へ揃えた（要素ごとに JSON 文字列化し、同名キーを繰り返す）。
  - スカラーの配列は従来どおり値をそのまま同名キーの繰り返しで送る（`tags=js&tags=ts`）。
  - 配列要素の `null` / `undefined` は、これまでの `'null'` / `'undefined'` という文字列ではなく空文字になる。単一の値のときの扱いと揃えた。
  - 入れ子の構造を素直に送る場合は JSON body（既定の POST）を使う。テキストで送る経路は 1 つの値が 1 つの文字列になるため、構造を保つには要素ごとの JSON 文字列にするしかない。
- `package-lock.json` の版数が 0.23.0 のまま取り残されていたため 0.28.0 へ揃えた。0.24.0 以降の版数繰り上げで更新されていなかった。

### Tests

- `playwright/form-named-access.spec.cjs` と `playwright/form-named-access-repro.html` を追加。jsdom は named access の組み込み上書きを実装しないため、実ブラウザで確認する。修正前は `thrown: TypeError: i.id.trim is not a function` で失敗する。
- `tests/payload-nested-serialization.test.ts` を追加（3 件、いずれも修正前に失敗）。クエリと urlencoded での行データの JSON 文字列化、スカラー配列が従来どおりであることを検証する。
- `tests/form-value-list.test.ts` を追加（6 件、うち 5 件は修正前に失敗）。属性値の省略・明示の両方での収集、出現順の配布、要素数より入力欄が多い場合、`data-form-object` と `data-form-list` の行での数え直しを検証する。
- `tests/each-outer-scope-reactivity.test.ts` を追加（3 件）。行内 `data-each` の選択肢描画、行内の宣言バインドの再評価、行外更新後も選択が保たれることを検証する。
- `tests/user-edit-after-request.test.ts` を追加（5 件）。応答より後の編集が保護されること、送信前の編集は応答が権威であること、編集が無ければ応答がそのまま反映されること、宣言バインドの `<select>` とラジオグループでも保護されることを検証する。
- 追加した 8 件のうち 5 件は修正前に失敗する。残る 3 件は適用範囲が広がりすぎないことを守るガードで、修正前後のどちらでも通る。
- `tests/core.test.ts` の「同じ行データなら data-each の再利用行を再評価しない」を、テンプレートが行スコープだけを参照する構成へ改めた（従来のテンプレートは行外の `renderSpy` を参照しており、上記 Changed では再評価が正しい）。併せて「行の外を参照する行は行データが同値でも再評価する」を追加した。

## [0.27.0] - 2026-07-28

### Added

- **定期取得トリガー `data-poll-*` を追加**。一定間隔で手続きを繰り返し実行する専用トリガー属性で、別端末や別プロセスでの操作完了をサーバへ問い合わせ続ける「完了待ち」画面に使う。アクション語彙は `data-{event}-*` と共通のため、`data-poll-fetch` / `data-poll-data` / `data-poll-bind` / `data-poll-bind-arg` / `data-poll-bind-merge` / `data-poll-fetch-method` / `data-poll-fetch-state` などがそのまま使え、バインドの適用規則とエラーメッセージの振り分けも通常のイベント属性と同一。`data-intersect-*` と同じ「専用トリガー属性」の構成を踏襲している。
  - `data-poll-interval`: 取得間隔（ミリ秒）。省略時 5000、下限 100（下回る値と数値化できない値は補正し開発モードで警告）。初回は間隔を待たずに即時実行し、2 回目以降は**前回の手続き完了時点**から計測するため、応答が間隔より遅い場合もリクエストは多重化しない。
  - `data-poll-timeout`: 開始からの打ち切り時間（ミリ秒）。省略時は無制限。間隔タイマーとは独立に計測するため、バックグラウンドタブでタイマーが抑制されていても指定時刻に到達する。
  - `data-poll-until`: `{{式}}` が真になった時点で恒久停止。各リクエストの**実行前**と取得成功後の**バインド反映後**の両方で評価するため、初期状態で条件が成立している場合は 1 回も通信しない。式は対象要素自身のバインドスコープで評価する。未解決参照は「成立していない」として扱い停止しない（開発モードで警告）。
  - `data-poll-error-limit`: 連続失敗回数の上限に達したら恒久停止。省略時は無制限（回線の一時的な切断でポーリングが停止しないようにするため）。成功時に連続失敗回数は 0 へ戻る。HTTP エラー応答とネットワーク断のどちらも失敗として数える。
  - `data-poll-disabled`: 真の間は実行を抑止する一時停止。抑止中も `data-poll-timeout` の経過時間は進み、`data-poll-until` は評価しない。
  - `data-poll-state`: ポーリング状態 `_poll`（`running` / `paused` / `stopped` / `timedOut` / `stopReason` / `count` / `elapsedMs`）の注入先セレクタ。値省略で自要素。`data-fetch-state` と同様に `data-bind` 属性は汚さない。注入は状態遷移時のみ行い、リクエスト単位の `loading` / `success` / `error` は `data-poll-fetch-state`（`_fetch`）が担う。`data-poll-bind` は既定でバインド先を全置換するため、注入先が bind 先と同じ要素になる構成では取得成功のたびに `_poll` が失われる。これを検知した場合のみ書き戻すことで、毎周期の注入コストを避けつつ状態を維持する。
  - 恒久停止は `until` / `timeout` / `error` / `detached`（DOM からの除去）の 4 つで、`data-if` による非表示（祖先が非表示の場合を含む）と `data-poll-disabled` は条件が戻れば再開する一時停止として扱う。`data-if` は要素を DOM から削除せず祖先へ `data-if-false` を付与するため、非表示の判定は毎周期祖先方向を確認して行う（`MutationObserver` の属性通知は変更のあった要素自身にしか届かないため、配線に依存しない方式にしている）。
  - 停止はリクエストを中断しない。打ち切り時点で通信中だったリクエストの応答は通常どおりバインドまで処理されるため、`_poll.timedOut` が真になった直後に取得結果が反映されることがある。
  - タブが非表示から表示へ戻った時点（`visibilitychange`）で待機中の間隔を打ち切って即時実行する。バックグラウンドタブではブラウザがタイマーを大きく抑制するため、復帰直後の検知遅延を抑える補正。指定した間隔はバックグラウンドでは保証されない。
  - 登録の同一性は `data-poll-*` の**生の属性値**（テンプレート展開前）だけで判定する。評価値は呼び出しごとに再評価されるため（`data-poll-until` の `false` → `true`、`data-poll-data` の `{{...}}` など）、評価値を含めると設定変更と誤認して登録を張り直し、`data-poll-timeout` の起点がリセットされて永久に到達しなくなる。
- **`haori:polltimeout` / `haori:pollstop` イベントを追加**。`data-poll-timeout` への到達時と恒久停止時に発火する（打ち切り時は `polltimeout` → `pollstop` の順）。`detail` は `polltimeout` が `{count, elapsedMs}`、`pollstop` が `{reason, count, elapsedMs}`。`data-on` で宣言的にも受け取れる。停止理由が `detached` の場合は要素が既に切り離されているため発火しない。

- **`data-{event}-row-remove-empty` を追加**。`data-{event}-row-remove` の「最後の 1 行を残す」動作を解除し、0 件まで削除できるようにする。可変件数（0〜N 件）の入力に使う。既定を変えずオプトインとしたのは、「最低 1 行は消えない」前提で作られた既存画面の挙動を変えないため。
- **`data-form-name` を追加**。値収集のキーを宣言する属性で、`name` 属性の代わりに、または `name` と併記して使う。収集・逆方向同期・サーバのエラー応答の振り分けのすべてで、`data-form-name` があればそちらを収集キーとし、無ければ `name` を使う。
  - **主な用途は `data-form-list` の行内のラジオボタン**。HTML のラジオグループは「同じフォームオーナー内の同名要素」で構成されるため、行内で同じ `name` を使うと行をまたいで排他になり、1 行しか選択を保持できなかった（別の行を選ぶと前の行の選択が外れ、初期 `data-bind` からの復元も最後の 1 行しか反映されない）。`data-attr-name` で行ごとに DOM の `name` を変える回避策では値が収集されないため、行内でラジオボタンを使う手段が存在しなかった。
  - `data-form-name` を指定して `name` を書かなかった `input[type="radio"]` には、DOM の `name` を行ごとにユニークな値へ自動生成する。生成する `name` は同じ行の同じ収集キーで同一、行をまたぐと別の値になる（値の形式は内部仕様）。行の複製で引き継がれた生成済みの `name` は作り直す。
  - `name` を書いた場合は尊重して生成しない。行をまたぐ 1 グループになるため、「複数行の中から 1 行を選ぶ」構成（代表行の選択など）はこちらで表現する。
  - スコープは最近傍の `data-form-list` コンテナ直下の要素（= 行）。`data-form-object` を間に挟んでも行が単位になる。行の外では最近傍のフォーム（`<form>` または `data-form`）単位となり、通常の HTML と同じ排他になる。
  - 収集キーが空になる指定（`data-form-name=""`、評価結果が空文字・`false`・`null`、未解決参照）は、`name` があればそちらへフォールバックし、無ければその入力が値収集から静かに外れる。原因が追いにくいため開発モードで警告を出す。
- **`data-{event}-row-add` / `-row-remove` / `-row-prev` / `-row-next` に CSS セレクタ指定を追加**。`data-click-row-add="#list"` のように対象の `data-each` コンテナを直接指定でき、**行の外に置いたボタン**や**行が 0 件で複製元が存在しない状態からの追加**に対応する。値を省略した場合は従来どおり対象要素が属する行が対象。

### Changed

- **バインドに無いキーの参照を正常系として扱うようにした（破壊的変更）**。初期表示のようにまだ値が届いていない状態でキーを参照しても `error` ログを出さない。これまでは未解決参照のたびに `console.error` を出力していたため（`Log.error` は開発モード判定を通らないので本番でも出力されていた）、エラーを消す目的だけで `data-bind` にキーを種まきする定型作業が必要だった。診断は開発モード限定へ変更し、レンダリングキューが安定した時点で「一度も供給されなかったキー」だけを 1 件の `warn` に集約する（後から `data-fetch` や `data-bind` で解決したキーは報告しない）。検出時点で `error` を出す従来の挙動は `<script src="haori.js" data-strict-bind>` でオプトインできる。
- **メンバーアクセスを暗黙のオプショナルチェーンとして評価するようにした（破壊的変更）**。式の `a.b` は `a?.b`、`a[i]` は `a?.[i]`、`a.b()` は `a?.b?.()` として評価する。途中の値が `null` / `undefined` でも `TypeError` にならず結果は `undefined`（未解決参照）になるため、`{{view?.totalCount}}` のような `?.` や `data-bind='{"view":{}}'` のような宣言を書く必要がなくなった。値が存在しても呼び出せない場合（`a.b` が数値なのに `a.b()`）は従来どおり `TypeError` になる。既存の `?.` 記述はそのまま動作する（二重には適用しない）。
  - これに伴い、評価結果が `undefined` になる参照はすべて未解決参照として扱う（従来は `undefined` と未解決参照を区別していた）。`src` / `href` などブラウザ先行解釈属性の**文字列埋め込み**では、未解決参照が 1 つでもあると属性全体が未反映になるため、`undefined` を含む式の結果が変わる。
  - 遮断された識別子・プロパティ（`Object` / `Reflect` / `constructor` など）へのアクセスも例外ではなく `undefined` になる。遮断そのものは変わらないが原因が見えにくくなるため、遮断された識別子を参照している式には開発モードで警告を出力する。
- **バインドに無いキーを含む「判定する式」は結論を出すようにした**。バインドに無いキーを `undefined` とみなして評価し直した結果が真偽値になる場合だけ、その値を採用する。`data-if="!_fetch.status"` は `true`、`{{count > 0}}` は `false` になり、宣言もオプショナルチェーンも書かずに「まだ何も起きていないとき」の表示が成立する。文字列連結（`'x' + missing`）や算術（`a + b`）は真偽値にならないため採用せず、`'xundefined'` や `NaN` を描画することはない。
- **行操作（`data-{event}-row-*`）をバインディングデータの配列操作へ変更した（破壊的変更）**。従来は行の DOM を複製・削除・移動するだけで `data-each` が参照する配列を変更しなかったため、DOM とバインディングデータが不整合になり、次のバインド更新（`data-fetch` 結果の反映など）で差分更新が古い配列から再描画して**追加・削除・並べ替えが黙って取り消される**問題があった。複製時に `data-row` キーが重複する問題も併せて解消した。
  - 追加する行は空のオブジェクト（`{}`）を挿入する。従来の「複製元の行を複製してフォーム要素をリセットする」方式から変わるが、仕様書に記載していた「追加された行のフォーム要素は空の状態にリセットされます」と一致する挙動になる。
  - 対象配列は `data-each` の式を単純な識別子パス（`contracts` / `form.contracts` など）とみなし、根の識別子を持つ最も近い祖先（自身を含む）のバインディングデータを所有者として解決する。関数呼び出しや演算を含む式は書き戻し先を一意に決められないため、エラーログを出して何もしない。
  - 行操作は再描画を経るため、操作完了までの非同期の段数が増えた。E2E やテストで操作直後の DOM を確認する場合は、描画確定を待つ必要がある。
- **`data-form-list` の行が 0 件のとき、収集結果にキーを空配列として出すようにした（破壊的変更）**。従来はキー自体が出力されず（`{}`）、サーバ側で「0 件」と「そのフィールドが未送信」を区別できなかったため、全件削除を表現できなかった。今後は `{"contracts":[]}` を出力する。
- **`<form>` の初期 `data-bind` を入力欄へ反映するようにした（破壊的変更）**。初期スキャンの完了時に一度だけ逆方向同期を適用する。これにより `name` と `data-bind` のキーが一致する `<select>` やチェックボックスは、`value="{{...}}"` や `data-attr-selected` / `data-attr-checked` を書かなくても初期表示で選択状態になる。`data-bind` に含まれないキーの入力欄は HTML の `value` 属性で与えた初期値が保たれる（「未指定のキーは既存の入力値を維持する」規則）。`data-bind` に空文字を置きつつ `value` 属性を初期値として使っていた構成では入力欄が空になるため、初期値は `data-bind` 側へ寄せる必要がある。復元は初回スキャン時のみで、`data-if` の表示切替などで再スキャンされても繰り返さない（利用者の編集を初期値へ巻き戻さないため）。
- **`data-attr-value` が `value` の DOM プロパティを同期するようになった（破壊的変更）**。仕様書は 0.16.0 の時点で「`data-attr-*` も `value` の DOM property を同期する（フォーカス中の入力を除く）」と定めていたが、実装が追随していなかったため（下記 Fixed 参照）、`data-attr-value` は属性だけを更新していた。`name` を持つ**編集可能な**入力へ `data-attr-value`（または `value="{{式}}"`）を併用している画面では、値の権威がバインドの評価結果になるため、フォーカスが外れた後の再評価で**利用者のコミット済み入力が評価結果へ巻き戻る**。式が参照するキーと `name` が書き込むキーを揃えるか、`data-attr-value` を使わず `name` 束縛に任せてください（ガイドの「`name` 付き入力では参照スコープを書込スコープに揃える」を参照）。`readonly` の入力や hidden、`name` を持たない入力では衝突しません。
- **式の識別子をグローバルへ解決しないようにした（破壊的変更）**。`window.someKey = ...` のようにグローバル変数を定義して式から参照する構成は動作しなくなり、未解決参照として扱われる。バインディングデータを唯一の参照元とするための変更で、`id` 属性由来の named access による誤解決（下記 Fixed 参照）を断つのと同じ仕組みによる。値は `data-bind` で宣言するか、`data-{event}-run` など実 JS 実行の属性から扱ってください。`Math` / `JSON` / `Array` などの標準組み込みは従来どおり参照できる（仕様書に一覧を明記）。
- `Observer` の属性変更・ノード追加・ノード除去の各経路へ `PollObserver` の同期処理を追加した（`IntersectObserver` / `VisibleRangeObserver` と同じ配線）。これにより `data-import` などで後から挿入された `data-poll-*` も監視対象になり、DOM から除去された要素のタイマーは確実に破棄される。属性変更経路は全要素に対して呼ばれるため、`data-poll-*` を持たず登録も無い要素は DOM の属性を直接走査して早期に抜ける（`getAttributeNames()` の配列確保を避ける）。

### Fixed

- **非ブラウザ環境で `src/env.ts` の読み込みが失敗する不具合を修正**。モジュール末尾の起動処理が `try` の外で `document.readyState` を参照していたため、SSR やモジュール単体の import で `ReferenceError: document is not defined` になっていた。`typeof document` で保護した。
- **`data-each-arg` と `data-each-index` を併用すると `data-each-index` が解決できない不具合を修正**。オブジェクト要素の場合にインデックスを要素データの**内側**へ入れてから `data-each-arg` で包んでいたため、行のバインドが `{arg: {..., i: 0}}` となり `{{i}}` が未解決参照（ReferenceError）になっていた。プリミティブ要素の分岐は順序が正しく、`data-each-arg` を指定しない場合も正常だったため、両者を併用したときだけ発生した。インデックスを包んだ外側へ置くよう修正した。併せて、要素データがインデックスキーで汚染される（`{"c":{"name":"A","i":0}}`）問題も解消した。この汚染は双方向バインドの書き戻しや差分比較へ混入していた。
- **`data-each` で新しく生成された行の入力欄に値が入らない不具合を修正**。`Core.setBindingData` の逆方向同期（`Form.syncValues`）は `Core.evaluateAll`（= `data-each` の行生成）より**前**に走るため、その更新で生成された行には値が反映されていなかった。`data-fetch` でリストを取得しても行内の `<select>` やチェックボックス、テキスト入力に値が入らず、同じデータで 2 回更新すると 2 回目に初めて入るという状態だった。行の生成・更新に合わせて行単位でも値を反映するようにした。適用するのは「新規生成した行」と「要素データが変化した再利用行」だけで、変化していない行へは再適用しない（描画待ちの間の利用者の編集を巻き戻さないため。0.26.1 で修正した問題と同種）。
  - 行単位の反映では、要素データに無いキーの入力欄は空にする。要素データが行全体を規定するため、行の途中への挿入や並べ替えで担当する要素が変わったときに前の行の入力値が残らないようにするためで、フォーム全体への逆方向同期（未指定のキーは既存値を維持）とは扱いが異なる。
- **上記の帰結として、1 項目の変更で行内の他項目の値が失われる不具合を修正**。復元されていない `<select>` やチェックボックスが、最初の `change` による全項目収集で空値として確定し、バインディングデータを上書きしていた。テキスト入力は `value="{{...}}"` があれば保たれるため、選択系の項目だけが静かに失われていた。
- **`data-attr-value` で設定した値がフォーム収集に載らない不具合を修正**。`data-attr-*` の反映経路（`ElementFragment.setAliasedAttribute`）が DOM プロパティ同期を無効にして呼び出していたため、`value` 属性は更新されるのに `element.value` と内部値（値収集や式評価が参照する値）が更新されず、送信データが空になっていた。仕様書は 0.16.0 の時点で「`data-attr-*` も `value` の DOM property を同期する（フォーカス中の入力を除く）」と定めていたが、実装は直接属性へ `{{...}}` を書いた経路にしか対応していなかった。`type="hidden"` に限らずテキスト入力でも発生し、`value` 属性を持たない `<textarea>` と `<select>` では DOM 値そのものが反映されていなかった。
- **`type="hidden"` へ `value="{{式}}"` を書くと、評価結果ではなくテンプレート文字列そのものが収集・送信される不具合を修正**。DOM プロパティ同期の対象判定に `input` イベントを発火する型の一覧（`INPUT_EVENT_TYPES`）を流用しており、`hidden` が含まれていなかった。このため内部値が初期スキャン時の DOM 値（= 未評価のテンプレート文字列）のまま残っていた。`hidden` は利用者が編集できず送信される値を持つため、常に同期対象とした。
- **`data-form-list` の行内で、宣言バインドの値・状態が行単位反映によって消える問題を修正**。行の要素データに該当キーが無い場合に空へ上書きしていたため、行ごとの hidden へ `data-attr-value` で値を載せる構成などで値が失われた。宣言バインドで値・状態が決まる入力は、その権威がバインドの評価結果にあるため上書き対象から除外した。判定する属性は要素の種類で変わり、テキスト系 / hidden / textarea / select は `value="{{式}}"` と `data-attr-value`、checkbox / radio は `checked="{{式}}"` と `data-attr-checked`、select は配下の `<option>` の `selected="{{式}}"` と `data-attr-selected` を見る。チェック系の `value` は送信値であってチェック状態ではないため判定に使わない（使うと、送信値をテンプレート式で決めているだけのチェックボックスが空化されず、前の行のチェック状態が残る）。要素データにキーが**ある**場合は従来どおり要素データを優先する。
- **宣言バインドの評価結果が値を持たなくなったとき、収集値に旧値が残る不具合を修正**。評価結果が `false` / `null` / `undefined`、または未解決参照になった場合は `value` 属性を削除するが、内部値（値収集や式評価が参照する値）を空にしていなかったため、画面には何も表示されていないのに旧値が送信されていた。属性削除に合わせて `element.value` と内部値も空へ揃えるようにした（フォーカス中の要素は対象外）。`type="hidden"` は `value` プロパティへの代入が content attribute へ反映される HTML 仕様のため、属性は削除ではなく `value=""` として残る。
- **バインドに無い識別子が `window` 経由で解決される不具合を修正**。評価関数のスコープチェーンがグローバルまで届いていたため、未解決参照になるべき識別子が「値のある参照」に化けていた。`id="agencyCode"` の要素があると `{{agencyCode}}` がその要素オブジェクトへ解決され（HTML の named access on window）、`data-attr-value` に書くと入力欄へ `[object HTMLInputElement]` が書き込まれて `required` の必須検証も通ってしまう状態だった。`{{name}}` `{{status}}` `{{length}}` `{{origin}}` のような `window` の既存プロパティも同様に解決され、`unresolvedReference` が立たないため `data-if` の判定や `data-fetch` の未実行判定も効いていなかった。式に現れる識別子のうちバインドに無いものを評価関数のスコープ内へ宣言して遮蔽し、参照された場合は従来の「バインドに無いキーを参照した」場合と同じ扱い（未解決参照）にした。`?.` / `??` / `||` / `&&` を含む式で `undefined` として評価を続ける挙動、短絡評価や三項演算子で参照されなかった識別子を未解決にしない挙動はいずれも変わらない。`Math` / `JSON` / `Array` などの標準組み込みは従来どおり参照できる（仕様書に一覧を明記）。**意図せずグローバルへ解決されていた式に依存している画面では、その参照が未解決参照（空表示）になる**ため、値はバインディングデータ側から供給する必要がある。同梱デモにもこの依存が多数あり（`window.username = ...` のようなグローバル変数の定義や、`<div id="result">` の内側での `{{result}}` 参照）、あわせて修正した（下記 Docs 参照）。`{{result}}` の例は、修正前は id 由来の named access で div 要素へ解決され、画面に `[object HTMLDivElement]` と表示されていた。
- **`data-runtime="demo"` の通信の正規化が `data-{event}-before-run` の上書きで打ち消される不具合を修正**。demo ランタイムは非 GET をクエリ付き GET へ正規化するが、`before-run` が返す `fetchOptions` の適用が正規化より後だったため、上書きでメソッドや body を指定すると実 POST が送信され、静的ファイルサーバから `405` が返っていた。正規化のログとイベント（`transportMode: 'query-get'`）は出るのに実際の送信は非 GET という不整合もあった。正規化を独立した処理へ切り出し、`before-run` の上書き後に送信直前で再適用するようにした。すでに正規化済みなら何もしないため通常経路への影響はない。上書きされた body は JSON オブジェクト文字列・`application/x-www-form-urlencoded` 形式の文字列・`URLSearchParams`・`FormData`（文字列値のみ）であればクエリへ移し、`Blob` などクエリ化できない内容は破棄して開発モードで警告する。`haori:fetchstart` の `requestedMethod` は上書き後に要求されたメソッドを報告する。上書きの body は送信データの**置き換え**として扱い、`data-{event}-data` / `data-{event}-form` から正規化でクエリへ移した値は引き継がない。再正規化を正規化前の URL から行うためで、embedded ランタイムで body ごと差し替わるのと挙動が揃う。これをしないと置き換えではなく追記になり、同じキーを指定すると `?a=1&a=1` のようにクエリが二重になっていた。`data-{event}-fetch` の URL にもともと書いてあるクエリは残り、ヘッダーだけを差し替えるなど body を伴わない上書きでは正規化済みのクエリを保つ。置き換えとして扱うのは上書きの body が実際にクエリへ移る場合だけで、メソッドを `GET` のままにして body を付けた上書き（fetch 自体が `TypeError` になる組み合わせ）では収集済みのクエリを落とさない。
- **`data-each-key` を指定した `data-each` で、配列を並べ替えても DOM の行順が追従しない不具合を修正**。差分更新が再利用行を新しい並び順の位置へ移動していなかった。`data-each-key` 指定時は並べ替えだけの更新でキーが変わらず全行が再利用されるため、DOM の順序が古いまま残っていた（`data-each-key` を指定しない場合はキーがインデックスのため症状が出なかった）。`data-fetch` で並び替えた配列を返す構成にも影響していた。併せて、削除対象のフラグメントを挿入位置の参照に使わないようにした。

### Docs

- `docs/ja/specs.md`: 「暗黙のオプショナルチェーン」「未解決参照の診断」「判定する式と値を求める式」の各節を追加。「バインドに無い識別子の扱い」を未解決参照が正常系である前提へ書き換え、未解決参照の用語定義に「評価結果が `undefined` になる参照」を含めた。環境検出に `data-strict-bind` を追加。`<title>` への実行時バインド・`data-url-param`・`input[type=file]`・`_fetch` / `_poll` の各節から、宣言とオプショナルチェーンを必須とする記述を削除。
- `docs/ja/guide.md`: `<title>` バインド・ファイル選択の有無判定・`data-fetch-state`（`_fetch`）・`data-poll-state`（`_poll`）・`data-url-arg` の説明と例から、エラー回避のための `data-bind` 宣言と `?.` を削除。
- デモ: 初期表示のエラーを消すためだけに置いていた `data-bind` の種まきを 10 ページから削除。`demo/index.html` はスコープ確立のみを目的とした `data-bind="{}"` に置き換え、`demo/fetch/data-fetch-state-demo.html` は宣言とオプショナルチェーンを両方外して新しい仕様のまま動作することを示す構成へ変更。
- `docs/ja/specs.md`: 「定期取得トリガー (`data-poll-*`)」節を追加し、各属性・実行タイミング・停止と一時停止の区別・定期実行と相性の悪い修飾子（`confirm` / `toast` / `dialog` / `history` / `scroll`）を明記。イベントシステムに「定期取得」節を追加。モジュール依存関係と Observer の監視対象に専用トリガーの同期を追記。
- `docs/ja/guide.md`: 「一定間隔で処理を実行する（`data-poll-*`）」節を追加し、完了待ち画面の実例と、バックグラウンドタブでのタイマー抑制に関する注意を記載。
- `_poll` の参照方法を明記。注入先は `_poll` を参照する要素の祖先にする必要があること（式は祖先方向へ辿って解決するため）、初期表示時点では `_poll` が存在しないが未解決参照として扱われるため宣言もオプショナルチェーンも不要であること（`_fetch` と同じ作法）、`false` はテキスト補間では空文字列になるため真偽の出し分けには `data-if` を使うこと。
- `README.md` / `README.ja.md`: 主な機能とイベント駆動アクションの一覧へ `data-poll-*` を追記。
- `docs/ja/specs.md`: 「バインドに無い識別子の扱い」節を追加し、グローバルへ解決しないこと、参照時の扱い（`ReferenceError` と未解決参照）、`?.` / `??` / `||` / `&&` と短絡評価での扱い、式から参照できる標準組み込みの一覧を明記。セキュリティレイヤーへも追記。`data-url-param` の「未定義キーの直接参照を避ける」へ、グローバルへ解決されない旨の参照を追加。
- `docs/ja/specs.md`: `data-{event}-before-run` / `data-{event}-after-run` の記述を補強。`before-run` の引数（`fetchUrl` / `fetchOptions`）、`after-run` の第 1 引数が**解析前の `Response`** であり本文を読むには `clone()` が必要であること、いずれも `this` が起点要素では**ない**こと（起点要素になるのは `data-{event}-run` だけ）を明記。`before-run` で `fetchUrl` を上書きすると収集済みの送信データから組み立てたクエリが引き継がれないことも追記。`after-run` の例が解析済みデータを受け取るように読めたため、`status` の参照と `clone()` を使う例へ差し替えた。
- `docs/ja/specs.md`: 「demo ランタイムでの通信の正規化」節を追加し、正規化の内容（メソッド・送信データ・`Content-Type`）、対象が `data-runtime="demo"` のみであること、ログとイベントでの確認方法、`before-run` の上書き後にも再適用されること、クエリ化できる body の形式を明記。あわせて、上書きの body が送信データの置き換えであること（URL にもともと書いたクエリは残り、body を伴わない上書きでは正規化済みのクエリを保つこと）を「demo ランタイムでの通信の正規化」と `data-{event}-before-run` の両節へ追記。
- 同梱デモがグローバル変数（`window.username = ...` など）や id 由来の named access に依存して式を解決していたため、仕様に沿った書き方へ修正した。`data-bind="haori"`（JSON ではない不正な値）と `window.haori = {...}`（予約名前空間との衝突）を廃止する、`data-url-param="user"` を仕様どおりの `data-url-param data-url-arg="params"` + `{{params.user}}` にする、といった変更を行っている。対象は `demo/index.html`、`demo/click/` の 6 ページ、`demo/fetch/` の 4 ページ、`demo/if/data-if-false-demo.html`、`demo/row/data-row-demo.html`、`demo/url/data-url-param-demo.html`。
- `demo/if/data-if-false-demo.html`: `window.haori` を直接書き換える JavaScript でのトグルを、`data-click-data='{"show":{{!show}}}'` と `data-click-bind` による宣言的な切替へ変更した（外部からバインディングデータを変更する公開 API は無いため、元の実装は動作していなかった）。
- `demo/each/data-each-pagination-repro.html`: グローバル関数 `Pagination.pages()` を組み込みヘルパー `haori.pages()` へ置き換えた。省略記号の要素は `page` が `null` になるため `data-each-key` の指定は外している。
- `demo/fetch/data-fetch-bind-demo.json` / `data-fetch-bind-params-demo.json`: 応答が `{"items":[...]}` で、画面が参照する `{{name}}` / `{{age}}` と食い違っていたため、画面に合わせた内容へ修正した。
- `demo/fetch/data-fetch-state-demo.html`: 0 件時に `data-each` の行テンプレートが行スコープ無しで評価されるため、行スコープのキーへ `?? ''` を付けた。`<pre>` 内のサンプルコードも同様に修正している（文字参照で書いた `{{...}}` もテキスト補間として評価されるため）。
- `demo/poll/data-poll-approval-demo.html`: 完了待ち画面のデモを追加（取得間隔・打ち切り時間・停止条件・一時停止・状態表示）。取得先 URL にテンプレート式を含めることで、生の属性値が変わらなければタイマーの起点がリセットされないことも確認できる。`demo/index.html` へ導線を追加。
- `docs/ja/specs.md`: 「`data-form-name`」節を追加し、収集キーの解決規則、行内ラジオボタンで DOM `name` を自動生成する条件とスコープ、`name` を書いた場合の扱い、`data-attr-name` では収集されないことを明記。
- `docs/ja/guide.md`: 「レシピ: 繰り返し行の中でラジオボタンを使う（`data-form-name`）」を追加し、「行ごとに独立して選ぶ」構成と「複数行から 1 行だけ選ぶ」構成の書き分けを記載。
- `docs/ja/specs.md`: 「初期 `data-bind` からの入力欄復元」「`data-each` で生成された行への値反映」「行操作の共通仕様（`data-{event}-row-*`）」の各節を追加。`data-each-index` の解決位置、`data-form-list` の 0 件収集を明記。`data-attr-*` の DOM プロパティ同期対象へ `type="hidden"` を追記し、値の権威がバインドにあること、属性削除時は値も空へ揃えること（`type="hidden"` では属性が `value=""` として残ること）、行単位反映が宣言バインドの値・状態を空にしないこと（判定する属性の対応表とチェック系で `value` を見ない理由）を明記。
- `docs/ja/guide.md`: 行操作の節へセレクタ指定・`row-remove-empty`・配列操作であることを追記。「`name` 付き select / checkbox では参照スコープを書込スコープに揃える」のレシピを `data-attr-value`（テキスト入力）へ拡張し、`value` については 0.27.0 から同じ巻き戻りが表面化することを追記。
- `demo/form/data-form-list-editable-demo.html`: 可変件数（0〜N 件）の明細を入力するデモを追加（初期値復元・行の追加/削除/並べ替え・行の外の追加ボタン・0 件表示）。`demo/index.html` へ導線を追加。

### Tests

- `tests/expression-unresolved-reference.test.ts`: 未解決参照でエラーを出さないこと、本番では警告も出ないこと、`null` 経由のプロパティ・添字・メソッド呼び出しが未解決参照になること、解決できる式と明示的な `?.` が壊れないこと、アロー関数の引数リストを呼び出しと誤認しないこと、判定する式が結論を出し値を求める式は未解決参照のままであること、集約警告が「一度も供給されなかったキー」だけを報告すること、厳格バインドモードで即時エラーになることを検証（15 件）。
- `playwright/unresolved-reference-initial.spec.cjs`: 実ブラウザで、宣言なしの初期表示がエラーを出さず空表示になり値の到着で反映されること、`_fetch` をオプショナルチェーンなしで参照しても状態表示（初期・成功・失敗）が成立することを検証。
- `tests/poll.test.ts`: 即時実行と間隔の繰り返し、応答が間隔より遅い場合の多重化防止、設定用属性のみでは監視しないこと、間隔の下限クランプ、`data-poll-until` の成立停止・初期成立での無通信・未解決参照での継続、`data-poll-timeout` の到達とイベント発火、`until` の評価値が変化しても打ち切りへ到達すること（登録の同一性判定に評価値を使うと打ち切りに到達しなくなる退行の検出）、祖先 `data-if` の非表示での一時停止と再表示での再開、`data-poll-disabled` の抑止と復帰、DOM 除去での恒久停止、エラー時の既定継続と `data-poll-error-limit` での停止、成功による連続失敗回数のリセットを検証。
- `playwright/poll-approval-wait.spec.cjs`: 実ブラウザで `until` 成立での停止、`timeout` での打ち切り、`data-if` 非表示での一時停止と再表示での再開を検証（応答は `page.route()` で差し替え）。
- `tests/each-form-list-editable-rows.test.ts`: 初期 `data-bind` からの select / チェックボックス / テキストの復元（`data-each` 行内・単純フォーム）、`data-bind` に無いキーの `value` 属性保持、1 項目の change で他項目が失われないこと、`setBindingData` で生成された行への値反映、行の途中への挿入で以降の行に前の値が残らないこと、`data-each-arg` 併用時の `data-each-index` 解決と要素データ非汚染、`row-add` / `row-remove` の配列反映、既定の 1 行下限と `row-remove-empty` での 0 件到達、行の外のボタンからの 0 件時追加、`row-prev` / `row-next` の並べ替え、追加行が後続のバインド更新で取り消されないこと、0 件収集の空配列、`data-each-key` 指定時の並べ替え追従を検証（修正前は 17 件中 15 件が失敗）。
- `playwright/editable-rows.spec.cjs`: 実ブラウザで初期値の復元、行の追加と行番号の振り直し、追加行への入力反映、並べ替え、0 件までの削除、0 件からの追加を検証。
- `tests/row-operations.test.ts`: 行操作が再描画を経るようになり非同期の段数が増えたため、複数操作を連続実行するケースの待機を `waitForCondition` による確定待ちへ変更した（アサーションは変更なし）。
- `tests/procedure-action-operations.test.ts`: 初期 `data-bind` の復元により「`data-bind` と入力欄の値が初期から食い違う」前提が作れなくなったため、`data-click-copy` の順序検証で使う収集値を初期化後に設定するよう変更した（検証意図は変更なし）。
- `tests/fetch_error_array.test.ts`: 再試行のケースで、1 回目の実行ロック（実行中のボタンへ付与される `disabled`）の解放を待ってから再クリックするよう修正した。メッセージ表示は処理完了より前に起きるため、待たずにクリックするとロック中の click が無視されて 2 回目が発火せず、負荷時に失敗することがあった（試行回数を広げても直らない同期漏れ）。判定内容は変更なし。
- `tests/attr-value-collection.test.ts`: `data-attr-value` による hidden / テキスト / textarea / select の値反映と収集、他項目の change での値保持、`type="hidden"` へのテンプレート式の評価結果収集とバインド更新への追従、`data-form-list` 行内での宣言バインド値・状態の保持（`data-attr-value` / `checked="{{式}}"` / `data-attr-checked` / `option` の `data-attr-selected`）、チェック系の `value` は例外にせず空化されること（リテラル `value` との対照）、評価結果が `null` / 未解決参照になった場合に収集値も空になること、`name` 併用時に宣言バインドが優先されることを検証（17 件のうち 15 件は修正前に失敗し、1 件はチェック系を例外にした場合に失敗する。残る 1 件は空化規則が生きていることの対照）。あわせて報告と同じ経路（`data-url-param` 由来の値を hidden の `data-attr-value` へ載せ、`data-{event}-form` で送信する）を end-to-end で検証するケースを追加した。`Form` の収集だけでなく送信ペイロードまで固定するため、Procedure 側の収集経路の退行も検出できる（修正前は失敗する）。同キーを持つ `data-{event}-data` がフォーム収集値を上書きすることも併せて固定した。
- `tests/form-name.test.ts`: `data-form-name` の収集キー解決（`name` 無し・`name` 併記・逆方向同期・キー検索・評価値が空のときの警告とフォールバック）、`data-form-list` 行内での行ごとの独立した選択・DOM `name` の行単位生成・初期 `data-bind` からの行ごとの復元・後から追加した行の独立・行データにキーが無い場合の解除・同一行の複数グループの分離・`data-form-object` 配下でも行スコープになること、`name` を書いた場合に生成せず行をまたぐ 1 グループになること、行操作（並べ替え・削除）で選択が行データに追従すること、行の外ではフォーム単位の排他になることを検証（うち 9 件は追加前に失敗する）。
- `tests/expression-global-shadowing.test.ts`: バインドに無い識別子が `window` の named access（同名 id の要素）や既存プロパティ（`name` / `status` / `length` / `origin`）へ解決されず未解決参照になること、`??` でフォールバックが効くこと、バインドに同名キーがあればその値が優先されること、識別子名を含むエラーログが出ることを検証。あわせて遮蔽が式を壊していないこと（標準組み込み `Math` / `JSON` / `Array` / `String` / `Number` / `parseInt` / `isNaN` / `encodeURIComponent`、アロー関数の引数、リテラル、オブジェクトリテラルのキーとショートハンド、短絡評価・三項演算子で参照されない識別子、`haori` の組み込みヘルパー）と、`data-attr-value` へ要素オブジェクトが書き込まれず `required` の必須検証が働くことを検証（17 件のうち 8 件は修正前に失敗し、残りは壊れていないことの対照）。jsdom は window の named access を実装しないため、同じスコープ解決になるグローバルを定義して再現している。
- `tests/demo-runtime-normalization.test.ts`: `data-{event}-before-run` が `fetchOptions` でメソッドや body を上書きしても、demo ランタイムではクエリ付き GET へ再正規化されること、上書きの body が送信データの置き換えになること（同じキーでもクエリが二重にならない、URL にもともと書いたクエリは残る、body を伴わない上書きでは正規化済みのクエリを保つ、メソッドを `GET` のままにした上書きでは置き換えとして扱わない、`fetchUrl` も上書きした場合はその URL を尊重する）、`URLSearchParams` の body もクエリへ移ること、クエリ化できない body を破棄して警告すること、`haori:fetchstart` が上書き後のメソッドを `requestedMethod` として報告することを検証。embedded ランタイムでは上書きしたメソッドと body がそのまま送られること、`before-run` が無い場合の正規化が変わらないことを対照として確認（11 件のうち 3 件は置き換え対応前に失敗する。メソッドを `GET` のままにした上書きのケースは、置き換えの適用範囲が広がりすぎないことを守るガードで、対応前後のどちらでも通る）。
- `tests/procedure-fetch-options.test.ts`: fetch や `setBindingData` の呼び出しを固定時間（50ms）で待っていた箇所を確定待ちへ変更した。負荷が高いと呼び出し前に進んで `mock.calls` が空のまま参照され、`preserves false in parameter-style data-fetch-data templates` や `bindArg binds response under key` が散発的に失敗していた（テストファイルの追加で並列実行の負荷が上がり表面化した）。「呼ばれないこと」を確認する箇所は性質上そのまま固定待機とした。判定内容は変更なし。
- `tests/core.test.ts`: `data-attr-value` の DOM プロパティ同期を検証するテストを現行仕様へ更新した。0.16.0 で「フォーカス中を除き `value` の DOM property も同期する」と仕様が変更された際に更新されておらず、変更前の前提（属性だけを更新する）を検証していたため、実装側の対応漏れを隠していた。フォーカス中は再適用しないケースのテストを追加。

## [0.26.2] - 2026-07-26

### Fixed

- **チェック状態の収集値が画面の見た目と食い違いうる問題を修正**。`value="true"` / `value="false"` の boolean チェックボックスだけが、収集値の根拠を DOM の `checked` ではなく内部値（`ElementFragment` が保持する値）に置いていた。内部値はバインドからの書き戻しで先に更新されて DOM 反映が描画キュー待ちになるなど、DOM と食い違う瞬間があるため、そこで収集すると「画面はチェック済みなのに送信値は `false`」という不一致が起こりうる。同名グループのチェックボックス・ラジオはすでに DOM を真としており（0.24.0 のラジオ群修正）、扱いを揃えて boolean チェックボックスも DOM の `checked` を真として収集するようにした。`value="false"` の反転指定（checked で `false`）も同じ経路で扱う。
- **宣言バインドで `checked` / `selected` を書き換えたとき、内部値が DOM に追従しない問題を修正**。`value` 属性の同期は内部値も更新していたのに対し、`checked` / `selected` は DOM プロパティだけを書き換えていたため、`checked="{{式}}"` / `data-attr-checked` / `data-attr-selected` でチェック状態を変えると内部値が古いまま残り、式評価や値収集が画面と異なる値を参照する経路があった。DOM への反映に合わせて内部値も同期するようにした（`data-attr-selected` は所属する `<select>` の内部値を同期する）。フォーカス中の要素は従来どおり再適用をスキップするため、内部値の同期も行わない。

### Docs

- `docs/ja/specs.md`: 「チェック状態の収集は DOM を真とする」節を追加し、その理由（内部値が DOM と食い違う瞬間）と宣言バインド時の内部値同期を明記。`value="false"` の反転指定を追記。

### Tests

- `tests/checkable-value-consistency.test.ts`: 内部値が古い状態での収集、`value="false"` の反転指定、グループ扱いチェックボックスの従来動作（回帰）、バインド書き戻し後の一致、宣言バインド（`data-attr-checked` / `data-attr-selected` / `checked="{{式}}"`）での内部値追従を検証。

## [0.26.1] - 2026-07-26

### Fixed

- **連続して入力を操作したときに、後から操作した入力の値が古い収集値で巻き戻る不具合を修正**。`Core.setBindingData` のワークは `data-bind` 属性の書き込み（`Queue` = requestAnimationFrame バッチ）を待ってから入力欄へ書き戻すが、書き戻す値としてワーク**開始時点**の収集値スナップショットを使っていた。このため「`<select>` の値変更 → 数百 ms 以内に別のチェックボックスを ON」のように連続操作すると、select のコミットが待機中に行われたチェックボックスの編集を古い収集値で上書きしていた。さらに、巻き戻された内部値を後続の入力操作（別のテキスト入力など）が再収集して確定させるため、誤った値がそのまま送信される。症状はフォーカス状態によって「DOM のチェックが外れる」場合と「見た目はチェック済みのまま収集値だけ `false` になる」場合があり、後者は視認できないまま誤った値が送信されていた。入力欄への書き戻しを**適用直前に読み直した最新のバインドデータ**基準に変更した（`data-bind` 属性のミラーは従来どおりワーク開始時点で、並行更新時に古い値を属性へ書いて `MutationObserver` が拾う競合を避ける）。

### Tests

- `tests/form-writeback-freshness.test.ts`: ワーク進行中にバインドデータが更新された場合、入力欄への書き戻しが最新値を使うことを検証（チェックボックス・テキスト入力・`data-form-arg` 付きフォーム、および割り込みがない場合の従来動作）。
- `playwright/concurrent-edit-rollback.spec.cjs`: 実ブラウザで「select 変更 → d1 ms 後にチェックボックス ON → d2 ms 後に別入力」を遅延グリッドで総当たりし、巻き戻りが発生しないことを検証。修正前は 48 試行中 27 件で再現した。

## [0.26.0] - 2026-07-26

### Added

- **`input[type=file]` のファイルをフォーム値として収集できるようにした**。従来は `element.value`（`C:\fakepath\...` の擬似パス）しか扱っておらず、`data-{event}-fetch-content-type="multipart/form-data"` を指定してもファイルが送信データに入らず、ファイルアップロードが実装できなかった。`Form.getValues`（`data-click-form`・双方向バインドを含むすべての値収集経路）が DOM の `files` から File を直接取得するようにし、単一選択は `File`（未選択は `null`）、`multiple` 指定は `File[]`（未選択は `[]`）として収集する。`data-form-list` と `multiple` の併用でも 1 次元配列に保つ。あわせて multipart の FormData 構築で**配列要素の Blob / File も実体のまま**個別エントリとして追加するようにし、複数ファイル送信に対応した。内部値（式から参照される値）は擬似パスではなく選択済みならファイル名、未選択なら `null` を保持するため `data-attr-disabled="{{!csvFile}}"` のような選択有無の判定に使える。なお File は収集結果のトップレベルに置く必要がある（`data-form-object` / `data-form-list` 配下の File は FormData で JSON 文字列化され送信できないため、検出時に警告する）。
- **`data-each-rendered-change`: 描画確定後に `change` を宣言的に発火する属性を追加**。API から取得した候補を `data-each` で `<select>` へ流し込み、「既定選択を確定して初期データを取得する」パターンを、インライン JS（`dataset` フラグ＋`setTimeout`）なしで宣言できるようにした。属性値を省略または `once` で「描画行が 1 件以上ある最初の描画確定時のみ」発火（既定）、`always` で描画確定ごとに毎回発火する。描画行が 0 件のときは発火せず初回発火の判定も消費しないため、`data-fetch` 完了前の空描画をガードする必要がない。既定を `once` にしているのは、`change` の手続きが `data-each` の取得元を再バインドする構成で毎回発火させると再帰的な発火ループになり得るため。`data-each-rendered-run` より後に実行されるため、外部ウィジェットの再同期を先に済ませた状態で発火する。

### Fixed

- **初期スキャン中に発火したイベントで手続きが実行されない不具合を修正**。`Observer.init()` が `EventDispatcher` の購読を初期スキャン完了後（`data-haori-ready` 付与後）に開始していたため、初期スキャン中に同期的に発火されたイベントはリスナー未登録のまま失われていた。`data-each-rendered-run` から `change` を発火して既定選択を確定する構成（静的 JSON や高速な API で `data-fetch` が初回マウント中に解決する場合）で `data-change-fetch` が実行されず、`setTimeout(..., 0)` で遅延させるワークアラウンドが必要だった。警告もエラーも出ないため原因の特定も困難だった。イベントリスナーの登録を初期スキャンより**前**に行い、手続きの実行だけを初期化完了後まで保留して発火順に再生する方式へ変更した。`data-each-rendered-run` 経由に限らず、外部ウィジェットの初期化に伴うイベントなど、初期スキャン中に発火するすべてのイベント（`click` / `change` / `input` / `load`、および初期 HTML に宣言済みの `data-on` カスタムイベント）が対象。`preventDefault`（`data-{event}-prevent`）と対象要素の解決はイベント発生時に同期で行うため保留の影響を受けない。保留中に DOM から外れた要素のイベントは再生しない（この判定は再生時のみで、通常のイベント処理では行わない）。初期化が途中で失敗しても保留は必ず解除する。
- **フォームコンテナを持たない単独入力の `change` で、バインド先が空オブジェクトで全置換される不具合を修正**。`change` / `input` の手続きはフォームコンテナ（`<form>` / `data-form`）の値収集のみを送信データの源としていたため、`<form>` の外に置いた入力（同意チェックボックス等）では送信データが空になり、`data-change-bind` がバインド先を `{}` で全置換して既存データと表示を破壊していた。回避には専用の `<form>` を用意する必要があった。フォームコンテナが祖先に無い場合は**イベント発生元の入力要素自身**を値収集の対象とし、その `name` と値を送信データに含めるようにした（`value="true"` の boolean チェックボックスは ON=`true` / OFF=`false`）。対象は `name` を持つ `<input>` / `<select>` / `<textarea>` 自身に限定する（コンテナ要素の `change` で配下を意図せず収集しないため）。あわせて多層防御として、**この経路で**収集値が空のときに**キー指定（`bind-arg`）もマージ指定（`bind-merge`）も無い全置換のみ**、警告を出してバインドをスキップするようにした（`data-click-bind` による意図的な空クリアは従来どおり有効）。
- **バインドデータに File / Blob が含まれる場合に差分が検出されない問題を修正**。File / Blob は列挙可能なプロパティを持たないため、バインドシグネチャの計算で別ファイルでも同じ `{}` になり「変更なし」と誤判定されて再評価が行われなかった。ファイル名・サイズ・更新日時・MIME タイプでシグネチャを作るようにした。
- **`input[type=file]` へバインドデータの値を書き戻そうとした際に例外になり得る問題を修正**。ブラウザは file input への非空文字の代入で `InvalidStateError` を投げるため、フォーム値の反映ではクリア（`null` / 空文字）のみを行い、それ以外の値は静かに無視するようにした（`Fragment.setValue` での直接設定のみ警告する）。あわせて双方向バインディングでバインドデータへ反映する値は File をファイル名へ正規化し、`data-bind` 属性が `{"csvFile":{}}` に壊れないようにした。
- **`data-each-rendered-change` の発火を `data-each` の再入制御解除後に行うようにした**。描画サイクル内で発火すると、`change` の手続きが同一コンテナの再評価を要求した場合に再評価要求を取りこぼす可能性があった。
- **`data-{event}-history-form` の履歴クエリと `data-{event}-copy` のコピー先で File が `{}` / `[object File]` になる問題を修正**。いずれもファイル名へ正規化するようにした（履歴 URL の復元やコピー先バインドではファイル自体を扱えないため）。`data-{event}-reset-before` 併用時のスナップショット経路も含め、バインド／履歴へ渡す収集はすべて共通ヘルパー経由に統一して適用漏れを防いだ。

### Changed

- **multipart 以外で File を送信しようとした場合に警告を出力するようにした**。JSON では `{}`、クエリや `application/x-www-form-urlencoded` では `[object File]` になり原因が分かりにくいため、`data-{event}-fetch-content-type="multipart/form-data"` と body を持つメソッドの併用を促す警告を出す。
- **フォームコンテナを持たない `change` / `input` で、対象入力の値が送信データ全体へ反映されるようになった**（挙動変更）。bind だけでなく `data-{event}-fetch` のクエリ・ボディにも含まれる。例えばフォーム外の `<select name="kind" data-change-fetch="/api/list">` は、これまでパラメータなしで取得していたが `/api/list?kind=B` を取得するようになる。フォーム内の入力と同じ扱いに揃えたもので、絞り込みをフォームなしで宣言できるようにする意図。既存ページでフォーム外入力に `data-change-fetch` を使っている場合はリクエスト URL が変わるため、サーバー側で未知のクエリを拒否する構成では確認が必要。

### Docs

- `docs/ja/specs.md`: 初期化フローを実装に合わせて更新し、「初期スキャン中に発火したイベントの扱い」節を追加。`data-each-rendered-change` の仕様、`input[type=file]` の値収集規則、フォームコンテナを持たない入力の値収集規則、multipart の配列 Blob 対応を追記。`data-url-param` の `data-url-arg` 有無による全置換／マージの違いと、未定義キーの直接参照がコンソールエラーになる点を明記。
- `docs/ja/guide.md`: 「ファイルをアップロードする」「認証切れをログインページで知らせる（401 リダイレクト + メッセージ）」「選択肢を描画したら既定選択で初期データを取得する（`data-each-rendered-change`）」「フォーム外の単独チェックボックスでボタンを活性化する」の各レシピを追加。`data-url-arg` を付けるべき 2 つの理由（既定値の全置換回避・未定義キー参照のエラー回避）を追記。

### Tests

- `tests/init-deferred-events.test.ts`: 保留モードでのイベント再生（発火順・DOM から外れた要素の除外・同期経路では除外しない回帰・`data-{event}-prevent` の同期性・カスタムイベントの保留）、`Observer.init` の購読順序、`data-each-rendered-change` の `once` / `always` / 0 件時の挙動を検証。
- `tests/file-input-collection.test.ts`: `input[type=file]` の値収集（単一・未選択・`multiple`・`data-form-list` 併用）、multipart 送信での File 実体、`data-form-object` 配下（トップレベルとの混在を含む）および multipart 以外での警告、書き戻し時の静かなスキップと直接設定時の警告、双方向バインディングと history クエリでのファイル名正規化を検証。
- `tests/standalone-input-bind.test.ts`: フォーム外の単独入力の ON / OFF 書き戻し、fetch クエリへの反映、`name` なしでの bind スキップ、コンテナ要素での非収集、`data-click-bind` による空クリアの維持（回帰）、フォーム内入力の従来動作（回帰）を検証。
- `playwright/init-scan-change.spec.cjs`: 実ブラウザで初期ロードの 1 パス（`data-fetch` → `data-each` 描画 → `change` 発火 → `data-change-fetch`）が `data-each-rendered-run` の同期 dispatch と `data-each-rendered-change` の両方で成立することを検証。

## [0.25.0] - 2026-06-29

### Added

- **組み込みヘルパー `haori.now` / `haori.today` を追加**。`data-bind` は JSON 専用で `{{}}` を解釈しないため、初期バインド値に動的な日付を宣言的に入れる手段がなかった。`haori.now(format?, timeZone?)` は評価時点の現在日時を `haori.date` と同じ規則で整形し（既定 `yyyy/MM/dd HH:mm`）、`haori.today(offsetDays?, format?, timeZone?)` は現在日付に日数を加減して整形する（既定 `offsetDays`=0、既定フォーマット `yyyy-MM-dd`＝`input[type=date]` 互換）。日付の加減算は UTC 基準のカレンダー演算で行うため月跨ぎ・年跨ぎを自動処理し DST の影響を受けない。`timeZone` 指定時はそのゾーンの現在日付を起点に計算する。両関数とも現在時刻に依存するため**冪等ではない**（式の再評価ごとに更新される）。`Haori.now(...)` / `Haori.today(...)` として静的メソッドでも公開。一覧の絞り込み初期値（前日・当日など）を非公式な `new Date()` ではなく宣言的に書けるようにするのが狙い。

### Docs

- `docs/ja/guide.md`: 「現在日時・相対日付を入れる（`haori.now` / `haori.today`）」節を追加。`data-attr-value` が初期値ではなく再評価される点（日跨ぎ・再描画で値が変わりうる）の注意も明記。
- `docs/ja/specs.md`: 組み込みヘルパー節に `haori.now` / `haori.today` を追記し、非冪等であること・`data-attr-value` の再評価注意を追加。

### Tests

- `tests/builtins.test.ts`: `vi.setSystemTime` で本日を固定し、`now` / `today` の既定書式・offset・月跨ぎ／年跨ぎ・`timeZone`・不正値、および `Haori.now` / `Haori.today` の共用を検証するケースを追加。

## [0.24.0] - 2026-06-27

### Added

- **`data-fetch-state` / `data-{event}-fetch-state`: フェッチ状態の宣言的参照を追加**。`data-fetch` / `data-{event}-fetch` の進行状況を `_fetch` というキーで対象要素のバインディングデータへ注入し、画面個別の JavaScript を書かずに `data-if="_fetch.error"` などで読み込み中・成功・失敗を出し分けられるようにした。`_fetch` は `{status, loading, success, error, statusCode, message}` を持つ（`status` は `"loading"` / `"success"` / `"error"`）。注入タイミングはフェッチ開始直前（loading）、HTTP エラー応答（error: `statusCode`=HTTP ステータス、`message`=`statusText`）、ネットワーク断・タイムアウト等の例外（error: `statusCode`=`null`、`message`=例外メッセージ）、バインド反映後（success: `statusCode`=HTTP ステータス）。値を省略すると自要素、CSS セレクタ指定で別要素を注入先にできる。`_fetch` は内部バインディングデータにのみ設定し `data-bind` 属性へは書き出さない（`bindchange` も発火しない）が、注入先要素の再評価（`data-if` 等）は行う。自動リトライは行わず、再取得は `data-click-fetch` 等で手動導線を宣言する。

### Fixed

- **同一 `name` のラジオボタン群を `data-change-bind` で1キーへ書く際、値が配列累積していた不具合を修正**。ラジオは排他制御で他要素が未チェックになるがその要素では `change` が発火しないため、フォーム値収集（`Form.getPartValues`）が未チェック要素の古い内部値もチェック済みとして集め、同一キーに複数値が集まり配列（例: `["none","fixed","ratio"]`）になっていた。これにより `data-if="x === 'fixed'"` のスカラ比較が当たらず、`ratio→none` など前の選択へ戻しても依存欄の `data-if` が再評価されず再非表示にならなかった。グループ収集では DOM の `checked` を真とし、未チェック要素の内部値を無視してスカラで上書きするよう修正（チェックボックスの複数チェック→配列収集は不変）。あわせて `change`/`input` 時に同一フォームスコープの同名ラジオの内部値も同期し、収集前の不整合を根治した。
- **`data-if` が `false` の分岐（`data-if-false`）配下のフォーム入力を、フォーム値収集の対象から除外するよう修正**。`data-if` が `false` の要素は DOM から削除されず `data-if-false` 属性付きで残るため、同一 `name` の入力を設定型ごとに `data-if` で出し分けると非表示分岐の入力も同名で DOM に共存し、`data-click-form` の直列化で送信値が競合する懸念があった。`Form.getValues`（`data-click-form`・双方向バインド・履歴フォーム収集を含む全経路）が `data-if-false` 属性を持つ要素とその配下をサブツリーごとスキップするようにし、表示中の分岐の値だけを収集することを保証した（`data-form-object` / `data-form-list` 配下も非表示なら除外）。なお同名要素の DOM 上の共存自体は解消されないため、セレクタの strict mode を避けたい場合は入力を1つに統一し `type` / `step` / `max` 等を `{{}}` 式で切り替える運用を推奨する。

### Docs

- `docs/ja/guide.md`: 「フェッチの状態を画面に表示する（`data-fetch-state`）」節を追加（`_fetch` 構造、自要素／別要素への注入例、手動再取得導線、401/403 は対象外・自動リトライなしの補足）。
- `docs/ja/specs.md`: `data-fetch` 関連属性に `data-fetch-state` を追記し、`data-fetch-state` / `data-{event}-fetch-state` の専用仕様（`_fetch` 構造・注入タイミング・`data-bind` へ書き出さない等）を追加。
- `docs/ja/guide.md`: 「非表示にした入力はフォーム送信に含まれない」節を追加（`data-if-false` 配下の入力がフォーム値収集対象外であること、同名要素は DOM に残る旨の補足）。
- `docs/ja/specs.md`: `data-if` の動作と双方向バインディング節に「`data-if-false` 分岐とフォーム送信」を追加（`Form.getValues` がサブツリーごと除外する仕様）。
- `docs/ja/guide.md`: 「`<title>` などページタイトルを実行時に変える」節を追加（`<head>` もスキャン対象であり、`<title>` 自身への `data-bind` / `data-fetch` 付与で `{{}}` 補間が効くこと、兄弟スコープは継承されないこと、`data-fetch-bind` / `*-copy` の対象セレクタは `<body>` 配下限定で `<head>` を狙えないことの補足）。
- `docs/ja/specs.md`: `data-fetch` 節に「`<head>` / `<title>` への実行時バインド」を追加し、`data-fetch-bind` の対象セレクタが `<body>` 配下限定である旨を明記。

### Tests

- `tests/fetch-state-binding.test.ts` を追加（成功時の `_fetch.success`/`statusCode`、HTTP 500 の `_fetch.error`/`statusCode`、別要素 `#panel` への注入、`data-bind` 属性を汚さないこと）。
- `tests/radio-group-scalar-bind.test.ts` を追加（別要素のネストキーへ書く構成で `none→fixed→ratio` の前進と `ratio→none` の後退の双方でスカラ更新・依存 `data-if` の再評価を検証）。
- `tests/checkbox-group-collection.test.ts` を追加（チェックボックス群の複数チェック→配列・単一→スカラ・未チェック→null・`change` 後の最新 DOM 反映の回帰）。
- `tests/if-false-form-exclusion.test.ts` を追加（`data-if-false` 配下の同名入力が `Form.getValues` の対象外になること、`mode` 切替で表示分岐の値だけが収集されること、`data-form-object` 配下も除外されることを検証）。
- `tests/title-head-bind.test.ts` を追加（`<title>` 自身への `data-bind` / `data-fetch` でテキストが補間・実行時更新されること、`data-fetch-arg` のネスト、兄弟スコープ非継承、`data-fetch-bind` では `<head>` 内要素を対象にできないことを検証）。

## [0.23.0] - 2026-06-23

### Added

- **`data-external`: 外部管理サブツリーの監視除外を宣言する公開属性を追加**。指定要素とその子孫で発生した DOM 変更（属性・ノード・テキスト）を Haori の自動監視（MutationObserver）対象から除外する。Choices.js など「元要素を隠して独自 DOM を生成・随時更新する」select 拡張ライブラリの生成 DOM に Haori が干渉しないようにするためのもの。`data-each` による `<option>` 生成はバインド評価パイプラインが駆動するため監視除外下でも維持される。外部生成 DOM とバインド対象を内側に含む**外側コンテナ**への付与を推奨。
- **`data-each-rendered-run`: 描画確定フックを追加**。`data-each` の再描画が安定し `data-each-done` が付与されるたびに、コンテナ単位で一度だけ任意 JS を実行する（`data-{event}-run` と同じ式評価、本体内 `this` はコンテナ要素に束縛）。外部ウィジェットの再同期フック（例: `data-each-rendered-run="window.__choicesRefresh(this)"`）として利用できる。
- **`<select multiple>` の配列値対応**。複数選択 select の値を選択済み `option` の文字列配列として扱うようにした。フォーム値収集では `name` キーに配列が格納され（例: `{"plans":["A","C"]}`）、バインドデータの配列を与えると各 `option` の選択状態へ反映される。外部ウィジェットが native `<select>` を更新して発火する `change` も同様に配列として双方向同期される。単一選択 select の挙動は不変（後方互換維持）。

### Changed

- **`data-each-done` の発火保証を仕様として明文化**。初回描画・再 fetch・再バインドのたびに、コンテナ単位で「除去 → 再付与」が必ず一度行われる（差分で実 DOM 変更がない場合も安定時に再付与）。外部ウィジェットの再同期契機として利用できることを保証。

### Removed

- **未発火だった `haori:render` イベント（`HaoriEvent.render`）を削除**。仕様書・guide に記載があったが実描画では一度も発火していないデッドコードだった。描画完了の検知は `data-each-done`（描画確定ごとに付与）または `data-each-rendered-run` に一本化した。

### Docs

- `docs/ja/specs.md`: `data-external` 節、`<select multiple>` の配列値、`data-each-rendered-run`、`data-each-done` 発火保証を追記。`haori:render` を整理。
- `docs/ja/guide.md`: Choices.js 連携の最小レシピ（`data-external` + `data-each-rendered-run` + `<select multiple>`）を追加。`haori:render` を整理。

### Tests

- `tests/external-select-integration.test.ts` を追加（複数選択 select の配列収集・change 同期・バインド反映、`data-external` 配下の監視除外と対照、`data-each-rendered-run` の描画確定ごとの一度実行）。

## [0.22.3] - 2026-06-22

### Fixed

- **`Haori.openDialog()`（`data-{event}-open`）でダイアログを開く際、対象ダイアログ内に残った `data-message` / `data-message-level` をクリアするよう修正**。従来は `showModal()` を呼ぶだけで前回のメッセージ属性を除去しなかったため、エラー表示後に閉じたダイアログを再度開くと前回の `data-message` / `data-message-level` が残っていた。開く前に対象ダイアログ自身とその子孫のメッセージ属性を `clearMessages` 相当で除去してから開くようにした。`closeDialog()` は従来どおりクリアしない（閉じても表示中メッセージは保持）。
  - 内部的に同期版ヘルパー `clearMessagesSync()` を抽出し、`clearMessages()` と `openDialog()` で共有することで重複を排し、`openDialog` の enqueue ブロック内で `showModal()` との実行順を保証する。

### Tests

- メッセージ付与済みダイアログを `openDialog` で開くと自身・子孫のメッセージ属性が除去されること、`closeDialog` では除去されないこと、を `tests/haori.test.ts` に追加。

## [0.22.2] - 2026-06-19

### Fixed

- **`data-{event}-close` / `data-{event}-open` の対象省略時、自要素ではなく祖先 `<dialog>` を対象にするよう修正**。従来は値を省略すると「トリガー要素自身」を対象にしていたため、`<dialog><button data-click-close>閉じる</button></dialog>` のようにダイアログ内の閉じるボタンへ値なしで付与すると、ダイアログ本体ではなくボタン自身が `closeDialog` に渡され、`HTMLDialogElement` でないため「Element is not a dialog」のログだけ出てダイアログが閉じなかった。値を省略した場合は `triggerElement.closest('dialog')` 相当で自要素の祖先方向に最も近い `<dialog>` を対象にする。祖先に `<dialog>` が無い場合はログ出力してスキップする。明示セレクタ指定時の挙動は不変（後方互換維持）。
  - **挙動差の注意**: `<dialog>` でない要素（例: `.modal` の `div`）内で値を省略した場合、従来は自要素を対象にしていたが、本修正後は祖先 `<dialog>` が無いためスキップ（ログ出力）する。

### Tests

- 値省略の `data-click-close` / `data-click-open` が祖先 `<dialog>` を対象にすること、祖先 `<dialog>` が無い場合にログ出力してスキップすること、を `tests/procedure-action-operations.test.ts` に追加。

## [0.22.1] - 2026-06-15

### Fixed

- **`data-{event}-run` の戻り値が `return` 省略時に捕捉されず、async ハンドラが await されない不具合を修正**。0.22.0 で「Promise を返した run は完了まで await（多重実行防止）」を導入したが、run スクリプトは `new Function('event', "use strict"; body)` で生成され**暗黙の `return` が無い**ため、`data-click-run="save()"` のような **`return` を書かない素の async 関数呼び出しでは戻り値が `undefined` となり await されず**、2 度押し防止が効いていなかった（`return save()` と明示した場合のみ機能していた）。本体が**単一式**として評価できる場合に `return (body)` で戻り値を捕捉するようにし、`return` 省略でも Promise が await され、同期 `false` で `preventDefault()` が働くようにした。
  - 複数文・`if` 文・明示 `return` を含む本体は従来どおり文ブロックとして実行され、戻り値は本体内の明示的な `return` に従う。
  - **挙動差の注意**: 単一式の本体がその式自体で同期的に `false` を評価する場合（例: `checkSomething()` が `false` を返す）、`return` を書かなくても `preventDefault()` が働く（素の `onclick="checkSomething()"` とは異なる）。

### Tests

- `return` 省略の単一式 async run が await されロックを保持すること、複数文（明示 return）でも await されること、を `tests/procedure-run-await.test.ts` に追加。

## [0.22.0] - 2026-06-15

### Changed

- **`data-{event}-run` が Promise（thenable）を返した場合、その完了まで `await` するようにした**。`click` 手続きでは await の間も多重実行防止ロック（対象要素の `disabled` 付与・`RUNNING_CLICK_TARGETS` 登録）を保持するため、**async ハンドラ（保存 POST 等）でも 2 度押しによる重複送信を防げる**ようになった。これまでは戻り値の Promise を await せず切り離していたため、`execute()` が合成レスポンスで即完了してロックが数マイクロ秒で解放され、数百 ms 間隔の 2 度押しでハンドラが 2 回実行され得た（重複レコード等）。利用側で再入ガード変数を持つ必要がなくなる。
  - **後方互換**: 同期戻り値（非 thenable）の挙動は不変（即時にロック解放、`false` で `preventDefault()`）。
  - **run + fetch 併用時は run の完了後に fetch が直列実行**される（仕様の「run → fetch の順」と整合。従来は実質並行だった）。
  - 多重実行防止ロックは `click` のみ。クリック以外（`data-change-run` 等）でも await による直列化は行われるが、多重実行そのものは防止しない。
  - **注意（async ハンドラ）**: `async` 関数や Promise を返すハンドラは戻り値が常に Promise（truthy）になるため `return false` では `preventDefault()` できない（`preventDefault()` は同期段でしか効かない）。既定動作を抑止する場合はハンドラ先頭で同期的に `event.preventDefault()` を呼ぶか `data-{event}-prevent` を併用する。返した Promise が settle しないとボタンが `disabled` のままになるため、必ず settle する Promise を返すこと。reject 時は `Log.error` で報告し例外は外へ投げず、後続処理は継続する。

### Documentation

- 仕様書 `data-{event}-run` 節に、Promise 戻り値時の多重実行防止・run → fetch 直列化・async での `preventDefault` の扱い・必ず settle すること・ロックは `click` のみ、を追記した。

### Library

- 回帰テストを追加した（`tests/procedure-run-await.test.ts`: async run 実行中の 2 度押しで 1 回のみ実行、解決後の再クリック実行、同期 run の即時ロック解放）。

## [0.21.0] - 2026-06-14

### Changed

- バインド対象オブジェクトのトップレベルキーが予約名（禁止識別子）と衝突したときの挙動を改善した。
  - **粒度改善**: これまでは禁止名キーが 1 つでもあるとバインド**全体**が破棄され、配下の `data-each`・`{{ }}` がすべて無言で空になっていた。今後は**該当キーのみ無視**し、残りの正常なキーはそのまま評価・描画する。無視したキーがある場合は原因特定のため `Log.warn` ではなく **`Log.error` で該当キー名を明示**する（`Binding keys are reserved and ignored: …`）。
  - **名前空間衝突名の再バインド許可**: `history` / `document` / `navigator` / `localStorage` / `sessionStorage` / `IndexedDB`（`location` は従来から許可）を、トップレベルのバインドキーとして利用できるようにした（`REBINDABLE_FORBIDDEN_NAMES`）。式中ではバインド値が同名グローバルを遮蔽するため実グローバルへは到達せず安全。これにより `{ "history": [ … ] }` を `data-each="history"` でそのまま繰り返せる。`window` / `self` / `globalThis` / `Object` / `Function` / `eval` / `constructor` / `__proto__` / `prototype` / `setTimeout` などの**実行系・プロトタイプ脱出名は引き続き禁止**（該当キーは無視）。
  - バインド値に実ホストオブジェクト等の**危険な値**が含まれる場合の拒否（再帰チェック）は従来どおり維持する。README / 仕様書に予約名のトップレベルキー方針を明記した。

### Added

- 組み込みヘルパー（予約名前空間 `haori`）に **`haori.distinct(array, key?)`** と **`haori.groupBy(array, key)`** を追加した。`distinct` は重複を取り除いた配列を返し（`key` 省略時は要素自体、指定時は `item[key]` で判定。`findBy`／`sum` と同じく文字列化比較で最初の出現を保持）、`groupBy` は `item[key]` ごとに `{key, items}` の配列へ分ける（グループ・要素とも出現順を保持。`key` には最初の要素の生値を格納）。明細レスポンスを「1 件 = 1 行」にまとめたり、入れ子の `data-each` でグループ描画したりを JavaScript なしで宣言的に書ける。`Haori.distinct` / `Haori.groupBy` としても同一実装を公開。
- **`haori.date` に第3引数 `timeZone` を追加**した。省略時は従来どおりブラウザのローカル時刻で整形し、IANA タイムゾーン名（例 `'Asia/Tokyo'`）を渡すと端末のタイムゾーンに依存せずその地域の時刻で整形する（`Intl.DateTimeFormat` を利用、24 時間表記）。不正なタイムゾーン名は空文字を返す。後方互換（既存の 2 引数呼び出しは挙動不変）。
- **スクロール追従の可視行範囲を公開する `data-each-visible` を追加**した。`data-each` コンテナに `data-each-visible="<変数名>"` を付けると、いまビューポートに見えている行範囲を**最近接の上位 `data-bind` スコープ**へ指定名の変数（`first` / `last` / `firstLabel` / `lastLabel` / `count` / `total`（読込済行数）/ `empty`）として公開する。無限スクロールのフッタ「x - y / z 件」を JavaScript なしで実現できる。`data-each-visible-root`（スクロール枠）・`data-each-visible-margin`（rootMargin）で調整可能。各行を `IntersectionObserver`（しきい値 0＝1px でも見えたら可視）で監視し、交差変化を `requestAnimationFrame` でまとめて集計する。公開は前回値と異なるときだけ行い、再評価では一覧本体を `skipFragments` で枝刈りするため行数に依存しない。
  - 可視範囲は実行時の一時変数のため、公開時は `data-bind` 属性への全データ直列化（`JSON.stringify`）を抑止し、`haori:bindchange` イベントも発火しない（高頻度更新でのコスト・通知の氾濫を避ける。値は `Haori.Core.getBindingData(...)` の in-memory 値で参照可能）。この一時更新用に内部 API `Core.setBindingData` へ `reflectToAttribute` 引数を追加した（既定 `true` で既存挙動は不変）。

## [0.20.1] - 2026-06-14

### Fixed

- `data-click-fetch` / `data-fetch` でサーバがエラー応答を返したとき、再試行のたびに同じコンテナへエラーメッセージが積み増される（累積する）不具合を修正した。`handleFetchError` がメッセージ描画を始める前に、**フェッチ単位で対象スコープの既存メッセージを 1 度だけクリア**するようにした（フォーム／対象フラグメントが特定できる場合はそのスコープ、特定できない場合は `document.body`）。これにより表示は常に最新の 1 応答分へ置き換わり、再試行間の累積が解消する。1 応答内に複数のフィールドエラー／全体エラーが含まれる場合は、クリア後にまとめて追加されるため同一応答内のメッセージは従来どおり並んで表示される（同一応答内の挙動は不変）。
  - 累積はメッセージ表示を append 方式で実装した実装（haori-bootstrap 等）と併用したときに顕在化するが、クリア責務は単一の共有コードパスである core（`handleFetchError`）側にある。この修正に伴い `window.Haori` 差し替え時の必須メソッドへ `clearMessages` を追加した。

## [0.20.0] - 2026-06-13

### Added

- 認証ガードの戻り先クエリ自動付与（`*-return-param`、送り手）と対称な**受け手側**として、`data-{event}-redirect-return-param="クエリ名"` を追加した。手続きの**成功後**リダイレクト先を URL クエリパラメータから**安全に**解決する。`data-{event}-redirect`（静的な既定遷移先）と併用し、その遷移先を「安全な戻り先で上書きする」修飾子として動作する。`data-{event}-redirect` が無い場合は本属性を無視する（オプトイン。属性が無ければ従来挙動は不変）。
  - 動作: 成功時に現在ページ URL から指定クエリ値を `URLSearchParams.get()` で**1回だけ**デコードして読み取り（二重デコードによる検証回避を防ぐため追加デコードは行わない）、`trim()` 後に**安全な同一オリジンのローカルパス**であればそこへ遷移する。安全でない／値が無い場合は `data-{event}-redirect` へフォールバックする。
  - 安全判定（ライブラリ内蔵、`Url.isSafeLocalPath`）: `trim()` 後の値が**単一の `/` で始まる**こと。`//`・`/\`（プロトコル相対と解釈され得る）、スキーム・オーソリティを含むものは拒否し、さらに現在オリジンを基準に解決したオリジンの一致も確認する。判定 NG は `Log.warn('Haori', ...)` で警告してフォールバックする。これによりオープンリダイレクトをライブラリ側で構造的に防ぎ、利用側で必要だった戻り先検証の手書き JS が不要になる。
  - 全 `{event}`（click / submit / change 等）と全 fetch 経路で一貫して利用でき、認証ガードの `*-return-param` と同名クエリを使えば付与 → 消費が対称になる。

### Documentation

- 仕様書に `data-{event}-redirect-return-param` 節を追加し、手続き擬似コードの redirect 処理に戻り先解決ロジックを反映した。認証ガードの `*-return-param` 節の「受け手は利用側の責務」の注記を、本属性で宣言的に対応できる旨へ更新した。
- README / README.ja に受け手側属性の項目を追加した。

### Library

- 受け手側の回帰テストを追加した（`tests/procedure-redirect-return-param.test.ts`: 安全なローカルパスへの遷移、外部 URL／プロトコル相対の拒否＋フォールバック、クエリ無し時の既定遷移、`redirect` 無し時の無視、認証ガード送り手との往復）。安全判定の単体テストを `tests/url.test.ts` に追加した。

## [0.19.0] - 2026-06-13

### Added

- 認証ガードに戻り先クエリの自動付与を追加した。`data-unauthorized-redirect-return-param="クエリ名"` / `data-forbidden-redirect-return-param="クエリ名"` を遷移先属性と同じ要素（`<body>`／`<html>`、`<body>` 優先）に宣言すると、401／403 で遷移する直前に現在ページの `pathname + search + hash` を指定クエリ名で遷移先へ自動付与する（ログイン後の復帰用）。値は `encodeURIComponent` でエンコードされ（半角空白は `%20`）、宣言された遷移先 URL の形式（相対／絶対）を保持してフラグメント手前へ挿入する。遷移先 URL の既存クエリは保持してマージするが、**同名クエリが既にある場合は宣言された遷移先 URL 側を優先**して付与しない。無限ループ防止の自ページ判定は戻り先付与後の最終 URL に対して行う。属性が無い／値が空のときは何もしない（オプトイン）。

## [0.18.1] - 2026-06-13

### Fixed

- `data-click-fetch`（および `data-fetch` 系）でバインド先を明示せず、サーバが **2xx かつ空ボディ**（`204 No Content` / 本文なしの `200`、Spring の `void` 戻り値等）を返したとき、内部の結果バインドが reject し、後続アクション（`*-toast` / `*-close` / `*-click` による再取得 / refetch 等）がすべて中断されていた不具合を修正した。**根本原因**は、fetch 時にバインド先未指定だと自要素を既定バインド先に補う（既定 self-bind）一方で、空ボディは `response.text()` で空文字（＝文字列）になり、バインドキー名（`data-fetch-arg`）無しの文字列 bind が `bindResult` で reject し、`handleFetchResult` の `Promise.all` を巻き込んで以降の toast/close/click/refetch を止めていた点。`Content-Type: application/json` の空ボディでも `response.json()` のパース失敗で同様に停止していた。症状例として、`204` を返す削除 API の削除自体は成功するのに、成功トーストが出ず一覧も再取得されなかった。
  - 修正後は、(1) **2xx 空ボディをバインド対象なしとして正常スキップ**するようにした（reject せず後続を実行）。応答ボディは先に `text()` として読み、空ならスキップ、非空のみ `Content-Type` に応じて JSON 解析する（不正 JSON は従来どおりエラー）。(2) **既定 self-bind**（バインド先を明示していない）の場合に限り、JSON オブジェクトでない文字列応答が返ってもバインドを意図していないものとみなし、reject ではなく**警告にとどめてスキップ**するようにした。バインド先を**明示指定**したうえで `data-fetch-arg` 無しの文字列が返るケースは、誤用として従来どおりエラーで停止し気付けるようにしている。

### Documentation

- 仕様書の `data-fetch` 節に「レスポンスのバインド挙動」を追記した（既定 self-bind、`Content-Type` による解釈、2xx 空ボディの正常スキップ、明示 bind 時と既定 self-bind 時の文字列応答の扱いの違い）。

### Library

- 上記の回帰テストを追加した（`tests/fetch-and-procedure-scenarios.test.ts`: `204` 空ボディ、`200` 空ボディ+`application/json`、既定 self-bind の文字列応答での後続実行、明示 bind 時の文字列応答での reject）。

## [0.18.0] - 2026-06-12

### Fixed

- `data-click-bind` の対象が `data-url-param` 要素のとき、同一クリック内の後続アクション `data-click-open`（modal を開く）が発火しない退行（0.17.1〜0.17.2）を修正した。**根本原因**は 0.17.1 の純粋 FIFO 直列化との相互作用による**自己デッドロック**。バインドワーク（`Core.setBindingData` の work）は `reevaluateReactiveSpecialAttributes` 内で配下の `data-fetch` を起動・await するが、その `data-fetch-bind` が**同一フラグメント自身を指す**（例: `#invoice-dialog-state` 配下の charges 取得が `data-fetch-bind="#invoice-dialog-state"`）と、その bind が同じ FIFO チェーンへ次のワークを積むため、実行中ワークと相互に待ち合って永久にブロックし、`await` していたクリック処理が `data-click-open` へ到達しなかった（0.17.0 までは旧再入バイパスがこの bind をインライン実行していたため顕在化しなかった）。
  - 修正後は、マネージド `data-fetch`（`Core.executeManagedFetch`）から起動された bind を、**bind 先フラグメントが実行中のバインドワークを持つ（= その bind を await している自己再入の）場合に限り** reentrant（即時実行）するようにした。reentrant 実行は FIFO チェーンを占有せず即時完了するためデッドロックしない。bind 先が実行中でない（一般的な別コンテナへの bind 等）場合は従来どおり FIFO でキューへ積むため適用順を保証する。独立した並行呼出（ユーザー入力起点等）も純粋 FIFO のままで、0.17.1 で修正した「古い値の後勝ち」競合は再発しない。
  - 実ブラウザ回帰ガード `playwright/urlparam-open-repro.spec.cjs`（＋フィクスチャ）を追加。`data-url-param` 要素へ `data-click-bind`→`data-click-open` する構成（配下に同一フラグメントへ bind-back する `data-fetch` を含む）で、修正前 CDN 0.17.2 は modal が開かず、本修正のローカルビルドでは開くことを確認（実 Chromium）。既存の `setbindingdata-stale.spec.cjs`（古い値後勝ち）・`form-fetch-arg-wipe.spec.cjs` も引き続き緑。

### Added

- fetch エラー応答が**トップレベル JSON 配列** `[{ "key": "field", "message": "..." }]`（一部のサーバ実装が返す例外ハンドラ／バリデーションメッセージ等）の形式でも、各要素をフィールド別エラーへ自動振り分けできるようにした。`key` を持つ要素は対応する `name` のフィールドへ（`Form.addErrorMessage` 経由、haori-bootstrap 併用時は `invalid-feedback` 生成＋`is-invalid` 付与）、`key` を持たない（または空）要素はフォーム全体エラーとする。同一 `key` が複数あれば改行で連結する。振り分けは**ステータスコードに依存しない**（`400` だけでなく業務エラーの `409` 等でも振り分く）。既存の `{ "errors": {...} }` / `{ "message" }` / `{ "messages": [] }` 形式は従来どおり（後方互換）。`application/json` 以外（プレーンテキスト等）のエラーボディは従来どおりボディ全文を全体エラーとして表示する。

### Documentation

- ガイドに「チェック状態はバインドデータで操作する（手書き `.checked` を避ける）」レシピを追記した。`data-attr-checked` で束縛したチェックボックス群を、別要素の `change` から `Core.getBindingData` / `Core.setBindingData` で配列を集合更新して宣言的に保持する書き方（権限セット連動の集合加算の例）を示す。
- 仕様書のエラーハンドリング節を、トップレベル配列形式・ステータス非依存・プレーンテキスト対応の記述に更新した（旧「配列は未対応」の補足を削除）。

### Library

- 上記の回帰テストを追加した（`tests/fetch_error_array.test.ts`、`playwright/urlparam-open-repro.spec.cjs`）。

## [0.17.2] - 2026-06-11

### Fixed

- `form[data-fetch][data-fetch-arg]` 配下の入力を変更したとき、change のフォーム値自動同期がフォーム自身の `data-bind` を確定する際に、フォーム値以外のキー（`data-fetch-arg` で束縛された一覧データ等）が脱落する不具合を修正した。退行すると `data-each` が未解決になり選択肢が placeholder 1個に潰れる（`required` と併用すると submit も止まる）。
  - 原因: change のフォーム値同期で、フォーム値のみを `data-bind` 属性へ直接書き込む冗長な処理があり、その属性変更を MutationObserver が in-memory へ再取り込みしてフォーム値以外のキーを脱落させていた。従来はその後の再取り込みでエコー復元されていたが、0.17.1 の堅牢化(B)（Observer の自己エコー無視）でエコー復元が止まり顕在化した。修正後はこの冗長な直接書き込みを廃し、フォーム値同期は解決済みスコープへフォーム値を重ねた `setBindingData` のみで行う（`data-fetch-arg` 等のキーを保持）。
  - 実ブラウザ回帰ガード `playwright/form-fetch-arg-wipe.spec.cjs`（＋フィクスチャ）を追加。報告者提供の再現構成で、修正後は change 後も選択肢と fetch-arg が保持されることを確認（実 Chromium）。

## [0.17.1] - 2026-06-11

### Fixed

- `Core.setBindingData` の並行呼出で適用順が逆転し、先に呼んだ古いデータが後から確定する競合（負荷依存）を修正した。**根本原因**は、直列化に用いていた再入バイパス（`processingBindingWork` フラグが true の間の呼出を「再入」とみなし即時インライン実行）が、`await` をまたいで届く**独立した並行呼出**まで再入扱いしてしまう点にあった。push① の `data-bind` 書き込み（`setAttribute`）は `skipMutationAttributes` を同期的に立て、その実 DOM 書き込み（描画キュー）まで解除しない。この間（実測で 5〜10ms）にインライン実行された push② の `data-bind` 書き込みは冒頭の `skipMutationAttributes` ガードで**丸ごと破棄**され、push① の古い値が最終確定していた（重い再描画で窓が広がるほど発生しやすい）。
  - 修正後は **純粋 FIFO 直列化**に変更し、並行呼出は決して即時インライン実行せず必ず呼出順でキューへ積む。唯一の真の再入（`data-url-param` の再評価が `evaluateAll` 内から同一フラグメントへ再帰する経路）のみ、自己デッドロック防止のため明示的に即時実行する。
  - あわせて堅牢化として、(A) `data-bind` 属性書き込みを実行時点の最新 in-memory から行い、(B) MutationObserver が Haori 自身の `data-bind` 書き込みのエコーを再取り込みしないようにした（外部からの `data-bind` 変更の取り込みは維持）。
  - 実ブラウザ回帰ガード `playwright/setbindingdata-stale.spec.cjs`（＋フィクスチャ `playwright/serialization-stale-repro.html`）を追加。報告者提供の再現構成（200行 data-each＋数量 change／検索 input、利用側直列化なし）で、修正前 CDN 0.17.0 が 11/60 失敗、本修正のローカルビルドは 0/60 で再現せず（実 Chromium で確認）。

## [0.17.0] - 2026-06-11

### Fixed

- `data-attr-selected` / `data-attr-checked`（および `checked="{{式}}"`）の DOM プロパティ同期が、ユーザー操作中の選択・チェックを再評価で巻き戻す不具合を修正した。0.16.0 で属性に加えてライブプロパティを同期するようにした際、`data-fetch` ラッパ配下のフォーム select などで、change 起因の再評価が `data-attr-selected` の参照キー（select の `name` と別キー等）を未更新のまま `option.selected` を元の値へ戻していた。`value="{{式}}"` のフォーカス中スキップと挙動を統一し、操作中（select / radio / checkbox がフォーカス中）の要素には再適用しないようにした（フォーカスが外れれば次回以降の再評価で宣言状態を反映する）。

### Added

- `Core.getBindingData(element, {resolved?})` を追加した。`setBindingData` の対となるバインドデータの公式読み取り API。既定では要素自身の生バインドデータ（無ければ `null`）を、`resolved: true` で DOM ネストを解決済みのスコープを返す。`Haori.Core.getBindingData(...)` として利用できる。
- 組み込みヘルパー `haori.sum(array, key?)` を追加した。配列の数値合計を求める（`key` 省略時は要素自体、指定時は `item[key]`、数値化できない値は無視、非配列は `0`）。集計テーブルの合計行を `{{haori.number(haori.sum(rows, 'total'))}}` のように宣言的に書ける。`Haori.sum` としても公開。
- 任意（カスタム）イベントで手続きを起動する `data-on` を追加した。`data-on="イベント名"` ＋ `data-on-*`（`data-on-run` / `data-on-fetch` / `data-on-bind` …、アクション語彙は `data-{event}-*` と共通）で、`window` / `document` へ dispatch された任意のカスタムイベントを契機に手続きを実行できる。ネイティブ橋の準備完了通知など、click / change / input / load 以外のイベントで初期化処理を宣言的に書ける。イベント名は属性値で保持する（属性名の小文字化で camelCase が壊れないため）。`window` のキャプチャ購読1本で `window` / `document` いずれの dispatch も二重発火なく受け、`data-import` 等で後から挿入された `data-on` も購読対象へ追加する。`click` / `change` / `input` / `load` を `data-on` に指定した場合は警告ログを出し購読しない（組み込みは `data-{event}-*` を使用）。
- 認証ガード `data-unauthorized-redirect` / `data-forbidden-redirect` を追加した。`<body>` または `<html>` に宣言すると、Haori の fetch 応答が 401（Unauthorized）/ 403（Forbidden）のときに指定 URL へ遷移する。イベント発火の fetch・宣言的 `data-fetch`・`data-import` の全 fetch 経路に適用し、属性値は `{{...}}` 式で記述できる。ステータス別のオプトイン（属性の有無）で、401/403 で意味の異なる遷移を個別に制御できる。現在ページ自身への遷移は無限ループ防止のため行わない。

### Library

- 上記の回帰テストを追加した（`tests/checked_selected_focus_guard.test.ts`・`tests/repro_report5_full.test.ts`・`tests/get_binding_data.test.ts`・`tests/custom_event_trigger.test.ts`・`tests/auth_guard.test.ts`、`tests/builtins.test.ts` の `sum` ケース）。

## [0.16.0] - 2026-06-11

### Fixed

- `Core.setBindingData` の並行呼出で適用順が逆転する不具合を修正した。同一要素へ短い間隔で複数回呼ぶと、内部キューの完了順が呼出順と逆転し、先に呼んだ古いデータの `data-bind` 属性が後から確定して新しい値を上書きすることがあった（`skipMutationAttributes` ガードにより2回目以降の属性書き込みがスキップされていた）。修正後は、フラグメント単位で DOM 反映・再評価を呼出順（FIFO）に直列化する。内部バインドデータは従来どおり呼出時点で同期確定し、`data-url-param` 等の再評価中の再入は即時実行してデッドロックを避ける。

### Added

- `data-input-*` を追加した。`data-change-*` と同様の手続きを `input` イベント（1文字ごとの逐次入力）でも起動できる。テキスト系入力での逐次絞り込み等を、`input`→`change` 転送なしに宣言的に書ける。`data-input-*` を明示した要素のみが対象（オプトイン）で、`data-input-form` 等の指定がなくても自動的にフォームを検出して双方向バインディングへ反映する点は `change` と同じ。
- radio / checkbox の `checked` と option の `selected` を宣言バインドで DOM プロパティまで同期するようにした。`checked="{{式}}"`・`data-attr-checked`・`data-attr-selected` で、属性だけでなくチェック状態・選択状態（`element.checked` / `option.selected`）が反映される。

### Changed

- `value="{{式}}"` を持つ入力は、フォーカス中（ユーザー編集中）はサブツリーの再評価で式の評価結果を再適用しないようにした。別要素起因の `setBindingData` や `data-fetch` 完了でユーザーの未コミット入力が巻き戻る問題を防ぐ。コミット済みの値は `change` イベントでバインド側へ反映される。フォーカスが外れている入力には従来どおり再適用する（light DOM / Shadow DOM 双方のフォーカスを判定）。

### Library

- 上記の回帰テストを追加した（`tests/binding_serialization.test.ts`・`tests/value_focus_guard.test.ts`・`tests/input_event_trigger.test.ts`・`tests/checked_bind.test.ts`）。

## [0.15.1] - 2026-06-10

### Fixed

- `Form.reset`（`data-{event}-reset` / `data-{event}-reset-before`）がリセット後に内部値と双方向バインディングのバインドデータを再同期するよう修正した。従来は内部値のクリアとネイティブリセットのみ行っていたため、リセット前に変更イベントでバインドデータへ書き込まれた値が再評価時に復元され、画面上は既定値に戻っているのに古い値が送信される不具合があった。修正後は、(1) `data-bind` 属性で宣言された初期バインドデータの復元、(2) HTML 属性（`value` / `selected` / `checked`）で宣言された既定値の DOM 反映、(3) 内部値とバインドデータの DOM 値への再同期、の順で初期状態へ戻る。
- コンテナ要素のリセット時、配下の `<form>` がネイティブリセットの対象に含まれない問題を修正した（入れ子フォームを個別にリセットする）。
- 同名チェックボックスグループの値収集を修正した。従来は `getValues` で最後の同名要素の値が勝つため、未チェックの要素があるとチェック済みの値が `null` で上書きされ、change イベントの双方向バインディング反映でチェックが即座に解除される不具合があった。修正後は、チェック済みの値だけを収集し（複数チェック時は配列）、配列値の反映時は自身の `value` が配列に含まれるかでチェック状態を決定する。`value="true"` / `value="false"` の boolean チェックボックスとラジオボタンの単一値挙動は維持する。なお、リセット後のバインドデータ更新は、バインドデータを一度も持っていないフォームには行わない（祖先バインド参照のシャドーイング防止）。

### Changed

- 上記修正に伴い、`data-{event}-reset-before` 後の payload は `null` ではなく HTML 属性・初期 `data-bind` で宣言された既定値を使用するようになった（仕様書の「リセット後の値を基準に評価します」に準拠）。

### Library

- リセット後の値再同期（セレクトボックスの `selected` 既定値・テキスト入力・入れ子フォーム・`data-form-arg`）の回帰テストを追加した。

## [0.15.0] - 2026-06-08

### Added

- 組み込みヘルパー（予約名前空間 `haori`）に `haori.findBy(array, key, value)` を追加した。配列から `item[key]` が `value` に一致する最初の要素を**文字列化比較**で返す（数値 ID と文字列 ID の差を吸収）。一致が無ければ `null`（非配列・空配列も `null`）。先頭フォールバックは式側で `haori.findBy(...) ?? items[0]` と書く。公開 API `Haori.findBy` としても提供。
- クリックの祖先委譲に境界属性 `data-click-passive` を追加した。これを持つ要素に到達すると、それより外側の `data-click-*` へは遡上しない。フォーム入力欄を囲むコンテナに付けると、入力欄クリックが外側のクリックアクションを誤発火させるのを防げる。境界自体はトリガーではなく、内側に `data-click-*` を持つ要素があれば最近接優先で従来どおり発火する（既定無効・後方互換）。
- フェッチ結果をバインド前に式変換する `data-{event}-bind-transform`（非イベント: `data-fetch-bind-transform`）を追加した。式中ではレスポンス全体を `response` として参照でき（例 `response.map(item => ({...item, id: null}))`）、戻り値をバインド対象とする。`bind-params` / `bind-arg` / `bind-append` より前に適用される。

### Documentation

- 上記3機能の仕様・用例を specs.md・README に追加した。あわせて、フェッチ結果を状態のサブキーへマージする用途は既存の `data-click-bind-arg`（対象自身の最新 binding を基底に当該キーだけ patch）で実現できること、`type="number"` の入力は 0.13.0 以降すでに数値型で収集されるため `data-form-type` のような追加属性は不要であることを明記した。

### Library

- `findBy`（一致・文字列化比較・不一致 null・非配列/空配列・要素 null 混在）、`data-click-passive`（境界での遡上停止・内側トリガーの発火・対照ケース）、`data-click-bind-transform`（配列の式変換＋ bind-arg キーへの反映と他キー保持）の回帰テストを追加した。

## [0.14.0] - 2026-06-08

### Added

- 組み込みヘルパー（予約名前空間 `haori`）に月次ユーティリティ `haori.monthAdd(value, delta)` と `haori.monthRange(count, base?)` を追加した。`monthAdd` は `YYYY-MM` 形式の年月へ月数を加算して `YYYY-MM` で返す（`Date` を介さない整数演算でタイムゾーン非依存。不正な入力・月が 1〜12 外は空文字、`delta` が 0 のときは正規化して返す）。`monthRange` は基準月から過去方向へ `count + 1` 個の `{targetMonth, label}`（`label` は `YYYY/MM`）を降順で返す（`base` 省略時は現在月。月セレクト・月次ナビゲーション向け）。公開 API `Haori.monthAdd` / `Haori.monthRange` としても同一実装を提供。
- 組み込みヘルパーにページ件数サマリー `haori.pageSummary(page, visibleCount?)` を追加した。Spring Data の `Page` 相当（`number`・`size`・`totalElements`／`totalCount`）から `{start, end, total, empty}` を計算する（`number` は 0 始まり、末尾ページの端数は `visibleCount` →`page.numberOfElements`→`size` の順で算出、総件数 0・非オブジェクトは `empty`）。`1 - 20 / 100 件` のような表示の算出元。公開 API `Haori.pageSummary` としても提供。

### Documentation

- 上記ヘルパーの仕様・用例を specs.md・guide.md・README に追加した。`monthRange` は `base` 省略時に現在月へ依存する（他ヘルパーの冪等性とは異なる）点、再評価で結果を固定したい場合は `base` を明示する点を明記した。
- 専用属性を追加せず既存機能の組み合わせで実現できるパターンを guide.md にレシピとして追加した（いずれもライブラリ実装は変更なし。end-to-end の捨てテストで動作を確認済み）: ①state 配列の追加・削除（式の `[...arr, x]`／`filter` ＋ JSON 形式 `data-click-data` ＋ `data-click-bind-merge`）、②フォーム値と state 配列の合成送信（`data-click-form` ＋ `data-click-data` の payload 統合）、③クリップボードコピー（`data-click-run` の `navigator.clipboard.writeText` ＋ `data-click-toast`）、④送信前のペイロード加工・空行除外（`data-click-before-run`）。

### Library

- `monthAdd`（加算・桁またぎ・正規化・不正入力）・`monthRange`（降順生成・`count=0`・現在月基準・不正入力）・`pageSummary`（先頭/途中/末尾端数・`numberOfElements`/`totalCount`・空）の単体テストと、式評価エンジン経由の呼び出しテストを追加した。

## [0.13.2] - 2026-06-07

### Fixed

- `type="number"` の数値化を `value="{{...}}"`（value 属性のテンプレート評価）経由にも適用した。従来は `syncValue` / `applyValue` 経由のみ正規化され、属性評価経由では文字列のまま内部値に残っていた（`data-attr-value` は仕様上 `input.value` を同期しないため対象外）。
- `haori.date()` でフォーマット中の英字（`y M d H m s`）が常にトークンとして解釈され、リテラル文字（例 `'Month'` の `M`）が誤って置換される問題に対し、シングルクォートによるリテラルエスケープ（例 `yyyy-MM-dd'T'HH:mm`、`''` は `'` 1文字）を追加した。
- `haori.number()` で空白のみの文字列が `0` になっていたのを空文字に修正し、数値文字列の前後空白を無視するようにした。
- `haori.pages()` で「隠れるページが1つだけ」のとき（ギャップが2）でも省略記号を出していたのを、その番号を表示するよう改善した（例 `pages(5, 2, {window: 0})` → `1 2 [3] 4 5`）。
- `EventDispatcher` のクリック委譲・`data-{event}-prevent`・`data-click-defer` 判定がプレフィックスを `data-` でハードコードしていたのを `Env.prefix` 基準に修正した。`data-prefix` でプレフィックスを変更した場合に委譲・prevent・defer が機能しなかった既存の不具合を解消（既定 `data-` では挙動不変）。
- 式評価で予約名前空間 `haori` の参照を検出する際、文字列リテラル（`'...'` / `"..."`）内の `haori` を識別子と誤認して不要な注入・警告を出していたのを、検出前に文字列リテラルを除外して回避した（テンプレートリテラルの `${...}` は対象外）。

### Documentation

- 上記の挙動（date のエスケープ、number の空白扱い、pages の単一ページ表示、number 収集経路と `data-attr-value` の非対象、エラー応答 `errors` 配列の改行連結）を specs.md・guide.md に反映した。

### Library

- date エスケープ、number の3桁丸め・空白、range の非整数/上限、pages の単一ページ/boundary、式の文字列リテラル除外、value 属性経由の number 収集、カスタムプレフィックス時の prevent/委譲、change での prevent 無害性を検証する回帰テストを追加した。

## [0.13.1] - 2026-06-07

### Packaging

- npm パッケージの同梱物を実行時成果物だけに絞った。`files` を `dist` 一括指定から `dist/haori.es.js` / `dist/haori.cjs.js` / `dist/haori.iife.js` / `dist/index.d.ts` の明示指定へ変更し、これまで同梱されていたコンパイル済みテスト（`dist/tests/**`）・ソースマップ（`*.map`）・型宣言の個別ファイル（`dist/src/**`）・設定ファイル（`dist/vite.config.*` 等）を公開物から除外した（unpacked size を縮小。ランタイム動作・CDN 配信・型解決には影響なし）。
- `exports` を実在ファイルへ修正した。`import` 条件が存在しない `./dist/haori.js` を指していた不整合を `./dist/haori.es.js` に直し、`require`（`./dist/haori.cjs.js`）と `types`（`./dist/index.d.ts`）条件、および `module` / `unpkg` / `jsdelivr` フィールドを追加して、ESM `import`・CJS `require`・型・CDN の各解決を正しくした。型宣言（`dist/index.d.ts`）はロールアップ済みで自己完結のため、`dist/src` を除外しても型解決に影響しない。

## [0.13.0] - 2026-06-07

### Changed

- `type="number"` の `<input>` を**数値型**として収集・バインドするようにした。HTML の入力値は常に文字列だが、バックエンドの DTO が `Double` / `Integer` を期待する場合に文字列で送られて型不一致になるのを防ぐ。空文字・数値化できない値は `null`、小数はそのまま数値になる。`ElementFragment` の内部値正規化（`normalizeValueForElement`）を、DOM→内部値（`syncValue`：`change`・構築時）とバインド→内部値（`applyValue`）の両経路に適用し、`Form.getValues()` の結果や JSON 送信ボディに数値として現れる。**挙動変更**: 0.12.x までは `type="number"` も文字列で収集していた。文字列のまま扱いたい場合は `type="text"` を使う

### Library

- `type="number"` の数値型変換について、静的 value 属性・小数・空値（`null`）・`change` 入力後・数値文字列バインド経由の各ケースを検証する回帰テストを追加した。挙動変更に伴い、既存のフォーム収集テストの期待値（`type="number"` の項目）を数値に更新した

### Documentation

- 既存機能で実現できる利用パターンを文書化した（コード変更なし）:
  - サーバの 4xx レスポンスが `{"errors": {"フィールド名": "メッセージ"}}`（配列も可）形式のとき、`key` が `name` 一致のフィールドへ自動振り分けされ、haori-bootstrap 併用時は `invalid-feedback` / `is-invalid` が自動描画されること（フィールド別エラー表示。トップレベル配列形式は未対応）
  - `data-if` + 1つの状態キーで「同時に1つだけ開く」排他パネル／アコーディオンを宣言的に表現できること
  - `data-click-fetch` を伴わない `data-click-data` + `data-click-bind`（`data-click-bind-merge` 併用可）で、フェッチなしに任意 JSON を state へ反映できること
  - `data-click-click`（複数要素にマッチ可）で複数の隠し要素のクリックを発火し、各々の `data-click-bind-arg` で同じ要素の別キーへマージすることで、連番属性なしに複数エンドポイントの取得結果を1つの state へ統合できること（取得は非同期で完了は待たない点に注意）

## [0.12.0] - 2026-06-05

### Added

- テンプレート式から呼び出せる組み込みヘルパーを追加した。式中の予約名前空間 `haori` として注入され、`haori.date(value, format?)`（日時整形）・`haori.number(value, decimals?)`（数値整形）・`haori.range(start, end?, step?)`（整数レンジ）・`haori.pages(totalPages, current, options?)`（省略記号付き番号ページネーション）を提供する。いずれも副作用のない純粋関数で、`data-each="haori.pages(...)"` や `{{ haori.date(lastUpdatedAt, 'yyyy/MM/dd HH:mm') }}` のように宣言的に利用できる。同じ関数は公開 API `Haori.date` / `Haori.number` / `Haori.range` / `Haori.pages` としても利用できる。`pages()` の `current` は 0 始まり（Spring の `Page.number` 等）を想定し、各要素の `label` は表示用に 1 始まりへ変換される
- `data-{event}-prevent`（主に `data-click-prevent`）を追加した。指定要素のイベントでブラウザのネイティブなデフォルト動作（`type="submit"` のフォーム送信や `<a href>` の遷移）を抑止する。クリックの同期区間で `preventDefault()` を呼ぶため `data-click-defer` と併用しても確実に抑止でき、`stopPropagation()` は呼ばないので他ライブラリのイベント伝播には影響しない。これにより `type="submit"` のまま `data-click-fetch` 等を付けても、ページ再読込なしにフェッチ・トースト・リダイレクトが機能する

### Library

- `haori` は式評価エンジンの予約名前空間となり、`data-bind` で同名のキーを与えても式中では組み込みヘルパーが優先される（開発モードでは警告を出す）。式が `haori` を独立した識別子として参照する場合のみヘルパーを注入し、参照しない式には影響しない
- 組み込みヘルパー（date/number/range/pages）の単体テスト、式評価への注入・予約名の上書き不可・プロパティアクセス非干渉の回帰テスト、`data-{event}-prevent` の送信抑止・オプトイン・`data-click-defer` 併用の回帰テスト（vitest）、および実ブラウザでの日時整形・番号ページネーション・送信抑止を検証する Playwright e2e（`demo/builtins/haori-builtins-demo.html`）を追加した

## [0.11.1] - 2026-06-03

### Documentation

- `data-{event}-run` の `{{...}}` 展開結果が実行コードへ文字列結合される（信頼できない値を入れると任意コード実行＝XSS になり得る）旨のセキュリティ警告を、guide.md・specs.md（属性詳細とセキュリティ章）に追記した。信頼できる値のみを `{{...}}` に入れ、信頼できない値は `data-bind` 経由で関数内部から参照する旨も明記した

## [0.11.0] - 2026-06-03

### Added

- `data-{event}-run` を追加した。フェッチを伴わないクリック等のイベントで任意の JavaScript を実行する（`data-click-run` / `data-change-run` など）。属性値は `{{...}}` をレンダリング時に展開した文字列を本体として `new Function('event', ...)` で実行する（`data-{event}-before-run` / `-after-run` と同じ実 JS 実行方式）。本体が `false` を返した場合のみ `event.preventDefault()` を呼ぶ（`onclick="return false"` / jQuery と同じ慣習）。`event` を引数で受け取れるため `stopPropagation()` 等も明示できる。`data-click-fetch` と併用した場合は run を同期実行してから fetch を継続する（run の戻り値は preventDefault のみを制御し fetch は中止しない）。評価・実行エラーは `Log.error` で報告する

### Library

- `data-{event}-run` のクリック実行・`{{...}}` 展開・`return false` での preventDefault・戻り値なしでの非抑止・エラー時の Log.error・change イベントでの動作を検証する回帰テストを追加した

## [0.10.1] - 2026-06-03

### Changed

- 式評価で使用できないキーワード（`function`・`return` などのステートメント系キーワード）を含む式が失敗した場合、従来の汎用的な `Expression contains dangerous patterns` ではなく、検出したキーワード名と「アロー関数を使う（`x => ({key: value})`）」具体的なヒントを併記した警告を出すようにした。`data-derive` で `function(m){return {...}}` を使うと式が `null` になり行が描画されない、といった原因の分かりにくい事象の特定を容易にする（プロパティ名や部分一致は誤検出しない）

### Library

- 使用できないキーワードを含む式の評価失敗時に、具体的なヒント付き警告を出すこと・正常なアロー関数式や部分一致識別子では出さないことの回帰テストを追加した
- `data-derive` → `data-each` 連鎖の行描画が `Haori.waitForRenders()` で待機できること、各行に nested `data-fetch` を含む場合も待機できることの回帰テストを追加した

## [0.10.0] - 2026-06-03

### Fixed

- `data-each` がテンプレート（最初の要素子）をフラグメント木から見つけられない場合に、対象要素の DOM 要素子からテンプレートを復旧するフォールバックを追加した。Bootstrap タブペイン内のネスト `data-if` 配下を `data-click-bind-arg` で更新する特定フローで、フラグメント木と DOM の子が同期せずテンプレート未検出となり一覧が描画されない（`{{...}}` が未評価のまま1行残る）不具合を修正した。フォールバック時は先頭の要素子をテンプレートとし、`each-before`/`each-after` 以外の残留要素子（未追跡の素の DOM ノードを含む）もまとめて除去してから差分更新を開始するため、複数の残留行があっても全行が正しく再構成される
- `data-*-bind-arg` のバインドを、バインド先「自身の」binding（`getRawBindingData`）のみを基底に `bindArg` キーだけ更新するようにした。従来は `getBindingData()`（継承込み）を基底にしていたため、継承キーがバインド先の `data-bind` に混入していた。読み取り〜書き込みは同期で行われ呼び出し単位で原子的なため、並行・リアクティブな複数 `bind-arg` が重なっても各キーが保持される（互いに上書きしない）

### Added

- `data-click-defer` を追加した（依頼4）。指定時は Haori のクリック手続きをクリックイベントの同期実行中ではなく次フレーム（`requestAnimationFrame` / `setTimeout(0)`）へ遅延し、Bootstrap の collapse トグルなど他ライブラリの同期 click ハンドラを先に完了させる。`data-click-no-disabled` と併用できる（ただし再描画による命令的クラスの上書き＝別要因はこれでは解消しない）

### Changed

- 式評価で使用できない（ブロックされた）グローバル識別子（`Object` など）を参照して評価に失敗した場合、コンソールに「`blocked identifier(s): …`」という明示的な警告を出すようにした。`Object.assign(...)` のように原因の分かりにくい `TypeError` になるケースで、原因特定とスプレッド構文への移行を促す（プロパティアクセス `foo.Object` は誤検出しない）
- 開発モード（`Dev.enable()`）で `data-if` 式が falsy（非表示）と評価されたとき、その式と参照識別子の解決値・由来（`dumpScope` の `sources`）をコンソールに出力するようにした（依頼3）。`data-if="!(dialog?.id || id)"` の `id` がフォーム入力等の想定外スコープで解決される問題のデバッグに役立つ

### Documentation

- `data-each` の配置ルール（コンテナ要素に付与し最初の子要素をテンプレートとする。テーブルは `<tbody data-each>`、`<tr data-each>` は誤り）を `guide.md` に明記した
- 式でブロックされる識別子に `Object` を明記し、`Object.assign` の代わりにスプレッド構文 `{...a, ...b}` を使う旨と、ブロック識別子参照時の警告について `guide.md` に追記した
- `name="id"` フォーム内のスコープ競合を避ける `data-derive` 推奨パターン（クリーンなスコープで判定値を計算し一意名で公開）と、開発モードの falsy `data-if` 診断出力について `guide.md` に追記した（依頼3）

### Library

- フラグメント子と DOM の子が同期しない状況でも `data-each` がテンプレートを復旧して全行描画することの回帰テストを追加した
- `data-*-bind-arg` が継承キーを混入させず、連続バインドで各 `bindArg` キーを保持することの回帰テストを追加した
- 式評価でブロック識別子（`Object` 等）を参照したとき警告を出すこと・プロパティアクセスを誤検出しないことの回帰テストを追加した
- `data-click-defer` 指定時に Procedure がクリック同期中ではなく次フレームで起動すること、未指定時は同期起動することの回帰テストを追加した
- 開発モードで falsy な `data-if` の式と参照スコープを出力すること・無効時は出力しないことの回帰テストを追加した

## [0.9.0] - 2026-06-03

### Fixed

- `haori:bindcomplete` を、バインド操作だけでなく**バインド起因の `data-if` 表示切り替えと `data-each` 差分描画の DOM 反映完了後**に発火するよう強化した。`evaluateEach` の再入時の再実行を fire-and-forget から待機可能（loop-until-stable な単一 settle Promise を共有）へ変更し、`evaluateAll`→`setBindingData`→`haori:bindcomplete` が最終描画まで確実に待つようにした

### Added

- `Core.dumpScope(element)` を追加した（ブラウザでは `Haori.Core.dumpScope(element)`）。式の識別子解決で見えるスコープ（`resolved`）と各キーの由来要素・種類（`sources`: `bind` / `derive`）を返し、開発モード（`Dev.enable()`）時はコンソールにも出力する。スコープ衝突のデバッグに利用できる
- `data-each` の描画完了を外部テストから検知する手段を追加した（依頼3）。`data-each` が最新データで全行の描画を完了すると対象要素に `data-each-done` 属性を付与する（更新開始で除去、安定完了で再付与）。Playwright 等は `waitForSelector('[data-each-done]')` で待機できる
- `Haori.waitForRenders()`（および `Queue.waitForIdle()` / 最上位 `waitForRenders` エクスポート）を追加した。進行中・追従投入分を含むすべてのレンダリングタスクの完了を待つ `Promise<void>` を返す。タブ切り替えやクリック後の複数描画をまとめて待機でき、イベント購読タイミングの競合を回避できる
- `data-click-no-disabled` を追加した（依頼4）。指定時はクリック手続き中にボタンへ native `disabled` を付与しない。Bootstrap など他ライブラリの click ハンドラや CSS が `disabled` 要素を無視する問題を回避でき、Haori 内部の多重実行ガード（`data-haori-click-lock` / WeakSet）は維持される
- `data-form` 属性を追加した。`<form>` を直接置けない場所（`<table>` 内の `<tr>` など）でも、`data-form` を付けた任意の要素を `data-click-form` 等の値収集コンテナとして扱える。`Form.getFormFragment` が `<form>` に加えて `data-form` 要素を認識する（値収集専用で、双方向バインディングは行わないため `data-each` 行の binding data を壊さない）

### Documentation

- 式の識別子解決スコープ（DOM ネスト優先・`data-derive` の位置づけ・グローバル）と、**フォーム入力値は change／明示同期までスコープに投入されない**ことを `guide.md` に明文化した。あわせて `haori:bindcomplete` の発火タイミング保証（DOM 反映完了まで）を追記した
- 外部テスト（Playwright 等）から `data-each` の描画完了を待機する手段（`data-each-done` 属性 / `Haori.waitForRenders()`）を `guide.md` に追記した
- `data-click-no-disabled` と他ライブラリ（Bootstrap 等）との共存（Haori はイベント伝播を止めないこと、`disabled` 付与の回避、命令的クラス上書きの注意）を `guide.md` に追記した

### Library

- `haori:bindcomplete` 発火時点で `data-if` 表示・`data-each` 全行が反映済みであること、`Core.dumpScope` のスコープ解決・由来情報（内側優先、フォーム未同期時の外側フォールバック）に関する回帰テストを追加した
- `data-each-done` の付与/除去タイミングと `Haori.waitForRenders()` / `Queue.waitForIdle()` による描画完了待機に関する回帰テストを追加した
- `data-click-no-disabled` 指定時に `disabled` を付与しないこと・多重実行ガードが維持されることの回帰テストを追加した
- `data-form` を form コンテナとして認識すること、`<tr data-form>` のテーブル行で `data-click-form` が行 id を保持したまま入力値を収集・送信できることの回帰テストを追加した

## [0.8.0] - 2026-06-03

### Changed

- `data-load-*` を `data-if` の表示（`haori:show`）と連動させ、非表示→表示への遷移時にも発火するようにした。`<button>` や `<div>` などネイティブの `load` イベントが発生しない要素でも、表示を契機とした処理を定義できる。発火は遷移時のみで、表示状態のままの再評価では再発火しない
- `data-if` の非表示判定を JavaScript の falsy 準拠に統一し、数値 `0` と空文字列 `''` も非表示とした（従来は `false`・`null`・`undefined`・`NaN` のみ非表示）。`data-if="items.length"` が要素数 0 のとき意図どおり非表示になる。空配列 `[]`・空オブジェクト `{}` は従来どおり truthy として表示される

### Fixed

- `data-each` の差分更新（`updateDiff`）を再入制御で直列化し、`data-*-bind-arg` などでバインド直後にリアクティブ再評価が重なった際に、同一 `data-each` への並行評価で行が重複・欠落したり描画が停止したりする不具合を修正した。実行中の再評価要求は記録し、現在の更新完了後に最新データで一度だけ再実行する

### Added

- `data-*-bind-merge`（`data-click-bind-merge`・`data-change-bind-merge`・`data-load-bind-merge`・`data-intersect-bind-merge`・`data-fetch-bind-merge`）を追加した。指定時はバインド先の既存 `data-bind` を保持したまま解決済みデータを浅くマージ（未指定キーを保持）する。未指定時は従来どおり全置換。計算値（例: `selectedId={{items[0].id}}`）を既存 state にマージしたいケースで利用できる
- `haori:bindcomplete` イベントを追加した。`data-*-bind` / `data-*-bind-arg` などによるバインドと対象要素配下の再評価（`data-if` / `data-each` 等）の完了時に対象要素で発火し、`detail.bindArg`（使用したネストキー、無指定なら `null`）を提供する。外部スクリプトからのバインド完了同期に利用できる

### Documentation

- `haori:eachupdate` の発火タイミングを仕様として明文化した。`data-each` の差分で追加・削除・並べ替えされた全行が DOM に反映され、各行の内容描画（`{{...}}` 補間等）が完了した後に発火することを保証し、大量行が複数フレームに分割描画される場合でも全フレーム完了後に1回発火するため**外部からの描画完了検知に利用できる**ことを `guide.md` に記載した（`detail`: `added` / `removed` / `order` / `total`）

### Library

- `data-load-*` の表示連動発火（遷移時の1回発火、表示維持時の再発火なし、`data-load-*` 非保持要素では未起動）に関する回帰テストを追加した
- `data-if` の falsy 判定（`0`・`''` で非表示、`[]`・`{}` で表示）に関する回帰テストを追加した
- `data-*-bind-merge` の浅いマージ（既存キー保持・上書き）と未指定時の全置換に関する回帰テストを追加した
- `data-*-bind-arg` バインド後の `data-if` 表示・`data-each` 全行描画、同一 `data-each` への並行評価の安全性、`haori:bindcomplete` 発火に関する回帰テストを追加した
- `haori:eachupdate` が「全行の描画完了後」に発火すること（25行で発火時点に全行補間済み）と、`detail` の `added` / `removed` / `order` / `total` に関する回帰テストを追加した

## [0.7.0] - 2026-06-01

### Changed

- `data-click-copy-source` 属性を追加し、`data-click-copy` のコピー元要素を CSS セレクタで明示指定できるようにした。指定がない場合は従来通り `data-click-form` またはトリガー要素の binding data を参照する。空文字指定は自要素をコピー元とする
- `data-click-click` で click を発火する前に `Core.evaluateAll()` を呼ぶようにし、bind 完了後の最新 DOM をクリック先要素が確実に参照できるようにした

### Library

- `data-click-copy-source` のフォーム・binding data・空文字・優先順位・エラーケースを確認する回帰テストを追加した
- `data-click-click` の post-bind 再評価に関するコメントを追加した

## [0.6.2] - 2026-05-26

### Changed

- `data-derive` で入力シグネチャが不変な subtree の再評価をスキップし、重い一覧の再描画コストを抑えた
- development mode の evaluation profiler で、属性・テキスト・プレースホルダごとの `calls`、`totalDurationMs`、`maxDurationMs` を取得できるようにした
- 未宣言識別子を含む optional chaining とフォールバック式では、必要な識別子だけを `undefined` として補完し、初期 `data-bind` が空でも後段の代替値まで評価できるようにした

### Library

- `data-derive` のスキップ判定と evaluation profiler の duration 集計に関する回帰テストを追加した
- 未宣言識別子を含む optional chaining の回帰テストを追加し、未解決参照の副作用抑止を維持したままフォールバック評価できることを確認した
- npm publish の権限不足が `E404` に見えるケースを公開手順へ追記し、リリース時の切り分けをしやすくした

## [0.6.1] - 2026-05-22

### Changed

- `data-each` の描画経路を見直し、入力シグネチャ比較・差分更新・再利用行評価・fresh clone 初期化の無駄を減らして大きな一覧の描画負荷を下げた
- plain nested `data-each` では、入力と要素自身の動的状態が不変な場合に子 `data-each` の再評価をスキップするようにした
- 式評価の危険値チェックと `MutationObserver` 周辺のオーバーヘッドを削減し、大量再評価時のコストを抑えた

### Library

- `data-each` の並び替え・追加削除同時更新・再利用行・fresh clone 初期化・nested `data-each` の同値スキップを確認する回帰テストを追加した
- `customers.html` 相当の重い描画パスを前提に最適化を見直し、Vitest・Playwright・lint を通して回帰がないことを確認した

## [0.6.0] - 2026-05-19

### Changed

- `data-derive` / `data-derive-name` を追加し、descendant-only な派生値を `data-if` / `data-each` / 通常式から参照できるようにした
- `data-derive` は初回 scan、`data-bind` 更新、form 更新、`data-derive` / `data-derive-name` の動的 add/change/remove 時に再評価され、子孫の `data-if` / `data-each` より先に反映されるようにした
- `select` に対する既存の `data-each` 経路で、`data-each-before` / `data-each-after` の前後位置が更新後も崩れないようにした

### Library

- `data-derive` のスコープ、名前衝突、未解決参照のクリア、form 更新、`data-if` false 枝、`data-fetch` / `data-import` / `data-fetch-bind` 連携、`data-each` 行ごとの独立性を確認する回帰テストを追加した
- 全体 Vitest 実行で不安定だった `tests/procedure-fetch-options.test.ts` を明示 `scan()` と DOM 後始末で安定化した

## [0.5.1] - 2026-05-16

### Changed

- `data-if` が false の枝では子孫評価を止め、非表示要素内の危険な式や不要な再評価が走らないようにした
- 初回に false だった `data-if` 配下が後から表示されたとき、未初期化の子孫を `scan()` で再初期化するようにした

### Library

- 初回 false の `data-if` 配下にある `data-each` / `data-fetch` / `data-import` が表示後に正しく初期化される回帰テストを追加した
- 表示済み subtree の `true -> false -> true` トグル時に `evaluateAll()` 側で再評価される回帰テストを追加した

## [0.5.0] - 2026-05-14

### Changed

- プレースホルダ解決規則を見直し、`data-if` / `data-each` / 通常属性 / テキストノード / `data-fetch` / `data-import` で、単体プレースホルダと文字列埋め込みの未解決参照・`false`・`null`・`undefined`・空文字の扱いを統一した
- `data-url-param` を入力系属性として `data-if` / `data-each` / 通常属性 / 副作用属性より先に反映するようにした
- `data-each` は未解決参照および `false` / `null` / `undefined` を空配列として扱うようにした
- 通常属性と `data-attr-*` は、テンプレート式を含む場合だけ空結果で削除し、リテラル空文字属性は保持するようにした

### Library

- プレースホルダ解決規則を種類別に網羅する回帰テストを追加し、`data-fetch` / `data-import` / `data-if` / `data-each` / 通常属性 / `data-attr-*` / テキストノード / 評価順を確認できるようにした
- 行追加・削除・移動系の回帰テストと full Vitest 実行で、空値属性を使う `data-click-row-*` が影響を受けないことを確認した
- jsdom 下の再初期化で stale な `MutationObserver` と `HTMLElement` 判定に引きずられないようにし、Observer / Intersect 周辺のテストを安定化した

## [0.4.17] - 2026-05-13

### Changed

- `data-fetch` と `data-import` で未解決参照を含む評価サイクルの副作用実行を止め、後続の bind 更新で参照解決後にだけ再評価するようにした
- `data-fetch` の自動再評価を URL 比較ではなく、URL・HTTP メソッド・ヘッダー・body を含む実行シグネチャ比較で判定するようにした

### Library

- 未解決参照時の `data-fetch` / `data-import` 抑止と、解決後の再評価条件を確認する回帰テストを追加した
- README、README.ja.md、`docs/ja/guide.md`、`docs/ja/specs.md` を新しい `data-fetch` / `data-import` 仕様に合わせて更新した

## [0.4.16] - 2026-05-06

### Changed

- `data-click-copy-params` で include / exclude を併用できるようにし、除外だけ指定した場合も全件コピーから差し引けるようにした

### Library

- `data-click-copy-params` の exclude-only、include/exclude 併用、空トークンと前後スペースの回帰テストを追加した

## [0.4.15] - 2026-05-06

### Changed

- `data-click-reset-before` の評価順を調整し、送信前のリセット後に `data` / `form` / `history` を評価するようにした

### Library

- `data-click-reset-before` と history スナップショットの回帰テストを追加した

## [0.4.14] - 2026-05-06

### Changed

- click 実行時の再入防止で `disabled` 属性の再付与を抑止し、非 form control の disabled をロックとして扱えるようにした

### Library

- 非 form control の disabled 抑止と `data-click-form` 経路の回帰テストを追加した

## [0.4.13] - 2026-05-05

### Changed

- クリック委譲の対象を `data-click-*` 属性を持つ要素に限定し、入力欄など属性のない要素をクリックしたときに不要な `disabled` 付与や処理起動が起きないようにした

### Library

- クリック委譲の対象判定と、`dispatchEvent()` 直後の `disabled` 状態および `Procedure.run` の未起動を確認する回帰テストを強化した

## [0.4.12] - 2026-05-03

### Changed

- `data-if` の非表示処理で inline style の `display: ... !important` を保持し、`hide()` / `show()` の再入でも元の表示状態を壊さないようにした

### Library

- `display: ... !important` の元値保持と `hide()` / `show()` の連続呼び出しを検証する回帰テストを追加した

## [0.4.11] - 2026-05-03

### Changed

- `MutationObserver` 経由の書き戻しで `attributeMap` がテンプレート式を失わないようにした
- `data-attr-*` も `Observer` 経由の書き戻し抑止対象に含め、展開済み値での上書きを防ぐようにした

### Library

- `fromObserver` フラグの伝播と `data-attr-src` の回帰テストを追加した

## [0.4.10] - 2026-05-02

### Changed

- `data-each` 配下で `data-fetch` 経由の再評価でも `data-if` と通常属性の展開が安定するようにした
- `waitForCondition` に `delayMs` を追加し、`scheduleEvaluateAll` の完了確認を DOM 状態ベースで行いやすくした

### Library

- `data-if` と `href` プレースホルダの共存、および `data-fetch` 経由の回帰テストを追加した
- `waitForCondition` の `delayMs` を使った CI 耐性のある待機テストを追加した

## [0.4.9] - 2026-05-01

### Changed

- `data-click-fetch` など click 手続きの実行中は起点要素へ `disabled` 属性を付与し、同一要素の重複実行を抑止するようにした

### Library

- click 手続きの `disabled` 属性付与と重複実行抑止の回帰テストを追加した

## [0.4.8] - 2026-05-01

### Changed

- `data-haori-ready` を `body` に付与し、初期化完了前のちらつきを CSS で抑えやすくした
- `data-import` の取り込み直後スキャンを初期化中に限定し、Observer 起動後の二重初期化を防いだ
- `popstate` で Haori 管理の history だけをリロード対象にし、ブラウザ戻る・進む後の状態崩れを抑えた

### Library

- `data-haori-ready`、`data-import`、`popstate` の回帰テストを追加した

## [0.4.7] - 2026-04-29

### Changed

- `data-each` 配下の `data-if` と通常属性の再評価順を見直し、ページネーションのような再利用行でも表示が崩れないようにした
- clone 時の runtime 表示状態を整理し、テンプレート由来の `hidden` が次の行へ持ち越されないようにした

### Library

- fetch / Procedure の統合テストを安定化し、`afterCallback` と `data-fetch-bind-params` の回帰を確認できるようにした

## [0.4.6] - 2026-04-28

### Changed

- 式評価で object literal を含む安全な式を扱えるようにし、ページネーションなどの表示モデル生成をテンプレート式で記述できるようにした
- object literal の key 位置でも `constructor`、`__proto__`、`prototype` を拒否し、getter / setter / async method / Unicode escape を使った危険キーの迂回を防止した

### Library

- object literal を返す `map()` と、ページネーション向けの `reduce()` 連鎖を評価する回帰テストを追加した
- object literal の危険キー拒否に関する回帰テストを追加した

## [0.4.5] - 2026-04-28

### Changed

- `data-{event}-scroll-error` を追加し、バリデーション失敗やエラー発生時に最初のエラー要素へスクロールできるようにした
- non-form target のエラー表示でも `data-message-level="error"` を起点にスクロールするようにした
- `validate` で最初の不正入力要素へフォーカスし、スクロールを 1 回だけ行うようにした
- `history.state` を使って Haori 管理の履歴だけを `popstate` リロード対象にし、外部の履歴遷移では `location.reload()` しないようにした

### Library

- `data-{event}-scroll-error` と non-form target / 複数 invalid の回帰テストを追加した
- `popstate` の state 判定と `start()` / `stop()` によるリスナー登録・解除の回帰テストを追加した

## [0.4.4] - 2026-04-27

### Changed

- `Haori.toast` で `success` レベルを扱えるようにし、`aria-live` をレベルに応じて切り替えるようにした
- `data-{event}-toast-level` を追加し、イベント属性からトーストレベルを指定できるようにした
- `Form.addMessage` / `Haori.addMessage` を追加し、`data-message-level` を使ったメッセージ表示に対応した
- `clearMessages` で `data-message-level` も削除するようにした
- `Haori.dialog` / `confirm` のリテラル `\n` 正規化を Procedure 経路に限定した
- `data-fetch-bind-arg` を `data-fetch-arg` の別名として扱い、仕様書とガイドで優先順位を整理した

### Library

- `toast` レベル、`data-{event}-toast-level`、`addMessage` / `clearMessages`、`dialog` / `confirm` の改行正規化、`data-fetch-bind-arg` の回帰テストを追加した

## [0.4.3] - 2026-04-25

### Changed

- `data-{event}-copy` と `data-{event}-copy-params` を追加し、イベント種別に依存しないバインディング値のコピーを扱えるようにした
- `reset` の後に `copy` を実行するようにし、フォームリセット後の値をコピーできるよう改善した
- `docs/ja/specs.md` と `docs/ja/guide.md` をコピー仕様に合わせて更新した
- `data-url-param` で URL に存在しないクエリパラメータをフォームへ書き戻さず、既存値を維持するよう修正した
- `data-attr-*` を追加し、ブラウザが先に解釈する属性を raw テンプレートを保持したまま安全に更新できるようにした
- `data-attr-value` は `value` 属性のみを更新し、DOM property を同期しない仕様に合わせて README とドキュメントを更新した

### Library

- `data-{event}-copy`、`copy-params`、`reset` 後のコピー順序を確認する回帰テストを追加した
- `data-url-param` の未存在キーをスキップする回帰テストを追加した
- `data-attr-src` の再評価と `data-attr-value` の属性専用更新を確認する回帰テストを追加した

## [0.4.2] - 2026-04-25

### Changed

- form 自身の `data-bind` / `Core.setBindingData()` 更新時に、フォーム配下の入力要素へ無イベントで逆方向同期するよう改善した
- `value="true"` を持つ checkbox を boolean モードとして扱い、未チェック時は `false` を返すよう改善した
- checkbox を含む `data-fetch-arg` デモを更新し、フォーム双方向バインディングの挙動を確認できるようにした

### Library

- フォーム逆方向同期、boolean checkbox、無限ループ防止の回帰テストを追加した

## [0.4.1] - 2026-04-25

### Changed

- `data-fetch` / `data-bind` 経由で `value="{{...}}"` を更新した際に、text input / textarea / select の `element.value` と内部値がずれないよう修正した
- フォーム入力バインディングの回帰テストを追加し、textarea / checkbox / `Form.getValues()` の経路を確認した

### Library

- 入力値同期の修正とフォーム回帰テストを追加した

## [0.4.0] - 2026-04-24

### Changed

- `data-runtime` を追加し、embedded / demo の実行モードで Procedure の挙動を切り替えられるようにした
- demo runtime では非 GET の `data-fetch` / `data-click-fetch` を GET + query に正規化し、`haori:fetchstart` の detail に runtime / requestedMethod / effectiveMethod / transportMode / queryString を追加した
- `data-click-history` のデモを追加し、`history.pushState` の URL 生成と履歴更新を画面上で確認できるようにした
- README、README.ja.md、docs/ja/specs.md を runtime / demo 仕様に合わせて更新した

### Library

- runtime / fetch 正規化 / history 更新の回帰テストを追加した
- runtime demo と history demo を追加した

## [0.3.0] - 2026-04-24

### Changed

- `data-intersect-*` による交差監視トリガーを追加し、無限スクロールや遅延読み込みに対応した
- `data-*-bind-append` を追加し、配列プロパティを既存データへ追記できるようにした
- `data-intersect-once` は実際に成功した場合のみ監視解除するように調整した

### Library

- `data-intersect-*` の動作確認テストを追加した
- `data-*-bind-append` の回帰テストを追加した

## [0.2.0] - 2026-04-23

### Changed

- `clone()` で `attributeMap` を引き継ぎ、`data-each` のクローン内でもテンプレート式が正しく評価されるよう修正した
- `setParent()` で親が変わらない場合はバインドデータキャッシュの再帰的なクリアを省略するよう改善した
- `history.pushState` を追加し、履歴 URL の生成と更新を扱えるようにした

### Library

- `clone()` と `setParent()` の回帰を確認するテストを追加した
- `history.pushState` の動作を確認する回帰テストを追加した

## [0.1.5] - 2026-04-23

### Changed

- `evaluateAll` で `{{...}}` を含む通常属性も再評価するよう改善し、`data-bind` 更新や `data-each` 再利用時の DOM 反映を揃えた

### Library

- `evaluateAll` の通常属性再評価と、false / null 評価時の属性削除を確認する回帰テストを追加

## [0.1.4] - 2026-04-22

### Changed

- `data-click-data` と `data-fetch-data` でテンプレート式を評価できるようにし、ページネーションなどで既存バインディングから送信値を組み立てられるよう改善
- JSON 形式の `data-*-data` で引用符を含む値が壊れないようにし、parameter 形式の `false` も空文字にせず送信できるよう改善

### Library

- `data` 属性解釈を event / non-event で共通化し、`&` や `=` を含むテンプレート値、JSON 文字列中の引用符、object 直返し、`false` 値の回帰テストを追加

## [0.1.3] - 2026-04-21

### Changed

- `data-each` を `tbody` に付けた場合の描画と再描画を修正し、テンプレート行が残る問題を解消
- Bootstrap モーダル連携時に `data-click-open` / `data-click-close` が `window.Haori` 経由でも正しく動作するよう改善

### Library

- Procedure と Form の Haori API 解決を見直し、`openDialog`、`closeDialog`、`addErrorMessage` の委譲先を差し替え可能に改善
- `data-each` とモーダル連携まわりの回帰テストを追加し、`max-len` を含む lint 失敗を解消

## [0.1.2] - 2026-04-09

### Changed

- 式評価の安全性を改善し、危険な識別子・予約語・プロトタイプ経由のアクセス制限を強化
- 式評価構文と利用時の注意点を README とドキュメントに反映し、説明を整理
- README、利用ガイド、技術仕様書などに残っていた版表記の不整合を整理

### Library

- DOM 挿入処理を調整し、子フラグメント管理と実 DOM 順が一時的にずれた場合の挿入安定性を改善
- 式評価と DOM 操作まわりのテストを補強し、テスト実行の安定性を改善
- ESLint 設定を修正し、lint 実行時の設定解決の整合性を改善

## [0.1.1] - 2025-12-04

### Changed

- 全デモHTMLのhead/body構造を修正し、HTML構造を統一
- Playwright自動テストで全デモの正常動作を確認
- fetch/bind/each系デモも含め、極力JavaScriptを使わない構成に整理
- ReferenceError等のJSエラーが出てもテスト合格とする仕様に変更

### Library

- 一部属性のテンプレート解釈・バインディング仕様を調整（`data-each`/`data-bind`/`data-fetch` などの動作安定化）
- テンプレート構造の厳格化・不正なHTML構造時のエラー通知強化
- 内部ロジックのリファクタリングと軽微なバグ修正

## [0.1.0] - 2025-11-21

### Added

- 初回公開リリース `haori@0.1.0` を npm に公開しました。
- ビルド成果物 (`dist/`) と型定義ファイルを出力するビルド設定。
