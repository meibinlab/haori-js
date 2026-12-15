/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 失敗の文言を自動表示したか（_fetch.messageShown）の実ブラウザ確認。
// 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の「画面に置いた固定の文言を、
// Haori が失敗の文言を自動表示したときだけ隠すためのキー」。注入先を共有する 2 つの
// 手続きのうち、自動表示する「送信」の 5xx では固定の文言を出さず、自動表示を止めた
// 「選ぶ」の 5xx と通信の例外では出す。
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;

/** 5xx の応答本文の文言 */
const BODY_MESSAGE = '通信できませんでした。しばらく経ってからお試しください。';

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
  <title>失敗の文言を自動表示したか</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <form id="chat-state">
    <p id="fixed" data-if="!!(_fetch?.error && !_fetch?.messageShown)">通信できませんでした。</p>
    <button id="send" type="button" data-click-fetch="/api/send"
      data-click-fetch-state="#chat-state">送信</button>
    <button id="choice" type="button" data-click-fetch="/api/choice"
      data-click-fetch-state="#chat-state" data-click-error-no-message>選ぶ</button>
  </form>
</body>
</html>`;
}

/**
 * ページを開き、取得の応答を差し替えます。
 *
 * @param {import('@playwright/test').Page} page 対象ページ
 * @param {boolean} csp CSP モードなら true
 * @param {boolean} network 通信の例外にするなら true、5xx を返すなら false
 * @returns {Promise<void>} 開き終えたら解決する Promise
 */
async function open(page, csp, network) {
  await page.route('**/playwright/fetch-message-shown.html', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: buildPage(csp),
    }),
  );
  await page.route('**/api/**', route =>
    network
      ? route.abort('failed')
      : route.fulfill({
          status: 503,
          contentType: 'text/plain; charset=utf-8',
          body: BODY_MESSAGE,
        }),
  );
  await page.goto('/playwright/fetch-message-shown.html');
  await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`失敗の文言を自動表示したか（${mode}）`, () => {
    test('自動表示した 5xx では固定の文言を出さず、止めた 5xx では出す', async ({
      page,
    }) => {
      await open(page, csp, false);
      await expect(page.locator('#fixed')).toBeHidden();

      await page.locator('#send').click();
      await expect(page.locator('#chat-state')).toHaveAttribute(
        'data-message',
        BODY_MESSAGE,
      );
      // 注入の後の data-if の評価を待ってから、隠れたままであることを見る。
      await page.evaluate(() => window.Haori.waitForRenders());
      await expect(page.locator('#fixed')).toBeHidden();

      await page.locator('#choice').click();
      await expect(page.locator('#fixed')).toBeVisible();
      await expect(page.locator('#chat-state')).not.toHaveAttribute(
        'data-message',
      );
    });

    test('通信の例外では固定の文言を出す', async ({page}) => {
      await open(page, csp, true);

      await page.locator('#send').click();

      await expect(page.locator('#fixed')).toBeVisible();
    });
  });
}
