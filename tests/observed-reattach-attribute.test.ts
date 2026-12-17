/* @vitest-environment jsdom */
/**
 * @fileoverview 付け直した直後に外部のスクリプトが変えた属性を、付け直しの走査が
 * 付け直す前の値へ書き戻さないことのテスト。
 *
 * 期待値は仕様「監視対象」の「付け直した直後に外部のスクリプトが変えた属性は、
 * 付け直す前の値へ書き戻しません。」から取っている。
 *
 * 修正前は、付け直しの走査が通常の属性の値を走査の開始時に読み取っていた。その後に
 * 監視が取り込んだ外部の変更（Bootstrap のモーダルの背景へ足す `show` など）を、
 * 読み取っておいた古い値で上書きしていた。
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import Env from '../src/env';
import {Observer} from '../src/observer';
import {waitForIdle} from './helpers/async';

/** テストから初期化状態を戻すための内部プロパティ */
type ObserverPrivate = {_initialized: boolean};

/**
 * 指定したミリ秒だけ待ちます。
 *
 * @param ms 待つミリ秒
 * @returns 待ち終えたら解決する Promise
 */
const delay = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

/**
 * 監視の取り込みと、それに続く描画が終わるのを待ちます。
 *
 * @returns 待ち終えたら解決する Promise
 */
const settle = async (): Promise<void> => {
  await delay(50);
  await waitForIdle();
};

describe('付け直した直後に外部のスクリプトが変えた属性', () => {
  beforeEach(async () => {
    Env.setRuntime('embedded');
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
    document.body.innerHTML = '';
    await Observer.init();
    await waitForIdle();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    (Observer as unknown as ObserverPrivate)._initialized = false;
    document.body.removeAttribute('data-haori-ready');
  });

  it('外して付け直し、すぐ足した class を書き戻さない', async () => {
    // モーダルの背景と同じ手順: 付け直した同じ同期処理の中で class を足す。
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop fade';
    document.body.append(backdrop);
    backdrop.classList.add('show');
    await settle();
    backdrop.classList.remove('show');
    await settle();
    backdrop.remove();
    await settle();

    document.body.append(backdrop);
    backdrop.classList.add('show');
    await settle();

    // 仕様「監視対象」の「付け直した直後に外部のスクリプトが変えた属性は、
    // 付け直す前の値へ書き戻しません。」
    expect(backdrop.className).toBe('modal-backdrop fade show');
  });

  it('外して付け直し、すぐ外した属性を付け直さない', async () => {
    const element = document.createElement('div');
    element.setAttribute('title', 'before');
    document.body.append(element);
    await settle();
    element.remove();
    await settle();

    document.body.append(element);
    element.removeAttribute('title');
    await settle();

    // 仕様「監視対象」の「付け直した直後に外部のスクリプトが変えた属性は、
    // 付け直す前の値へ書き戻しません。」
    expect(element.hasAttribute('title')).toBe(false);
  });
});
