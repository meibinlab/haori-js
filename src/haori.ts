import Log from './log';
import Env from './env';
import Enhance from './enhance';
import type {Enhancer} from './enhance';
import {ElementFragment} from './fragment';
import Handlers from './handlers';
import type {Handler} from './handlers';
import Queue from './queue';
import {
  date,
  distinct,
  findBy,
  groupBy,
  monthAdd,
  monthRange,
  now,
  number,
  pageSummary,
  pages,
  range,
  sum,
  today,
} from './builtins';
import type {
  GroupItem,
  MonthItem,
  PageItem,
  PageSummary,
  PagesOptions,
} from './builtins';

/**
 * Haoriクラスは、アプリケーション全体で使用されるユーティリティメソッドを提供します。
 * 挙動を変更する場合は必要に応じてオーバライドしてください。
 */
export default class Haori {
  /**
   * 実行モードを取得します。
   *
   * @return 実行モード。
   */
  public static get runtime(): 'embedded' | 'demo' {
    return Env.runtime;
  }

  /**
   * 実行モードを設定します。
   *
   * @param runtime 設定する実行モード。
   * @return 戻り値はありません。
   */
  public static setRuntime(runtime: string): void {
    Env.setRuntime(runtime);
  }

  /**
   * CSP モードかどうかを取得します。
   *
   * @return CSP モードなら true。
   */
  public static get csp(): boolean {
    return Env.csp;
  }

  /**
   * CSP モードを設定します。最初の式の評価より前に呼んでください。
   *
   * CSP モードでは、式と `*-run` 系の宣言を `new Function` を使わずに評価します
   * （仕様「CSP モード」）。既定は CSP モードです。false を渡すと従来の方式に
   * なり、`<script>` に `data-csp="false"` を書いた場合と同じです。
   *
   * @param enabled CSP モードにする場合は true。従来の方式にする場合は false。
   * @return 戻り値はありません。
   */
  public static setCsp(enabled: boolean): void {
    Env.setCsp(enabled);
  }

  /**
   * 登録した関数（`data-{event}-run-handler` などから呼ぶ関数）の登録窓口です。
   *
   * 例:
   * ```js
   * Haori.handlers.register('editRule', function (event, id) {
   *   // this は宣言を書いた要素
   * });
   * ```
   */
  public static readonly handlers = {
    /**
     * 関数を登録します。
     *
     * @param name 宣言に書く名前
     * @param handler 関数
     * @return 戻り値はありません。
     */
    register(name: string, handler: Handler): void {
      Handlers.register(name, handler);
    },

    /**
     * 登録した関数かどうかを返します。
     *
     * @param name 名前
     * @return 登録してあれば true
     */
    has(name: string): boolean {
      return Handlers.has(name);
    },
  };

  /**
   * 外部ライブラリ連携（`data-enhance`）の登録窓口です。
   *
   * `register(名前, {init, refresh, destroy})` で登録すると、`data-enhance="名前"` を
   * 宣言した要素へ Haori が適用します。適用は要素ごと・名前ごとに一度だけで、
   * `data-each` の再描画や `data-if` の再表示では `refresh`、DOM から外れたときは
   * `destroy` が呼ばれます。登録より前に描画された要素へも遡って適用するため、
   * スクリプトの読み込み順に依存しません。
   *
   * 例:
   * ```js
   * Haori.enhancers.register('choices', {
   *   init: element => new Choices(element),
   *   refresh: (element, instance) => instance.refresh(),
   *   destroy: (element, instance) => instance.destroy(),
   * });
   * ```
   */
  public static readonly enhancers = {
    /**
     * 外部ライブラリ連携を登録します。
     *
     * @param name `data-enhance` に書く名前
     * @param enhancer 連携の定義
     * @return 戻り値はありません。
     */
    register(name: string, enhancer: Enhancer): void {
      Enhance.register(name, enhancer);
    },

    /**
     * 登録済みの連携かどうかを返します。
     *
     * @param name 連携名
     * @return 登録済みなら true
     */
    has(name: string): boolean {
      return Enhance.has(name);
    },
  };

  /**
   * 進行中・追従して投入されるものを含め、すべてのレンダリングタスクの完了を待ちます。
   *
   * `data-each` の大量行のように複数フレームに分割される描画でも、安定して完了する
   * まで待機します。Playwright などの外部テストから、タブ切り替えやクリック後に
   * 描画完了を安全に待機するために利用できます。
   *
   * 例: `await page.evaluate(() => Haori.waitForRenders())`
   *
   * @return すべてのレンダリングが完了したら解決される Promise
   */
  public static waitForRenders(): Promise<void> {
    return Queue.waitForIdle();
  }

