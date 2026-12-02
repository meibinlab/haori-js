/* @vitest-environment jsdom */
/**
 * @fileoverview 手続きが押した時点や使用する直前に評価し直す属性を、描画のときには
 * 警告しないことの検証。
 *
 * 背景: `data-click-clipboard="{{dialog?.id}}"` を、`dialog` がまだ無い画面に置くと、
 * 描画のときの評価で「Attribute … was not applied」の警告が出ていた。値は押した時点で
 * 評価するため、押す前にキーが無いのは正常である。表の属性（`data-click-toast` など）
 * も同じだった。
 *
 * 警告と未解決参照の診断は、モジュールの中で共有する状態から出ます。同じ宣言・同じ
 * キーは一度だけ報告されるため、テストごとに別の名前を使います。
 *
 * 期待値の根拠は仕様「`data-attr-*`」、仕様「未解決参照の診断」、仕様「バインド後に
 * 実行するアクションの評価タイミング」、仕様「`data-{event}-clipboard`」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import Haori from '../src/haori';
import {waitForIdle} from './helpers/async';

describe('押した時点や使用する直前に評価し直す属性の、描画のときの警告', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let writeText: ReturnType<typeof vi.fn>;
  /** 表示したトースト（`レベル:文言`） */
  let toasts: string[] = [];
  /** テストの前の `navigator.clipboard` の記述子 */
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  beforeEach(async () => {
    vi.restoreAllMocks();
    Dev.enable();
    Env.setStrictBind(false);
    Env.setRuntime('embedded');
    toasts = [];
    await import('../src/observer');
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Haori, 'toast').mockImplementation(async (message, level) => {
      toasts.push(`${level}:${message}`);
    });
    writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: {writeText},
      configurable: true,
    });
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (original) {
      Object.defineProperty(navigator, 'clipboard', original);
    } else {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
    document.body.innerHTML = '';
    Dev.enable();
  });

  /**
   * 出力された警告の文言を返します。
   *
   * @returns 警告の文言
   */
  const warnings = (): string[] =>
    (warn.mock.calls as unknown[][]).map(args =>
      args.map(arg => String(arg)).join(' '),
    );

  /**
   * 反映を見送った警告のうち、文言を含むものを返します。
   *
   * @param text 警告に含まれる文言（属性名やテンプレート）
   * @returns 該当する警告
   */
  const notAppliedWarnings = (text: string): string[] =>
    warnings().filter(
      message => message.includes('was not applied') && message.includes(text),
    );

  /**
   * 「一度も供給されなかった」と報告された警告のうち、キー名を含むものを返します。
   *
   * @param name キー名
   * @returns 該当する警告
   */
  const neverProvidedWarnings = (name: string): string[] =>
    warnings().filter(
      message =>
        message.includes('were never provided') && message.includes(name),
    );

  /**
   * 描画して落ち着くまで待ちます。
   *
   * @param html 描画する HTML
   * @returns 落ち着いたら解決する Promise
   */
  const render = async (html: string): Promise<void> => {
    // 走査は呼び出しごとに新しい要素から始める（走査済みの `body` の中身を
    // 差し替えても、フラグメントは作り直されない）。
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.appendChild(root);
    await Core.scan(root);
    await waitForIdle();
  };

  /**
   * 要素をクリックして落ち着くまで待ちます。
   *
   * @param id 要素の id
   * @returns 落ち着いたら解決する Promise
   */
  const click = async (id: string): Promise<void> => {
    (document.getElementById(id) as HTMLElement).click();
    await waitForIdle();
    await waitForIdle();
  };

  it('data-click-clipboard は、描画のときにキーが無くても反映を見送った警告を出さない', async () => {
    // 仕様「`data-attr-*`」の「`data-click-clipboard="{{dialog?.id}}"` は、押す前に
    // `dialog` が無くても警告しません」
    await render(
      `<button id="a" type="button" data-click-clipboard="{{dialogA?.id}}">copy</button>`,
    );
    expect(notAppliedWarnings('dialogA')).toEqual([]);
  });

  it('data-click-clipboard は、描画のときの評価を未解決参照の診断に記録しない', async () => {
    // 仕様「未解決参照の診断」の「`data-{event}-clipboard` の、描画のときの評価」
    // 「押した時点の評価だけを診断します」
    await render(
      `<button id="b" type="button" data-click-clipboard="{{clipKeyB}}">copy</button>`,
    );
    await waitForIdle();
    expect(neverProvidedWarnings('clipKeyB')).toEqual([]);
  });

  it('描画のときにキーが無ければ、属性はほかの属性と同じく外す', async () => {
    // 仕様「`data-attr-*`」の「属性はほかの属性と同じく外しますが」
    await render(
      `<button id="c" type="button" data-click-clipboard="{{dialogC?.id}}">copy</button>`,
    );
    expect(
      (document.getElementById('c') as HTMLElement).hasAttribute(
        'data-click-clipboard',
      ),
    ).toBe(false);
  });

  it.each([
    ['data-click-toast', '{{toastKeyD}}'],
    ['data-click-toast-level', '{{levelKeyD}}'],
    [
      'data-click-error-toast',
      '{{_fetch.statusCode === 202 ? errKeyD : null}}',
    ],
    ['data-click-redirect', '{{redirectKeyD}}'],
    ['data-click-clipboard-error-toast', '{{clipErrKeyD}}'],
  ])(
    '表の属性 %s は、描画のときに反映を見送った警告を出さない',
    async (name, template) => {
      // 仕様「バインド後に実行するアクションの評価タイミング」の「描画のときに
      // 未解決参照で属性を外しても、反映を見送った警告（`data-attr-*`）は出しません」
      await render(
        `<button type="button" data-click-fetch="x.json" ${name}="${template}">b</button>`,
      );
      expect(notAppliedWarnings(`${name}="`)).toEqual([]);
    },
  );

  it('押した時点や使用する直前に評価し直さない属性は、これまでどおり警告する', async () => {
    // 仕様「`data-attr-*`」の「`{{...}}` を書いたすべての通常属性（`data-*` や
    // 真偽属性を含む）が対象です」
    await render(
      `<button type="button" data-note="{{plainKeyE}}" data-click-confirm="{{confirmKeyE}}">e</button>`,
    );
    expect(notAppliedWarnings('plainKeyE')).toHaveLength(1);
    expect(notAppliedWarnings('confirmKeyE')).toHaveLength(1);
  });

  it('キーを入れてから押すと、その値を書いてトーストを出す', async () => {
    // 仕様「`data-{event}-clipboard`」の「書く値: 押した時点で評価し」
    await render(`
<div id="stF" data-bind='{"other": 1}'>
  <button id="setF" type="button" data-click-data='{"dialogF": {"id": "000000000001"}}'
    data-click-bind="#stF" data-click-bind-merge>open</button>
  <button id="copyF" type="button" data-click-clipboard="{{dialogF?.id}}"
    data-click-toast="copied">copy</button>
</div>`);
    await click('setF');
    await click('copyF');
    expect(writeText).toHaveBeenCalledWith('000000000001');
    expect(toasts).toEqual(['info:copied']);
    expect(notAppliedWarnings('dialogF')).toEqual([]);
  });

  it('キーが無いまま押すと、書かずに clipboard-error-toast を出し、押した時点の評価を診断する', async () => {
    // 仕様「`data-{event}-clipboard`」の「評価した値が空文字の場合と、未解決参照を
    // 含む場合」は書かずに止め、「`data-{event}-clipboard-error-toast` を宣言すると…
    // その文言のトーストを表示します」。「押した時点の評価だけを未解決参照の診断の
    // 対象にします」
    await render(
      `<button id="g" type="button" data-click-clipboard="{{clipTypoG}}"
        data-click-toast="copied" data-click-clipboard-error-toast="failed">copy</button>`,
    );
    await click('g');
    expect(writeText).not.toHaveBeenCalled();
    expect(toasts).toEqual(['info:failed']);
    expect(neverProvidedWarnings('clipTypoG')).toHaveLength(1);
  });
});
