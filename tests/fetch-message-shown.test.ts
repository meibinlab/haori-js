/* @vitest-environment jsdom */
/**
 * @fileoverview 失敗の文言を自動表示したか（`_fetch.messageShown`）。
 *
 * 背景: 問い合わせの画面は、本文を読めないとき（CORS で本文が見えないなど）のために
 * 固定の文言を置いている。5xx では Haori が本文の文言を自動表示するため、ほぼ同じ文が
 * 2 つ並んでいた。注入先を複数の手続きで共有し、一部の手続きだけが
 * `data-{event}-error-no-message` で自動表示を止めているため、`responseMessage` の
 * 有無では「実際に表示したか」を書き分けられなかった。
 *
 * 期待値の根拠は仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
 * 「自動表示したか（`messageShown`）」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import Fragment from '../src/fragment';
import Log from '../src/log';
import {waitForCondition, waitForIdle} from './helpers/async';

/** 返す応答（`'network'` は通信の例外） */
type Reply =
  | {status: number; body: string; type?: string; statusText?: string}
  | 'network';

/** 注入された `_fetch` のうち、ここで確かめるキー */
type FetchState = {
  status: string;
  messageShown?: boolean;
};

/** 問い合わせの画面の固定の文言 */
const FIXED = '通信できませんでした。';

