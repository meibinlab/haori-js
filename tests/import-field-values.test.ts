/* @vitest-environment jsdom */
/**
 * @fileoverview `data-import` で取り込んだ断片の入力欄へ、フォームの値を入れることの検証。
 *
 * フォームの値を入力欄へ入れる最初の反映は 1 回だけなので、その後に届いた断片の
 * 入力欄は空のまま残っていた。空のまま別の欄を確定すると、収集した空の値で
 * バインドデータと `data-store` の保存値まで消えていた。
 *
 * 期待値の根拠は仕様「`data-import`」の「取り込んだ断片の入力欄には、フォームの今の
 * 値を入れます」と、それに続く箇条書き。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Enhance from '../src/enhance';
import Form from '../src/form';
import Fragment, {ElementFragment} from '../src/fragment';
import Queue from '../src/queue';
import {waitForDomSettled} from './helpers/async';

describe('取り込んだ断片の入力欄への反映', () => {
  let container: HTMLElement;

  /** 断片の URL ごとの本文 */
  let bodies: Record<string, string>;

  /** `/search` へ送った URL */
  let searches: string[];

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    bodies = {};
    searches = [];
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      const path = String(url);
      if (path.includes('/search')) {
        searches.push(path.slice(path.indexOf('/search')));
        return new Response('{}', {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      return new Response(`<html><body>${bodies[path] ?? ''}</body></html>`, {
        status: 200,
        headers: {'Content-Type': 'text/html'},
      });
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  /**
   * 描画と取り込みが落ち着くまで待ちます。
   *
   * @returns 完了の Promise
   */
  async function settle(): Promise<void> {
    for (let i = 0; i < 6; i += 1) {
      await waitForDomSettled();
      await Queue.waitForIdle();
    }
  }

  /**
   * フォームの最初の反映が終わってから、断片の URL を決めて取り込みます。
   *
   * @param form フォームの HTML。取り込み先は `data-import="{{url}}"` と書く
   * @param fragment 断片の HTML
   * @param data 祖先のバインドデータ
   * @returns 完了の Promise
   */
  async function importLate(
    form: string,
    fragment: string,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    bodies['/late.html'] = fragment;
    container.innerHTML = `<div id="host">${form}</div>`;
    const host = query('#host');
    host.setAttribute('data-bind', JSON.stringify({url: '', ...data}));
    await Core.scan(container);
    await settle();
    await Core.setBindingData(host, {...data, url: '/late.html'});
    await settle();
  }

  /**
   * 要素を取り出します。
   *
   * @param selector セレクタ
   * @returns 要素
   */
  function query<T extends HTMLElement = HTMLInputElement>(
    selector: string,
  ): T {
    return container.querySelector(selector) as T;
  }

  it('後から届いた断片の入力欄に、フォームの値が入る', async () => {
    await importLate(
      `<form data-bind='{"name":"A","kind":"b","ids":["2"],"color":"red","address":{"city":"東京"}}'>
         <div data-import="{{url}}"></div>
       </form>`,
      `<input id="name" name="name">
       <select id="kind" name="kind"><option value="a">a</option><option value="b">b</option></select>
       <input id="c1" type="checkbox" name="ids" data-form-list value="1">
       <input id="c2" type="checkbox" name="ids" data-form-list value="2">
       <input id="blue" type="radio" name="color" value="blue">
       <input id="red" type="radio" name="color" value="red">
       <div data-form-object="address"><input id="city" name="city"></div>`,
    );
    expect(query('#name').value).toBe('A');
    expect(query('#kind').value).toBe('b');
    expect([query('#c1').checked, query('#c2').checked]).toEqual([false, true]);
    expect([query('#blue').checked, query('#red').checked]).toEqual([
      false,
      true,
    ]);
    expect(query('#city').value).toBe('東京');
  });

  it('取り込み先が data-form-object の中にあれば、その中の値が入る', async () => {
    await importLate(
      `<form data-bind='{"city":"外","address":{"city":"東京"}}'>
         <div data-form-object="address"><div data-import="{{url}}"></div></div>
       </form>`,
      '<input id="city" name="city">',
    );
    expect(query('#city').value).toBe('東京');
  });

  it('data-form-arg のフォームでは、祖先が持つ値が入る', async () => {
    await importLate(
      '<form data-form-arg="rec"><div data-import="{{url}}"></div></form>',
      '<input id="name" name="name">',
      {rec: {name: 'A'}},
    );
    expect(query('#name').value).toBe('A');
  });

  it('別の欄を確定しても、保存した値が消えない', async () => {
    sessionStorage.setItem('rec', '{"name":"A"}');
    await importLate(
      `<form data-bind='{}' data-store="rec" data-store-params="name">
         <input id="other" name="other"><div data-import="{{url}}"></div>
       </form>`,
      '<input id="name" name="name">',
    );
    const form = query<HTMLFormElement>('form');
    await Core.setBindingData(form, {
      ...JSON.parse(form.getAttribute('data-bind') as string),
      other: 'x',
    });
    await settle();
    expect(query('#name').value).toBe('A');
    expect(sessionStorage.getItem('rec')).toBe('{"name":"A"}');
  });

  it('データに無いキーの欄は、断片に書いた初期値を保つ', async () => {
    await importLate(
      '<form data-bind=\'{"name":"A"}\'><div data-import="{{url}}"></div></form>',
      '<input id="memo" name="memo" value="既定">',
    );
    expect(query('#memo').value).toBe('既定');
  });

  it('同名の欄の並びは、断片の外の欄も数える', async () => {
    bodies['/late.html'] = '<input id="t2" name="tags" data-form-list>';
    container.innerHTML = `<div id="host" data-bind='{"url":""}'>
      <form data-bind='{"tags":["1","2"]}'>
        <input id="t1" name="tags" data-form-list>
        <div data-import="{{url}}"></div>
      </form></div>`;
    await Core.scan(container);
    await settle();
    await Core.setBindingData(query('#host'), {url: '/late.html'});
    await settle();
    expect(query('#t2').value).toBe('2');
  });

  it('断片の外の欄には触らない', async () => {
    // 評価し直した宣言バインドの値が、フォームのデータより新しい状態にしておく。
    bodies['/late.html'] = '<p>断片</p>';
    const outside = (id: string): string =>
      `<input id="${id}" name="v" data-attr-value="{{latest}}">`;
    container.innerHTML = `<div id="host" data-bind='{"url":"","latest":"1"}'>
      <form data-bind='{"v":"旧","obj":{"v":"旧"},"rows":[{"v":"旧"}]}'>
        ${outside('plain')}
        <div data-form-object="obj">${outside('object')}</div>
        <div data-form-list="rows"><div>${outside('row')}</div></div>
        <div data-import="{{url}}"></div>
      </form></div>`;
    await Core.scan(container);
    await settle();
    await Core.setBindingData(query('#host'), {url: '', latest: '2'});
    await settle();
    await Core.setBindingData(query('#host'), {
      url: '/late.html',
      latest: '2',
    });
    await settle();
    expect(query('[data-import] p').textContent).toBe('断片');
    expect(
      ['#plain', '#object', '#row'].map(selector => query(selector).value),
    ).toEqual(['2', '2', '2']);
  });

  it('data-each を使わない行では、無いキーの欄は初期値を保つ', async () => {
    await importLate(
      `<form data-bind='{"items":[{"name":"A"}]}'>
         <div data-form-list="items"><div><div data-import="{{url}}"></div></div></div>
       </form>`,
      '<input id="name" name="name"><input id="memo" name="memo" value="既定">',
    );
    expect(query('#name').value).toBe('A');
    expect(query('#memo').value).toBe('既定');
  });

  it('data-form-detach の中の欄には入れない', async () => {
    await importLate(
      `<form data-bind='{"name":"A"}'>
         <div data-form-detach><div data-import="{{url}}"></div></div>
       </form>`,
      '<input id="name" name="name">',
    );
    expect(query('#name').value).toBe('');
  });

  it('値が入る前に利用者が入力した欄は上書きしない', async () => {
    bodies['/late.html'] =
      '<input id="name" name="name"><input id="kana" name="kana">';
    container.innerHTML = `<div id="host" data-bind='{"url":""}'>
      <form data-bind='{"name":"A","kana":"エー"}'><div data-import="{{url}}"></div></form></div>`;
    await Core.scan(container);
    await settle();
    // 断片が置かれた直後（走査の前）に入力する。
    query('[data-import]').addEventListener('haori:importend', () => {
      const input = query('#name');
      const fragment = Fragment.get(input) as ElementFragment;
      input.value = '入力';
      fragment.markUserEdit();
    });
    await Core.setBindingData(query('#host'), {url: '/late.html'});
    await settle();
    expect(query('#name').value).toBe('入力');
    expect(query('#kana').value).toBe('エー');
  });

  it('行の中では行の値を使い、行の値に無いキーの欄は空にする', async () => {
    await importLate(
      `<form data-bind='{"name":"外","items":[{"name":"A"},{"name":"B"}]}'>
         <div data-each="items" data-each-arg="it" data-form-list="items">
           <div class="row"><div data-import="{{url}}"></div></div>
         </div>
       </form>`,
      `<input class="name" name="name"><input class="memo" name="memo" value="既定">
       <input class="fixed" name="name" type="hidden" data-attr-value="{{it.name + '!'}}">`,
    );
    const values = (selector: string): string[] =>
      Array.from(container.querySelectorAll<HTMLInputElement>(selector)).map(
        input => input.value,
      );
    expect(values('.name')).toEqual(['A', 'B']);
    expect(values('.memo')).toEqual(['', '']);
    // 同節（行への値反映）の「宣言バインドの評価が解決している場合は…上書きしません」。
    expect(values('.fixed')).toEqual(['A!', 'B!']);
  });

  it('フォーム全体の書き戻しでは、行の値に無いキーの欄を空にしない', async () => {
    // 仕様「`data-each` で生成された行への値反映」の「フォーム全体への逆方向同期では、
    // 未指定のキーは既存値を維持します」。空にする規則は断片の欄にだけ使う。
    container.innerHTML = `
      <form data-bind='{"items":[{"name":"A"}]}'>
        <div data-each="items" data-each-arg="it" data-form-list="items">
          <div><input name="name"><input class="memo" name="memo"></div>
        </div>
      </form>`;
    await Core.scan(container);
    await settle();
    const form = Fragment.get(query('form')) as ElementFragment;
    await Form.setValues(form, {items: [{name: 'A', memo: '記入'}]});
    await Form.syncValues(form, {items: [{name: 'B'}]});
    expect(query('.memo').value).toBe('記入');
  });

  it('要素データがレコードでない行では、欄を空にしない', async () => {
    // 仕様「`data-each` で生成された行への値反映」の行単位の反映は、要素データの
    // キーと `name` の対応で決まる。文字列の要素にはキーが無いため対象外。
    await importLate(
      `<form data-bind='{"items":["a"]}'>
         <div data-each="items" data-each-arg="it" data-form-list="items">
           <div><div data-import="{{url}}"></div></div>
         </div>
       </form>`,
      '<input id="memo" name="memo" value="既定">',
    );
    expect(query('#memo').value).toBe('既定');
  });

  it('選択結果を別の配列へ集める行では、欄を空にしない', async () => {
    await importLate(
      `<form data-bind='{"items":[{"id":1}],"picked":[{"id":1}]}'>
         <div data-each="items" data-each-arg="it" data-form-list="picked">
           <div><div data-import="{{url}}"></div></div>
         </div>
       </form>`,
      '<input id="memo" name="memo" value="既定">',
    );
    expect(query('#memo').value).toBe('既定');
  });

  it('フォームの外の断片では何もしない', async () => {
    await importLate(
      '<div data-import="{{url}}"></div>',
      '<input id="name" name="name">',
      {
        name: 'A',
      },
    );
    expect(query('#name').value).toBe('');
  });

  it('外部ライブラリ連携の init は、値が入ってから呼ぶ', async () => {
    const seen: string[] = [];
    Enhance.register('import-value-probe', {
      init: (element: HTMLElement) => {
        seen.push((element as HTMLInputElement).value);
        return {};
      },
    });
    await importLate(
      '<form data-bind=\'{"name":"A"}\'><div data-import="{{url}}"></div></form>',
      '<input id="name" name="name" data-enhance="import-value-probe">',
    );
    expect(seen).toEqual(['A']);
  });

  it('断片の中のフォームを収集する取得は、値が入ってから走る', async () => {
    await importLate(
      '<form id="f" data-bind=\'{"name":"A"}\'><div data-import="{{url}}"></div></form>',
      `<input id="name" name="name">
       <div data-fetch="/search" data-fetch-form="#f"></div>`,
    );
    expect(searches).toEqual(['/search?name=A']);
  });
});