  /**
   * 通知ダイアログを表示します。
   *
   * @param message 表示メッセージ
   * @returns 通知が閉じられると解決されるPromise
   */
  public static dialog(message: string): Promise<void> {
    return Queue.enqueue(() => {
      window.alert(message);
    }, true) as Promise<void>;
  }

  /**
   * 通知トーストを表示します。
   *
   * @param message 表示メッセージ
   * @param level メッセージのレベル（省略時は 'info'）
   * @return 通知が表示されると解決されるPromise
   */
  public static async toast(
    message: string,
    level: 'info' | 'warning' | 'error' | 'success' = 'info',
  ): Promise<void> {
    const toast = document.createElement('div');
    toast.className = `haori-toast haori-toast-${level}`;
    toast.textContent = message;
    toast.setAttribute('popover', 'manual');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', level === 'error' ? 'assertive' : 'polite');
    document.body.appendChild(toast);
    toast.showPopover();
    setTimeout(() => {
      try {
        toast.hidePopover();
      } finally {
        toast.remove();
      }
    }, 3000);
  }

  /**
   * 確認ダイアログを表示します。
   *
   * @param message 確認メッセージ
   * @returns ユーザーがOKをクリックした場合はtrue、キャンセルした場合はfalseが解決されるPromise
   */
  public static confirm(message: string): Promise<boolean> {
    return Queue.enqueue(() => {
      return window.confirm(message);
    }, true) as Promise<boolean>;
  }

  /**
   * ダイアログを開きます。
   *
   * @param element 開くダイアログのHTML要素
   */
  public static openDialog(element: HTMLElement): Promise<void> {
    return Queue.enqueue(() => {
      if (element instanceof HTMLDialogElement) {
        // 再表示時に前回のメッセージが残らないよう、開く前にクリアする。
        Haori.clearMessagesSync(element);
        element.showModal();
      } else {
        Log.error('[Haori]', 'Element is not a dialog: ', element);
      }
    }, true) as Promise<void>;
  }

  /**
   * ダイアログを閉じます。
   *
   * @param element 閉じるダイアログのHTML要素
   */
  public static closeDialog(element: HTMLElement): Promise<void> {
    return Queue.enqueue(() => {
      if (element instanceof HTMLDialogElement) {
        element.close();
      } else {
        Log.error('[Haori]', 'Element is not a dialog: ', element);
      }
    }, true) as Promise<void>;
  }

  /**
   * エラーメッセージを追加します。
   *
   * @param target メッセージを表示する要素
   * @param message エラーメッセージ
   */
  public static addErrorMessage(
    target: HTMLElement | HTMLFormElement,
    message: string,
  ): Promise<void> {
    return Haori.addMessage(target, message, 'error');
  }

  /**
   * メッセージをレベル付きで追加します。
   *
   * @param target メッセージを表示する要素
   * @param message メッセージ
   * @param level メッセージのレベル（省略可能）
   */
  public static addMessage(
    target: HTMLElement | HTMLFormElement,
    message: string,
    level?: 'info' | 'warning' | 'error' | 'success',
  ): Promise<void> {
    return Queue.enqueue(() => {
      // 仕様: 入力要素の場合は親要素に、フォーム要素と `data-message-key` /
      // `data-message-key-prefix` を宣言した要素の場合はその要素自身に
      // data-message を付与する（仕様「`data-message` / `data-message-level`」）。
      const recipient = Haori.holdsOwnMessage(target)
        ? target
        : (target.parentElement ?? target);
      recipient.setAttribute('data-message', message);
      if (level !== undefined) {
        recipient.setAttribute('data-message-level', level);
      } else {
        recipient.removeAttribute('data-message-level');
      }
    }, true) as Promise<void>;
  }

  /**
   * 対象のエレメントおよびその子要素のメッセージをクリアします。
   *
   * フォームと、`data-message-key` / `data-message-key-prefix` を宣言した要素
   * 以外を渡した場合は、{@link addMessage} がその要素について付ける親要素の
   * 表示も消します。
   *
   * @param parent メッセージをクリアする親要素
   */
  public static clearMessages(parent: HTMLElement): Promise<void> {
    return Queue.enqueue(() => {
      // `addMessage()` はフォームと宣言した要素以外を渡すと親要素へ付けるため、
      // 同じ要素を渡したクリアでその表示も消す（仕様「`data-message` /
      // `data-message-level`」）。
      if (!Haori.holdsOwnMessage(parent) && parent.parentElement) {
        parent.parentElement.removeAttribute('data-message');
        parent.parentElement.removeAttribute('data-message-level');
      }
      Haori.clearMessagesSync(parent);
    }, true) as Promise<void>;
  }

