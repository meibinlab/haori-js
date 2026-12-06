/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 配下を式として評価しない宣言（data-no-eval）の実ブラウザ確認。仕様「`data-no-eval`」の
// 「宣言した要素自身と子孫の、文字と属性値にある `{{ }}`・`{{{ }}}` を評価しません」と
// 「配下で起きたクリックは、宣言した要素の外側にある `data-click-*` へ届きます」。
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;

/**
 * 確かめるページの HTML を組み立てます。サーバ側のテンプレートが、HTML として
 * エスケープした利用者の入力を差し込んだ結果を模します。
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
  <title>配下を評価しない宣言</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <article data-bind='{"likes":3}'>
    <h1 id="title" data-no-eval title="{{likes}}">{{{'&lt;img id=&quot;injected&quot; src=x&gt;'}}}</h1>
    <p id="likes">いいね {{likes}} 件</p>
    <a id="open" href="#" data-click-prevent data-click-fetch="/api/open">
      <span data-no-eval><b id="inner" data-click-fetch="/api/inner">{{likes}}</b></span>
    </a>
  </article>
</body>
</html>`;
}

/**
 * ページを開きます。
 *
 * @param {import('@playwright/test').Page} page 対象ページ
 * @param {boolean} csp CSP モードなら true
 * @returns {Promise<string[]>} 取得した URL を記録する配列
 */
async function open(page, csp) {
  const fetched = [];
  await page.route('**/playwright/no-eval.html', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: buildPage(csp),
    }),
  );
  await page.route('**/api/**', route => {
    fetched.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{}',
    });
  });
  await page.goto('/playwright/no-eval.html');
  await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
  await expect(page.locator('#likes')).toHaveText('いいね 3 件');
  return fetched;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`配下を評価しない宣言（${mode}）`, () => {
    test('枠の中の {{{ }}} と {{ }} は文字のまま残り、HTML として差し込まれない', async ({
      page,
    }) => {
      await open(page, csp);

      await expect(page.locator('#title')).toHaveText(
        `{{{'<img id="injected" src=x>'}}}`,
      );
      await expect(page.locator('#title')).toHaveAttribute(
        'title',
        '{{likes}}',
      );
      await expect(page.locator('#injected')).toHaveCount(0);
      await expect(page.locator('#inner')).toHaveText('{{likes}}');
    });

    test('枠の中を押すと、外側の data-click-* が働く', async ({page}) => {
      const fetched = await open(page, csp);

      await page.locator('#inner').click();

      await expect.poll(() => fetched).toEqual(['/api/open']);
    });
  });
}
