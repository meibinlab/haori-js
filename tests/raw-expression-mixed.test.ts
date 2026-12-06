/**
 * @fileoverview ほかの文字と混ぜた `{{{ expression }}}` の描画のテスト。
 *
 * 期待値は仕様「`{{{ expression }}}`」の次の記述から取っている。
 * - 「HTML として描くのは、1 つのテキストに `{{{ }}}` が 1 つだけあり、前後の文字が
 *   空白（スペース・タブ・改行）だけのときです。前後の空白は、描いた HTML の前後に
 *   そのまま残ります。`&nbsp;` は空白に含めません。」
 * - 「ほかの文字や別の `{{ }}`・`{{{ }}}` と同じテキストに混ぜた `{{{ }}}` は、HTML
 *   として描かず、`{{ }}` と同じく文字として描きます。このとき、コンソールにエラー
 *   「Raw expressions are not allowed in multi-content expressions.」を出します。」
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MockInstance} from 'vitest';
import Env from '../src/env';
import {Observer} from '../src/observer';
import {waitForIdle} from './helpers/async';

/** テストから初期化状態を戻すための内部プロパティ */
type ObserverPrivate = {_initialized: boolean};

/** 仕様に書かれたエラーの文言 */
const MIXED_ERROR =
  'Raw expressions are not allowed in multi-content expressions.';

describe('ほかの文字と混ぜた {{{ }}} の描画', () => {
  let errorSpy: MockInstance<(...args: unknown[]) => void>;

  beforeEach(async () => {
    Env.setRuntime('embedded');
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
    document.body.innerHTML = '';
    await Observer.init();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    document.body.innerHTML = '';
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
  });

  /**
   * `#box` に `html` をバインドした要素の中へ、`#p` の中身を差し込んで描画を待ちます。
   *
   * @param html `#box` に渡す `html` の値
   * @param inner `#p` の中身
   */
  async function render(html: string, inner: string): Promise<void> {
    const host = document.createElement('div');
    const bind = JSON.stringify({html}).replace(/'/g, '&#39;');
    host.innerHTML = `<div id="box" data-bind='${bind}'><p id="p">${inner}</p></div>`;
    document.body.appendChild(host);
    await waitForIdle();
  }

  /**
   * `#p` を返します。
   *
   * @returns `#p` の要素
   */
  function p(): HTMLElement {
    return document.getElementById('p')!;
  }

  /**
   * 仕様のエラーの文言が出た回数を返します。
   *
   * @returns 回数
   */
  function mixedErrorCount(): number {
    return errorSpy.mock.calls.filter(args =>
      args.some(arg => String(arg).includes(MIXED_ERROR)),
    ).length;
  }

  it('文字と混ぜた {{{ }}} は文字として描き、エラーを出す（回帰）', async () => {
    await render('<strong>太字</strong>', '本文 {{{html}}}');
    expect(p().querySelector('strong')).toBeNull();
    expect(p().textContent).toBe('本文 <strong>太字</strong>');
    expect(mixedErrorCount()).toBeGreaterThan(0);
  });

  it('{{ }} と混ぜた {{{ }}} は文字として描き、img を作らない（回帰）', async () => {
    await render(
      '<img src=x onerror=window.__hit=1>',
      '本文 {{1+2}} と {{{html}}}',
    );
    expect(p().querySelector('img')).toBeNull();
    expect(p().textContent).toBe(
      '本文 3 と <img src=x onerror=window.__hit=1>',
    );
    expect(mixedErrorCount()).toBeGreaterThan(0);
  });

  it('{{{ }}} を 2 つ並べたテキストは文字として描く（回帰）', async () => {
    await render('<b>x</b>', '{{{html}}}{{{html}}}');
    expect(p().querySelector('b')).toBeNull();
    expect(p().textContent).toBe('<b>x</b><b>x</b>');
    expect(mixedErrorCount()).toBeGreaterThan(0);
  });

  it('前後が &nbsp; の {{{ }}} は文字として描く（回帰）', async () => {
    await render('<b>x</b>', '&nbsp;{{{html}}}');
    expect(p().querySelector('b')).toBeNull();
    expect(p().textContent).toBe(' <b>x</b>');
    expect(mixedErrorCount()).toBeGreaterThan(0);
  });

  it('前後が空白と改行だけの {{{ }}} は HTML として描き、エラーを出さない（回帰）', async () => {
    await render('<strong>太字</strong>', '\n  \t{{{html}}}\n  ');
    expect(p().querySelector('strong')?.textContent).toBe('太字');
    expect(p().innerHTML).toBe('\n  \t<strong>太字</strong>\n  ');
    expect(mixedErrorCount()).toBe(0);
  });

  it('前後が \\r と \\f だけの {{{ }}} も HTML として描く', async () => {
    // HTML の解析は \r を \n に直すため、文字のノードを直接作って差し込む。
    const host = document.createElement('div');
    host.setAttribute('data-bind', JSON.stringify({html: '<b>x</b>'}));
    const para = document.createElement('p');
    para.id = 'p';
    para.appendChild(document.createTextNode('\r\f{{{html}}}\f\r'));
    host.appendChild(para);
    document.body.appendChild(host);
    await waitForIdle();
    expect(p().querySelector('b')?.textContent).toBe('x');
    expect(mixedErrorCount()).toBe(0);
  });

  it('前後が空白だけの {{ }} は、これまでどおり文字として描く', async () => {
    await render('<b>x</b>', '\n  {{html}}\n  ');
    expect(p().querySelector('b')).toBeNull();
    expect(p().textContent).toBe('\n  <b>x</b>\n  ');
  });

  it('{{{ }}} だけのテキストは HTML として描き、エラーを出さない', async () => {
    await render('<strong>太字</strong>', '{{{html}}}');
    expect(p().innerHTML).toBe('<strong>太字</strong>');
    expect(mixedErrorCount()).toBe(0);
  });
});