  /**
   * メッセージを親要素ではなく要素自身に付けるかを判定します。
   *
   * フォームと、入力欄でない要素でエラーの `key` を受け取ると宣言した要素
   * （`data-message-key` / `data-message-key-prefix`）が該当します。宣言した
   * 要素で親要素へ付けると、一覧の行を区別できなくなるためです。
   *
   * @param target 判定する要素
   * @returns 要素自身に付ける場合は true
   */
  private static holdsOwnMessage(target: HTMLElement): boolean {
    return (
      target instanceof HTMLFormElement ||
      target.hasAttribute('data-message-key') ||
      target.hasAttribute('data-message-key-prefix')
    );
  }

  /**
   * 対象のエレメントおよびその子要素のメッセージ属性を同期的に除去します。
   *
   * Queue を介さないため、別の enqueue ブロック内から実行順を保ったまま
   * 呼び出せます。{@link clearMessages} および {@link openDialog} の共通処理です。
   *
   * @param parent メッセージをクリアする親要素
   */
  private static clearMessagesSync(parent: HTMLElement): void {
    parent.removeAttribute('data-message');
    parent.removeAttribute('data-message-level');
    parent.querySelectorAll('[data-message]').forEach(element => {
      // `data-no-eval` の配下に書かれた属性は残す（仕様「`data-no-eval`」）。
      if (ElementFragment.isWithinNoEval(element)) {
        return;
      }
      element.removeAttribute('data-message');
      element.removeAttribute('data-message-level');
    });
  }

  /**
   * 日時を指定フォーマットの文字列へ整形します。
   *
   * テンプレート式中の `haori.date(...)` と同じ実装です。
   *
   * @param value 整形対象の日時（ISO 文字列・エポックミリ秒・Date）
   * @param format フォーマット文字列（省略時は `yyyy/MM/dd HH:mm`）
   * @param timeZone IANA タイムゾーン名（例 `Asia/Tokyo`）。省略時はローカルタイムゾーン
   * @returns 整形済み文字列。整形できない場合は空文字
   */
  public static date(
    value: string | number | Date | null | undefined,
    format?: string,
    timeZone?: string,
  ): string {
    return date(value, format, timeZone);
  }

  /**
   * 現在日時を指定フォーマットの文字列へ整形します。
   *
   * テンプレート式中の `haori.now(...)` と同じ実装です。戻り値は呼び出し時刻に
   * 依存するため冪等ではありません。
   *
   * @param format フォーマット文字列（省略時は `yyyy/MM/dd HH:mm`）
   * @param timeZone IANA タイムゾーン名（例 `Asia/Tokyo`）。省略時はローカルタイムゾーン
   * @returns 整形済みの現在日時文字列
   */
  public static now(format?: string, timeZone?: string): string {
    return now(format, timeZone);
  }

  /**
   * 現在日付に日数を加減した日付を指定フォーマットの文字列へ整形します。
   *
   * テンプレート式中の `haori.today(...)` と同じ実装です。戻り値は呼び出し日に
   * 依存するため冪等ではありません。
   *
   * @param offsetDays 現在日付に加減する日数（負数で過去方向、省略時は 0）
   * @param format フォーマット文字列（省略時は `yyyy-MM-dd`）
   * @param timeZone IANA タイムゾーン名（例 `Asia/Tokyo`）。省略時はローカルタイムゾーン
   * @returns 整形済みの日付文字列。timeZone が不正な場合は空文字
   */
  public static today(
    offsetDays?: number,
    format?: string,
    timeZone?: string,
  ): string {
    return today(offsetDays, format, timeZone);
  }

  /**
   * 数値を桁区切り・小数桁付きの文字列へ整形します。
   *
   * テンプレート式中の `haori.number(...)` と同じ実装です。
   *
   * @param value 整形対象（数値または数値文字列）
   * @param decimals 小数桁数（省略可能）
   * @returns 整形済み文字列。整形できない場合は空文字
   */
  public static number(
    value: number | string | null | undefined,
    decimals?: number,
  ): string {
    return number(value, decimals);
  }

