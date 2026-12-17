/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 非表示の data-if 分岐の中の入力欄を data-{event}-reset の対象にしたときの実ブラウザ確認。
// 仕様「data-if の動作」の「配下は再評価しない（`data-attr-*` も評価されない」。
// 入力して分岐を隠した後の初期化で、data-if が付けた disabled が外れないこと。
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
  <title>非表示の分岐の中の初期化</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <form>
    <input id="point" name="pointId" data-change-reset="#area">
    <div data-if="!pointId">
      <select id="area" name="area" data-attr-disabled="{{false}}">
        <option value="a">a</option>
      </select>
    </div>
  </form>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`非表示の分岐の中の初期化（${mode}）`, () => {
    test('入力して分岐を隠した後の初期化で、disabled が外れない', async ({
      page,
    }) => {
      await page.route('**/playwright/reset-hidden-if-branch.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp),
        }),
      );
      await page.goto('/playwright/reset-hidden-if-branch.html');
      await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
      const area = page.locator('#area');
      await expect(area).toBeEnabled();

      await page.locator('#point').fill('p1');
      await page.locator('#point').dispatchEvent('change');
      await expect(area).toBeHidden();
      // 初期化と、続く再評価が終わるのを待ってから見る。
      await page.evaluate(() => window.Haori.waitForRenders());
      await page.waitForTimeout(300);
      await page.evaluate(() => window.Haori.waitForRenders());

      await expect(area).toBeDisabled();
      await expect(area).toHaveAttribute('data-haori-if-disabled', '');
    });
  });
}
