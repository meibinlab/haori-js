/* @vitest-environment jsdom */
/**
 * @fileoverview 取得を伴わない手続きの `data-{event}-clear-messages` の検証。
 *
 * 背景: 保存の失敗で行に出たエラーは、行の位置（添字）に付いている。行を削除・
 * 並べ替えると、別の行のエラーに見える。仕様では消す時点が「応答が成功（2xx）と
 * 決まった後」とだけ書かれていたため、取得の無い手続きで消せるかが分からなかった。
 *
 * 期待値の根拠は仕様「`data-{event}-clear-messages`」の次の記述。
 * - 「取得を伴わない手続きでは手続きを実行したときに消します」
 * - 「保存の応答 `[{"key":"rules[1].name","message":"…"}]` で 2 行目（B）に出た
 *   エラーは、「削除」を押すと消えます」
 * - 「消す範囲は失敗の表示と同じです（フォーム、無ければ対象要素、それも無ければ
 *   `document.body`）」
 * - 「宣言しない手続きは、従来どおり成功の応答でも、取得を伴わない手続きでも
 *   消しません」
 * および仕様「`data-{event}-message-scope`」の「前回の表示を消すのは、起点と、
 * 範囲の中の宣言をした要素だけです」。
 *
 * 0.74.0 の実装は、取得の無い手続きも成功の応答と同じ経路を通すため、ここに書いた
 * 動きをすでに満たしている。仕様に明記した動きを守るテストであり、回帰テストでは
 * ない。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Core from '../src/core';
import Dev from '../src/dev';
import Env from '../src/env';
import {waitForIdle} from './helpers/async';

describe('取得を伴わない手続きの data-{event}-clear-messages', () => {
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
   * 保存の応答をエラー（400）で返すフェッチのスパイを設定します。
   *
   * @param body 応答の本文（JSON にする値）
   * @returns フェッチのスパイ
   */
  const stubError = (body: unknown) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(body), {
          status: 400,
          headers: {'Content-Type': 'application/json'},
        }),
    );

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
   * @param element クリックする要素
   * @returns 待ち合わせの Promise
   */
  const clickAndSettle = async (element: Element): Promise<void> => {
    (element as HTMLElement).click();
    await waitForIdle();
    await waitForIdle();
  };

  /**
   * 行の名前と、行に付いた文言を返します。
   *
   * @returns `名前:文言` の配列（文言が無ければ `-`）
   */
  const rows = (): string[] =>
    Array.from(container!.querySelectorAll('.row')).map(
      row =>
        `${row.querySelector('.name')!.textContent}:` +
        (row.getAttribute('data-message') ?? '-'),
    );

  /**
   * 仕様の例と同じ形の画面を組み立てます。送るフォームと、その外に置いた 3 行の
   * 一覧です。各行に削除のボタンを置きます。
   *
   * @param removeButton 削除のボタンに足す属性
   * @param extra `#plan` の外に置く HTML
   * @returns HTML
   */
  const plan = (removeButton: string, extra = ''): string =>
    `<div id="plan" data-bind='{"rules":[{"name":"A"},{"name":"B"},{"name":"C"}]}'>` +
    '<form id="basic"><input name="planName"></form>' +
    '<div data-each="rules" data-each-index="i">' +
    `<div class="row" data-message-key-prefix="{{'rules[' + i + ']'}}">` +
    '<span class="name">{{name}}</span>' +
    '<button type="button" class="remove"' +
    ` data-click-data='{"rules": {{rules.filter((r, j) => j !== i)}} }'` +
    ` data-click-bind="#plan" data-click-bind-merge ${removeButton}>削除</button>` +
    '</div></div>' +
    '<button id="save" type="button" data-click-form="#basic"' +
    ' data-click-fetch="/api/plans" data-click-fetch-method="POST"' +
    ' data-click-message-scope="#plan">保存</button>' +
    `</div>${extra}`;

  /**
   * 保存して 2 行目（B）にエラーを出します。
   *
   * @returns 待ち合わせの Promise
   */
  const saveWithRowError = async (): Promise<void> => {
    stubError([{key: 'rules[1].name', message: 'ERR'}]);
    await clickAndSettle(container!.querySelector('#save')!);
    expect(rows()).toEqual(['A:-', 'B:ERR', 'C:-']);
  };

  it('行を削除する手続きで、範囲の中の行のエラーを消す', async () => {
    await mount(
      plan('data-click-message-scope="#plan" data-click-clear-messages'),
    );
    await saveWithRowError();

    await clickAndSettle(container!.querySelectorAll('.remove')[0]);

    expect(rows()).toEqual(['B:-', 'C:-']);
    expect(container!.querySelectorAll('[data-message]')).toHaveLength(0);
  });

  it('宣言しない手続きは消さない', async () => {
    await mount(plan('data-click-message-scope="#plan"'));
    await saveWithRowError();

    await clickAndSettle(container!.querySelectorAll('.remove')[0]);

    // 行の位置に付いたまま残る（これを消すための宣言である）。
    expect(container!.querySelectorAll('[data-message]')).toHaveLength(1);
  });

  it('範囲の外のフォームの表示には触れない', async () => {
    await mount(
      plan(
        'data-click-message-scope="#plan" data-click-clear-messages',
        '<form id="other"><div id="memo-wrap"><input name="memo"></div></form>' +
          '<button id="other-save" type="button" data-click-form="#other"' +
          ' data-click-fetch="/api/other" data-click-fetch-method="POST">送信</button>',
      ),
    );
    await saveWithRowError();
    stubError([{key: 'memo', message: 'OTHER'}]);
    await clickAndSettle(container!.querySelector('#other-save')!);
    const memo = container!.querySelector('#memo-wrap')!;
    expect(memo.getAttribute('data-message')).toBe('OTHER');

    await clickAndSettle(container!.querySelectorAll('.remove')[0]);

    expect(rows()).toEqual(['B:-', 'C:-']);
    expect(memo.getAttribute('data-message')).toBe('OTHER');
  });

  it('範囲を宣言しない場合は、フォームの表示を消す', async () => {
    await mount(
      '<div id="box" data-bind=\'{"keyword":""}\'>' +
        '<form id="search"><div id="keyword-wrap"><input name="keyword"></div></form>' +
        '<button id="send" type="button" data-click-form="#search"' +
        ' data-click-fetch="/api/search" data-click-fetch-method="POST">検索</button>' +
        '<button id="clear" type="button" data-click-form="#search"' +
        ' data-click-data=\'{"keyword":""}\' data-click-bind="#box"' +
        ' data-click-clear-messages>条件を消す</button>' +
        '</div>',
    );
    stubError([{key: 'keyword', message: '必須です'}]);
    await clickAndSettle(container!.querySelector('#send')!);
    const keyword = container!.querySelector('#keyword-wrap')!;
    expect(keyword.getAttribute('data-message')).toBe('必須です');

    await clickAndSettle(container!.querySelector('#clear')!);

    expect(container!.querySelectorAll('[data-message]')).toHaveLength(0);
  });
});
