/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 取得を置いた要素の子孫が、走査の前から取得の状態で描かれることの実ブラウザ確認。
//
// 0.77.2 で、取得の応答による再評価を「まだ走査を始めていない子孫」へ降ろさない
// ようにした結果、0.77.1 で動いていた次の 2 つが動かなくなった。
// - (a) 応答の候補を `data-each` で流し込んだ `<select>` の `data-attr-value` が、
//   `data-each-rendered-change` を併記すると選択に入らず、先頭が選ばれる。
// - (b) `data-fetch-state` で注入した `_fetch.error` を読む子孫の `data-if` が、
//   取得の失敗で偽から真へ変わっても `data-load-*` を実行しない。
//
// 期待値の根拠は、仕様「`data-fetch`」の「未解決参照と再評価」の次の記述。
// - (a)「応答の候補を `data-each` で流し込む `<select>` も、候補が揃った時点で
//   `data-attr-value` の値を選びます。」
// - (b)「取得を始めた時点で偽だった子孫の `data-if="!!_fetch.error"` は、取得が失敗
//   すると偽から真へ変わり、`data-load-*` を実行します」
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;

/**
 * 確かめるページの HTML を組み立てます。
 *
 * @param {boolean} csp CSP モードなら true、従来の方式なら false
 * @param {string} body `<body>` の中身
 * @returns {string} HTML
 */
function buildPage(csp, body) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  ${csp ? CSP_META : ''}
  <title>取得を置いた要素の子孫</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
${body}
</body>
</html>`;
}

/** (a) の画面 */
const SELECT_BODY =
  '<section data-fetch="/api/zz.json" data-fetch-arg="opts">' +
  '<select id="s" data-each="opts.list" data-each-key="k" data-each-arg="c"' +
  ' data-attr-value="{{opts.want}}" data-each-rendered-change>' +
  '<option data-attr-value="{{c.k}}">{{c.k}}</option></select></section>';

/** (b) の画面 */
const LOAD_BODY =
  '<div data-fetch="/api/zzerr.json" data-fetch-state data-fetch-error-no-message>' +
  '<span hidden data-if="!!_fetch.error" data-load-data="r=fired"' +
  ' data-load-bind="#o"></span></div><p id="o">{{r}}</p>';

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`取得を置いた要素の子孫の描画（${mode}）`, () => {
    test('(a) data-each-rendered-change を併記した select に data-attr-value の値が選ばれる', async ({
      page,
    }) => {
      await page.route('**/api/zz.json', route =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({want: 'b', list: [{k: 'a'}, {k: 'b'}]}),
        }),
      );
      await page.route('**/playwright/fetch-descendant-select.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp, SELECT_BODY),
        }),
      );
      await page.goto('/playwright/fetch-descendant-select.html');

      await expect(page.locator('#s option')).toHaveCount(2);
      await expect(page.locator('#s')).toHaveValue('b');
    });

    test('(b) 取得の失敗で真になる子孫の data-if が data-load-* を実行する', async ({
      page,
    }) => {
      await page.route('**/api/zzerr.json', route =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"message":"x"}',
        }),
      );
      await page.route('**/playwright/fetch-descendant-load.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp, LOAD_BODY),
        }),
      );
      await page.goto('/playwright/fetch-descendant-load.html');

      await expect(page.locator('#o')).toHaveText('fired');
    });
  });
}
