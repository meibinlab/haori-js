/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, window */
// フォームの複製を外すときに、関係のない欄の編集が残ることの実ブラウザ確認。
// 仕様「ユーザー編集と宣言バインドの権威」の「外れるキーと関係のない欄の印は、
// 複製が外れても残ります」と、同節の表「取得を伴わない `data-{event}-data` の
// `data-{event}-bind` での反映」の「応答の反映と同じです」。
// 宛名を打ち直した後、ラジオで mode を切り替えても宛名が元に戻らないことを、実際の
// クリックと打鍵で見る。CSP モード（既定）と従来の方式（data-csp="false"）の両方で
// 確かめる。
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
  <title>複製を外すときの編集の印</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <div id="state" data-bind='{}'>
    <form id="f">
      <input id="n" name="invoiceName" data-attr-value="{{detail?.invoiceName || ''}}">
      <label><input type="radio" id="m1" name="mode" value="auto" data-change-data="mode=auto" data-change-bind="#state" data-change-bind-merge>auto</label>
      <label><input type="radio" id="m2" name="mode" value="manual" data-change-data="mode=manual" data-change-bind="#state" data-change-bind-merge>manual</label>
      <button id="b2" type="button" data-click-data='{"mode":"manual"}' data-click-bind="#state" data-click-bind-merge>b2</button>
    </form>
    <button id="open" type="button" data-click-data='{"detail":{"id":5100,"invoiceName":"元の宛名"},"mode":"auto"}' data-click-bind="#state" data-click-bind-merge>open</button>
  </div>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`複製を外すときの編集の印（${mode}）`, () => {
    for (const trigger of ['#m2', '#b2']) {
      test(`宛名を直した後に ${trigger} で mode を変えても宛名が残る`, async ({
        page,
      }) => {
        await page.route('**/playwright/release-copy-user-edit.html', route =>
          route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: buildPage(csp),
          }),
        );
        await page.goto('/playwright/release-copy-user-edit.html');
        await page.waitForSelector('body[data-haori-ready]', {
          state: 'attached',
        });
        const name = page.locator('#n');

        await page.click('#open');
        await expect(name).toHaveValue('元の宛名');

        await name.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.type('直した');
        await page.click(trigger);
        await page.evaluate(() => window.Haori.waitForRenders());

        await expect(name).toHaveValue('直した');
      });
    }
  });
}
