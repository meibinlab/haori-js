/* @vitest-environment jsdom */
/**
 * @fileoverview 取得を置いた要素の子孫が、走査の前から取得の状態で描かれることの検証。
 *
 * 背景: 0.77.2 で、取得の応答による再評価を「まだ走査を始めていない子孫」へ降ろさない
 * ようにした（報告 DH の警告を消すため）。その結果、子孫の描画が応答の後の走査まで
 * 遅れ、`data-fetch-state` で注入した `_fetch.error` を読む子孫の `data-if` が、
 * 取得の失敗で偽から真へ変わっても `data-load-*` を実行しなくなった。
 * 同じ原因の `<select>` の選択の不具合は jsdom では再現しないため、
 * `playwright/fetch-descendant-render-before-scan.spec.cjs` で確かめる。
 *
 * 期待値の根拠は、仕様「`data-fetch`」の「未解決参照と再評価」の「応答を待つあいだも、
 * 子孫は描画します」と、仕様「イベント属性」の「`load` は `data-if` による表示でも
 * 発火します」。
 *
 * 初期表示の順（祖先の取得を始めてから子孫を走査する）を作るため、監視を始めてから
 * マークアップを差し込む（`tests/fetch-unscanned-descendant.test.ts` と同じ組み立て）。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Env from '../src/env';
import {Observer} from '../src/observer';
import {waitForIdle} from './helpers/async';

/** テストから初期化状態を戻すための内部プロパティ */
type ObserverPrivate = {_initialized: boolean};

describe('取得を置いた要素の子孫の、走査の前の描画', () => {
  beforeEach(async () => {
    Env.setRuntime('embedded');
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
    document.body.innerHTML = '';
    await Observer.init();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
  });

  /**
   * 取得の応答を差し替え、`markup` を差し込んで描画を待ちます。
   *
   * @param status 応答のステータス
   * @param body 応答の本文
   * @param markup 差し込むマークアップ
   * @returns 待ち合わせの Promise
   */
  async function render(
    status: number,
    body: unknown,
    markup: string,
  ): Promise<void> {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: {'Content-Type': 'application/json'},
        }),
    );
    const host = document.createElement('div');
    host.innerHTML = markup;
    document.body.appendChild(host);
    for (let i = 0; i < 4; i++) {
      await waitForIdle();
    }
  }

  it('取得の失敗で真になる子孫の data-if が data-load-* を実行する', async () => {
    await render(
      500,
      {message: 'x'},
      '<div data-fetch="/zzerr.json" data-fetch-state data-fetch-error-no-message>' +
        '<span hidden data-if="!!_fetch.error" data-load-data="r=fired"' +
        ' data-load-bind="#o"></span></div><p id="o">{{r}}</p>',
    );

    expect(document.getElementById('o')!.textContent).toBe('fired');
  });
});
