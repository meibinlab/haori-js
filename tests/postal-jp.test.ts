/* @vitest-environment jsdom */
/**
 * @fileoverview 組み込みの連携 `postal-jp`（郵便番号から住所を補完）のテスト。
 *
 * 期待値の根拠は仕様「`postal-jp`（郵便番号から住所を補完）」。住所データの取得
 * （`fetch`）は差し替える。データの形は取得先と同じ `$yubin({...})` で包んだ JSON。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Enhance from '../src/enhance';
import EventDispatcher from '../src/event_dispatcher';
import Form from '../src/form';
import Fragment, {ElementFragment} from '../src/fragment';
import Log from '../src/log';
import Procedure from '../src/procedure';
import '../src/postal_jp';
import {waitForDomSettled} from './helpers/async';

/** 上 3 桁ごとの住所データ */
const DATA: Record<string, Record<string, unknown[]>> = {
  '100': {
    '1000001': ['13', '千代田区', '千代田'],
    '1000005': ['13', '千代田区', '丸の内'],
  },
  '530': {'5300001': ['27', '大阪市北区', '梅田']},
  '060': {'0600000': ['1', '札幌市中央区', '', '北一条西']},
  '150': {'1500001': ['13', '渋谷区', '神宮前']},
  '160': {'1600022': ['13', '新宿区', '新宿']},
  '220': {'2200012': ['14', '横浜市西区', 'みなとみらい']},
  '460': {'4600008': ['23', '名古屋市中区', '栄']},
  '810': {'8100001': ['40', '福岡市中央区', '天神']},
  '980': {'9800811': ['4', '仙台市青葉区', '一番町']},
  '730': {'7300011': ['34', '広島市中区', '基町']},
  '900': {'9000006': ['47', '那覇市', 'おもろまち']},
  '104': {'1040061': ['13', '中央区', '銀座']},
  '330': {'3300846': ['11', 'さいたま市大宮区', '大門町']},
  '450': {'4500002': ['23', '名古屋市中村区', '名駅']},
  '210': {'2100007': ['14', '川崎市川崎区', '駅前本町']},
  '231': {'2310023': ['14', '横浜市中区', '山下町']},
  '370': {'3700841': ['10', '高崎市', '栄町']},
  '380': {'3800846': ['20', '長野市', '旭町']},
  '390': {'3900811': ['20', '松本市', '中央']},
  '400': {'4000031': ['19', '甲府市', '丸の内']},
  '420': {'4200853': ['22', '静岡市葵区', '追手町']},
  '500': {'5008070': ['21', '岐阜市', '八ツ寺町']},
  '600': {
    '6008216': ['26', '京都市下京区', '東塩小路町'],
    '6008001': ['26', '京都市下京区', '四条通'],
  },
};

// 住所データは上 3 桁ごとにモジュールが覚える（テストをまたいで残る）。取得の回数や
// 応答の順を見るテストは、ほかのテストと重ならない上 3 桁を使う。

/** 取得した URL */
let requested: string[];

/** 応答を止めておく上 3 桁と、止めた応答を流す関数 */
let held: Map<string, () => void>;

/** 失敗させる上 3 桁 */
let failing: Set<string>;

/**
 * 差し替えた `fetch` です。
 *
 * @param url 取得先
 * @returns 応答の Promise
 */
const fakeFetch = (url: string): Promise<unknown> => {
  requested.push(url);
  const prefix = /\/(\d{3})\.js$/.exec(url)![1];
  const respond = (): Promise<unknown> =>
    failing.has(prefix)
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve({
          text: () =>
            Promise.resolve(`$yubin(${JSON.stringify(DATA[prefix] ?? {})});`),
        });
  if (!held.has(prefix)) {
    return respond();
  }
  return new Promise((resolve, reject) => {
    held.set(prefix, () => respond().then(resolve, reject));
  });
};

/** 都道府県の選択肢 */
const REGION_OPTIONS =
  '<option value="">選択</option><option>東京都</option>' +
  '<option>大阪府</option><option>北海道</option>';

