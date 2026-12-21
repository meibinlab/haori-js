/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 組み込みの連携 postal-jp（郵便番号から住所を補完）の実ブラウザ確認。
// 仕様「`postal-jp`（郵便番号から住所を補完）」の「前回引いた郵便番号から値が
// 変わったときだけ引きます」。実際のキー操作（Tab・矢印・Ctrl+A・Ctrl+C）で番地が
// 消えないこと、値を変えて 7 桁にしたら住所が入ることを見る。住所データの取得は
// 差し替える。CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self';` +
  ` connect-src 'self' https://yubinbango.github.io;` +
  ` object-src 'none'; base-uri 'none'">`;

/** 差し替える住所データ（上 3 桁ごと） */
const DATA = {
  100: {1000005: ['13', '千代田区', '丸の内']},
  530: {5300001: ['27', '大阪市北区', '梅田']},
};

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
  <title>郵便番号から住所を補完</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <form id="form" data-enhance="postal-jp">
    <input id="zip" name="zip" class="p-postal-code">
    <select id="pref" name="pref" class="p-region">
      <option value="">選択</option>
      <option>東京都</option>
      <option>大阪府</option>
    </select>
    <input id="city" name="city" class="p-locality">
    <input id="town" name="town" class="p-street-address">
    <input id="line" name="line" class="p-region p-locality p-street-address">
  </form>
</body>
</html>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`郵便番号から住所を補完（${mode}）`, () => {
    test.beforeEach(async ({page}) => {
      await page.route('**/playwright/postal-jp.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp),
        }),
      );
      await page.route(
        'https://yubinbango.github.io/yubinbango-data/data/*.js',
        route => {
          const prefix = /\/(\d{3})\.js$/.exec(route.request().url())[1];
          route.fulfill({
            status: 200,
            contentType: 'application/javascript; charset=utf-8',
            headers: {'Access-Control-Allow-Origin': '*'},
            body: `$yubin(${JSON.stringify(DATA[prefix] || {})});`,
          });
        },
      );
      await page.goto('/playwright/postal-jp.html');
      await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
    });

    test('値の変わらないキー操作では番地が消えず、値を変えたら引き直す', async ({
      page,
    }) => {
      await page.locator('#zip').pressSequentially('100-0005');
      await expect(page.locator('#pref')).toHaveValue('東京都');
      await expect(page.locator('#city')).toHaveValue('千代田区');
      await expect(page.locator('#town')).toHaveValue('丸の内');
      await expect(page.locator('#line')).toHaveValue('東京都千代田区丸の内');

      await page.locator('#town').fill('丸の内1-1-1');
      await page.locator('#line').fill('東京都千代田区丸の内1-1-1 ビル 5F');
      // 郵便番号の欄へ入り、値を変えないキー操作をして出る。
      await page.locator('#city').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await page.locator('#zip').focus();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+C');
      await page.keyboard.press('Shift+Tab');
      await page.evaluate(() => window.Haori.waitForRenders());
      await page.waitForTimeout(200);

      await expect(page.locator('#town')).toHaveValue('丸の内1-1-1');
      await expect(page.locator('#line')).toHaveValue(
        '東京都千代田区丸の内1-1-1 ビル 5F',
      );

      // 全角数字で別の郵便番号へ変える。
      await page.locator('#zip').fill('５３００００');
      await page.locator('#zip').pressSequentially('１');
      await expect(page.locator('#pref')).toHaveValue('大阪府');
      await expect(page.locator('#town')).toHaveValue('梅田');
      await expect(page.locator('#line')).toHaveValue('大阪府大阪市北区梅田');
    });
  });
}
