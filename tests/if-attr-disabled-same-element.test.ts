/* @vitest-environment jsdom */
/**
 * @fileoverview `data-if` と `data-attr-disabled` を同じ要素に書いた場合の検証。
 *
 * 背景: 非表示のあいだ、エンジンは分岐の入力欄へ印（`data-haori-if-disabled`）付きの
 * `disabled` を付ける。`data-if` を宣言した要素自身の属性は `data-if` の判定より先に
 * 評価されるため、表示へ戻すときに `data-attr-disabled` が書いた `disabled` を、
 * 後から走る復帰の処理が「エンジンが付けたもの」として外していた（報告 DG）。
 *
 * 期待値の根拠は仕様「`data-if-false` 分岐とフォーム送信」の次の記述。
 * - 「付与した `disabled` にはエンジン管理の印（`data-haori-if-disabled`）が付き、
 *   表示へ戻すときに**印がある要素だけ**が復帰します。利用者が指定した `disabled`
 *   （`data-attr-disabled` の評価結果を含む）は表示後も維持されます。」
 * - 「`data-if` と `data-attr-disabled`（または `disabled="{{式}}"`）を同じ要素に
 *   書いた場合も同じです。…表示へ戻すときの宣言が真なら `disabled` が残り、偽・
 *   `null` なら外れます。」
 * および仕様「data-if の動作」の「非表示のあいだも、その要素自身の `style` の宣言は
 * 書き込まれる（配下は再評価しないが、`data-if` を宣言した要素自身の属性は評価
 * される）」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import {waitForIdle} from './helpers/async';

describe('data-if と data-attr-disabled を同じ要素に書いた場合', () => {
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
   * @param selector クリックする要素のセレクタ
   * @returns 待ち合わせの Promise
   */
  const click = async (selector: string): Promise<void> => {
    (container!.querySelector(selector) as HTMLElement).click();
    await waitForIdle();
  };

  /**
   * 要素に `disabled` が付いているかを返します。
   *
   * @param selector 要素のセレクタ
   * @returns `disabled` が付いていれば true
   */
  const disabled = (selector: string): boolean =>
    container!.querySelector(selector)!.hasAttribute('disabled');

  /**
   * 報告と同じ形の画面を組み立てます。`#t` は `data-if` と `data-attr-disabled` を
   * 同じ要素に書き、`#w` は `data-if` を外側の要素に書きます（対照）。`#u` は
   * `data-attr-disabled` を持たず、`data-if` と別の属性（`data-attr-title`）を同じ要素に
   * 書きます。表示へ戻すときに書き換わるのが `disabled` 以外の属性なら、エンジンの
   * 付けた `disabled` は外れなければなりません。
   *
   * @param initial 初期のバインドデータ
   * @returns HTML
   */
  const page = (initial: string): string =>
    `<div id="st" data-bind='${initial}'>` +
    '<button id="hide" type="button" data-click-data=\'{"show": false, "dis": false}\'' +
    ' data-click-bind="#st" data-click-bind-merge>hide</button>' +
    '<button id="hide-dis" type="button" data-click-data=\'{"show": false, "dis": true}\'' +
    ' data-click-bind="#st" data-click-bind-merge>hide</button>' +
    '<button id="show" type="button" data-click-data=\'{"show": true, "dis": true}\'' +
    ' data-click-bind="#st" data-click-bind-merge>show</button>' +
    '<button id="show-en" type="button" data-click-data=\'{"show": true, "dis": false}\'' +
    ' data-click-bind="#st" data-click-bind-merge>show</button>' +
    '<button id="t" type="button" data-if="show"' +
    ` data-attr-disabled="{{dis ? 'disabled' : null}}">target</button>` +
    '<span data-if="show"><button id="w" type="button"' +
    ` data-attr-disabled="{{dis ? 'disabled' : null}}">wrapped</button></span>` +
    `<input id="u" data-if="show" data-attr-title="{{show ? 'shown' : 'hidden'}}">` +
    '</div>';

  it('非表示のあいだに活性だった要素も、表示へ戻すときの宣言が真なら disabled を保つ', async () => {
    await mount(page('{"show": true, "dis": true}'));
    expect([disabled('#t'), disabled('#w')]).toEqual([true, true]);

    await click('#hide');
    // 非表示のあいだはエンジンが disabled を付ける（仕様「data-if の動作」）。
    expect([disabled('#t'), disabled('#w')]).toEqual([true, true]);

    await click('#show');

    expect([disabled('#t'), disabled('#w')]).toEqual([true, true]);
  });

  it('表示へ戻すときの宣言が偽なら、エンジンが付けた disabled を外す', async () => {
    await mount(page('{"show": true, "dis": true}'));
    await click('#hide');

    // `#u` は宣言を持たないため、非表示のあいだはエンジンの disabled だけが付く。
    expect(disabled('#u')).toBe(true);

    await click('#show-en');

    expect([disabled('#t'), disabled('#w'), disabled('#u')]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('宣言の値がエンジンの付けた値と同じ空文字でも、表示へ戻したときに disabled を保つ', async () => {
    await mount(
      '<div id="st" data-bind=\'{"show": true, "dis": false}\'>' +
        '<button id="hide" type="button" data-click-data=\'{"show": false, "dis": false}\'' +
        ' data-click-bind="#st" data-click-bind-merge>hide</button>' +
        '<button id="show" type="button" data-click-data=\'{"show": true, "dis": true}\'' +
        ' data-click-bind="#st" data-click-bind-merge>show</button>' +
        '<input id="e" data-if="show"' +
        ` data-attr-disabled="{{dis ? '' : null}}">` +
        '</div>',
    );
    await click('#hide');
    expect(container!.querySelector('#e')!.getAttribute('disabled')).toBe('');

    await click('#show');

    expect(disabled('#e')).toBe(true);
  });

  it('印の無い要素では、宣言が null の再評価が後から付いた disabled を消さない', async () => {
    // 仕様「DOM 書き込みの判定時点と優先実行の関係」の「積む時点で DOM を確認し、
    // 書き込みが不要なら積まない」。印を引き取る書き込みを、印の無い要素にまで
    // 積むと、実行を待つあいだに手続きのロックが付けた disabled（仕様
    // 「`data-click-no-disabled`」の「通常、`click` 手続きの実行中は起点要素に
    // `disabled` 属性が付与され」）を、あとから走る削除が消してしまう。手続きは
    // 応答を待たせた取得にし、実行中のままにする。
    let release: () => void = () => {};
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>(resolve => {
          release = () => resolve(new Response('{}', {status: 200}));
        }),
    );
    await mount(
      '<div id="st" data-bind=\'{"dis": false}\'>' +
        '<button id="b" type="button" data-click-fetch="/api/save"' +
        ` data-attr-disabled="{{dis ? 'disabled' : null}}">保存</button>` +
        '</div>',
    );
    const button = container!.querySelector('#b') as HTMLElement;
    expect(button.hasAttribute('disabled')).toBe(false);

    // 監視が属性の書き換えを取り込むときと同じ呼び出し（キューの末尾へ積まれる）。
    const reevaluation = Core.setAttribute(
      button,
      'data-attr-disabled',
      "{{dis ? 'disabled' : null}}",
      true,
    );
    button.click();
    await reevaluation;
    await waitForIdle();

    expect(button.hasAttribute('disabled')).toBe(true);
    release();
    await waitForIdle();
  });

  it('非表示のまま宣言が真になり、表示へ戻しても disabled を保つ', async () => {
    await mount(page('{"show": true, "dis": false}'));
    await click('#hide');
    await click('#hide-dis');
    expect(disabled('#t')).toBe(true);

    await click('#show');

    expect([disabled('#t'), disabled('#w')]).toEqual([true, true]);
  });
});