describe('postal-jp（郵便番号から住所を補完）', () => {
  let container: HTMLElement;
  let dispatcher: EventDispatcher;

  beforeEach(() => {
    requested = [];
    held = new Map();
    failing = new Set();
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    container = document.createElement('div');
    document.body.appendChild(container);
    dispatcher = new EventDispatcher(document);
    dispatcher.start();
  });

  afterEach(() => {
    dispatcher.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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
   * 要素を返します。
   *
   * @param selector セレクタ
   * @returns 要素
   */
  const $ = <T extends HTMLElement = HTMLInputElement>(selector: string): T =>
    container.querySelector(selector) as T;

  /**
   * 利用者の入力と同じく、値を入れて `input` を起こします。
   *
   * @param selector 欄のセレクタ
   * @param value 入れる値
   * @returns 戻り値はありません。
   */
  const type = async (selector: string, value: string): Promise<void> => {
    const field = $(selector);
    field.value = value;
    field.dispatchEvent(new Event('input', {bubbles: true}));
    await waitForDomSettled();
  };

  /**
   * 欄に入ったまま、値の変わらない `input` と `change` を起こします（フォーカスの
   * 出入りを伴わない）。
   *
   * @param selector 欄のセレクタ
   * @returns 戻り値はありません。
   */
  const press = async (selector: string): Promise<void> => {
    const field = $(selector);
    field.dispatchEvent(new Event('input', {bubbles: true}));
    field.dispatchEvent(new Event('change', {bubbles: true}));
    await waitForDomSettled();
  };

  /**
   * 値を変えない操作（フォーカスの出入りと、値の変わらない入力のイベント）を
   * 行います。
   *
   * @param selector 欄のセレクタ
   * @returns 戻り値はありません。
   */
  const touch = async (selector: string): Promise<void> => {
    const field = $(selector);
    field.dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
    field.dispatchEvent(new Event('input', {bubbles: true}));
    field.dispatchEvent(new FocusEvent('focusout', {bubbles: true}));
    field.dispatchEvent(new Event('change', {bubbles: true}));
    await waitForDomSettled();
  };

  it('値を変えて 7 桁になったとき、都道府県・市区町村・町域を入れる', async () => {
    await mount(`
      <form data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <select name="pref" class="p-region">${REGION_OPTIONS}</select>
        <input name="prefText" class="p-region">
        <input name="prefId" class="p-region-id">
        <input name="city" class="p-locality">
        <input name="town" class="p-street-address">
      </form>
    `);

    await type('[name=zip]', '100000');
    // 仕様「`postal-jp`（郵便番号から住所を補完）」の「7 桁にならない値では引きません」。
    expect(requested).toEqual([]);

    await type('[name=zip]', '1000001');

    // 同節の「`p-region` | 都道府県名」「`p-region-id` | 都道府県コード」。
    expect($<HTMLSelectElement>('[name=pref]').value).toBe('東京都');
    expect($('[name=prefText]').value).toBe('東京都');
    expect($('[name=prefId]').value).toBe('13');
    expect($('[name=city]').value).toBe('千代田区');
    expect($('[name=town]').value).toBe('千代田');
    // 同節の「スクリプトとして実行せず、`fetch` で文字列として取り」。
    expect(requested).toEqual([
      'https://yubinbango.github.io/yubinbango-data/data/100.js',
    ]);
  });

  it('全角数字やハイフン付きの入力でも引ける', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality">
      </div>
    `);

    await type('[name=zip]', '〒５３０－０００１');

    // 同節の「全角数字は半角へ直し、ハイフン・空白などの数字以外を除いて」。
    expect($('[name=city]').value).toBe('大阪市北区');
  });

  it('値を変えない操作では、住所の欄を書き換えない', async () => {
    await mount(`
      <form data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
      </form>
    `);
    await type('[name=zip]', '1040061');
    expect($('[name=town]').value).toBe('銀座');
    // 利用者が番地を足す。
    await type('[name=town]', '銀座1-1-1');

    await touch('[name=zip]');
    // 欄に入ったまま、値の変わらない入力のイベントだけが届く。
    await press('[name=zip]');
    // 7 桁に満たない値へ直す。
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      errors.push(event.error);
    };
    window.addEventListener('error', onError);
    await type('[name=zip]', '104006');
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);

    // 同節の「前回引いた郵便番号から値が変わったときだけ引きます」「7 桁に
    // ならない値では引きません」。
    expect($('[name=town]').value).toBe('銀座1-1-1');
    expect(requested).toHaveLength(1);
  });

  it('画面が入れた保存済みの値は引いたものとみなし、フォーカスや入力のイベントで引き直さない', async () => {
    await mount(`
      <form id="dialog" data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
      </form>
    `);
    await type('[name=zip]', '1500001');
    expect($('[name=town]').value).toBe('神宮前');

    // 別の保存済みの値を復元する（入力のイベントは起きない）。
    await Core.setBindingData($('#dialog'), {
      zip: '1600022',
      town: '新宿3-1-1',
    });
    await waitForDomSettled();
    expect($('[name=zip]').value).toBe('1600022');

    await touch('[name=zip]');

    // 同節の「郵便番号の欄へフォーカスが入ったときに、その時点の値を「前回引いた
    // 郵便番号」として控えます」。
    expect($('[name=town]').value).toBe('新宿3-1-1');
    expect(requested).toHaveLength(1);
  });

  it('初期化で戻した値も引いたものとみなす', async () => {
    await mount(`
      <form id="dialog" data-enhance="postal-jp"
        data-bind='{"zip": "2200012", "town": "みなとみらい2-2-1"}'>
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
        <button id="reset" type="button" data-click-reset="#dialog">戻す</button>
      </form>
    `);
    await type('[name=zip]', '4600008');
    expect($('[name=town]').value).toBe('栄');

    await new Procedure(
      Fragment.get($('#reset')) as ElementFragment,
      'click',
    ).run();
    await waitForDomSettled();
    expect($('[name=zip]').value).toBe('2200012');
    expect($('[name=town]').value).toBe('みなとみらい2-2-1');
    // フォーカスを経ずに `change` だけが届く（入力欄を離れたときなど）。
    $('[name=zip]').dispatchEvent(new Event('change', {bubbles: true}));
    await waitForDomSettled();

    // 同節の「再同期（`refresh`。リセットや Haori による値の書き込みの後）」。
    expect($('[name=town]').value).toBe('みなとみらい2-2-1');
    expect(requested).toHaveLength(1);
  });

  it('入れた値がフォームの値の収集とバインドデータに載る', async () => {
    await mount(`
      <form id="form" data-enhance="postal-jp" data-bind='{}'>
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality">
        <input name="town" class="p-street-address">
      </form>
    `);

    await type('[name=zip]', '8100001');

    // 同節の「住所を入れた欄には `change` を起こします」。
    const form = Fragment.get($('#form')) as ElementFragment;
    expect(Form.getValues(form)).toMatchObject({
      city: '福岡市中央区',
      town: '天神',
    });
    expect(form.getRawBindingData()).toMatchObject({
      city: '福岡市中央区',
      town: '天神',
    });
  });

  it('1 つの欄に複数の目印を付けた場合は、順につないで入れる', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="line"
          class="p-region p-locality p-street-address p-extended-address">
      </div>
    `);

    await type('[name=zip]', '0600000');

    // 同節の「この順につないで入れます」「町域より後の部分」。
    expect($('[name=line]').value).toBe('北海道札幌市中央区北一条西');
  });

  it('郵便番号の欄が複数あれば、文書順につないで読む', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip1" class="p-postal-code">
        <input name="zip2" class="p-postal-code">
        <input name="city" class="p-locality">
      </div>
    `);

    await type('[name=zip1]', '980');
    await type('[name=zip2]', '0811');

    // 同節の「複数あれば文書順につなぎます」。
    expect($('[name=city]').value).toBe('仙台市青葉区');
  });

  it('都道府県の選択肢は値が都道府県コードでも選ぶ', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <select name="pref" class="p-region">
          <option value="">選択</option>
          <option value="13">とうきょう</option>
          <option value="34">ひろしま</option>
        </select>
      </div>
    `);

    await type('[name=zip]', '7300011');

    // 同節の「値が都道府県コードと一致する選択肢を選びます」。
    expect($<HTMLSelectElement>('[name=pref]').value).toBe('34');
  });

  it('一致する選択肢が無ければ都道府県の選択を変えない', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <select name="pref" class="p-region">${REGION_OPTIONS}</select>
        <input name="city" class="p-locality">
      </div>
    `);
    $<HTMLSelectElement>('[name=pref]').value = '大阪府';

    await type('[name=zip]', '9000006');

    // 同節の「一致する選択肢が無ければ変えません」。
    expect($<HTMLSelectElement>('[name=pref]').value).toBe('大阪府');
    expect($('[name=city]').value).toBe('那覇市');
  });

  it('応答を待つあいだに手で直した欄は上書きせず、郵便番号が変わっていれば応答を使わない', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality">
        <input name="town" class="p-street-address">
      </div>
    `);
    held.set('330', () => undefined);

    await type('[name=zip]', '3300846');
    $('[name=town]').value = '手で直した町域';
    held.get('330')!();
    await waitForDomSettled();

    // 同節の「応答を待つあいだに値が変わった欄（利用者が手で直した欄）は上書きしません」。
    expect($('[name=city]').value).toBe('さいたま市大宮区');
    expect($('[name=town]').value).toBe('手で直した町域');

    held.set('450', () => undefined);
    await type('[name=zip]', '4500002');
    $('[name=zip]').value = '45000';
    held.get('450')!();
    await waitForDomSettled();

    // 同節の「応答を待つあいだに郵便番号の欄が変わっていれば、その応答は使いません」。
    expect($('[name=city]').value).toBe('さいたま市大宮区');
  });

  it('取得に失敗しても欄に触れず、次の入力で取り直す', async () => {
    const warn = vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality" value="元の値">
      </div>
    `);
    failing.add('210');

    await type('[name=zip]', '2100007');

    // 同節の「`warn` ログを出して住所の欄に触れません」。
    expect($('[name=city]').value).toBe('元の値');
    expect(warn).toHaveBeenCalled();

    failing.delete('210');
    $('[name=city]').value = '';
    // 郵便番号の欄でない欄へのフォーカスでは、控えを取り直さない。
    $('[name=city]').dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
    $('[name=zip]').dispatchEvent(new Event('change', {bubbles: true}));
    await waitForDomSettled();

    // 同節の「その郵便番号は引いたものとみなさず、次の `input` / `change` で取り直します」。
    expect($('[name=city]').value).toBe('川崎市川崎区');
  });

  it('住所データに無い郵便番号では、欄に触れず警告も出さない', async () => {
    const warn = vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality" value="元の値">
      </div>
    `);

    await type('[name=zip]', '1009999');

    // 同節の「郵便番号が住所データに無い場合は、住所の欄に触れません」。
    expect($('[name=city]').value).toBe('元の値');
    expect(warn).not.toHaveBeenCalled();
  });

  it('保存済みの値を復元した後に住所の欄を直しても、引き直さない', async () => {
    await mount(`
      <form id="dialog" data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
      </form>
    `);
    await type('[name=zip]', '2310023');
    await Core.setBindingData($('#dialog'), {zip: '3700841', town: '栄町1'});
    await waitForDomSettled();

    await type('[name=town]', '栄町1-2');

    // 同節の「郵便番号の欄の `input` / `change` で」。郵便番号の欄でない欄の入力では引かない。
    expect($('[name=town]').value).toBe('栄町1-2');
    expect(requested).toHaveLength(1);
  });

  it('最初から入っていた値は、フォーカスを経ずに change が届いても引き直さない', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code" value="3800846">
        <input name="town" class="p-street-address" value="旭町1-1">
      </div>
    `);

    await press('[name=zip]');

    // 同節の「適用したとき（中略）その時点の値を「前回引いた郵便番号」として控えます」。
    expect($('[name=town]').value).toBe('旭町1-1');
    expect(requested).toEqual([]);
  });

  it('先に入れた郵便番号の取得が後から失敗しても、後の郵便番号を引いたものとみなす', async () => {
    vi.spyOn(Log, 'warn').mockImplementation(() => undefined);
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
      </div>
    `);
    held.set('390', () => undefined);
    failing.add('390');
    await type('[name=zip]', '3900811');
    await type('[name=zip]', '4000031');
    expect($('[name=town]').value).toBe('丸の内');
    await type('[name=town]', '丸の内1-1');

    held.get('390')!();
    await waitForDomSettled();
    await press('[name=zip]');

    // 同節の「前回引いた郵便番号から値が変わったときだけ引きます」。失敗したのは
    // 先の郵便番号で、今の郵便番号は引いてある。
    expect($('[name=town]').value).toBe('丸の内1-1');
  });

  it('都道府県の選択肢は、値か表示の文字のどちらかが都道府県名なら選ぶ', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <select name="byValue" class="p-region">
          <option value="">選択</option>
          <option value="静岡県">しずおか</option>
        </select>
        <select name="byText" class="p-region">
          <option value="">選択</option>
          <option value="shizuoka">静岡県</option>
        </select>
      </div>
    `);

    await type('[name=zip]', '4200853');

    // 同節の「値か表示の文字が都道府県名と一致する選択肢」。
    expect($<HTMLSelectElement>('[name=byValue]').value).toBe('静岡県');
    expect($<HTMLSelectElement>('[name=byText]').value).toBe('shizuoka');
  });

  it('町域より後の部分が無い郵便番号では、1 行の欄へ都道府県から町域までを入れる', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="line" class="p-region p-locality p-street-address p-extended-address">
      </div>
    `);

    await type('[name=zip]', '5008070');

    // 同節の「町域より後の部分（住所データにある場合だけ。無ければ空）」。
    expect($('[name=line]').value).toBe('岐阜県岐阜市八ツ寺町');
  });

  it('後始末の後は入力を聞かない', async () => {
    await mount(`
      <div id="root" data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="city" class="p-locality">
      </div>
    `);

    Enhance.destroySubtree($('#root'));
    await type('[name=zip]', '1000001');

    // 同節の「要素が DOM から外れたとき（`destroy`）は、入力を聞くのをやめます」。
    expect($('[name=city]').value).toBe('');
  });

  it('同じ上 3 桁は取り直さない', async () => {
    await mount(`
      <div data-enhance="postal-jp">
        <input name="zip" class="p-postal-code">
        <input name="town" class="p-street-address">
      </div>
    `);

    await type('[name=zip]', '6008216');
    await type('[name=zip]', '6008001');

    // 同節の「同じ上 3 桁は取り直しません」。
    expect($('[name=town]').value).toBe('四条通');
    expect(requested).toHaveLength(1);
  });
});
