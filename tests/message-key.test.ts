/* @vitest-environment jsdom */
/**
 * @fileoverview 入力欄でない要素でエラーの `key` を受け取る宣言
 * （`data-message-key` / `data-message-key-prefix`）の検証。
 *
 * 背景: 一覧を入力欄にせず `data-each` の行として表示し、配列をまとめて送る画面
 * では、サーバが `rules[1].name` のような `key` を返しても当たる入力欄が無く、
 * メッセージはフォーム全体に 1 つ出るだけだった。行が多いと、どの行の誤りか
 * 画面から分からない。
 *
 * 期待値の根拠は仕様「`data-message-key` / `data-message-key-prefix`」、
 * 仕様「`data-message` / `data-message-level`」、仕様「エラーハンドリング」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import Haori from '../src/haori';
import {waitForIdle} from './helpers/async';

describe('入力欄でない要素でエラーの key を受け取る宣言', () => {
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
   * 呼ばれた順にエラー応答を返すフェッチのスパイを設定します。
   *
   * @param bodies 応答の本文（JSON にする値）。最後の本文は以後の呼び出しでも返す
   * @returns フェッチのスパイ
   */
  const stubErrors = (...bodies: unknown[]) => {
    let index = 0;
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const body = bodies[Math.min(index, bodies.length - 1)];
      index += 1;
      return new Response(JSON.stringify(body), {
        status: 400,
        headers: {'Content-Type': 'application/json'},
      });
    });
  };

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

  /**
   * 3 行の一覧と保存ボタンを持つフォームを組み立てます。
   *
   * @param row 行の要素に書く属性
   * @param inner 行の中に置く HTML
   * @param extra フォームの先頭に置く HTML
   * @returns HTML
   */
  const rulesForm = (row: string, inner = '{{name}}', extra = ''): string => `
<form id="f" data-bind='{"rules":[{"name":"A"},{"name":"B"},{"name":"C"}]}'>
  ${extra}
  <div data-each="rules" data-each-index="i">
    <div id="{{'row' + i}}" ${row}>${inner}</div>
  </div>
  <button id="save" type="button" data-click-form="#f"
    data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>
</form>`;

  /** 行に書く、行の添字で作る前方一致の宣言 */
  const ROW_PREFIX = `data-message-key-prefix="{{'rules[' + i + ']'}}"`;

  it('前方一致の宣言をした行に、その行の key のメッセージが付き、フォーム全体には付かない', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「応答
    // [{"key":"rules[1].name","message":"…"}] は、2 行目（B）の行に付きます」。
    // haori 単体では「宣言した要素**自身**に `data-message` / `data-message-level`
    // が付きます」
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(rulesForm(ROW_PREFIX));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row1:使えない文字があります']);
    expect(
      container!.querySelector('#row1')!.getAttribute('data-message-level'),
    ).toBe('error');
  });

  it('完全一致の宣言をした要素に、その key のメッセージが付く', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の
    // 「`data-message-key`: 値が `key` と**完全に一致**したら受け取ります」
    stubErrors({errors: {'rules[2].name': '長すぎます'}});
    await mount(rulesForm(`data-message-key="{{'rules[' + i + '].name'}}"`));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row2:長すぎます']);
  });

  it('完全一致の宣言が当たれば、前方一致の宣言には付けない', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「先の段で 1 つでも
    // 当たれば、後の段は使いません」（2. 完全一致 → 3. 前方一致）
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(
      rulesForm(
        ROW_PREFIX,
        `<span id="{{'name' + i}}" data-message-key="{{'rules[' + i + '].name'}}">{{name}}</span>`,
      ),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['name1:使えない文字があります']);
  });

  it('前方一致の宣言が複数当たれば、値が最も長いものだけに付ける', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「値が**最も長い**
    // もの」
    stubErrors([{key: 'rules[1].name', message: '使えない文字があります'}]);
    await mount(`
<form id="f" data-bind='{"rules":[{"name":"A"},{"name":"B"}]}'>
  <div id="list" data-message-key-prefix="rules">
    <div data-each="rules" data-each-index="i">
      <div id="{{'row' + i}}" ${ROW_PREFIX}>{{name}}</div>
    </div>
  </div>
  <button id="save" type="button" data-click-form="#f"
    data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>
</form>`);

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row1:使えない文字があります']);
  });

  it('同じ長さの前方一致の宣言は、すべてに付ける', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「（同じ長さなら
    // すべて）」
    stubErrors([{key: 'rules[0].name', message: '必須です'}]);
    await mount(
      rulesForm(
        ROW_PREFIX,
        `<span id="{{'sub' + i}}" data-message-key-prefix="{{'rules[' + i + ']'}}">{{name}}</span>`,
      ),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row0:必須です', 'sub0:必須です']);
  });

  it('完全一致の宣言が複数当たれば、すべてに付ける', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の
    // 「`data-message-key` が完全に一致する要素（すべて）」
    stubErrors([{key: 'rules[0].name', message: '必須です'}]);
    await mount(
      rulesForm(
        `data-message-key="{{'rules[' + i + '].name'}}"`,
        `<span id="{{'sub' + i}}" data-message-key="{{'rules[' + i + '].name'}}">{{name}}</span>`,
      ),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['row0:必須です', 'sub0:必須です']);
  });

  it.each([
    ['rules[1]', 'row1'],
    ['rules[1][0]', 'row1'],
    ['rules[1].name', 'row1'],
  ])(
    '前方一致は、値と同じ key と、値の直後が . か [ の key に当たる（%s）',
    async (key, id) => {
      // 仕様「`data-message-key` / `data-message-key-prefix`」の「一致とみなす
      // のは、`key` が値と同じ場合と、値の直後が `.` か `[` の場合だけです」
      stubErrors([{key, message: '誤りがあります'}]);
      await mount(rulesForm(ROW_PREFIX));

      await clickAndSettle('#save');

      expect(messages()).toEqual([`${id}:誤りがあります`]);
    },
  );

  it('前方一致は、値の直後が . でも [ でもない key には当たらず、フォーム全体に付く', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「`rules[10].name`
    // には一致しません」。仕様「エラーハンドリング」の「どれにも当たらない `key`
    // はフォーム全体のエラーとして表示します」
    stubErrors([{key: 'rules[1]x', message: '誤りがあります'}]);
    await mount(rulesForm(ROW_PREFIX));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['f:誤りがあります']);
  });

  it('どの宣言にも当たらない key は、フォーム全体に付く', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「4. どれにも
    // 当たらなければ、フォーム全体」
    stubErrors([{key: 'rules[5].name', message: '誤りがあります'}]);
    await mount(rulesForm(ROW_PREFIX));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['f:誤りがあります']);
  });

  it('値が空の前方一致の宣言は、どの key にも当たらない', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「値が空の宣言は、
    // どの `key` にも一致しません」。値の直後が `[` の key（`[0].name`）でも
    // 当たらない
    stubErrors([{key: '[0].name', message: '誤りがあります'}]);
    await mount(rulesForm('data-message-key-prefix=""'));

    await clickAndSettle('#save');

    expect(messages()).toEqual(['f:誤りがあります']);
  });

  it('当たる入力欄があれば、宣言した要素には付けない', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「1. `name`・
    // `data-form-object`・`data-form-list` で当たる入力欄（これまでどおり）」
    // 「先の段で 1 つでも当たれば、後の段は使いません」
    stubErrors([{key: 'planName', message: '必須です'}]);
    await mount(
      rulesForm(
        ROW_PREFIX,
        '{{name}}',
        '<div id="plan"><input name="planName"></div>' +
          '<div id="planNote" data-message-key="planName"></div>' +
          '<div id="planPrefix" data-message-key-prefix="planName"></div>',
      ),
    );

    await clickAndSettle('#save');

    expect(messages()).toEqual(['plan:必須です']);
  });

  it('data-form-list の中の宣言も探す', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の
    // 「`data-form-object` / `data-form-list` の中も探します」
    stubErrors([{key: 'items[0].note', message: '誤りがあります'}]);
    await mount(`
<form id="f">
  <div data-form-list="items">
    <div data-row><input name="code"><span id="note0" data-message-key="items[0].note"></span></div>
  </div>
  <button id="save" type="button" data-click-form="#f"
    data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>
</form>`);

    await clickAndSettle('#save');

    expect(messages()).toEqual(['note0:誤りがあります']);
  });

  it('属性名は接頭辞に従わない', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「属性名は
    // [接頭辞](#接頭辞の規則)に従いません」
    const envRef = Env as unknown as {_prefix: string};
    const original = envRef._prefix;
    envRef._prefix = 'hx-';
    try {
      stubErrors([{key: 'rules[0].name', message: '必須です'}]);
      await mount(`
<form id="f">
  <div id="plain" data-message-key="rules[0].name"></div>
  <div id="prefixed" hx-message-key="rules[0].name"></div>
  <button id="save" type="button" hx-click-form="#f"
    hx-click-fetch="/api/save" hx-click-fetch-method="POST">保存</button>
</form>`);

      await clickAndSettle('#save');

      expect(messages()).toEqual(['plain:必須です']);
    } finally {
      envRef._prefix = original;
    }
  });

  it('次のエラー応答の表示の前に、宣言した要素のメッセージも消える', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「フォームのエラー
    // と同じ時点（次のエラー応答の表示の前や…）で消えます」
    stubErrors(
      [{key: 'rules[0].name', message: '必須です'}],
      [{key: 'rules[2].name', message: '長すぎます'}],
    );
    await mount(rulesForm(ROW_PREFIX));

    await clickAndSettle('#save');
    expect(messages()).toEqual(['row0:必須です']);

    await clickAndSettle('#save');
    expect(messages()).toEqual(['row2:長すぎます']);
  });

  it('data-click-scroll-error は、宣言した要素へスクロールする', async () => {
    // 仕様「`data-message-key` / `data-message-key-prefix`」の「どちらも
    // [`data-{event}-scroll-error`](#エラーハンドリング) のスクロール先になり」
    Element.prototype.scrollIntoView = () => {};
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this);
    });
    try {
      stubErrors([{key: 'rules[2].name', message: '長すぎます'}]);
      await mount(
        rulesForm(ROW_PREFIX).replace(
          'data-click-fetch-method="POST"',
          'data-click-fetch-method="POST" data-click-scroll-error',
        ),
      );

      await clickAndSettle('#save');

      expect(scrolled.map(element => element.id)).toEqual(['row2']);
    } finally {
      delete (Element.prototype as unknown as Record<string, unknown>)
        .scrollIntoView;
    }
  });

  describe('Haori.addMessage / Haori.clearMessages', () => {
    it.each([['data-message-key'], ['data-message-key-prefix']])(
      '%s を宣言した要素を渡すと、親要素ではなくその要素自身に付く',
      async name => {
        // 仕様「`data-message` / `data-message-level`」の「フォーム要素と、
        // …を宣言した要素を渡した場合はその要素自身」
        await mount(`<div id="parent"><div id="row" ${name}="a"></div></div>`);
        const row = container!.querySelector('#row') as HTMLElement;

        await Haori.addMessage(row, '誤りがあります', 'warning');

        expect(messages()).toEqual(['row:誤りがあります']);
        expect(row.getAttribute('data-message-level')).toBe('warning');
      },
    );

    it.each([['data-message-key'], ['data-message-key-prefix']])(
      '%s を宣言した要素を渡したクリアは、親要素の表示を消さない',
      async name => {
        // 仕様「`data-message` / `data-message-level`」の「`Haori.clearMessages()`
        // は、渡した要素とその子孫の表示に加えて、`Haori.addMessage()` が付ける
        // 位置…の表示も消します」「フォームと、…を宣言した要素を渡した場合は、
        // 親要素の表示は消しません」
        // 親要素はフォームにし、フォーム自身に付く表示を用意する。
        await mount(
          `<form id="parent"><div id="row" ${name}="a"></div></form>`,
        );
        const parent = container!.querySelector('#parent') as HTMLElement;
        const row = container!.querySelector('#row') as HTMLElement;
        await Haori.addMessage(parent, '全体', 'error');
        await Haori.addMessage(row, '行', 'error');

        await Haori.clearMessages(row);

        expect(messages()).toEqual(['parent:全体']);
      },
    );
  });
});
