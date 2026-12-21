/* @vitest-environment jsdom */
/**
 * @fileoverview フォームの複製を外すときに、関係のない欄の編集の印を残すことの検証。
 *
 * 背景: 名前を持つ欄へ入力すると、双方向コミットがフォーム自身のバインドデータへ
 * 値の複製を作る。祖先がそのキーの値を変えると複製を外すが、0.76.0 までは外す処理が
 * フォームの配下すべての編集の印を解いていた。そのため、ラジオで `mode` を切り替える
 * と、`detail` しか参照しない宛名の欄まで元の値へ戻った。
 *
 * 期待値の根拠は仕様「ユーザー編集と宣言バインドの権威」の次の記述。
 * - 「取得の応答で値が決まる欄: 応答の反映が印を解除するのは、その応答で値が決まる
 *   欄だけです。値が決まるのは、宣言バインドがその応答のキーを参照する欄です」
 * - 同節の「双方向コミットがフォームに作った複製（…）は除く理由になりません。応答が
 *   そのキーの値を変えると複製は外れ、その名前は応答の値を指すためです。外れるキーと
 *   関係のない欄の印は、複製が外れても残ります」
 * - 同節の表「取得を伴わない `data-{event}-data` の `data-{event}-bind` での反映」の
 *   「応答の反映と同じです」
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import PollObserver from '../src/poll';
import {waitForCondition, waitForIdle} from './helpers/async';

describe('フォームの複製を外すときの編集の印', () => {
  let container: HTMLElement | null = null;

  beforeEach(async () => {
    vi.restoreAllMocks();
    Dev.set(false);
    Env.setRuntime('embedded');
    await import('../src/observer');
  });

  afterEach(() => {
    PollObserver.disconnectAll();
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
   * id から要素を取得します。
   *
   * @param id 要素の id
   * @returns 要素
   */
  const byId = <T extends HTMLElement>(id: string): T =>
    document.getElementById(id) as T;

  /**
   * 要素をクリックし、処理が落ち着くまで待ちます。
   *
   * @param id クリックする要素の id
   * @returns 待ち合わせの Promise
   */
  const click = async (id: string): Promise<void> => {
    byId(id).click();
    await waitForIdle();
  };

  /**
   * 利用者の入力を模して値を書き換え、フォーカスを外して確定します。
   *
   * @param input 入力欄
   * @param value 入れる値
   * @returns 待ち合わせの Promise
   */
  const edit = async (
    input: HTMLInputElement,
    value: string,
  ): Promise<void> => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    await waitForIdle();
    input.blur();
    input.dispatchEvent(new Event('change', {bubbles: true}));
    await waitForIdle();
  };

  /**
   * ラジオボタンを利用者が選んだように選び、`change` を起こします。
   *
   * @param id ラジオボタンの id
   * @returns 待ち合わせの Promise
   */
  const choose = async (id: string): Promise<void> => {
    const radio = byId<HTMLInputElement>(id);
    radio.checked = true;
    radio.dispatchEvent(new Event('input', {bubbles: true}));
    radio.dispatchEvent(new Event('change', {bubbles: true}));
    await waitForIdle();
  };

  /** `mode` だけを反映する、取得を伴わない宣言 */
  const CLICK_DATA = 'data-click-data=\'{"mode":"manual"}\'';

  /** 報告の構成。宛名の欄は `detail` だけを参照し、ラジオは `mode` を持つ。 */
  const html = (supply: string): string => `
    <div id="state" data-bind='{}'>
      <form id="f">
        <input id="n" name="invoiceName" data-attr-value="{{detail?.invoiceName || ''}}">
        <input id="memo" name="memo" data-attr-value="{{mode}}">
        <input type="radio" id="m1" name="mode" value="auto">
        <input type="radio" id="m2" name="mode" value="manual">
        <button id="b2" type="button" ${supply} data-click-bind="#state" data-click-bind-merge>b2</button>
      </form>
      <button id="open" type="button"
        data-click-data='{"detail":{"id":5100,"invoiceName":"元の宛名"},"mode":"auto"}'
        data-click-bind="#state" data-click-bind-merge>open</button>
    </div>`;

  /**
   * 開いて宛名を直し、ラジオで `mode` をフォームへ複製した状態にします。
   *
   * @returns 待ち合わせの Promise
   */
  const prepare = async (): Promise<void> => {
    await click('open');
    expect(byId<HTMLInputElement>('n').value).toBe('元の宛名');
    await edit(byId<HTMLInputElement>('n'), '直した');
    await edit(byId<HTMLInputElement>('memo'), '手で書いた');
    await choose('m1');
  };

  it('取得を伴わない反映で mode を変えても、detail だけを参照する欄の編集は残る', async () => {
    await mount(html(CLICK_DATA));
    await prepare();
    await click('b2');
    expect(byId<HTMLInputElement>('n').value).toBe('直した');
  });

  it('取得の応答で mode を変えても、detail だけを参照する欄の編集は残る', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({mode: 'manual'}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        }),
    );
    await mount(html('data-click-fetch="/api/mode"'));
    await prepare();
    await click('b2');
    expect(byId<HTMLInputElement>('n').value).toBe('直した');
  });

  it('data-{event}-bind-arg で mode へ反映しても、外れるキーを参照する欄だけが反映した値になる', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify('manual'), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        }),
    );
    await mount(
      html('data-click-fetch="/api/mode" data-click-bind-arg="mode"'),
    );
    await prepare();
    await click('b2');
    expect(byId<HTMLInputElement>('n').value).toBe('直した');
    expect(byId<HTMLInputElement>('memo').value).toBe('manual');
  });

  it('data-poll の応答で mode が変わっても、mode を参照する欄の編集は残る', async () => {
    // 仕様「ユーザー編集と宣言バインドの権威」の「`data-poll` の応答反映。利用者が
    // 要求していない自動取得なので、これまでの編集をすべて応答の上へ載せ直します
    // （編集が残ります。…）」。
    let reply: Record<string, unknown> = {};
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(reply), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        }),
    );
    await mount(html(''));
    const poller = document.createElement('div');
    poller.setAttribute('data-poll-fetch', '/api/mode');
    poller.setAttribute('data-poll-interval', '100');
    poller.setAttribute('data-poll-bind', '#state');
    poller.setAttribute('data-poll-bind-merge', '');
    container!.appendChild(poller);
    await Core.scan(poller);
    PollObserver.syncTree(container!);
    await prepare();
    reply = {mode: 'manual'};
    await waitForCondition(
      () =>
        byId('state').getAttribute('data-bind')?.includes('manual') ?? false,
      {description: 'poll bind', maxAttempts: 40, delayMs: 50},
    );
    await waitForIdle();
    expect(byId<HTMLInputElement>('memo').value).toBe('手で書いた');
  });

  it('双方向コミットで mode が変わっても、mode を参照する欄の編集は残る', async () => {
    // 仕様「ユーザー編集と宣言バインドの権威」の「次の更新は「値の供給」ではない
    // ため、印を解除しません」の「`change` / `input` による双方向バインディングの
    // コミット。フェッチを伴わない `data-{event}-bind` でバインド先を明示した場合も
    // 含みます」。
    await mount(`
      <div id="state" data-bind='{}'>
        <form id="f">
          <input id="memo" name="memo" data-attr-value="{{mode}}">
          <input type="radio" id="m1" name="mode" value="auto">
          <input type="radio" id="m2" name="mode" value="manual"
            data-change-bind="#state" data-change-bind-merge>
        </form>
        <button id="open" type="button" data-click-data='{"mode":"auto"}'
          data-click-bind="#state" data-click-bind-merge>open</button>
      </div>`);
    await click('open');
    await edit(byId<HTMLInputElement>('memo'), '手で書いた');
    await choose('m1');
    await choose('m2');
    expect(byId<HTMLInputElement>('memo').value).toBe('手で書いた');
  });

  it('外れるキーを参照する欄は、編集していても反映した値になる', async () => {
    await mount(html(CLICK_DATA));
    await prepare();
    await click('b2');
    expect(byId<HTMLInputElement>('memo').value).toBe('manual');
  });
});