  /**
   * 整数の配列を生成します（終端は排他）。
   *
   * テンプレート式中の `haori.range(...)` と同じ実装です。
   *
   * @param start `end` 省略時は終端、指定時は開始値
   * @param end 終端（排他）
   * @param step 刻み幅（省略時は 1）
   * @returns 整数配列
   */
  public static range(start: number, end?: number, step?: number): number[] {
    return range(start, end, step);
  }

  /**
   * 番号ページネーション用の表示要素列を生成します。
   *
   * テンプレート式中の `haori.pages(...)` と同じ実装です。
   *
   * @param totalPages 総ページ数
   * @param current 現在ページ（0 始まり）
   * @param options 表示調整オプション（window・boundary）
   * @returns 表示要素の配列
   */
  public static pages(
    totalPages: number,
    current: number,
    options?: PagesOptions,
  ): PageItem[] {
    return pages(totalPages, current, options);
  }

  /**
   * `YYYY-MM` 形式の年月文字列に月数を加算します。
   *
   * テンプレート式中の `haori.monthAdd(...)` と同じ実装です。
   *
   * @param value 基準となる年月（`YYYY-MM` 形式）
   * @param delta 加算する月数（負数で過去方向）
   * @returns 加算後の年月（`YYYY-MM` 形式）。不正な入力は空文字
   */
  public static monthAdd(
    value: string | null | undefined,
    delta: number,
  ): string {
    return monthAdd(value, delta);
  }

  /**
   * 基準月から過去方向へ `count + 1` 個の年月配列を降順で返します。
   *
   * テンプレート式中の `haori.monthRange(...)` と同じ実装です。
   *
   * @param count 基準月から遡る月数（戻り値の要素数は `count + 1`）
   * @param base 基準月（`YYYY-MM` 形式、省略時は現在月）
   * @returns 年月情報の降順配列。不正な入力は空配列
   */
  public static monthRange(count: number, base?: string): MonthItem[] {
    return monthRange(count, base);
  }

  /**
   * ページレスポンスから表示用サマリーを作ります。
   *
   * テンプレート式中の `haori.pageSummary(...)` と同じ実装です。
   *
   * @param page ページ情報（`number`・`size`・`totalElements`／`totalCount` 等）
   * @param visibleCount 現在表示している件数（省略可）
   * @returns 表示サマリー
   */
  public static pageSummary(
    page: Record<string, unknown> | null | undefined,
    visibleCount?: number,
  ): PageSummary {
    return pageSummary(page, visibleCount);
  }

  /**
   * 配列から `item[key]` が指定値に一致する最初の要素を返します。
   *
   * テンプレート式中の `haori.findBy(...)` と同じ実装です。比較は文字列化して
   * 行い、一致が無ければ null を返します。
   *
   * @param array 検索対象の配列
   * @param key 比較に使うプロパティ名
   * @param value 一致させたい値（文字列化して比較）
   * @returns 一致した最初の要素。無ければ null
   */
  public static findBy(array: unknown, key: string, value: unknown): unknown {
    return findBy(array, key, value);
  }

  /**
   * 配列の数値合計を返します。
   *
   * テンプレート式中の `haori.sum(...)` と同じ実装です。`key` 省略時は要素自体を、
   * 指定時は `item[key]` を合計し、数値化できない値は無視します。
   *
   * @param array 集計対象の配列
   * @param key 合計するプロパティ名（省略時は要素自体）
   * @returns 数値の合計。対象が無ければ 0
   */
  public static sum(array: unknown, key?: string): number {
    return sum(array, key);
  }

  /**
   * 配列から重複を取り除いた新しい配列を返します。
   *
   * テンプレート式中の `haori.distinct(...)` と同じ実装です。`key` 省略時は要素
   * 自体で、指定時は `item[key]` で重複を判定します（比較は文字列化）。
   *
   * @param array 対象の配列
   * @param key 重複判定に使うプロパティ名（省略時は要素自体）
   * @returns 重複排除後の新しい配列。非配列は空配列
   */
  public static distinct(array: unknown, key?: string): unknown[] {
    return distinct(array, key);
  }

  /**
   * 配列を `item[key]` ごとのグループへ分けて返します。
   *
   * テンプレート式中の `haori.groupBy(...)` と同じ実装です。戻り値は
   * `{key, items}` の配列で、`data-each` で繰り返してグループ描画できます。
   *
   * @param array 対象の配列
   * @param key グループ分けに使うプロパティ名
   * @returns グループ情報の配列。非配列は空配列
   */
  public static groupBy(array: unknown, key: string): GroupItem[] {
    return groupBy(array, key);
  }
}
