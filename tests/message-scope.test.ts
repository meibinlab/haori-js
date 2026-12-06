/* @vitest-environment jsdom */
/**
 * @fileoverview エラーの `key` を受け取る宣言を、振り分けの起点の外からも探す
 * 範囲の指定（`data-{event}-message-scope`）の検証。
 *
 * 背景: 一覧を、送るフォームとは別のカードに置く画面では、行に
 * `data-message-key-prefix` を宣言しても、宣言を探すのが起点（送るフォーム）の
 * 子孫だけのため、`rules[1].name` のメッセージがフォーム全体に出ていた。
 *
 * 期待値の根拠は仕様「`data-{event}-message-scope`」、仕様「`data-message-key` /
 * `data-message-key-prefix`」、仕様「エラーハンドリング」、仕様
 * 「`data-{event}-clear-messages`」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import Fragment, {ElementFragment} from '../src/fragment';
import Haori from '../src/haori';
import Log from '../src/log';
import {waitForCondition, waitForIdle} from './helpers/async';

describe('宣言を探す範囲の指定（data-{event}-message-scope）', () => {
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
   * 呼ばれた順に応答を返すフェッチのスパイを設定します。
   *
   * @param responses 応答の状態と本文（JSON にする値）の組。最後の組は以後の
   *     呼び出しでも返す
   * @returns フェッチのスパイ
   */
  const stubResponses = (...responses: Array<[number, unknown]>) => {
    let index = 0;
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const [status, body] = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return new Response(JSON.stringify(body), {
        status,
        headers: {'Content-Type': 'application/json'},
      });
    });
  };

  /**
   * 呼ばれた順にエラー応答（400）を返すフェッチのスパイを設定します。
   *
   * @param bodies 応答の本文（JSON にする値）
   * @returns フェッチのスパイ
   */
  const stubErrors = (...bodies: unknown[]) =>
    stubResponses(...bodies.map(body => [400, body] as [number, unknown]));

  /**
   * HTML をマウントして走査します。
   *
   * @param html マウントする HTML 文字列
   * @returns 走査完了の Promise
   */
  const mount = async (html: string): Promise<void> => {
    container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    await Core.scan(container);
    await waitForIdle();
  };

  /**
   * 要素をクリックし、処理が落ち着くまで待ちます。
   *
   * @param selector クリックする要素のセレクタ
   * @returns 待ち合わせの Promise
   */
  const clickAndSettle = async (selector: string): Promise<void> => {
    (container!.querySelector(selector) as HTMLElement).click();
    await waitForIdle();
    await waitForIdle();
  };

  /**
   * `data-message` を持つ要素の id と文言を、文書の順に返します。
   *
   * @returns `id:文言` の配列
   */
  const messages = (): string[] =>
    Array.from(container!.querySelectorAll('[data-message]')).map(
      element => `${element.id}:${element.getAttribute('data-message')}`,
    );

  /** 行に書く、行の添字で作る前方一致の宣言 */
  const ROW_PREFIX = `data-message-key-prefix="{{'rules[' + i + ']'}}"`;

  /**
   * 送るフォームと、その外のカードに置いた 3 行の一覧と編集欄を持つモーダルを
   * 組み立てます。
   *
   * @param button 保存ボタンに足す属性
   * @param options.basic 送るフォームの中に置く HTML
   * @param options.row 行の要素に書く属性
   * @param options.cardFirst カードを送るフォームより前に置くなら true
   * @returns HTML
   */
  const modal = (
    button: string,
    {
      basic = '',
      row = ROW_PREFIX,
      cardFirst = false,
    }: {basic?: string; row?: string; cardFirst?: boolean} = {},
  ): string => {
    const form = `<form id="basic"><input id="planName" name="planName">${basic}</form>`;
    const card = `
  <div id="card">
    <div data-each="rules" data-each-index="i">
      <div id="{{'row' + i}}" ${row}>{{name}}</div>
    </div>
    <form id="edit"><div id="editWrap"><input id="editName" name="name"></div></form>
  </div>`;
    return `
<div id="modal" data-bind='{"rules":[{"name":"A"},{"name":"B"},{"name":"C"}]}'>
  ${cardFirst ? card + form : form + card}
  <button id="save" type="button" data-click-form="#basic"
    data-click-fetch="/api/save" data-click-fetch-method="POST" ${button}>保存</button>
</div>`;
  };

  /** 範囲をモーダル全体にする宣言 */
  const SCOPE = 'data-click-message-scope="#modal"';

  it('範囲の中の行の宣言に、その行の key のメッセージが付き、フォーム全体には付かない', async () => {
    // 仕様「`data-{event}-message-scope`」の例「応答
    // [{"key":"rules[1].name","message":"…"}] は 2 行目（B）に付き」
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(modal(SCOPE));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row1:使えない文字があります']);
  });

  it('宣言しない手続きは、起点の外の宣言を探さず、フォーム全体に付ける', async () => {
    // 仕様「`data-{event}-message-scope`」の「宣言しない手続きは、これまでどおり
    // 起点の子孫だけを探します」と、仕様「`data-message-key` /
    // `data-message-key-prefix`」の「4. どれにも当たらなければ、フォーム全体」
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(modal(''));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:使えない文字があります']);
  });

  it('範囲の中にあるほかのフォームの入力欄へは振り分けない', async () => {
    // 仕様「`data-{event}-message-scope`」の「入力欄の振り分けは、起点の中だけ
    // です。範囲の中にほかのフォームの入力欄があっても、そこへは振り分けません」。
    // 当たる宣言も無いため、フォーム全体に付く。
    stubErrors([{key: 'name', message: '必須です'}]);
    await mount(modal(SCOPE));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:必須です']);
  });

  it('当たる入力欄が起点にあれば、範囲の中の宣言には付けない', async () => {
    // 仕様「`data-{event}-message-scope`」の「振り分けの優先は変わりません（当たる
    // 入力欄、完全一致、…の順）」。haori 単体では入力欄の親要素（フォーム）に付く。
    stubErrors([{key: 'planName', message: '必須です'}]);
    await mount(modal(SCOPE, {row: 'data-message-key="planName"'}));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:必須です']);
  });

  it('前方一致は、起点と範囲の宣言を合わせて最も長いものに付ける', async () => {
    // 仕様「`data-{event}-message-scope`」の「完全一致と前方一致は、起点と範囲の
    // 宣言を合わせて比べます」と、仕様「`data-message-key` /
    // `data-message-key-prefix`」の「値が**最も長い**もの」
    stubErrors([{key: 'rules[2].name', message: '長すぎます'}]);
    await mount(
      modal(SCOPE, {
        basic: '<div id="all" data-message-key-prefix="rules"></div>',
      }),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row2:長すぎます']);
  });

  it('範囲の完全一致の宣言は、起点の前方一致の宣言より先に当たる', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「振り分けの優先」の
    // 「2. `data-message-key` が完全に一致する要素」「3. …前方一致する要素」と、
    // 仕様「`data-{event}-message-scope`」の「起点と範囲の宣言を合わせて比べます」
    stubErrors([{key: 'rules[0].name', message: '必須です'}]);
    await mount(
      modal(SCOPE, {
        basic: `<div id="first" data-message-key-prefix="rules[0]"></div>`,
        row: `data-message-key="{{'rules[' + i + '].name'}}"`,
      }),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row0:必須です']);
  });

  it('範囲が起点を含んでいても、起点の宣言に出すのは 1 回だけ', async () => {
    // 仕様「`data-{event}-message-scope`」の「範囲が起点を含んでいても、1 つの
    // 宣言に出すのは 1 回です」
    const addMessage = vi.spyOn(Haori, 'addMessage');
    stubErrors([{key: 'note', message: '長すぎます'}]);
    await mount(
      modal(SCOPE, {basic: '<div id="note" data-message-key="note"></div>'}),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['note:長すぎます']);
    expect(addMessage).toHaveBeenCalledTimes(1);
  });

  it('セレクタに一致したすべての要素の中を探す', async () => {
    // 仕様「`data-{event}-message-scope`」の「セレクタに一致した**すべての要素**の
    // 子孫から探します」
    stubErrors([{key: 'second', message: '誤りがあります'}]);
    await mount(`
<form id="basic"><input name="planName"></form>
<div class="card"><div id="first" data-message-key="first"></div></div>
<div class="card"><div id="second" data-message-key="second"></div></div>
<button id="save" type="button" data-click-form="#basic"
  data-click-fetch="/api/save" data-click-fetch-method="POST"
  data-click-message-scope=".card">保存</button>`);

    await clickAndSettle('#save');

    expect(messages()).toEqual(['second:誤りがあります']);
  });

  it('data-no-eval の配下にある範囲の宣言は対象外', async () => {
    // 仕様「`data-{event}-message-scope`」の「[`data-no-eval`](#data-no-eval) の
    // 配下の宣言は対象外です」
    stubErrors([{key: 'rules[0].name', message: '必須です'}]);
    await mount(`
<form id="basic"><input name="planName"></form>
<div id="card" data-no-eval><div id="row0" data-message-key="rules[0].name"></div></div>
<button id="save" type="button" data-click-form="#basic"
  data-click-fetch="/api/save" data-click-fetch-method="POST"
  data-click-message-scope="#card">保存</button>`);

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:必須です']);
  });

  it('セレクタに一致する要素が無ければ、警告を出し、起点だけで振り分ける', async () => {
    // 仕様「`data-{event}-message-scope`」の「セレクタに一致する要素が無い場合は
    // 警告を出し、起点だけで振り分けます」
    const warn = vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(modal('data-click-message-scope="#missing"'));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:使えない文字があります']);
    expect(
      warn.mock.calls.some(call =>
        String(call[1]).includes('data-click-message-scope'),
      ),
    ).toBe(true);
  });

  it('値が空なら宣言しないのと同じで、警告もエラーも出さない', async () => {
    // 仕様「`data-{event}-message-scope`」の「値が空の場合は、宣言しないのと
    // 同じです」
    const warn = vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(Log, 'error').mockImplementation(() => undefined);
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(modal('data-click-message-scope=""'));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['basic:使えない文字があります']);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('属性名は接頭辞に従う', async () => {
    // 仕様「`data-{event}-message-scope`」の「属性名は[接頭辞](#接頭辞の規則)に
    // 従います」
    const envRef = Env as unknown as {_prefix: string};
    const original = envRef._prefix;
    envRef._prefix = 'hx-';
    try {
      stubErrors([{key: 'rules[0].name', message: '必須です'}]);
      await mount(`
<form id="basic"><input name="planName"></form>
<div id="card"><div id="row0" data-message-key="rules[0].name"></div></div>
<button id="plain" type="button" hx-click-form="#basic"
  hx-click-fetch="/api/save" hx-click-fetch-method="POST"
  data-click-message-scope="#card">保存</button>
<button id="prefixed" type="button" hx-click-form="#basic"
  hx-click-fetch="/api/save" hx-click-fetch-method="POST"
  hx-click-message-scope="#card">保存</button>`);

      await clickAndSettle('#plain');
      expect(messages()).toEqual(['basic:必須です']);

      await clickAndSettle('#prefixed');
      expect(messages()).toEqual(['row0:必須です']);
    } finally {
      envRef._prefix = original;
    }
  });

  describe('前回の表示を消す範囲', () => {
    it('次のエラー応答の表示の前に、範囲の中の宣言をした要素の表示を消す', async () => {
      // 仕様「`data-{event}-message-scope`」の「前回の表示を消すのは、起点と、
      // 範囲の中の宣言をした要素だけです。消す時点は、失敗を表示する前（エラー
      // 応答と…）」
      stubErrors(
        [{key: 'rules[0].name', message: '必須です'}],
        [{key: 'rules[2].name', message: '長すぎます'}],
      );
      await mount(modal(SCOPE));

      await clickAndSettle('#save');
      expect(messages()).toEqual(['row0:必須です']);

      await clickAndSettle('#save');
      expect(messages()).toEqual(['row2:長すぎます']);
    });

    it('範囲の中のほかのフォームと、宣言していない要素の表示には触れない', async () => {
      // 仕様「`data-{event}-message-scope`」の「範囲の中のほかのフォームや要素の
      // 表示には触れません」
      stubErrors([{key: 'planName', message: '必須です'}]);
      await mount(modal(SCOPE));
      await Haori.addErrorMessage(
        container!.querySelector('#editName') as HTMLElement,
        '編集欄の誤り',
      );
      await Haori.addErrorMessage(
        container!.querySelector('#edit') as HTMLElement,
        '編集フォームの誤り',
      );
      expect(messages()).toEqual([
        'edit:編集フォームの誤り',
        'editWrap:編集欄の誤り',
      ]);

      await clickAndSettle('#save');

      expect(messages()).toEqual([
        'basic:必須です',
        'edit:編集フォームの誤り',
        'editWrap:編集欄の誤り',
      ]);
    });

    it('data-click-clear-messages では、成功の応答で範囲の中の宣言をした要素の表示も消す', async () => {
      // 仕様「`data-{event}-message-scope`」の「消す時点は、…と、
      // [`data-{event}-clear-messages`] です」と、仕様
      // 「`data-{event}-clear-messages`」の「範囲の中の宣言をした要素も消します」
      stubResponses(
        [400, [{key: 'rules[1].name', message: '使えない文字があります'}]],
        [200, {}],
      );
      await mount(modal(`${SCOPE} data-click-clear-messages`));

      await clickAndSettle('#save');
      expect(messages()).toEqual(['row1:使えない文字があります']);

      await clickAndSettle('#save');
      expect(messages()).toEqual([]);
    });

    it('data-fetch-download の保存の失敗でも、範囲の中の宣言をした要素の表示を消す', async () => {
      // 仕様「`data-{event}-message-scope`」の「消す時点は、失敗を表示する前
      // （エラー応答と、[`data-{event}-fetch-download`] の保存の失敗）」
      vi.spyOn(Log, 'error').mockImplementation(() => undefined);
      // 本文を読み終える前に接続が切れた応答（2xx）を返す。
      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers(),
          blob: () => Promise.reject(new Error('切断されました')),
          text: () => Promise.resolve(''),
        } as unknown as Response),
      );
      await mount(`
<div id="card"><div id="row0" data-message-key="rules[0].name"></div></div>
<button id="btn" data-click-fetch="/api/export"
  data-click-fetch-download="rules.csv" data-click-fetch-state
  data-click-message-scope="#card">出力</button>`);
      await Haori.addErrorMessage(
        container!.querySelector('#row0') as HTMLElement,
        '前回の失敗',
      );
      expect(messages()).toEqual(['row0:前回の失敗']);

      const button = container!.querySelector('#btn') as HTMLElement;
      button.click();
      const fragment = Fragment.get(button) as ElementFragment;
      await waitForCondition(
        () =>
          (fragment.getBindingData()?._fetch as {status?: string} | undefined)
            ?.status === 'error',
        {description: 'フェッチ状態が error になる', maxAttempts: 40},
      );

      expect(
        container!.querySelector('#row0')!.getAttribute('data-message'),
      ).toBeNull();
    });
  });

  describe('data-click-scroll-error', () => {
    /**
     * scrollIntoView を記録しながら処理を実行します。
     *
     * @param run 実行する処理
     * @returns スクロールした要素の id の配列
     */
    const recordScroll = async (
      run: () => Promise<void>,
    ): Promise<string[]> => {
      Element.prototype.scrollIntoView = () => {};
      const scrolled: Element[] = [];
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(
        function (this: Element) {
          scrolled.push(this);
        },
      );
      try {
        await run();
        return scrolled.map(element => element.id);
      } finally {
        delete (Element.prototype as unknown as Record<string, unknown>)
          .scrollIntoView;
      }
    };

    it('範囲の中の宣言だけにエラーがあれば、その要素へスクロールする', async () => {
      // 仕様「`data-{event}-message-scope`」の「スクロール先は、起点と範囲の中の
      // 宣言のうち、文書の中で最初にあるエラーです」
      stubErrors([{key: 'rules[2].name', message: '長すぎます'}]);
      const scrolled = await recordScroll(async () => {
        await mount(modal(`${SCOPE} data-click-scroll-error`));
        await clickAndSettle('#save');
      });

      expect(scrolled).toEqual(['row2']);
    });

    it('起点のエラーが先にあれば、起点のエラーへスクロールする', async () => {
      // 仕様「`data-{event}-message-scope`」の「文書の中で最初にあるエラー」。
      // 送るフォームはカードより前にある。
      stubErrors([
        {key: 'rules[2].name', message: '長すぎます'},
        {key: 'planName', message: '必須です'},
      ]);
      const scrolled = await recordScroll(async () => {
        await mount(modal(`${SCOPE} data-click-scroll-error`));
        await clickAndSettle('#save');
      });

      expect(scrolled).toEqual(['basic']);
    });

    it('範囲の中のエラーが起点より先にあれば、範囲の中のエラーへスクロールする', async () => {
      // 仕様「`data-{event}-message-scope`」の「文書の中で最初にあるエラー」。
      // カードを送るフォームより前に置き、後ろの行のエラーも含める。
      stubErrors([
        {key: 'planName', message: '必須です'},
        {key: 'rules[1].name', message: '使えない文字があります'},
        {key: 'rules[2].name', message: '長すぎます'},
      ]);
      const scrolled = await recordScroll(async () => {
        await mount(
          modal(`${SCOPE} data-click-scroll-error`, {cardFirst: true}),
        );
        await clickAndSettle('#save');
      });

      expect(scrolled).toEqual(['row1']);
    });
  });
});
