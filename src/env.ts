/**
 * @fileoverview Haori環境検出機能
 *
 * 実行環境を管理します。
 */

import Dev from './dev';
import Log from './log';

/**
 * Haori.js の実行モードを表します。
 */
export type HaoriRuntime = 'embedded' | 'demo';

const DEFAULT_RUNTIME: HaoriRuntime = 'embedded';

/** 既定の接頭辞（仕様「環境検出」） */
const DEFAULT_PREFIX = 'data-';

/**
 * 指定文字列が有効な実行モードかどうかを判定します。
 *
 * @param runtime 判定対象の文字列。
 * @return 有効な実行モードなら true。
 */
function isHaoriRuntime(runtime: string): runtime is HaoriRuntime {
  return runtime === 'embedded' || runtime === 'demo';
}

/**
 * data-runtime 属性値を実行モードへ正規化します。
 *
 * @param runtime 属性から取得した値。
 * @return 有効な実行モード。属性が未設定なら null、無効値なら embedded。
 */
function resolveRuntimeAttribute(runtime: string | null): HaoriRuntime | null {
  if (runtime === null) {
    return null;
  }

  return isHaoriRuntime(runtime) ? runtime : DEFAULT_RUNTIME;
}

/**
 * `data-runtime-demo-hosts` の一覧に、開いたページのホストが含まれるかを返します。
 *
 * 仕様「demo にするホストの指定」。各項目を `location.host`（ポート付き）と
 * `location.hostname`（ポート無し）の両方と、大文字・小文字を区別せずに比べます。
 *
 * @param hosts 空白で区切ったホストの一覧
 * @return 一致する項目があれば true
 */
function matchesDemoHost(hosts: string): boolean {
  const {host, hostname} = window.location;
  return (
    hosts
      .toLowerCase()
      .split(/\s+/)
      // 前後の空白で生じる空の項目は捨てる。file: で開くと host が空文字になり、
      // 空の値でも一致してしまうため（仕様「demo にするホストの指定」の
      // 「値が空（空白だけ）の場合は、一致する項目が無いので `embedded`」）。
      .filter(entry => entry !== '')
      .some(entry => entry === host || entry === hostname)
  );
}

/**
 * 有効・無効を切り替える属性（`data-dev` / `data-csp`）の値が有効を表すかを返します。
 *
 * 値を書かない属性は有効です。`false` / `off` / `0` だけを無効とみなします。
 *
 * @param value 属性値
 * @returns 有効なら true
 */
function isEnabledAttributeValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized !== 'false' && normalized !== 'off' && normalized !== '0';
}

/**
 * 実行環境を管理するクラスです。
 */
export default class Env {
  private static _prefix: string = DEFAULT_PREFIX;
  private static _runtime: HaoriRuntime = DEFAULT_RUNTIME;
  private static _strictBind: boolean = false;
  private static _csp: boolean = true;

  /**
   * CSP モードが有効かどうかを取得します。
   *
   * 有効な場合、式は `new Function` を使わずに評価します（仕様「CSP モードの
   * 式評価」）。既定は有効です。無効にすると従来の方式（`new Function`）で
   * 評価します（仕様「CSP モード」）。
   *
   * @returns CSP モードなら true。
   */
  public static get csp(): boolean {
    return Env._csp;
  }

  /**
   * CSP モードを設定します。
   *
   * @param enabled 有効にする場合は true。従来の方式にする場合は false。
   * @return 戻り値はありません。
   */
  public static setCsp(enabled: boolean): void {
    Env._csp = enabled;
  }

  /**
   * 厳格バインドモードが有効かどうかを取得します。
   *
   * 有効な場合、バインドに無いキーの参照を検出した時点で `error` ログを出力します。
   * 無効（既定）の場合は正常系として扱い、開発モードで集約警告のみを出します。
   *
   * @returns 厳格バインドモードなら true。
   */
  public static get strictBind(): boolean {
    return Env._strictBind;
  }

  /**
   * 厳格バインドモードを設定します。
   *
   * @param enabled 有効にする場合は true。
   * @return 戻り値はありません。
   */
  public static setStrictBind(enabled: boolean): void {
    Env._strictBind = enabled;
  }

