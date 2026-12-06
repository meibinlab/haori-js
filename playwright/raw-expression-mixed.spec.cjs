/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// ほかの文字と混ぜた `{{{ }}}` の実ブラウザ確認。仕様「`{{{ expression }}}`」の
// 「ほかの文字や別の `{{ }}`・`{{{ }}}` と同じテキストに混ぜた `{{{ }}}` は、HTML
// として描かず、`{{ }}` と同じく文字として描きます」と、「前後の文字が空白
// （スペース・タブ・改行）だけのとき」は HTML として描くこと。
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
  <title>混ぜた生の式</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <p id="a">本文 {{1+2}} と {{{'&lt;img src=x onerror=window.__hit=1&gt;'}}}</p>
  <p id="b">前 {{{'&lt;b&gt;太&lt;/b&gt;'}}}</p>
  <p id="c">
    {{{'&lt;b&gt;太&lt;/b&gt;'}}}
  </p>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`ほかの文字と混ぜた {{{ }}}（${mode}）`, () => {
    test('混ぜた形は文字として描き、前後が空白だけの形は HTML として描く', async ({
      page,
    }) => {
      const errors = [];
      page.on('console', message => {
        if (message.type() === 'error') {
          errors.push(message.text());
        }
      });
      await page.route('**/playwright/raw-expression-mixed.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp),
        }),
      );
      await page.goto('/playwright/raw-expression-mixed.html');
      await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});

      await expect(page.locator('#a')).toHaveText(
        '本文 3 と <img src=x onerror=window.__hit=1>',
      );
      await expect(page.locator('#b')).toHaveText('前 <b>太</b>');
      await expect(page.locator('#c b')).toHaveText('太');
      await expect(page.locator('#a img, #b b')).toHaveCount(0);
      expect(await page.evaluate(() => window.__hit)).toBeUndefined();
      expect(
        errors.filter(text =>
          text.includes(
            'Raw expressions are not allowed in multi-content expressions.',
          ),
        ),
      ).toHaveLength(2);
    });
  });
}
