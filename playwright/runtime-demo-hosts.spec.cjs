/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// demo にするホストの指定（data-runtime-demo-hosts）の実ブラウザ確認。
// 仕様「demo にするホストの指定」の「どちらかと一致する項目があれば `demo`、
// 1 つも無ければ `embedded` になります」。同じ HTML を、開いたホストによって
// クエリ付き GET（demo）と本来のメソッド（embedded）で送り分けることを確かめる。
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/** CSP モードのページに付ける、'unsafe-eval' を許さない CSP */
const CSP_META =
  '<meta http-equiv="Content-Security-Policy"' +
  ` content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;

/**
 * 判定を確かめるページの HTML を組み立てます。
 *
 * @param {string} hosts data-runtime-demo-hosts の値
 * @param {boolean} csp CSP モードなら true、従来の方式なら false
 * @returns {string} HTML
 */
function buildPage(hosts, csp) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  ${csp ? CSP_META : ''}
  <title>demo にするホストの指定</title>
  <script src="/dist/haori.iife.js" data-runtime="demo"
    data-runtime-demo-hosts="${hosts}"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
  <button id="send" data-click-fetch="/api/login.json"
    data-click-fetch-method="POST" data-click-data='{"id":"a"}'>送信</button>
</body>
</html>`;
}

/**
 * ページを開いてボタンを押し、送られた要求を返します。
 *
 * @param {import('@playwright/test').Page} page 対象ページ
 * @param {string} hosts data-runtime-demo-hosts の値
 * @param {boolean} csp CSP モードなら true
 * @returns {Promise<{method: string, url: string, runtime: string}>} 送られた要求
 */
async function send(page, hosts, csp) {
  await page.route('**/playwright/runtime-demo-hosts.html', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: buildPage(hosts, csp),
    }),
  );
  let request = null;
  await page.route('**/api/login.json**', route => {
    request = {method: route.request().method(), url: route.request().url()};
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{}',
    });
  });
  await page.goto('/playwright/runtime-demo-hosts.html');
  await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
  const runtime = page.evaluate(
    () =>
      new Promise(resolve => {
        document.addEventListener(
          'haori:fetchstart',
          event => resolve(event.detail.runtime),
          {once: true},
        );
      }),
  );
  await page.locator('#send').click();
  const detail = await runtime;
  await expect.poll(() => request).not.toBeNull();
  return {...request, runtime: detail};
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`demo にするホストの指定（${mode}）`, () => {
    test('開いたホストが一致すれば demo でクエリ付き GET にする', async ({
      page,
    }) => {
      const result = await send(page, 'example.com localhost:4273', csp);
      expect(result.runtime).toBe('demo');
      expect(result.method).toBe('GET');
      expect(new URL(result.url).searchParams.get('id')).toBe('a');
    });

    test('開いたホストが一致しなければ embedded で POST のまま送る', async ({
      page,
    }) => {
      const result = await send(page, 'localhost:3000', csp);
      expect(result.runtime).toBe('embedded');
      expect(result.method).toBe('POST');
      expect(new URL(result.url).search).toBe('');
    });
  });
}
