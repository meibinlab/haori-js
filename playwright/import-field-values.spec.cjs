/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, document, sessionStorage, setTimeout */
// 後から届いた断片の入力欄への反映と、data-validity の表示の実ブラウザ確認。
// - 仕様「`data-import`」の「取り込んだ断片の入力欄には、フォームの今の値を入れます」
// - 仕様「`data-validity` / `data-validity-message`」の「描画したときと、参照する値が
//   変わって再評価したときにも評価します」
// CSP モード（既定）と従来の方式（data-csp="false"）の両方で確かめる。
const {test, expect} = require('@playwright/test');

/**
 * 確かめるページの HTML を組み立てます。
 *
 * @param {boolean} csp CSP モードなら true、従来の方式なら false
 * @param {string} body ページの本文
 * @returns {string} HTML
 */
function buildPage(csp, body) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <title>断片の入力欄</title>
  <style>
    #tel:invalid { outline-style: dotted; }
    #tel:user-invalid { color: rgb(255, 0, 0); }
  </style>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
${body}
</body>
</html>`;
}

/** 応答の後に表示されるフォームへ、入力欄を断片で取り込むページ */
const STORED_FORM = `
  <div data-import="/zz-header.html"></div>
  <div id="view" data-bind='{"view":null,"ok":false}'>
    <span hidden data-if="!!view?.name && !ok" data-load-data='{"ok":true}'
      data-load-bind="#view" data-load-bind-merge></span>
    <span hidden data-fetch="/zz-data.json" data-fetch-bind="#view" data-fetch-arg="view"></span>
    <div data-if="ok">
      <form id="form" data-bind='{}' data-store="rec" data-store-params="customerName">
        <input id="other" name="other">
        <div data-import="/zz-field.html"></div>
      </form>
    </div>
  </div>`;

/** 電話かメールのどちらかを求めるフォーム */
const VALIDITY_FORM = `
  <form data-bind='{"tel":"","mail":""}'>
    <input id="tel" name="tel" data-validity="{{tel || mail}}">
    <input id="mail" name="mail">
  </form>`;

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`断片の入力欄（${mode}）`, () => {
    /**
     * ページを開き、初期化の完了を待ちます。
     *
     * @param {import('@playwright/test').Page} page ページ
     * @param {string} body ページの本文
     * @returns {Promise<void>} 完了の Promise
     */
    async function open(page, body) {
      await page.route('**/zz-page.html', route =>
        route.fulfill({contentType: 'text/html', body: buildPage(csp, body)}),
      );
      await page.goto('/zz-page.html');
      await expect(page.locator('body')).toHaveAttribute(
        'data-haori-ready',
        '',
      );
    }

    test('最初の反映より後に届いても値が入り、保存した値が消えない', async ({
      page,
    }) => {
      const late = (ms, response) => async route => {
        await new Promise(resolve => setTimeout(resolve, ms));
        await route.fulfill(response);
      };
      await page.route(
        '**/zz-header.html',
        late(200, {contentType: 'text/html', body: '<p>header</p>'}),
      );
      await page.route('**/zz-data.json', late(100, {json: {name: 'A'}}));
      await page.route(
        '**/zz-field.html',
        late(300, {
          contentType: 'text/html',
          body: '<input id="name" name="customerName">',
        }),
      );
      await page.addInitScript(() => {
        sessionStorage.setItem('rec', '{"customerName":"A"}');
      });
      await open(page, STORED_FORM);
      await expect(page.locator('#name')).toHaveValue('A');

      await page.locator('#other').fill('x');
      await page.locator('#other').press('Tab');
      await expect(page.locator('#form')).toHaveAttribute(
        'data-bind',
        /"other":"x"/,
      );
      expect(await page.evaluate(() => sessionStorage.getItem('rec'))).toBe(
        '{"customerName":"A"}',
      );
      await expect(page.locator('#name')).toHaveValue('A');
    });

    test('data-validity の条件は開いた直後から :invalid に反映される', async ({
      page,
    }) => {
      await open(page, VALIDITY_FORM);
      const matches = selector =>
        page.evaluate(s => document.getElementById('tel').matches(s), selector);
      expect(await matches(':invalid')).toBe(true);
      // 操作するまでは :user-invalid にならない。
      expect(await matches(':user-invalid')).toBe(false);

      await page.locator('#tel').fill('1');
      await page.locator('#tel').fill('');
      await page.locator('#tel').press('Tab');
      await expect.poll(() => matches(':user-invalid')).toBe(true);

      await page.locator('#mail').fill('a');
      await page.locator('#mail').press('Tab');
      await expect.poll(() => matches(':invalid')).toBe(false);
    });
  });
}
