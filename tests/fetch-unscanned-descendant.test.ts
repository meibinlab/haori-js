/* @vitest-environment jsdom */
/**
 * @fileoverview 取得の応答による再評価で、まだ走査していない子孫に誤った警告を出さないことの検証。
 *
 * 背景: 祖先の `data-fetch` の応答は、子孫を走査する前に届く。応答をバインドした後の
 * 再評価は、まだ走査していない子孫まで降りて評価するため、子孫が自分の
 * `data-bind` で宣言したキーを読む `data-attr-*` が、宣言を取り込む前に評価されて
 * 未解決参照になり、開発モードで「反映を見送った」警告が出ていた（報告 DH）。
 *
 * 期待値の根拠は仕様「`data-fetch`」の「未解決参照と再評価」の次の記述。
 * - 「ただし、まだ走査していない子孫の評価では、未解決参照の警告を出しません。」
 * - 「警告は、その子孫の走査での評価で出します。打ち間違えたキーのように走査の後も
 *   解決しない参照は、今までどおり警告します」
 * および仕様「`data-attr-*`」の「開発モードでは、未解決参照により反映を見送った
 * 宣言を警告します」。
 *
 * 初期表示の順（祖先の取得を始めてから子孫を走査する）を作るため、監視を始めてから
 * マークアップを差し込む（`tests/raw-expression-mixed.test.ts` と同じ組み立て）。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MockInstance} from 'vitest';
import Dev from '../src/dev';
import Env from '../src/env';
import {Observer} from '../src/observer';
import {waitForIdle} from './helpers/async';

/** テストから初期化状態を戻すための内部プロパティ */
type ObserverPrivate = {_initialized: boolean};

/** 仕様の警告の文言の先頭 */
const NOT_APPLIED = 'was not applied because the expression has';

describe('取得の応答による再評価と、まだ走査していない子孫', () => {
  let warnSpy: MockInstance<(...args: unknown[]) => void>;

  beforeEach(async () => {
    Env.setRuntime('embedded');
    Dev.set(true);
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
    document.body.innerHTML = '';
    await Observer.init();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({apiOrigin: 'https://public.example.jp'}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Dev.set(false);
    document.body.innerHTML = '';
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
  });

  /**
   * 取得を置いた要素の中へ `inner` を入れた画面を差し込み、描画を待ちます。
   *
   * @param inner `#config` の中身
   * @returns 待ち合わせの Promise
   */
  async function render(inner: string): Promise<void> {
    const host = document.createElement('div');
    host.innerHTML =
      '<div id="config" data-bind=\'{"apiOrigin":""}\' data-fetch="/cfg.json">' +
      `${inner}</div>`;
    document.body.appendChild(host);
    await waitForIdle();
    await waitForIdle();
  }

  /**
   * 「反映を見送った」警告のうち、`template` を含むものの数を返します。
   *
   * @param template 警告に含まれるテンプレート
   * @returns 回数
   */
  function notAppliedCount(template: string): number {
    return warnSpy.mock.calls.filter(args =>
      args.some(
        arg =>
          String(arg).includes(NOT_APPLIED) && String(arg).includes(template),
      ),
    ).length;
  }

  it('子孫が自分の data-bind で宣言したキーを読む data-attr-* に警告を出さない', async () => {
    await render(
      '<section data-bind=\'{"receipt":null}\'>' +
        '<p id="r" data-attr-title="{{receipt ? \'done\' : \'input\'}}">' +
        "{{receipt ? 'done' : 'input'}}</p></section>",
    );

    const p = document.getElementById('r')!;
    expect(p.getAttribute('title')).toBe('input');
    expect(p.textContent).toBe('input');
    expect(notAppliedCount('receipt ?')).toBe(0);
  });

  it('子孫の宣言した値で描き、応答の値も子孫へ届く', async () => {
    await render(
      '<section data-bind=\'{"receipt":1}\'>' +
        '<p id="r" data-attr-title="{{receipt ? \'yes\' : \'no\'}}"' +
        ' data-attr-data-origin="{{apiOrigin}}">x</p></section>',
    );

    const p = document.getElementById('r')!;
    expect(p.getAttribute('title')).toBe('yes');
    expect(p.getAttribute('data-origin')).toBe('https://public.example.jp');
    // 同じ宣言の警告は一度しか出ないため、上のテストと別のテンプレートにする。
    expect(notAppliedCount("receipt ? 'yes'")).toBe(0);
  });

  it('打ち間違えたキーは従来どおり警告する', async () => {
    await render(
      '<section data-bind=\'{"receipt":null}\'>' +
        '<p id="r" data-attr-title="{{receit.done}}">x</p></section>',
    );

    expect(notAppliedCount('receit.done')).toBe(1);
  });
});
