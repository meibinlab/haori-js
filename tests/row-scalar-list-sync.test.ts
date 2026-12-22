/* @vitest-environment jsdom */
/**
 * @fileoverview 行の中のチェックボックス・ラジオボタンと複数選択の select へ、行と
 * 同時に入れた値を反映することの検証。
 *
 * 背景: 行と選択の配列を 1 回の更新で `<form>` へ入れると、入力欄への書き戻しが
 * 行を描く前に走るため、その更新で描いた行のチェックボックスに選択が入らなかった。
 * バインドデータは選択済み、画面と送る値は未選択になっていた。
 *
 * 期待値の根拠は仕様「`data-each` で生成された行への値反映」の次の記述。
 * - 「行の中のチェックボックス・ラジオボタンと複数選択の `<select>` も、新しく
 *   描いた行へ値を入れます」
 * - 同節の「テキストの入力欄など、それ以外の入力要素は入れ直しません」
 * - 同節の「フォームのバインドデータに無いキーの入力要素には触りません」
 * - 同節の「`data-form-object` の配下では、そのオブジェクトの中のキーで値を
 *   引きます」「`data-form-list` を付けた行のコンテナ（…）の中の入力要素は、上の
 *   行単位の反映が担うため対象外です」「`data-form-detach` を付けた要素とその配下も
 *   対象外です」
 * - 同節の「行を足すだけの更新では、前からあった行で選んだ値（`change` で収集
 *   した値）が残ります」
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import {waitForIdle} from './helpers/async';

describe('行の中の選択の入力要素への反映', () => {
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
   * @param id クリックする要素の id
   * @returns 待ち合わせの Promise
   */
  const click = async (id: string): Promise<void> => {
    (document.getElementById(id) as HTMLElement).click();
    await waitForIdle();
  };

  /**
   * チェックボックスのチェック状態を、文書の順に返します。
   *
   * @returns チェック状態の配列
   */
  const checks = (): boolean[] =>
    Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).map(input => input.checked);

  /**
   * 送信の本文を記録するフェッチのスパイを設定します。
   *
   * @returns 記録した本文の配列
   */
  const recordBodies = (): string[] => {
    const bodies: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      bodies.push(String(init?.body));
      return new Response('{}', {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    });
    return bodies;
  };

  /** 報告の構成。行と選択を同時に入れるボタンと、送るボタンを持つ。 */
  const FORM = `
    <form id="f" data-bind='{"rows":null,"selectedIds":[]}'>
      <button id="both" type="button"
        data-click-data='{"rows":[{"id":"1"},{"id":"2"},{"id":"3"}],"selectedIds":["1","3"]}'
        data-click-bind="#f" data-click-bind-merge>both</button>
      <button id="post" type="button" data-click-form="#f"
        data-click-fetch="/send" data-click-fetch-method="POST">post</button>
      <div data-each="rows || []" data-each-key="id" data-each-arg="row">
        <label><input type="checkbox" name="selectedIds" data-form-list value="{{row.id}}">{{row.id}}</label>
      </div>
    </form>`;

  it('行と選択を同時に入れると、新しく描いたチェックボックスに選択が入る', async () => {
    recordBodies();
    await mount(FORM);
    await click('both');
    expect(checks()).toEqual([true, false, true]);
  });

  it('続けて送ると、送る値がバインドデータと同じになる', async () => {
    const bodies = recordBodies();
    await mount(FORM);
    await click('both');
    await click('post');
    expect(bodies.map(body => JSON.parse(body))).toEqual([
      {selectedIds: ['1', '3']},
    ]);
  });

  it('新しく描いた行の複数選択の select にも選択が入る', async () => {
    await mount(`
      <form id="f" data-bind='{"rows":null,"tags":[]}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"}],"tags":["b"]}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-each="rows || []" data-each-key="id" data-each-arg="row">
          <select id="s" multiple name="tags" data-form-list>
            <option value="a">a</option>
            <option value="b">b</option>
          </select>
        </div>
      </form>`);
    await click('both');
    const select = document.getElementById('s') as HTMLSelectElement;
    expect(Array.from(select.selectedOptions).map(o => o.value)).toEqual(['b']);
  });

  /** 行を足すボタンを持つ構成。選択の配列は足すときに入れない。 */
  const ADD_FORM = `
    <form id="f" data-bind='{"rows":[{"id":"1"},{"id":"2"}],"selectedIds":[]}'>
      <button id="add" type="button"
        data-click-data='{"rows":[{"id":"1"},{"id":"2"},{"id":"3"}]}'
        data-click-bind="#f" data-click-bind-merge>add</button>
      <div data-each="rows" data-each-key="id" data-each-arg="row">
        <label><input type="checkbox" name="selectedIds" data-form-list value="{{row.id}}">{{row.id}}</label>
      </div>
    </form>`;

  /**
   * 文書の順で index 番目のチェックボックスを返します。
   *
   * @param index 0 から数えた位置
   * @returns チェックボックス
   */
  const checkbox = (index: number): HTMLInputElement =>
    document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[
      index
    ];

  it('行を足しても、前からあった行で選んだ値は残る', async () => {
    await mount(ADD_FORM);
    checkbox(1).click();
    await waitForIdle();
    await click('add');
    expect(checks()).toEqual([false, true, false]);
  });

  it('行を足す操作の後に選んだ値は、古い値で巻き戻さない', async () => {
    // 仕様「`data-each` で生成された行への値反映」の「更新を起こした操作より後に
    // 利用者が変えた入力要素は、古い値で巻き戻しません」。
    await mount(ADD_FORM);
    (document.getElementById('add') as HTMLElement).click();
    checkbox(0).click();
    await waitForIdle();
    expect(checks()).toEqual([true, false, false]);
  });

  it('新しく描いた行のラジオボタンにも選択が入る', async () => {
    await mount(`
      <form id="f" data-bind='{"rows":null,"primary":""}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"},{"id":"2"}],"primary":"2"}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-each="rows || []" data-each-key="id" data-each-arg="row">
          <input type="radio" name="primary" value="{{row.id}}">
        </div>
      </form>`);
    await click('both');
    const radios = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ).map(input => input.checked);
    expect(radios).toEqual([false, true]);
  });

  it('新しく描いた行のテキストの入力欄へは、配列を入れ直さない', async () => {
    await mount(`
      <form id="f" data-bind='{"rows":null,"notes":[]}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"}],"notes":["x","y"]}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-each="rows || []" data-each-key="id" data-each-arg="row">
          <input id="t" name="notes" data-form-list>
        </div>
      </form>`);
    await click('both');
    expect((document.getElementById('t') as HTMLInputElement).value).toBe('');
  });

  it('フォームのバインドデータに無いキーのチェックボックスには触らない', async () => {
    await mount(ADD_FORM);
    checkbox(1).click();
    await waitForIdle();
    // 選択の配列を持たないデータで置き換える。
    await Core.setBindingData(document.getElementById('f') as HTMLElement, {
      rows: [{id: '1'}, {id: '2'}, {id: '3'}],
    });
    await waitForIdle();
    expect(checks()).toEqual([false, true, false]);
  });

  it('data-form-object の配下では、そのオブジェクトの中のキーで値を引く', async () => {
    await mount(`
      <form id="f" data-bind='{"rows":null,"filter":{"ids":[]}}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"},{"id":"2"}],"filter":{"ids":["2"]}}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-form-object="filter">
          <div data-each="rows || []" data-each-key="id" data-each-arg="row">
            <input type="checkbox" name="ids" data-form-list value="{{row.id}}">
          </div>
        </div>
      </form>`);
    await click('both');
    expect(checks()).toEqual([false, true]);
  });

  it('data-form-list の行のコンテナの中へは、フォームの値を入れない', async () => {
    await mount(`
      <form id="f" data-bind='{"items":null,"tags":["a"]}'>
        <button id="both" type="button"
          data-click-data='{"items":[{"id":"1","tags":["b"]}],"tags":["a"]}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-each="items || []" data-each-key="id" data-each-arg="item"
          data-form-list="items">
          <div>
            <input type="checkbox" name="tags" value="a">
            <input type="checkbox" name="tags" value="b">
          </div>
        </div>
      </form>`);
    await click('both');
    expect(checks()).toEqual([false, true]);
  });

  it('data-form-detach を付けたチェックボックスには入れない', async () => {
    await mount(`
      <form id="f" data-bind='{"rows":null,"selectedIds":[]}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"}],"selectedIds":["1"]}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <div data-each="rows || []" data-each-key="id" data-each-arg="row">
          <input type="checkbox" name="selectedIds" data-form-list data-form-detach value="{{row.id}}">
        </div>
      </form>`);
    await click('both');
    expect(checks()).toEqual([false]);
  });

  it('行と選択を入れた直後に初期化したら、初期の選択に戻る', async () => {
    // 仕様「`data-{event}-reset`」の「進行中のバインドデータ更新は書き戻しません」。
    await mount(`
      <form id="f" data-bind='{"rows":[{"id":"1"},{"id":"2"}],"selectedIds":[]}'>
        <button id="both" type="button"
          data-click-data='{"rows":[{"id":"1"},{"id":"2"},{"id":"3"}],"selectedIds":["1","3"]}'
          data-click-bind="#f" data-click-bind-merge>both</button>
        <button id="clear" type="button" data-click-reset="#f">clear</button>
        <div data-each="rows" data-each-key="id" data-each-arg="row">
          <input type="checkbox" name="selectedIds" data-form-list value="{{row.id}}">
        </div>
      </form>`);
    (document.getElementById('both') as HTMLElement).click();
    (document.getElementById('clear') as HTMLElement).click();
    await waitForIdle();
    await waitForIdle();
    expect(checks().every(checked => !checked)).toBe(true);
  });
});