  /**
   * 実行モードを取得します。
   *
   * @returns 実行モード。
   */
  public static get runtime(): HaoriRuntime {
    return Env._runtime;
  }

  /**
   * 実行モードを設定します。
   *
   * @param runtime 設定する実行モード。
   * @return 戻り値はありません。
   */
  public static setRuntime(runtime: string): void {
    Env._runtime = isHaoriRuntime(runtime) ? runtime : DEFAULT_RUNTIME;
  }

  /**
   * 実行環境からプレフィックスと開発モードかどうかを自動検出します。
   * scriptタグにdata-prefixがある場合は、その値+"-"をプレフィックスとして使用します。
   * scriptタグにdata-dev属性がある場合、
   * もしくはローカルホスト系ドメインであれば開発モードを有効化します。
   */
  static detect(): void {
    try {
      const currentScript =
        document.currentScript ||
        document.querySelector('script[src*="haori"]');
      if (currentScript instanceof HTMLScriptElement) {
        const prefix = currentScript.getAttribute('data-prefix') || Env._prefix;
        Env._prefix = Env.normalizePrefix(prefix);

        const runtime = resolveRuntimeAttribute(
          currentScript.getAttribute('data-runtime'),
        );
        const demoHosts = currentScript.getAttribute('data-runtime-demo-hosts');
        if (runtime === 'demo' && demoHosts !== null) {
          // 仕様「demo にするホストの指定」。同じ HTML を静的ファイルサーバと本物の
          // API を持つサーバの両方から返せるよう、ホストが一致したときだけ demo にする。
          Env._runtime = matchesDemoHost(demoHosts) ? 'demo' : 'embedded';
        } else if (runtime !== null) {
          Env._runtime = runtime;
        }

        Env._strictBind = currentScript.hasAttribute(
          `${Env._prefix}strict-bind`,
        );

        const csp = currentScript.getAttribute(`${Env._prefix}csp`);
        if (csp !== null) {
          Env._csp = isEnabledAttributeValue(csp);
        }
      }
      if (
        currentScript instanceof HTMLScriptElement &&
        currentScript.hasAttribute(`${Env._prefix}dev`)
      ) {
        // 値で明示的に切れるようにする。開発モードは下のローカルホスト判定で自動的に
        // 有効になるため、これが無いとローカルで動かす本番相当の計測ができない
        // （開発モードの診断は再描画のたびにスコープ全体を解決する）。
        Dev.set(
          isEnabledAttributeValue(
            currentScript.getAttribute(`${Env._prefix}dev`) ?? '',
          ),
        );
        return;
      }

      // ローカルホスト系ドメインの場合
      const host = window.location.hostname;
      if (
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local')
      ) {
        Dev.set(true);
        return;
      }

      // それ以外は開発モードを無効化
      Dev.set(false);
    } catch {
      // SSRや非ブラウザ環境では無視
    }
  }

  /**
   * `data-prefix` の値を接頭辞へ正規化します。
   *
   * 仕様「接頭辞の規則」の「末尾を除いてハイフンを含められません」。使えない値は
   * エラーを記録し、既定の `data-` を返します。エンジンが付ける属性
   * （`data-haori-*`）と、利用者の宣言が同じ名前にならないようにするためです。
   *
   * @param prefix `data-prefix` の値
   * @returns 末尾にハイフンを付けた接頭辞
   */
  private static normalizePrefix(prefix: string): string {
    const body = prefix.endsWith('-') ? prefix.slice(0, -1) : prefix;
    if (body.includes('-')) {
      Log.error(
        'Haori',
        `data-prefix の値「${prefix}」は使えません。末尾を除いてハイフンを` +
          '含められません。既定の data- で動きます。',
      );
      return DEFAULT_PREFIX;
    }
    return `${body}-`;
  }

  /**
   * プレフィックスを取得します。
   *
   * @returns プレフィックス
   */
  public static get prefix(): string {
    return Env._prefix;
  }
}

// SSR や単体 import のような非ブラウザ環境では起動処理を行わない
// （このモジュールを import しただけで ReferenceError にならないようにする）。
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', Env.detect);
  } else {
    Env.detect();
  }
}
