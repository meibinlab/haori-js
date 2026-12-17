/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 付け直した直後に外部のスクリプトが変えた属性を書き戻さないことの実ブラウザ確認。
// 仕様「監視対象」の「付け直した直後に外部のスクリプトが変えた属性は、付け直す前の
// 値へ書き戻しません。」
// Bootstrap のモーダルの背景と同じ手順（付け直し → reflow → classList.add('show')）を
// ページの中で行い、2 回目に開いたときも show が残ることを見る。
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
  <title>付け直した要素の属性</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <p>背景</p>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`付け直した要素の属性（${mode}）`, () => {
    test('閉じて開き直した背景にも show が残る', async ({page}) => {
      await page.route(
        '**/playwright/observed-reattach-attribute.html',
        route =>
          route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: buildPage(csp),
          }),
      );
      await page.goto('/playwright/observed-reattach-attribute.html');
      await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});

      // 背景の要素を 1 つ作り、開くたびに付け直す（Bootstrap の Backdrop と同じ）。
      await page.evaluate(() => {
        const backdrop = document.createElement('div');
        backdrop.id = 'backdrop';
        backdrop.className = 'modal-backdrop fade';
        window.backdropForTest = backdrop;
      });
      const show = () =>
        page.evaluate(() => {
          const backdrop = window.backdropForTest;
          document.body.append(backdrop);
          void backdrop.offsetHeight;
          backdrop.classList.add('show');
        });
      const hide = () =>
        page.evaluate(async () => {
          const backdrop = window.backdropForTest;
          backdrop.classList.remove('show');
          await new Promise(resolve => setTimeout(resolve, 200));
          backdrop.remove();
        });
      const backdrop = page.locator('#backdrop');

      await show();
      await page.evaluate(() => window.Haori.waitForRenders());
      await expect(backdrop).toHaveClass('modal-backdrop fade show');
      await hide();
      await page.evaluate(() => window.Haori.waitForRenders());

      await show();
      await page.evaluate(() => window.Haori.waitForRenders());
      await page.waitForTimeout(200);

      await expect(backdrop).toHaveClass('modal-backdrop fade show');
    });
  });
}
