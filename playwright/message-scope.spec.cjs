/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// エラーの key を受け取る宣言を、振り分けの起点の外からも探す範囲の指定
// （data-{event}-message-scope）の実ブラウザ確認。仕様「`data-{event}-message-scope`」
// の例「応答 [{"key":"rules[1].name","message":"…"}] は 2 行目（B）に付き、
// #rule-edit の入力欄には付きません」と、「前回の表示を消すのは、起点と、範囲の
// 中の宣言をした要素だけです」。
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;

/**
 * 確かめるページの HTML を組み立てます。送るフォームと、その外のカードに置いた
 * 一覧と編集欄を持つモーダルです。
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
  <title>宣言を探す範囲の指定</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <div id="plan-modal" data-bind='{"rules":[{"name":"A"},{"name":"B"},{"name":"C"}]}'>
    <form id="basic"><input name="planName"></form>
    <div class="card">
      <div data-each="rules" data-each-index="i">
        <div class="row" data-message-key-prefix="{{'rules[' + i + ']'}}"><span class="name">{{name}}</span>
          <button type="button" class="remove"
            data-click-data='{"rules": {{rules.filter((r, j) => j !== i)}} }'
            data-click-bind="#plan-modal" data-click-bind-merge
            data-click-message-scope="#plan-modal" data-click-clear-messages>削除</button></div>
      </div>
      <form id="rule-edit"><div id="edit-wrap"><input name="name"></div></form>
    </div>
    <button id="save" type="button" data-click-form="#basic"
      data-click-fetch="/api/save" data-click-fetch-method="POST"
      data-click-message-scope="#plan-modal">保存</button>
  </div>
</body>
</html>`;
}

/**
 * ページを開き、保存の応答を呼ばれた順に差し替えます。
 *
 * @param {import('@playwright/test').Page} page 対象ページ
 * @param {boolean} csp CSP モードなら true
 * @param {unknown[]} bodies 保存の応答の本文（400 で返す）。最後の本文は以後も返す
 * @returns {Promise<void>} 開き終えたら解決する Promise
 */
async function open(page, csp, bodies) {
  let index = 0;
  await page.route('**/playwright/message-scope.html', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: buildPage(csp),
    }),
  );
  await page.route('**/api/save**', route => {
    const body = bodies[Math.min(index, bodies.length - 1)];
    index += 1;
    return route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  await page.goto('/playwright/message-scope.html');
  await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
  await expect(page.locator('.row .name')).toHaveText(['A', 'B', 'C']);
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`宣言を探す範囲の指定（${mode}）`, () => {
    test('フォームの外の行に付き、フォーム全体とほかのフォームの入力欄には付かない', async ({
      page,
    }) => {
      await open(page, csp, [
        [{key: 'rules[1].name', message: '使えない文字があります'}],
      ]);
      await page.locator('#save').click();

      const row = page.locator('.row').nth(1);
      await expect(row).toHaveAttribute(
        'data-message',
        '使えない文字があります',
      );
      await expect(row).toHaveAttribute('data-message-level', 'error');
      await expect(page.locator('[data-message]')).toHaveCount(1);
    });

    test('次のエラー応答の表示の前に、行の表示が消える', async ({page}) => {
      await open(page, csp, [
        [{key: 'rules[1].name', message: '使えない文字があります'}],
        [{key: 'planName', message: '必須です'}],
      ]);
      await page.locator('#save').click();
      await expect(page.locator('.row').nth(1)).toHaveAttribute(
        'data-message',
        '使えない文字があります',
      );

      await page.locator('#save').click();

      await expect(page.locator('#basic')).toHaveAttribute(
        'data-message',
        '必須です',
      );
      await expect(page.locator('[data-message]')).toHaveCount(1);
    });

    // 仕様「`data-{event}-clear-messages`」の「保存の応答
    // `[{"key":"rules[1].name","message":"…"}]` で 2 行目（B）に出たエラーは、
    // 「削除」を押すと消えます」。取得を伴わない手続きで消す。
    test('取得を伴わない行の削除で、行のエラーが消える', async ({page}) => {
      await open(page, csp, [
        [{key: 'rules[1].name', message: '使えない文字があります'}],
      ]);
      await page.locator('#save').click();
      await expect(page.locator('.row').nth(1)).toHaveAttribute(
        'data-message',
        '使えない文字があります',
      );

      await page.locator('.remove').first().click();

      await expect(page.locator('.row .name')).toHaveText(['B', 'C']);
      await expect(page.locator('[data-message]')).toHaveCount(0);
    });
  });
}
