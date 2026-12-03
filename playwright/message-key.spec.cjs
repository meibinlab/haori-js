/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 入力欄でない要素でエラーの key を受け取る宣言（data-message-key /
// data-message-key-prefix）の実ブラウザ確認。仕様「`data-message-key` /
// `data-message-key-prefix`」の「応答 [{"key":"rules[1].name","message":"…"}] は、
// 2 行目（B）の行に付きます」。どれにも当たらない key はフォーム全体に付く
// （仕様「エラーハンドリング」）。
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
  <title>エラーの key を受け取る宣言</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <form id="f" data-bind='{"rules":[{"name":"A"},{"name":"B"},{"name":"C"}]}'>
    <input name="planName">
    <div data-each="rules" data-each-index="i">
      <div class="row" data-message-key-prefix="{{'rules[' + i + ']'}}">{{name}}</div>
    </div>
    <button id="save" type="button" data-click-form="#f"
      data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>
  </form>
</body>
</html>`;
}

/**
 * ページを開き、保存の応答を差し替えます。
 *
 * @param {import('@playwright/test').Page} page 対象ページ
 * @param {boolean} csp CSP モードなら true
 * @param {unknown} body 保存の応答の本文（400 で返す）
 * @returns {Promise<void>} 開き終えたら解決する Promise
 */
async function open(page, csp, body) {
  await page.route('**/playwright/message-key.html', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: buildPage(csp),
    }),
  );
  await page.route('**/api/save**', route =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify(body),
    }),
  );
  await page.goto('/playwright/message-key.html');
  await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
  await expect(page.locator('.row')).toHaveText(['A', 'B', 'C']);
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`エラーの key を受け取る宣言（${mode}）`, () => {
    test('行の key のメッセージは、その行に付き、フォーム全体には付かない', async ({
      page,
    }) => {
      await open(page, csp, [
        {key: 'rules[1].name', message: '使えない文字があります'},
      ]);
      await page.locator('#save').click();

      const row = page.locator('.row').nth(1);
      await expect(row).toHaveAttribute(
        'data-message',
        '使えない文字があります',
      );
      await expect(row).toHaveAttribute('data-message-level', 'error');
      await expect(page.locator('[data-message]')).toHaveCount(1);
      await expect(page.locator('#f')).not.toHaveAttribute(
        'data-message',
        /.*/,
      );
    });

    test('どの宣言にも当たらない key は、フォーム全体に付く', async ({
      page,
    }) => {
      await open(page, csp, [
        {key: 'rules[5].name', message: '誤りがあります'},
      ]);
      await page.locator('#save').click();

      await expect(page.locator('#f')).toHaveAttribute(
        'data-message',
        '誤りがあります',
      );
      await expect(page.locator('[data-message]')).toHaveCount(1);
    });
  });
}
