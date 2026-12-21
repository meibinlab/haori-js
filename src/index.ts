/**
 * @fileoverview Haori-js メインエントリーポイント
 *
 * Haori-jsライブラリのすべての機能を提供するメインファイルです。
 */

import Core from './core';
import Enhance from './enhance';
import Env from './env';
import Fragment from './fragment';
import Form from './form';
import Haori from './haori';
import Log from './log';
import Queue from './queue';
// ブラウザ運用時の監視・自動起動（本番動作）は observer モジュールが担います
import './observer';
// 組み込みの連携 `postal-jp`（郵便番号から住所を補完）を登録します
import './postal_jp';

// メインクラスとユーティリティをエクスポート
export {Core, Enhance, Env, Fragment, Form, Haori, Log, Queue};
export type {HaoriRuntime} from './env';
export type {Enhancer} from './enhance';
export type {Handler} from './handlers';

/**
 * すべてのレンダリングタスク（追従投入分を含む）の完了を待ちます。
 *
 * iife グローバルからは `Haori.waitForRenders()`、ESM では
 * `import {waitForRenders} from 'haori'` で利用できます。
 *
 * @return すべてのレンダリングが完了したら解決される Promise
 */
export const waitForRenders = (): Promise<void> => Haori.waitForRenders();

/**
 * 外部ライブラリ連携（`data-enhance`）の登録窓口です。
 *
 * iife グローバルからは `Haori.enhancers.register(名前, 定義)`、ESM では
 * `import {enhancers} from 'haori'` で利用できます。
 */
export const enhancers = Haori.enhancers;

/**
 * 登録した関数（`data-{event}-run-handler` など）の登録窓口です。
 *
 * iife グローバルからは `Haori.handlers.register(名前, 関数)`、ESM では
 * `import {handlers} from 'haori'` で利用できます。
 */
export const handlers = Haori.handlers;

// デフォルトエクスポート（Haoriをメインとして提供）
export default Haori;

// バージョン情報
export {VERSION as version} from './version';
