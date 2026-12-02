/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 押した時点や使用する直前に評価し直す属性の、描画のときの警告の実ブラウザ確認。
// 仕様「`data-attr-*`」の「`data-click-clipboard="{{dialog?.id}}"` は、押す前に
// `dialog` が無くても警告しません」。押せば、キーを入れた後の値を書くことも確かめる。
// localhost は開発モードが既定で有効なので、警告はコンソールに出る。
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
  <title>描画のときの警告</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <div id="st" data-bind='{"other": 1}'>
    <button id="set" type="button" data-click-data='{"dialog": {"id": "000000000001"}}'
      data-click-bind="#st" data-click-bind-merge>open</button>
    <button id="copy" type="button" data-click-clipboard="{{dialog?.id}}"
      data-click-toast="{{dialog?.id}} をコピーしました">copy</button>
  </div>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test(`data-click-clipboard と表の属性は、描画のときに警告せず、押せば書く（${mode}）`, async ({
    page,
  }) => {
    const warnings = [];
    page.on('console', message => {
      if (message.type() === 'warning') {
        warnings.push(message.text());
      }
    });
    // 実際のクリップボードの権限に左右されないよう、書いた値を記録する実装に替える。
    await page.addInitScript(() => {
      window.__written = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async text => {
            window.__written.push(text);
          },
        },
        configurable: true,
      });
    });
    await page.route(
      '**/playwright/action-attribute-render-warning.html',
      route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp),
        }),
    );
    await page.goto('/playwright/action-attribute-render-warning.html');
    await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});

    await page.locator('#set').click();
    await page.locator('#copy').click();
    await expect
      .poll(() => page.evaluate(() => window.__written))
      .toEqual(['000000000001']);
    await expect(page.locator('.haori-toast')).toHaveText(
      '000000000001 をコピーしました',
    );
    expect(warnings.filter(text => text.includes('was not applied'))).toEqual(
      [],
    );
  });
}
