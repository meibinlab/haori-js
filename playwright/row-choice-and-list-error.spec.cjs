/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
// 行の中のチェックボックスへの反映と、data-form-list のチェックボックスに当たる
// エラーの出し先の実ブラウザ確認。
// - 仕様「`data-each` で生成された行への値反映」の「行の中のチェックボックス・
//   ラジオボタンと複数選択の `<select>` も、新しく描いた行へ値を入れます」
// - 仕様「`data-message-key` / `data-message-key-prefix`」の「当たる入力欄が
//   `data-form-list` を付けたチェックボックスだけのときは、2 の `data-message-key` が
//   完全に一致する要素があればそちらを使います」「無ければ、最初のチェックボックスに
//   だけ出します」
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
 * @param {string} body ページの本文
 * @returns {string} HTML
 */
function buildPage(csp, body) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  ${csp ? CSP_META : ''}
  <title>行の選択とエラーの出し先</title>
  <script src="/dist/haori.iife.js"${csp ? '' : ' data-csp="false"'}></script>
</head>
<body>
${body}
</body>
</html>`;
}

/** 行と選択を同時に入れて送るフォーム */
const SELECT_FORM = `
  <form id="f" data-bind='{"rows":null,"selectedIds":[]}'>
    <button id="both" type="button"
      data-click-data='{"rows":[{"id":"1"},{"id":"2"},{"id":"3"}],"selectedIds":["1","3"]}'
      data-click-bind="#f" data-click-bind-merge>both</button>
    <button id="post" type="button" data-click-form="#f" data-click-fetch="/send"
      data-click-fetch-method="POST">post</button>
    <div data-each="rows || []" data-each-key="id" data-each-arg="row">
      <label><input type="checkbox" name="selectedIds" data-form-list value="{{row.id}}">{{row.id}}</label>
    </div>
  </form>`;

/**
 * 行ごとにチェックボックスを描き、送るとエラーになるフォームです。
 *
 * @param {string} extra フォームの先頭に置く HTML
 * @returns {string} HTML
 */
function errorForm(extra) {
  return `
  <form id="g" data-bind='{"rows":[{"id":"1"},{"id":"2"},{"id":"3"}],"customerIds":[]}'>
    ${extra}
    <div data-each="rows" data-each-key="id" data-each-arg="row">
      <div class="form-check">
        <input type="checkbox" name="customerIds" data-form-list value="{{row.id}}">
      </div>
    </div>
    <button id="send" type="button" data-click-form="#g" data-click-fetch="/send"
      data-click-fetch-method="POST">send</button>
  </form>`;
}

for (const csp of [true, false]) {
  const mode = csp ? 'CSP モード' : '従来の方式';

  test.describe(`行の選択とエラーの出し先（${mode}）`, () => {
    /**
     * ページを開きます。
     *
     * @param {import('@playwright/test').Page} page ページ
     * @param {string} body ページの本文
     * @param {(body: string) => void} onSend 送信の本文を受け取る関数
     * @param {{status: number, body: unknown}} reply `/send` の応答
     * @returns {Promise<void>} 開き終えたら解決する
     */
    async function open(page, body, onSend, reply) {
      await page.route('**/playwright/row-choice.html', route =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: buildPage(csp, body),
        }),
      );
      await page.route('**/send', route => {
        onSend(route.request().postData() ?? '');
        return route.fulfill({
          status: reply.status,
          contentType: 'application/json',
          body: JSON.stringify(reply.body),
        });
      });
      await page.goto('/playwright/row-choice.html');
      await page.waitForSelector('body[data-haori-ready]', {state: 'attached'});
    }

    test('行と選択を同時に入れると選択が付き、そのまま送られる', async ({
      page,
    }) => {
      const sent = [];
      await open(page, SELECT_FORM, body => sent.push(body), {
        status: 200,
        body: {},
      });
      await page.click('#both');
      const boxes = page.locator('input[type="checkbox"]');
      await expect(boxes).toHaveCount(3);
      await expect(boxes.nth(0)).toBeChecked();
      await expect(boxes.nth(1)).not.toBeChecked();
      await expect(boxes.nth(2)).toBeChecked();
      await page.click('#post');
      await expect.poll(() => sent.length).toBe(1);
      expect(JSON.parse(sent[0])).toEqual({selectedIds: ['1', '3']});
    });

    const error = {
      status: 400,
      body: [{key: 'customerIds', message: '送る顧客を選んでください。'}],
    };

    test('一致する data-message-key があれば、そこにだけエラーを出す', async ({
      page,
    }) => {
      await open(
        page,
        errorForm('<div id="key-box" data-message-key="customerIds"></div>'),
        () => {},
        error,
      );
      await page.click('#send');
      await expect(page.locator('#key-box')).toHaveAttribute(
        'data-message',
        '送る顧客を選んでください。',
      );
      await expect(page.locator('[data-message]')).toHaveCount(1);
    });

    test('宣言が無ければ、最初のチェックボックスにだけエラーを出す', async ({
      page,
    }) => {
      await open(page, errorForm(''), () => {}, error);
      await page.click('#send');
      await expect(page.locator('.form-check').first()).toHaveAttribute(
        'data-message',
        '送る顧客を選んでください。',
      );
      await expect(page.locator('[data-message]')).toHaveCount(1);
    });
  });
}