describe('失敗の文言を自動表示したか（_fetch.messageShown）', () => {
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
   * @param replies 返す応答。最後の応答は以後の呼び出しでも返す
   * @returns フェッチのスパイ
   */
  const stubFetch = (...replies: Reply[]) => {
    let index = 0;
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const reply = replies[Math.min(index, replies.length - 1)];
      index += 1;
      if (reply === 'network') {
        throw new TypeError('Failed to fetch');
      }
      return new Response(reply.body === '' ? null : reply.body, {
        status: reply.status,
        statusText: reply.statusText ?? '',
        headers: {'Content-Type': reply.type ?? 'text/plain'},
      });
    });
  };

  /**
   * HTML をマウントして走査し、落ち着くまで待ちます。
   *
   * @param html マウントする HTML 文字列
   * @returns 待ち合わせの Promise
   */
  const mount = async (html: string): Promise<void> => {
    container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    await Core.scan(container);
    await waitForIdle();
  };

  /**
   * 指定した要素をクリックし、処理が落ち着くまで待ちます。
   *
   * @param selector クリックする要素のセレクタ
   * @returns 待ち合わせの Promise
   */
  const clickAndSettle = async (selector: string): Promise<void> => {
    (container!.querySelector(selector) as HTMLElement).click();
    await waitForIdle();
  };

  /**
   * 指定した要素へ注入された `_fetch` を返します。
   *
   * @param selector 注入先のセレクタ
   * @returns 注入された `_fetch`
   */
  const fetchState = (selector: string): FetchState | undefined =>
    (
      Fragment.get(
        container!.querySelector(selector) as HTMLElement,
      ).getBindingData() as {_fetch?: FetchState}
    )._fetch;

  /**
   * 表示された失敗のメッセージ（`data-message` 属性の値）を返します。
   *
   * @returns 表示された文言
   */
  const shownMessages = (): string[] =>
    Array.from(document.querySelectorAll('[data-message]')).map(
      element => element.getAttribute('data-message') ?? '',
    );

  /** 送信ボタン（属性は差し込む）。注入先は自要素 */
  const sendButton = (extra = ''): string =>
    '<form><button id="send" type="button" data-click-fetch="/api/send"' +
    ` data-click-fetch-state${extra}>送信</button></form>`;

  describe('HTTP エラー応答', () => {
    it('本文の文言を自動表示したときは true', async () => {
      // 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の「HTTP エラー応答
      // （4xx/5xx）で、本文の文言…を表示した場合」。
      stubFetch({status: 503, body: 'しばらく経ってからお試しください。'});
      await mount(sendButton());

      await clickAndSettle('#send');

      expect(shownMessages()).toEqual(['しばらく経ってからお試しください。']);
      expect(fetchState('#send')).toMatchObject({
        status: 'error',
        messageShown: true,
      });
    });

    it('文言が無く、ステータスを自動表示したときも true', async () => {
      // 同節の「文言が無い場合の `${status} ${statusText}` を表示した場合」。
      stubFetch({status: 500, statusText: 'Internal Server Error', body: ''});
      await mount(sendButton());

      await clickAndSettle('#send');

      expect(shownMessages()).toEqual(['500 Internal Server Error']);
      expect(fetchState('#send')?.messageShown).toBe(true);
    });

    it('data-{event}-error-no-message で表示を止めたときは false', async () => {
      // 同節の「`data-{event}-error-no-message` で表示を止めた場合」。
      stubFetch({status: 503, body: 'しばらく経ってからお試しください。'});
      await mount(sendButton(' data-click-error-no-message'));

      await clickAndSettle('#send');

      expect(shownMessages()).toEqual([]);
      expect(fetchState('#send')).toMatchObject({
        status: 'error',
        messageShown: false,
      });
    });

    it('ステータスごとの組で表示を止めたときは false、ほかのステータスでは true', async () => {
      // 同節の「ステータスごとの組の `-error-{ステータス}-no-message` も同じです」。
      stubFetch({status: 503, body: '停止中'}, {status: 500, body: '障害'});
      await mount(sendButton(' data-click-error-503-no-message'));

      await clickAndSettle('#send');
      expect(fetchState('#send')?.messageShown).toBe(false);

      await clickAndSettle('#send');
      expect(shownMessages()).toEqual(['障害']);
      expect(fetchState('#send')?.messageShown).toBe(true);
    });

    it('data-{event}-error-bind で本文をバインドしたときは false', async () => {
      // 同節の「`data-{event}-error-bind` で、表示する代わりに本文をバインドした場合」。
      stubFetch({
        status: 400,
        type: 'application/json',
        body: JSON.stringify({message: '入力に誤りがあります。'}),
      });
      await mount(sendButton(' data-click-error-bind'));

      await clickAndSettle('#send');

      expect(shownMessages()).toEqual([]);
      expect(fetchState('#send')).toMatchObject({
        status: 'error',
        messageShown: false,
      });
    });

    it('非イベントの data-fetch でも、表示したときは true、止めたときは false', async () => {
      // 同節の「非イベントの `data-fetch-error-no-message`…も同じです」。
      stubFetch({status: 500, body: '障害'});
      await mount(
        '<div id="shown" data-fetch="/api/a" data-fetch-state></div>',
      );
      expect(fetchState('#shown')?.messageShown).toBe(true);

      container!.remove();
      await mount(
        '<div id="hidden" data-fetch="/api/a" data-fetch-state' +
          ' data-fetch-error-no-message></div>',
      );
      expect(fetchState('#hidden')).toMatchObject({
        status: 'error',
        messageShown: false,
      });
    });
  });

  describe('HTTP エラー以外の状態', () => {
    it('通信の例外では false', async () => {
      // 同節の「ネットワーク断などの例外（自動表示を行いません）」。
      vi.spyOn(Log, 'error').mockImplementation(() => undefined);
      stubFetch('network');
      await mount(sendButton());

      await clickAndSettle('#send');

      expect(fetchState('#send')).toMatchObject({
        status: 'error',
        messageShown: false,
      });
    });

    it('表示した失敗の後に成功すると false に戻る', async () => {
      // 同節の「`loading` / `success` の状態」。
      stubFetch({status: 500, body: '障害'}, {status: 200, body: ''});
      await mount(sendButton());
      await clickAndSettle('#send');
      expect(fetchState('#send')?.messageShown).toBe(true);

      await clickAndSettle('#send');

      expect(fetchState('#send')).toMatchObject({
        status: 'success',
        messageShown: false,
      });
    });

    it('表示した失敗の後の取得の開始時（loading）は false', async () => {
      // 同節の「`loading` / `success` の状態」。
      let release: (response: Response) => void = () => undefined;
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('障害', {status: 500}))
        .mockImplementationOnce(
          () => new Promise<Response>(resolve => (release = resolve)),
        );
      await mount(sendButton());
      await clickAndSettle('#send');
      expect(fetchState('#send')?.messageShown).toBe(true);

      (container!.querySelector('#send') as HTMLElement).click();
      await waitForCondition(() => fetchState('#send')?.status === 'loading', {
        description: '2 回目の取得の開始',
      });

      expect(fetchState('#send')?.messageShown).toBe(false);
      release(new Response('', {status: 200}));
      await waitForIdle();
    });
  });

  describe('ダウンロードの保存の失敗', () => {
    beforeEach(() => {
      vi.spyOn(Log, 'error').mockImplementation(() => undefined);
      // 本文を読み終える前に接続が切れた応答（2xx）を返す。
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
        const failing = {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers(),
          blob: () => Promise.reject(new Error('切断されました')),
          text: () => Promise.resolve(''),
        };
        return Promise.resolve(failing as unknown as Response);
      });
    });

    /** 出力ボタン（属性は差し込む） */
    const exportButton = (extra = ''): string =>
      '<button id="export" data-click-fetch="/api/export"' +
      ' data-click-fetch-download="customers.csv" data-click-fetch-state' +
      `${extra}>出力</button>`;

    it('保存の失敗を自動表示したときは true', async () => {
      // 同節の「ダウンロードの保存の失敗で、`ファイルを保存できませんでした` を
      // 表示した場合」。
      await mount(exportButton());

      await clickAndSettle('#export');

      expect(shownMessages()).toEqual(['ファイルを保存できませんでした']);
      expect(fetchState('#export')).toMatchObject({
        status: 'error',
        messageShown: true,
      });
    });

    it('data-{event}-error-no-message で表示を止めたときは false', async () => {
      // 同節の「`data-{event}-error-no-message` で表示を止めた場合」。
      await mount(exportButton(' data-click-error-no-message'));

      await clickAndSettle('#export');

      expect(shownMessages()).toEqual([]);
      expect(fetchState('#export')).toMatchObject({
        status: 'error',
        messageShown: false,
      });
    });
  });

  describe('注入先を共有する画面の固定の文言', () => {
    /**
     * 問い合わせの画面。送信は自動表示し、選択肢は自動表示を止める。2 つの手続きは
     * 注入先 `#state` を共有し、固定の文言は自動表示しなかったときだけ出す。
     */
    const chat =
      '<form id="state">' +
      `<p id="fixed" data-if="!!(_fetch?.error && !_fetch?.messageShown)">${FIXED}</p>` +
      '<button id="send" type="button" data-click-fetch="/api/send"' +
      ' data-click-fetch-state="#state">送信</button>' +
      '<button id="choice" type="button" data-click-fetch="/api/choice"' +
      ' data-click-fetch-state="#state" data-click-error-no-message>選ぶ</button>' +
      '</form>';

    /**
     * 固定の文言が表示されているかを返します。
     *
     * @returns 表示されていれば true
     */
    const fixedShown = (): boolean => {
      const fixed = container!.querySelector('#fixed') as HTMLElement | null;
      return fixed !== null && fixed.style.display !== 'none';
    };

    it('自動表示した 5xx では固定の文言を出さず、止めた 5xx では出す', async () => {
      // 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の「画面に置いた
      // 固定の文言を、Haori が失敗の文言を自動表示したときだけ隠すためのキー」。
      stubFetch({status: 503, body: 'しばらく経ってからお試しください。'});
      await mount(chat);
      expect(fixedShown()).toBe(false);

      await clickAndSettle('#send');
      expect(shownMessages()).toEqual(['しばらく経ってからお試しください。']);
      expect(fixedShown()).toBe(false);

      await clickAndSettle('#choice');
      expect(shownMessages()).toEqual([]);
      expect(fixedShown()).toBe(true);
    });
  });
});
