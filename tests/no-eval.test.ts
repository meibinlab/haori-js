/* @vitest-environment jsdom */
/**
 * @fileoverview 配下を式として評価しない宣言（`data-no-eval`）の検証。
 *
 * 背景: サーバ側のテンプレートで利用者の入力（タイトル・本文）を HTML として
 * エスケープして差し込み、同じページで Haori を読み込むと、入力に含まれる
 * `{{ }}`・`{{{ }}}` が式として評価される。HTML のエスケープは式のエスケープ
 * ではないため、`{{{'<img src=x onerror=…>'}}}` と書かれると HTML として
 * 差し込まれる。
 *
 * 期待値の根拠は仕様「`data-no-eval`」。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Enhance from '../src/enhance';
import Env from '../src/env';
import Haori from '../src/haori';
import IntersectObserver from '../src/intersect';
import Log from '../src/log';
import PollObserver from '../src/poll';
import {waitForIdle} from './helpers/async';

describe('配下を式として評価しない宣言（data-no-eval）', () => {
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
   * 要素を取得します。
   *
   * @param selector セレクタ
   * @returns 要素
   */
  const $ = (selector: string): HTMLElement =>
    container!.querySelector(selector) as HTMLElement;

  /**
   * 成功の応答を返すフェッチのスパイを設定します。
   *
   * @returns フェッチのスパイ
   */
  const stubFetch = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response('{}', {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        }),
    );

  /**
   * 要素をクリックし、処理が落ち着くまで待ちます。
   *
   * @param selector クリックする要素のセレクタ
   * @returns 待ち合わせの Promise
   */
  const clickAndSettle = async (selector: string): Promise<void> => {
    $(selector).click();
    await waitForIdle();
    await waitForIdle();
  };

  describe('文字と属性値', () => {
    it('配下の {{ }} と {{{ }}} を書かれたとおりに残す', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫の、文字と属性値にある
      // `{{ }}`・`{{{ }}}` を評価しません。書かれたとおりに残します」。
      await mount(
        `<div data-bind='{"name":"太郎"}'>` +
          '<p id="outer">{{name}}</p>' +
          '<div id="slot" data-no-eval>' +
          `<p id="text">{{name}}</p><p id="raw">{{{'&lt;b&gt;x&lt;/b&gt;'}}}</p>` +
          '</div></div>',
      );

      expect($('#outer').textContent).toBe('太郎');
      expect($('#text').textContent).toBe('{{name}}');
      expect($('#raw').textContent).toBe(`{{{'<b>x</b>'}}}`);
      expect($('#raw').querySelector('b')).toBeNull();
    });

    it('宣言した要素自身と子孫の属性値の {{ }} を残す', async () => {
      await mount(
        `<div data-bind='{"name":"太郎"}'>` +
          '<div id="slot" data-no-eval title="{{name}}">' +
          '<a id="link" href="/x/{{name}}" title="{{name}}">本文</a>' +
          '</div></div>',
      );

      expect($('#slot').getAttribute('title')).toBe('{{name}}');
      expect($('#link').getAttribute('title')).toBe('{{name}}');
      expect($('#link').getAttribute('href')).toBe('/x/{{name}}');
    });

    it('開発モードでも警告を出さない', async () => {
      // 仕様「`data-no-eval`」の「開発モードの警告を出しません」。
      Dev.set(true);
      const warn = vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
      const error = vi.spyOn(Log, 'error').mockImplementation(() => undefined);

      await mount(
        `<div data-bind='{"name":"太郎"}'>` +
          '<div data-no-eval title="{{missing.x}}">' +
          '<p>{{missing.y}}</p><p data-if="missing.z">本文</p>' +
          '<p>{{ ( }}</p></div></div>',
      );

      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });
  });

  describe('配下の宣言', () => {
    it('配下の data-bind・data-if・data-each は働かない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      await mount(
        `<div data-bind='{"items":[1,2]}'>` +
          `<div id="slot" data-no-eval data-if="false">` +
          `<p id="bind" data-bind='{"x":1}'>{{x}}</p>` +
          '<p id="if" data-if="false">隠れない</p>' +
          '<ul data-each="items"><li class="row">{{item}}</li></ul>' +
          '</div></div>',
      );

      expect($('#slot').style.display).toBe('');
      expect($('#slot').hasAttribute('data-if-false')).toBe(false);
      expect($('#if').style.display).toBe('');
      expect($('#if').hasAttribute('data-if-false')).toBe(false);
      expect($('#bind').textContent).toBe('{{x}}');
      expect(container!.querySelectorAll('.row')).toHaveLength(1);
      expect($('.row').textContent).toBe('{{item}}');
    });

    it('配下の data-click-* は働かない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const fetch = stubFetch();
      await mount(
        '<div data-no-eval>' +
          '<button id="inner" type="button" data-click-fetch="/api/x">押す</button>' +
          '</div>',
      );

      await clickAndSettle('#inner');

      expect(fetch).not.toHaveBeenCalled();
    });

    it('配下を押すと、外側の data-click-* が働く', async () => {
      // 仕様「`data-no-eval`」の「配下で起きたクリックは、宣言した要素の外側にある
      // `data-click-*` へ届きます」。
      const fetch = stubFetch();
      await mount(
        '<a id="outer" data-click-fetch="/api/outer">' +
          '<span data-no-eval>' +
          '<i data-click-fetch="/api/inner"><b id="inner">{{title}}</b></i>' +
          '</span></a>',
      );
      // 読み込みの後の監視の同期（画面に入ったときの処理など）は、配下の要素にも
      // 内部の状態を作る。それでも外側へ届くことを確かめる。
      IntersectObserver.syncTree(container!);

      await clickAndSettle('#inner');

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(String(fetch.mock.calls[0][0])).toContain('/api/outer');
    });

    it('配下の入力欄の data-change-* は働かない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const fetch = stubFetch();
      // change は起きた要素だけが対象で、祖先へは届かない（外側の宣言も動かない）。
      await mount(
        '<div data-change-fetch="/api/outer"><div data-no-eval>' +
          '<input id="inner" data-change-fetch="/api/x" data-change-prevent>' +
          '</div></div>',
      );
      IntersectObserver.syncTree(container!);

      const input = $('#inner') as HTMLInputElement;
      input.value = '入力';
      const event = new Event('change', {bubbles: true, cancelable: true});
      input.dispatchEvent(event);
      await waitForIdle();
      await waitForIdle();

      expect(fetch).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it('配下の入力欄はフォームの値として集めない', async () => {
      // 仕様「`data-no-eval`」の「配下の入力欄はバインドせず、フォームの値として
      // 集めません」。
      const fetch = stubFetch();
      await mount(
        '<form id="f">' +
          '<input name="title" value="見出し">' +
          '<div data-no-eval><input name="body" value="本文"></div>' +
          '<button id="save" type="button" data-click-form="#f"' +
          ' data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>' +
          '</form>',
      );

      await clickAndSettle('#save');

      expect(fetch).toHaveBeenCalledTimes(1);
      const init = fetch.mock.calls[0][1] as RequestInit;
      expect(JSON.parse(String(init.body))).toEqual({title: '見出し'});
    });

    it('配下の入力欄の名前は、押したときの条件でバインドの値を隠さない', async () => {
      // 仕様「`data-no-eval`」の「配下の入力欄はバインドせず、フォームの値として
      // 集めません」。集めない欄は、条件の評価で収集値（空）としても扱わない。
      const fetch = stubFetch();
      await mount(
        `<form id="f" data-bind='{"body":"既定"}'>` +
          '<div data-no-eval><input name="body" value="入力"></div>' +
          '<button id="save" type="button" data-click-form="#f"' +
          ` data-click-if="body === '既定'" data-click-fetch="/api/save">保存</button>` +
          '</form>',
      );

      await clickAndSettle('#save');

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('配下の data-message-key はエラーの振り分け先にならない', async () => {
      // 仕様「`data-no-eval`」の「`data-message-key` / `data-message-key-prefix`
      // の宣言も、エラーの振り分け先になりません」。
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(JSON.stringify([{key: 'rules', message: '誤り'}]), {
            status: 400,
            headers: {'Content-Type': 'application/json'},
          }),
      );
      await mount(
        '<form id="f">' +
          '<div data-no-eval><div id="exact" data-message-key="rules"></div>' +
          '<div id="prefix" data-message-key-prefix="rules"></div></div>' +
          '<button id="save" type="button" data-click-form="#f"' +
          ' data-click-fetch="/api/save" data-click-fetch-method="POST">保存</button>' +
          '</form>',
      );

      await clickAndSettle('#save');

      expect($('#exact').hasAttribute('data-message')).toBe(false);
      expect($('#prefix').hasAttribute('data-message')).toBe(false);
      expect($('#f').getAttribute('data-message')).toBe('誤り');
    });

    it('配下の data-click-lock は、同じ名前のロックで止めない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      let resolve: (response: Response) => void = () => undefined;
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        () =>
          new Promise<Response>(done => {
            resolve = done;
          }),
      );
      await mount(
        '<button id="run" type="button" data-click-lock="save"' +
          ' data-click-fetch="/api/save">保存</button>' +
          '<div data-no-eval>' +
          '<button id="inner" type="button" data-click-lock="save">別</button>' +
          '</div>',
      );

      $('#run').click();
      await waitForIdle();

      expect($('#run').hasAttribute('disabled')).toBe(true);
      expect($('#inner').hasAttribute('disabled')).toBe(false);
      resolve(new Response('{}', {status: 200}));
      await waitForIdle();
    });
  });

  describe('DOM から宣言を探す機能', () => {
    afterEach(() => {
      PollObserver.disconnectAll();
      IntersectObserver.disconnectAll();
      vi.unstubAllGlobals();
    });

    it('配下の data-enhance に連携を適用しない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const init = vi.fn();
      Enhance.register('noEvalProbe', {init});

      await mount(
        '<div data-no-eval><div id="inner" data-enhance="noEvalProbe"></div></div>' +
          '<div id="outer" data-enhance="noEvalProbe"></div>',
      );

      expect(init.mock.calls.map(call => (call[0] as HTMLElement).id)).toEqual([
        'outer',
      ]);
    });

    it('配下の data-poll-* で取得しない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const fetch = stubFetch();
      await mount(
        '<div data-no-eval><div data-poll-fetch="/api/status"' +
          ' data-poll-interval="100"></div></div>',
      );
      PollObserver.syncTree(container!);
      await new Promise(resolve => setTimeout(resolve, 250));

      expect(fetch).not.toHaveBeenCalled();
    });

    it('配下の data-intersect-* を監視しない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const observe = vi.fn();
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          public observe = observe;
          public unobserve = vi.fn();
          public disconnect = vi.fn();
        },
      );
      await mount(
        '<div data-no-eval><div data-intersect-fetch="/api/posts"></div></div>',
      );
      IntersectObserver.syncTree(container!);

      expect(observe).not.toHaveBeenCalled();
    });

    it('配下の data-on は、カスタムイベントで動かない', async () => {
      // 仕様「`data-no-eval`」の「宣言した要素自身と子孫に書いた `data-*` の宣言
      // …は働きません」。
      const fetch = stubFetch();
      await mount(
        '<div data-no-eval><div data-on="noEvalReady"' +
          ' data-on-fetch="/api/inner"></div></div>' +
          '<div data-on="noEvalReady" data-on-fetch="/api/outer"></div>',
      );

      document.dispatchEvent(new CustomEvent('noEvalReady', {bubbles: true}));
      await waitForIdle();
      await waitForIdle();

      expect(fetch.mock.calls.map(call => String(call[0]))).toEqual([
        expect.stringContaining('/api/outer'),
      ]);
    });
  });

  describe('配下の属性を書き換えない', () => {
    it('URL の読み直しで、配下の data-url-param を書き換えない', async () => {
      // 仕様「`data-no-eval`」の「URL の読み直しで配下の `data-url-param` を
      // 書き換えない」。
      await mount(
        '<div data-no-eval><p id="inner" data-url-param="{{q}}">本文</p></div>',
      );
      IntersectObserver.syncTree(container!);

      await Core.refreshUrlParams();
      await waitForIdle();

      expect($('#inner').getAttribute('data-url-param')).toBe('{{q}}');
    });

    it('フォームの表示を消すとき、配下に書かれた data-message を消さない', async () => {
      // 仕様「`data-no-eval`」の「フォームの表示を消すときに配下の `data-message` を
      // 消さない」。
      await mount(
        '<form id="f"><div data-no-eval>' +
          '<p id="inner" data-message="{{note}}">本文</p></div></form>',
      );

      await Haori.clearMessages($('#f'));

      expect($('#inner').getAttribute('data-message')).toBe('{{note}}');
    });
  });

  describe('外側の data-if', () => {
    it('外側の data-if が偽のとき、配下の入力欄にも disabled を付ける', async () => {
      // 仕様「`data-no-eval`」の「外側の `data-if` が偽のときに分岐の中の入力欄へ
      // `disabled` を付ける扱いは、配下の入力欄にも及びます」。
      await mount(
        '<div data-if="false"><div data-no-eval>' +
          '<input id="inner" name="body" required></div></div>',
      );

      expect($('#inner').hasAttribute('disabled')).toBe(true);
    });
  });

  describe('後からの変化', () => {
    it('走査の後に差し込んだ宣言の要素も評価しない', async () => {
      // 仕様「`data-no-eval`」の「判断するのは、Haori が要素を走査したとき（読み
      // 込みのとき、要素を差し込んだとき）です」。
      await mount(`<div id="host" data-bind='{"name":"太郎"}'></div>`);

      const slot = document.createElement('div');
      slot.setAttribute('data-no-eval', '');
      slot.innerHTML = '<p id="late" title="{{name}}">{{name}}</p>';
      $('#host').appendChild(slot);
      await waitForIdle();

      expect($('#late').textContent).toBe('{{name}}');
      expect($('#late').getAttribute('title')).toBe('{{name}}');
    });

    it('配下に後から足した要素・文字・属性も評価しない', async () => {
      // 仕様「`data-no-eval`」の「配下の DOM の変化（要素の追加、属性・文字の
      // 書き換え）も扱いません」。
      await mount(
        `<div data-bind='{"name":"太郎"}'>` +
          '<div id="slot" data-no-eval><p id="p">本文</p></div></div>',
      );

      const added = document.createElement('p');
      added.id = 'added';
      added.textContent = '{{name}}';
      $('#slot').appendChild(added);
      $('#p').setAttribute('title', '{{name}}');
      ($('#p').firstChild as Text).data = '{{name}}';
      $('#slot').setAttribute('title', '{{name}}');
      await waitForIdle();

      expect($('#added').textContent).toBe('{{name}}');
      expect($('#p').getAttribute('title')).toBe('{{name}}');
      expect($('#p').textContent).toBe('{{name}}');
      expect($('#slot').getAttribute('title')).toBe('{{name}}');
    });

    it('外側のバインドを更新しても、配下は書かれたとおりに残る', async () => {
      // 仕様「`data-no-eval`」の「後から属性を付け外ししても扱いは変わりません」。
      // 属性を外した後に外側を更新しても評価しない。
      await mount(
        `<div id="host" data-bind='{"name":"太郎"}'>` +
          '<p id="outer">{{name}}</p>' +
          '<div id="slot" data-no-eval><p id="inner">{{name}}</p></div></div>',
      );

      $('#slot').removeAttribute('data-no-eval');
      $('#host').setAttribute('data-bind', '{"name":"花子"}');
      await waitForIdle();

      expect($('#outer').textContent).toBe('花子');
      expect($('#inner').textContent).toBe('{{name}}');
    });

    it('後から付けても、それまでの評価は続く', async () => {
      // 仕様「`data-no-eval`」の「後から属性を付け外ししても扱いは変わりません」。
      await mount(
        `<div id="host" data-bind='{"name":"太郎"}'>` +
          '<div id="slot"><p id="inner">{{name}}</p></div></div>',
      );

      $('#slot').setAttribute('data-no-eval', '');
      $('#host').setAttribute('data-bind', '{"name":"花子"}');
      await waitForIdle();

      expect($('#inner').textContent).toBe('花子');
    });

    it('data-each の行の中の宣言は、どの行でも書かれたとおりに残る', async () => {
      // 仕様「`data-no-eval`」の「`data-each` の行の中に置いた場合も、どの行でも
      // 書かれたとおりに残ります」。
      await mount(
        `<div data-bind='{"items":[{"name":"A"},{"name":"B"}]}'>` +
          '<ul data-each="items"><li class="row">' +
          '<span class="name">{{name}}</span>' +
          '<span class="raw" data-no-eval>{{name}}<i>x</i></span>' +
          '</li></ul></div>',
      );

      const names = Array.from(container!.querySelectorAll('.name'));
      const raws = Array.from(container!.querySelectorAll('.raw'));
      expect(names.map(node => node.textContent)).toEqual(['A', 'B']);
      expect(raws.map(node => node.innerHTML)).toEqual([
        '{{name}}<i>x</i>',
        '{{name}}<i>x</i>',
      ]);
    });
  });

  describe('属性名', () => {
    afterEach(() => {
      (Env as unknown as {_prefix: string})._prefix = 'data-';
    });

    it('data-prefix の接頭辞に従わない', async () => {
      // 仕様「`data-no-eval`」の「属性名は `data-prefix` の接頭辞に従いません」。
      (Env as unknown as {_prefix: string})._prefix = 'hx-';
      await mount(
        `<div hx-bind='{"name":"太郎"}'>` +
          '<p id="plain" data-no-eval>{{name}}</p>' +
          '<p id="prefixed" hx-no-eval>{{name}}</p></div>',
      );

      expect($('#plain').textContent).toBe('{{name}}');
      expect($('#prefixed').textContent).toBe('太郎');
    });
  });
});
