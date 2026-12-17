/* @vitest-environment jsdom */
/**
 * @fileoverview `data-if` の非表示分岐の中の要素から再評価を始める入口の回帰テスト。
 *
 * 再評価（`Core.evaluateAll()`）は、上から降りる途中では非表示の分岐へ入りません。
 * ところが初期化・バインド更新・`data-{event}-click` は、対象の要素から直接
 * 再評価を始めます。対象が非表示の分岐の中にあると、配下の `data-attr-disabled` が
 * 評価し直され、`data-if` が付けた `disabled` が外れていました（印
 * `data-haori-if-disabled` は残ったまま）。
 *
 * 期待値の根拠は仕様「data-if の動作」の「配下は再評価しない（`data-attr-*` も
 * 評価されない」と、仕様「`data-if-false` 分岐とフォーム送信」の「非表示のあいだ、
 * 配下のフォームコントロールにはエンジンが `disabled` を付与する」。
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import Core from '../src/core';
import Fragment, {ElementFragment} from '../src/fragment';
import Procedure from '../src/procedure';
import EventDispatcher from '../src/event_dispatcher';
import {waitForDomSettled} from './helpers/async';

describe('非表示の data-if 分岐の中から始まる再評価', () => {
  let container: HTMLElement;
  let dispatcher: EventDispatcher;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    dispatcher = new EventDispatcher(document);
    dispatcher.start();
  });

  afterEach(() => {
    dispatcher.stop();
    document.body.innerHTML = '';
  });

  /**
   * HTML をマウントして初期評価を終えます。
   *
   * @param html マウントする HTML
   * @returns 戻り値はありません。
   */
  const mount = async (html: string): Promise<void> => {
    container.innerHTML = html;
    await Core.scan(container);
    await waitForDomSettled();
  };

  /**
   * 指定したボタンの手続きを完了まで実行します。
   *
   * @param selector ボタンのセレクター
   * @returns 手続き完了を待つ Promise
   */
  const run = async (selector: string): Promise<void> => {
    const button = container.querySelector(selector) as HTMLElement;
    await new Procedure(Fragment.get(button) as ElementFragment, 'click').run();
    await waitForDomSettled();
  };

  /**
   * フォームのバインドデータを更新して、分岐を非表示へ切り替えます。
   *
   * @returns 戻り値はありません。
   */
  const hideBranch = async (): Promise<void> => {
    const form = container.querySelector('form') as HTMLElement;
    await Core.setBindingData(form, {pointId: 'p1'});
    await waitForDomSettled();
  };

  it('初期化の対象が非表示の分岐の中にあっても、data-if が付けた disabled を保つ', async () => {
    await mount(`
      <form>
        <input name="pointId">
        <button id="reset" type="button" data-click-reset="#area">初期化</button>
        <div data-if="!pointId">
          <select id="area" name="area" data-attr-disabled="{{false}}">
            <option value="a">a</option>
          </select>
        </div>
      </form>
    `);
    await hideBranch();
    const area = container.querySelector('#area') as HTMLSelectElement;
    expect(area.hasAttribute('disabled')).toBe(true);

    await run('#reset');

    // 仕様「data-if の動作」の「配下は再評価しない（`data-attr-*` も評価されない」。
    expect(area.hasAttribute('disabled')).toBe(true);
    expect(area.hasAttribute('data-haori-if-disabled')).toBe(true);
  });

  it('非表示の分岐の中の要素へバインドデータを入れても、data-if が付けた disabled を保つ', async () => {
    await mount(`
      <form>
        <input name="pointId">
        <div data-if="!pointId">
          <select id="area" name="area" data-attr-disabled="{{false}}">
            <option value="a">a</option>
          </select>
        </div>
      </form>
    `);
    await hideBranch();
    const area = container.querySelector('#area') as HTMLSelectElement;

    await Core.setBindingData(area, {note: 'x'});
    await waitForDomSettled();

    // 仕様「data-if の動作」の「配下は再評価しない（`data-attr-*` も評価されない」。
    expect(area.hasAttribute('disabled')).toBe(true);
    expect(area.hasAttribute('data-haori-if-disabled')).toBe(true);
  });

  it('data-{event}-click の対象が非表示の分岐の中にあっても、disabled を外して押さない', async () => {
    await mount(`
      <form>
        <input name="pointId">
        <button id="trigger" type="button" data-click-click="#hidden">押す</button>
        <div data-if="!pointId">
          <button id="hidden" type="button" data-attr-disabled="{{false}}">隠れたボタン</button>
        </div>
      </form>
    `);
    await hideBranch();
    const hidden = container.querySelector('#hidden') as HTMLButtonElement;
    let clicked = 0;
    hidden.addEventListener('click', () => {
      clicked++;
    });

    await run('#trigger');

    // 仕様「data-if の動作」の「配下は再評価しない（`data-attr-*` も評価されない」。
    // 外れると、利用者に見えないボタンの手続きが動く。
    expect(hidden.hasAttribute('disabled')).toBe(true);
    expect(clicked).toBe(0);
  });

  it('分岐が表示へ戻れば、配下の data-attr-disabled の評価結果が効く', async () => {
    await mount(`
      <form>
        <input name="pointId">
        <button id="reset" type="button" data-click-reset="#area">初期化</button>
        <div data-if="!pointId">
          <select id="area" name="area" data-attr-disabled="{{false}}">
            <option value="a">a</option>
          </select>
        </div>
      </form>
    `);
    await hideBranch();
    await run('#reset');
    const form = container.querySelector('form') as HTMLElement;

    await Core.setBindingData(form, {pointId: ''});
    await waitForDomSettled();

    // 仕様「data-if の動作」の「表示へ戻った時点でまとめて再評価する」。
    const area = container.querySelector('#area') as HTMLSelectElement;
    expect(area.hasAttribute('disabled')).toBe(false);
    expect(area.hasAttribute('data-haori-if-disabled')).toBe(false);
  });
});
