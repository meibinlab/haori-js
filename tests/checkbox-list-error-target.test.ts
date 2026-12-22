/* @vitest-environment jsdom */
/**
 * @fileoverview `data-form-list` を付けたチェックボックスに当たるエラーを、1 か所に
 * 出すことの検証。
 *
 * 背景: 同じ name のチェックボックスを行ごとに描き、配列を集める画面で、その key の
 * エラーが行の数だけ並んでいた。`data-message-key` の宣言があっても、入力欄が先に
 * 当たるため使われなかった。
 *
 * 期待値の根拠は仕様「`data-message-key` / `data-message-key-prefix`」の「振り分けの
 * 優先」の次の記述。
 * - 「当たる入力欄が `data-form-list` を付けたチェックボックスだけのときは、2 の
 *   `data-message-key` が完全に一致する要素があればそちらを使います」
 * - 同所の「無ければ、最初のチェックボックスにだけ出します」
 * - 同所の「チェックボックスが 1 つだけでも同じです」
 * および仕様「エラーハンドリング」の「`data-form-list` を付けないチェックボックスと、
 * ほかの入力欄への振り分けは変わりません」。テキストの入力欄に付けた
 * `data-form-list` は、チェックボックスではないため「ほかの入力欄」に当たる。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import {waitForIdle} from './helpers/async';

describe('data-form-list のチェックボックスに当たるエラーの出し先', () => {
  let container: HTMLElement | null = null;

  beforeEach(async () => {
    vi.restoreAllMocks();
    Dev.set(false);
    Env.setRuntime('embedded');
    await import('../src/observer');
  });

  afterEach(() => {
    container?.remove();
    container = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  /**
   * エラー（400）を返すフェッチのスパイを設定し、HTML をマウントして送信します。
   *
   * @param key エラーの key
   * @param html マウントする HTML（`#send` で送る）
   * @returns 待ち合わせの Promise
   */
  const sendWithError = async (key: string, html: string): Promise<void> => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify([{key, message: '選んでください。'}]), {
          status: 400,
          headers: {'Content-Type': 'application/json'},
        }),
    );
    container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    await Core.scan(container);
    await waitForIdle();
    (document.getElementById('send') as HTMLElement).click();
    await waitForIdle();
  };

  /**
   * `data-message` が付いた要素を、目印（id、無ければ class）で返します。
   *
   * @returns 目印の配列（文書の順）
   */
  const messaged = (): string[] =>
    Array.from(document.querySelectorAll('[data-message]')).map(
      element => element.id || element.className,
    );

  /**
   * 行ごとにチェックボックスを描くフォームを組み立てます。
   *
   * @param extra フォームの先頭に置く HTML
   * @param rows 行の数
   * @returns HTML
   */
  const form = (extra: string, rows = 3): string => {
    const items = Array.from({length: rows}, (_, i) => ({id: String(i + 1)}));
    return `
      <form id="g" data-bind='${JSON.stringify({rows: items, customerIds: []})}'>
        ${extra}
        <div data-each="rows" data-each-key="id" data-each-arg="row">
          <div class="form-check">
            <input type="checkbox" name="customerIds" data-form-list value="{{row.id}}">
          </div>
        </div>
        <button id="send" type="button" data-click-form="#g"
          data-click-fetch="/send" data-click-fetch-method="POST">send</button>
      </form>`;
  };

  it('一致する data-message-key の宣言があれば、その要素にだけ出す', async () => {
    await sendWithError(
      'customerIds',
      form('<div id="key-box" data-message-key="customerIds"></div>'),
    );
    expect(messaged()).toEqual(['key-box']);
  });

  it('宣言が無ければ、最初のチェックボックスにだけ出す', async () => {
    await sendWithError('customerIds', form(''));
    const first = document.querySelector('input[type="checkbox"]')!;
    expect(messaged()).toEqual(['form-check']);
    expect(first.parentElement!.hasAttribute('data-message')).toBe(true);
  });

  it('チェックボックスが 1 つだけでも、一致する宣言へ出す', async () => {
    await sendWithError(
      'customerIds',
      form('<div id="key-box" data-message-key="customerIds"></div>', 1),
    );
    expect(messaged()).toEqual(['key-box']);
  });

  it('前方一致の宣言だけでは、最初のチェックボックスに出す', async () => {
    await sendWithError(
      'customerIds',
      form('<div id="key-box" data-message-key-prefix="customerIds"></div>'),
    );
    const first = document.querySelector('input[type="checkbox"]')!;
    expect(messaged()).toEqual(['form-check']);
    expect(first.parentElement!.hasAttribute('data-message')).toBe(true);
  });

  it('通常の name の入力欄は、宣言があっても入力欄に出す', async () => {
    await sendWithError(
      'email',
      `<form id="g" data-bind='{}'>
        <div id="key-box" data-message-key="email"></div>
        <div id="field"><input name="email"></div>
        <button id="send" type="button" data-click-form="#g"
          data-click-fetch="/send" data-click-fetch-method="POST">send</button>
      </form>`,
    );
    expect(messaged()).toEqual(['field']);
  });

  it('data-form-list を付けないチェックボックスは、宣言があってもチェックボックスに出す', async () => {
    await sendWithError(
      'agree',
      `<form id="g" data-bind='{}'>
        <div id="key-box" data-message-key="agree"></div>
        <div id="field"><input type="checkbox" name="agree" value="yes"></div>
        <button id="send" type="button" data-click-form="#g"
          data-click-fetch="/send" data-click-fetch-method="POST">send</button>
      </form>`,
    );
    expect(messaged()).toEqual(['field']);
  });

  it('data-form-list のテキストの入力欄は、宣言があっても入力欄に出す', async () => {
    await sendWithError(
      'notes',
      `<form id="g" data-bind='{}'>
        <div id="key-box" data-message-key="notes"></div>
        <div id="a"><input name="notes" data-form-list></div>
        <div id="b"><input name="notes" data-form-list></div>
        <button id="send" type="button" data-click-form="#g"
          data-click-fetch="/send" data-click-fetch-method="POST">send</button>
      </form>`,
    );
    expect(messaged()).toEqual(['a', 'b']);
  });
});
