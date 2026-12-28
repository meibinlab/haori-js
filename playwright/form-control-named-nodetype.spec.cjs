/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// `<form>` の中に name="nodeType" の欄がある画面の実ブラウザ確認（報告 DF）。
// ブラウザは `<form>` の中の名前付きの欄を同じ名前のプロパティとして `<form>` に
// 持たせるため、`form.nodeType` が欄を返す。jsdom はこの振る舞いを持たないので、
// 実ブラウザで確かめる。
//
// 期待値は仕様「`name`」の「`<form>` の中の欄にも、`nodeType`・`id`・`action`・
// `elements` のように `<form>` のプロパティと同じ名前を付けられます。画面は描かれ、
// 値は名前どおりのキーで収集されます。」から取っている。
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
 * @returns {string} HTML
 */
function buildPage(csp) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  ${csp ? CSP_META : ''}
  <title>nodeType という名前の欄</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <div data-bind='{"x": 1}'>
    <form id="f">
      <input name="nodeType" value="a">
      <input name="label" value="b">
    </form>
    <p id="r">{{x}}</p>
    <button id="send" type="button" data-click-form="#f"
      data-click-fetch="/api/nodes" data-click-fetch-method="POST">送信</button>
  </div>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`name="nodeType" の欄を持つ form（${mode}）`, () => {
    test('画面が描かれ、欄の値が名前どおりのキーで送られる', async ({page}) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error' || message.type() === 'warning') {
          errors.push(message.text());
        }
      });
      let sent = null;
      await page.route('**/api/nodes', async route => {
        sent = route.request().postData();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: '{}',
        });
      });
      await page.route(
        '**/playwright/form-control-named-nodetype.html',
        route =>
          route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: buildPage(csp),
          }),
      );
      await page.goto('/playwright/form-control-named-nodetype.html');

      await expect(page.locator('#r')).toHaveText('1');

      await page.click('#send');
      await expect.poll(() => sent).not.toBeNull();
      expect(JSON.parse(sent)).toEqual({nodeType: 'a', label: 'b'});
      expect(errors).toEqual([]);
    });
  });
}
