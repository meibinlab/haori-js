/* @vitest-environment jsdom */
/**
 * @fileoverview 取得の応答を待つあいだ、まだ走査していない子孫の式を「一度も
 * 供給されなかった」と集約警告しないことの検証。
 *
 * 背景: 祖先の `data-fetch` の応答を待つあいだも、子孫は描画の再評価で評価される
 * （`data-fetch-state` の `_fetch` の注入など）。そのとき子孫はまだ走査しておらず、
 * 自分の `data-bind` を取り込んでいないため、そこで宣言したキーが未解決参照として
 * 記録される。応答が遅いと、子孫の走査より先に描画が落ち着き、「Expression key(s)
 * were never provided by any binding」が誤って出ていた。
 *
 * 期待値の根拠は仕様「未解決参照の診断」の次の記述。
 * - 「その時点までに `data-fetch` や `data-bind` の更新で一度でも供給されたキーは
 *   報告しません」
 * - 「子の走査を待っている要素が残っているあいだは出さず、すべての走査が始まった
 *   後に出します」（打ち間違えたキーは走査の後も解決しないため、従来どおり報告する）
 *
 * 集約警告はモジュールの中で共有する状態から出るため、宣言ごとに別のキー名を使う。
 * 初期表示の順（祖先の取得を始めてから子孫を走査する）を作るため、監視を始めてから
 * マークアップを差し込む（`tests/fetch-unscanned-descendant.test.ts` と同じ組み立て）。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MockInstance} from 'vitest';
import Dev from '../src/dev';
import Env from '../src/env';
import {Observer} from '../src/observer';
import {waitForIdle} from './helpers/async';

/** テストから初期化状態を戻すための内部プロパティ */
type ObserverPrivate = {_initialized: boolean};

/** 仕様の集約警告の文言 */
const NEVER_PROVIDED = 'were never provided by any binding';

describe('応答を待つあいだの、まだ走査していない子孫の集約警告', () => {
  let warnSpy: MockInstance<(...args: unknown[]) => void>;
  let respond: () => void;

  beforeEach(async () => {
    Env.setRuntime('embedded');
    Env.setStrictBind(false);
    Dev.set(true);
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
    document.body.innerHTML = '';
    await Observer.init();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>(resolve => {
          respond = () =>
            resolve(
              new Response('{}', {
                status: 200,
                headers: {'Content-Type': 'application/json'},
              }),
            );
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
   * 取得を置いた要素の中へ `inner` を入れ、応答を返す前に描画を落ち着かせてから
   * 応答を返します。
   *
   * @param inner 取得を置いた要素の中身
   * @param outside 取得を置いた要素の後ろに置くマークアップ
   * @returns 待ち合わせの Promise
   */
  async function render(inner: string, outside = ''): Promise<void> {
    const host = document.createElement('div');
    host.innerHTML = `<div data-fetch="/news.json" data-fetch-state>${inner}</div>${outside}`;
    document.body.appendChild(host);
    for (let i = 0; i < 4; i++) {
      await waitForIdle();
    }
    // 応答の前に予約した集約報告を、応答を返す前にすべて走らせる。
    await new Promise(resolve => setTimeout(resolve, 50));
    await waitForIdle();
    respond();
    for (let i = 0; i < 4; i++) {
      await waitForIdle();
    }
  }

  /**
   * 集約警告に `name` が含まれた回数を返します。
   *
   * @param name キー名
   * @returns 回数
   */
  function neverProvidedCount(name: string): number {
    return warnSpy.mock.calls.filter(args =>
      args.some(
        arg =>
          String(arg).includes(NEVER_PROVIDED) &&
          new RegExp(`\\b${name}\\b`).test(String(arg)),
      ),
    ).length;
  }

  it('子孫が自分の data-bind で宣言したキーを、一度も供給されなかったと警告しない', async () => {
    await render(
      '<section data-bind=\'{"newsA":{}}\'>' +
        '<p id="t">{{newsA.title}}</p></section>',
    );

    expect(document.getElementById('t')!.textContent).toBe('');
    expect(neverProvidedCount('newsA')).toBe(0);
  });

  it('打ち間違えたキーは従来どおり警告する', async () => {
    await render(
      '<section data-bind=\'{"newsB":{}}\'>' +
        '<p id="t">{{nwesB.title}}</p></section>',
    );

    expect(neverProvidedCount('nwesB')).toBe(1);
  });

  it('応答を待つあいだに見送った、取得の外の打ち間違いは、走査が始まった後に警告する', async () => {
    // 取得の外の宣言は最初の走査で 1 度だけ評価され、応答の後には評価し直さない。
    // 取得の中には未解決参照が無いため、応答の後に新しく記録されるものも無い。
    await render('<p>{{1 + 1}}</p>', '<p>{{outsideTypoC}}</p>');

    expect(neverProvidedCount('outsideTypoC')).toBe(1);
  });
});
