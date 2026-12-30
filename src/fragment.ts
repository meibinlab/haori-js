/**
 * @fileoverview 仮想DOM実装
 *
 * メモリ上にノードツリーを保持し、DOMへの反映を非同期で行います。
 * DOMからの読み込みは行わず、オブザーバーとchangeイベントで更新されます。
 */
import Queue from './queue';
import Log from './log';
import Expression from './expression';
import Env from './env';
import Dev from './dev';
import Enhance from './enhance';
import Url from './url';

/**
 * `data-if` が偽の分岐で、エンジンが `disabled` を付与した入力に立てる印。
 *
 * 非表示分岐の入力は値収集の対象外なのに、ブラウザの制約検証（`required` など）の
 * 対象には残るため、表示中の分岐だけを入力しても送信できない状態になります。
 * 非表示のあいだ `disabled` を付けて検証対象から外し、表示へ戻すときに**この印が
 * ある要素だけ**を復帰させます。利用者が自分で付けた `disabled` は印が付かないため
 * 表示後も維持されます。
 *
 * エンジン管理の属性なので、`data-haori-click-lock` と同じく `data-haori-` を
 * 名前空間に使い、オブザーバーの属性処理からも除外します。
 */
export const IF_DISABLED_MARKER = 'data-haori-if-disabled';

/** `disabled` を持てるフォームコントロールのセレクタ。 */
const FORM_CONTROL_SELECTOR = 'input, select, textarea, button, fieldset';

/**
 * 値の変化の種別。
 *
 * - `supply`（供給）: 明示的な値の供給。外部からの `data-bind` 書き換え、
 *   `Core.setBindingData()` の直接呼び出し、リセット、`data-{event}-fetch` の応答反映、
 *   コピー、行の要素データ入れ替え。前の編集を上書きし、後の編集に負ける
 * - `edit`（編集）: `change` / `input` による確定。同じ通番では勝つ
 * - `nonSupply`（非供給更新）: 宣言バインドの再評価、`data-url-param` の再評価、
 *   `data-poll` の応答反映、`_poll` / `_fetch` などのエンジン管理変数の更新。
 *   編集には通番によらず負ける
 *
 * 詳細は `docs/ja/値の供給と権威解決の設計書.md` の要件 R1〜R3 / R7 を参照してください。
 */
export type ValueChangeKind = 'supply' | 'edit' | 'nonSupply';

/**
 * 値の変化の由来（発生順の通番と種別）。
 *
 * 各宛先には「最後に適用された通番より新しい書き込みだけ」を適用します。宛先は
 * 入力欄フラグメントと、要素のバインドデータの経路の 2 種類です。
 */
export interface ValueChangeOrigin {
  /**
   * その変化を起こした**操作が起きた時点**の通番。
   * 非同期の処理が宛先へ到達した時点で発番すると権威の判定が逆転します。
   */
  readonly sequence: number;
  /** 変化の種別 */
  readonly kind: ValueChangeKind;
  /**
   * この更新のうち、**実際に利用者が編集した**バインドデータの経路と、**その編集が
   * 起きた時点**の通番。
   *
   * `change` / `input` の双方向コミットはフォーム全体の収集値を運ぶため、更新全体を
   * 「編集」として扱うと未編集の欄まで編集の権威を得てしまいます。編集された経路だけ
   * をここで示し、残りは `kind` の種別として判定します。
   *
   * 経路ごとに通番を持つのは、**コミットが起きた時点ではなく編集が起きた時点**で
   * 判定するためです。`change` はフォーカスを外した時点で発火するため、編集より
   * ずっと後になります。コミットの通番で主張すると、編集の後・コミットの前に要求
   * された供給（`data-{event}-reset` など）が「編集の方が新しい」と判定されて棄却
   * され、供給が無かったことになります（仕様「ユーザー編集と宣言バインドの権威」の
   * 「供給は、その供給を起こした操作が起きた時点までの編集を解除し、それより後の
   * 編集は残します」）。
   */
  readonly editedPaths?: ReadonlyMap<string, number>;
}

interface EvaluationProfilePlaceholderSnapshot {
  expression: string;
  calls: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

interface EvaluationProfileAttributeSnapshot {
  name: string;
  template: string;
  calls: number;
  totalDurationMs: number;
  maxDurationMs: number;
  placeholders: EvaluationProfilePlaceholderSnapshot[];
}

interface EvaluationProfileTextSnapshot {
  childIndex: number;
  template: string;
  calls: number;
  totalDurationMs: number;
  maxDurationMs: number;
  placeholders: EvaluationProfilePlaceholderSnapshot[];
}

interface EvaluationProfileElementSnapshot {
  elementId: string;
  tagName: string;
  attributes: EvaluationProfileAttributeSnapshot[];
  texts: EvaluationProfileTextSnapshot[];
}

type EvaluationProfileContext =
  | {
      kind: 'attribute';
      element: HTMLElement;
      rawName: string;
      template: string;
    }
  | {
      kind: 'text';
      element: HTMLElement;
      childIndex: number;
      template: string;
    };

interface EvaluationProfileCounter {
  template: string;
  calls: number;
  totalDurationMs: number;
  maxDurationMs: number;
  placeholders: Map<string, EvaluationProfilePlaceholderCounter>;
}

interface EvaluationProfilePlaceholderCounter {
  calls: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

interface EvaluationProfileElementStore {
  tagName: string;
  attributes: Map<string, EvaluationProfileCounter>;
  texts: Map<string, EvaluationProfileCounter>;
}

/**
 * `report()` が返す 1 宣言分の要約です。
 */
interface EvaluationProfileReportEntry {
  /**
   * 宣言の位置。属性は `要素識別子 @属性名`、テキストは `要素識別子 #子の位置`。
   * まとまりの代表として、所要時間の合計が最も大きい要素の位置を載せる
   */
  where: string;

  /** 宣言の元テンプレート */
  template: string;

  /** このまとまりに含まれる要素の数（`data-each` の行なら行の数） */
  elements: number;

  /** 評価回数の合計 */
  calls: number;

  /** 所要時間の合計（ミリ秒） */
  totalDurationMs: number;

  /** 1 回の最大所要時間（ミリ秒） */
  maxDurationMs: number;

  /** 所要時間の合計が全体に占める割合（パーセント、小数第 1 位） */
  sharePercent: number;
}

/**
 * `report()` が返す要約です。
 */
interface EvaluationProfileReport {
  /** 集計期間の評価所要時間の合計（ミリ秒） */
  totalDurationMs: number;

  /** 評価回数の合計 */
  totalCalls: number;

  /** まとめた後の宣言の数 */
  entryCount: number;

  /** 所要時間の合計が大きい順の宣言 */
  top: EvaluationProfileReportEntry[];
}

/**
 * 開発時の属性・テキスト評価回数を集計するレジストリです。
 */
class EvaluationProfileRegistry {
  /** globalThis に公開するキー */
  private static readonly GLOBAL_KEY = '__HAORI_EVALUATION_PROFILE__';

  /** エレメントごとの集計 */
  private static readonly ELEMENT_STORES = new Map<
    string,
    EvaluationProfileElementStore
  >();

  /**
   * 集計中かどうか。
   *
   * 集計は明示的に開始するまで行いません。集計はエレメント識別子の組み立て
   * （`createElementId()` が祖先をたどり、各段で兄弟の位置を数える）を評価ごとに
   * 行うため、開発モードで常に集計すると再描画のコストを押し上げます。開発モードは
   * localhost で自動的に有効になる（仕様「環境検出」）ため、既定では集計しません。
   */
  private static collecting = false;

  /**
   * 集計状態を初期化します。
   */
  public static reset(): void {
    EvaluationProfileRegistry.ELEMENT_STORES.clear();
    EvaluationProfileRegistry.ensureGlobalAccess();
  }

  /**
   * 集計を開始します。
   *
   * @returns 戻り値はありません。
   */
  public static start(): void {
    EvaluationProfileRegistry.collecting = true;
  }

  /**
   * 集計を停止します。
   *
   * @returns 戻り値はありません。
   */
  public static stop(): void {
    EvaluationProfileRegistry.collecting = false;
  }

  /**
   * 集計中かどうかを返します。
   *
   * @returns 集計中なら true
   */
  public static isCollecting(): boolean {
    return EvaluationProfileRegistry.collecting && Dev.isEnabled();
  }

  /**
   * 現在の集計結果スナップショットを返します。
   *
   * @returns エレメントごとの集計結果
   */
  public static snapshot(): EvaluationProfileElementSnapshot[] {
    EvaluationProfileRegistry.ensureGlobalAccess();
    return [...EvaluationProfileRegistry.ELEMENT_STORES.entries()]
      .map(([elementId, store]) => ({
        elementId,
        tagName: store.tagName,
        attributes: [...store.attributes.entries()]
          .map(([name, counter]) => ({
            name,
            template: counter.template,
            calls: counter.calls,
            totalDurationMs: counter.totalDurationMs,
            maxDurationMs: counter.maxDurationMs,
            placeholders: EvaluationProfileRegistry.sortPlaceholders(
              counter.placeholders,
            ),
          }))
          .sort((left, right) => right.calls - left.calls),
        texts: [...store.texts.entries()]
          .map(([childIndex, counter]) => ({
            childIndex: Number(childIndex),
            template: counter.template,
            calls: counter.calls,
            totalDurationMs: counter.totalDurationMs,
            maxDurationMs: counter.maxDurationMs,
            placeholders: EvaluationProfileRegistry.sortPlaceholders(
              counter.placeholders,
            ),
          }))
          .sort((left, right) => right.calls - left.calls),
      }))
      .sort((left, right) => {
        const leftCalls =
          left.attributes.reduce((sum, item) => sum + item.calls, 0) +
          left.texts.reduce((sum, item) => sum + item.calls, 0);
        const rightCalls =
          right.attributes.reduce((sum, item) => sum + item.calls, 0) +
          right.texts.reduce((sum, item) => sum + item.calls, 0);
        return rightCalls - leftCalls;
      });
  }

  /** `report()` の既定の出力件数 */
  private static readonly DEFAULT_REPORT_LIMIT = 20;

  /**
   * 所要時間の合計が大きい宣言から順に並べた要約を返します。
   *
   * `snapshot()` は要素ごとの生の集計なので、どの宣言が時間を使ったかを知るには
   * 集計する側でまとめ直す必要があります。遅い操作の原因を報告してもらうときに
   * 手作業の集計を挟まないよう、順位付きの要約をここで組み立てます
   * （仕様「重い宣言の一覧（`report`）」）。
   *
   * **まとめる単位は宣言です。** `data-each` の行テンプレートに書いた 1 つの宣言は
   * 行の数だけ要素に現れるため、要素単位のままでは同じ宣言が行の数だけ並び、
   * いずれも `calls` が 1 になって「どの宣言が重いか」が読めません。
   *
   * @param limit 出力する宣言の数。既定は 20
   * @returns 要約。合計は `limit` で絞る前の全件から求める
   */
  public static report(
    limit: number = EvaluationProfileRegistry.DEFAULT_REPORT_LIMIT,
  ): EvaluationProfileReport {
    /** 宣言のまとまり。キーは「位置の種別・名前・テンプレート」 */
    const groups = new Map<
      string,
      EvaluationProfileReportEntry & {representativeDurationMs: number}
    >();
    let totalDurationMs = 0;
    let totalCalls = 0;
    /**
     * 1 要素分の集計をまとまりへ足します。
     *
     * @param key まとまりのキー
     * @param where この要素での位置
     * @param counter 集計値
     */
    const merge = (
      key: string,
      where: string,
      counter: {
        template: string;
        calls: number;
        totalDurationMs: number;
        maxDurationMs: number;
      },
    ): void => {
      totalDurationMs += counter.totalDurationMs;
      totalCalls += counter.calls;
      const existing = groups.get(key);
      if (existing === undefined) {
        groups.set(key, {
          where,
          template: counter.template,
          elements: 1,
          calls: counter.calls,
          totalDurationMs: counter.totalDurationMs,
          maxDurationMs: counter.maxDurationMs,
          sharePercent: 0,
          representativeDurationMs: counter.totalDurationMs,
        });
        return;
      }
      existing.elements += 1;
      existing.calls += counter.calls;
      existing.totalDurationMs += counter.totalDurationMs;
      existing.maxDurationMs = Math.max(
        existing.maxDurationMs,
        counter.maxDurationMs,
      );
      // 代表の位置は所要時間の合計が最も大きい要素にする（調べ始める先として
      // 意味があるのは、そのまとまりで最も時間を使った要素）。
      if (counter.totalDurationMs > existing.representativeDurationMs) {
        existing.where = where;
        existing.representativeDurationMs = counter.totalDurationMs;
      }
    };
    EvaluationProfileRegistry.snapshot().forEach(element => {
      element.attributes.forEach(attribute => {
        merge(
          `@${attribute.name}\n${attribute.template}`,
          `${element.elementId} @${attribute.name}`,
          attribute,
        );
      });
      element.texts.forEach(text => {
        merge(
          `#${text.childIndex}\n${text.template}`,
          `${element.elementId} #${text.childIndex}`,
          text,
        );
      });
    });
    const entries = [...groups.values()].map(
      ({representativeDurationMs: _representative, ...entry}) => entry,
    );
    entries.sort((left, right) => right.totalDurationMs - left.totalDurationMs);
    const top = entries.slice(0, limit).map(entry => ({
      ...entry,
      sharePercent:
        totalDurationMs > 0
          ? Math.round((entry.totalDurationMs / totalDurationMs) * 1000) / 10
          : 0,
    }));
    const report: EvaluationProfileReport = {
      totalDurationMs,
      totalCalls,
      entryCount: entries.length,
      top,
    };
    EvaluationProfileRegistry.logReport(report);
    return report;
  }

  /**
   * 要約を表形式でコンソールへ出力します。
   *
   * 戻り値をそのまま読むと入れ子が深く、コンソールで折り畳まれて読みにくいため、
   * 貼り付けやすい形でも出します。
   *
   * @param report 出力する要約
   * @returns 戻り値はありません。
   */
  private static logReport(report: EvaluationProfileReport): void {
    const lines = report.top.map((entry, index) => {
      const rank = String(index + 1).padStart(2);
      const duration = entry.totalDurationMs.toFixed(1).padStart(9);
      const share = `${entry.sharePercent.toFixed(1)}%`.padStart(6);
      const calls = String(entry.calls).padStart(6);
      const elements = String(entry.elements).padStart(4);
      const max = entry.maxDurationMs.toFixed(1).padStart(8);
      return (
        `${rank}. ${duration}ms ${share} calls=${calls}` +
        ` elements=${elements} max=${max}ms` +
        ` ${entry.where}  ${entry.template}`
      );
    });
    Log.info(
      '[Haori][evaluation-profile]',
      `total=${report.totalDurationMs.toFixed(1)}ms` +
        ` calls=${report.totalCalls}` +
        ` declarations=${report.entryCount}\n` +
        lines.join('\n'),
    );
  }

  /**
   * 評価呼び出しを記録します。
   *
   * @param context 評価コンテキスト
   * @param expressions 今回評価した式一覧
   */
  public static record(
    context: EvaluationProfileContext | undefined,
    expressions: Array<{expression: string; durationMs: number}>,
    totalDurationMs: number,
  ): void {
    if (!Dev.isEnabled() || !context || expressions.length === 0) {
      return;
    }
    EvaluationProfileRegistry.ensureGlobalAccess();
    if (!EvaluationProfileRegistry.isCollecting()) {
      return;
    }
    const store = EvaluationProfileRegistry.getOrCreateElementStore(
      context.element,
    );
    if (context.kind === 'attribute') {
      const counter = EvaluationProfileRegistry.getOrCreateCounter(
        store.attributes,
        context.rawName,
        context.template,
      );
      EvaluationProfileRegistry.updateCounter(
        counter,
        expressions,
        totalDurationMs,
      );
      return;
    }
    const counter = EvaluationProfileRegistry.getOrCreateCounter(
      store.texts,
      String(context.childIndex),
      context.template,
    );
    EvaluationProfileRegistry.updateCounter(
      counter,
      expressions,
      totalDurationMs,
    );
  }

  /**
   * globalThis から dev-only の取得窓口を参照できるようにします。
   */
  private static ensureGlobalAccess(): void {
    if (!Dev.isEnabled()) {
      return;
    }
    const globalRecord = globalThis as Record<string, unknown>;
    if (globalRecord[EvaluationProfileRegistry.GLOBAL_KEY] !== undefined) {
      return;
    }
    globalRecord[EvaluationProfileRegistry.GLOBAL_KEY] = {
      start: () => EvaluationProfileRegistry.start(),
      stop: () => EvaluationProfileRegistry.stop(),
      reset: () => EvaluationProfileRegistry.reset(),
      snapshot: () => EvaluationProfileRegistry.snapshot(),
      report: (limit?: number) => EvaluationProfileRegistry.report(limit),
    };
  }

  /**
   * エレメント単位の集計ストアを取得または初期化します。
   *
   * @param element 対象エレメント
   * @returns 集計ストア
   */
  private static getOrCreateElementStore(
    element: HTMLElement,
  ): EvaluationProfileElementStore {
    const elementId = EvaluationProfileRegistry.createElementId(element);
    const existing = EvaluationProfileRegistry.ELEMENT_STORES.get(elementId);
    if (existing) {
      return existing;
    }
    const store: EvaluationProfileElementStore = {
      tagName: element.tagName.toLowerCase(),
      attributes: new Map(),
      texts: new Map(),
    };
    EvaluationProfileRegistry.ELEMENT_STORES.set(elementId, store);
    return store;
  }

  /**
   * カウンタを取得または初期化します。
   *
   * @param counters 種別ごとのカウンタマップ
   * @param key カウンタキー
   * @param template 元テンプレート
   * @returns カウンタ
   */
  private static getOrCreateCounter(
    counters: Map<string, EvaluationProfileCounter>,
    key: string,
    template: string,
  ): EvaluationProfileCounter {
    const existing = counters.get(key);
    if (existing) {
      return existing;
    }
    const counter: EvaluationProfileCounter = {
      template,
      calls: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
      placeholders: new Map(),
    };
    counters.set(key, counter);
    return counter;
  }

  /**
   * プレースホルダカウンタを取得または初期化します。
   *
   * @param placeholders プレースホルダカウンタマップ
   * @param expression 式文字列
   * @returns プレースホルダカウンタ
   */
  private static getOrCreatePlaceholder(
    placeholders: Map<string, EvaluationProfilePlaceholderCounter>,
    expression: string,
  ): EvaluationProfilePlaceholderCounter {
    const existing = placeholders.get(expression);
    if (existing) {
      return existing;
    }
    const counter: EvaluationProfilePlaceholderCounter = {
      calls: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
    };
    placeholders.set(expression, counter);
    return counter;
  }

  /**
   * カウンタへ今回の評価結果を加算します。
   *
   * @param counter 更新対象カウンタ
   * @param expressions 今回評価した式一覧
   * @param totalDurationMs 今回の総所要時間
   */
  private static updateCounter(
    counter: EvaluationProfileCounter,
    expressions: Array<{expression: string; durationMs: number}>,
    totalDurationMs: number,
  ): void {
    counter.calls += 1;
    counter.totalDurationMs += totalDurationMs;
    counter.maxDurationMs = Math.max(counter.maxDurationMs, totalDurationMs);
    expressions.forEach(expression => {
      const placeholder = EvaluationProfileRegistry.getOrCreatePlaceholder(
        counter.placeholders,
        expression.expression,
      );
      placeholder.calls += 1;
      placeholder.totalDurationMs += expression.durationMs;
      placeholder.maxDurationMs = Math.max(
        placeholder.maxDurationMs,
        expression.durationMs,
      );
    });
  }

  /**
   * プレースホルダ集計を calls 降順で返します。
   *
   * @param placeholders プレースホルダ集計
   * @returns スナップショット
   */
  private static sortPlaceholders(
    placeholders: Map<string, EvaluationProfilePlaceholderCounter>,
  ): EvaluationProfilePlaceholderSnapshot[] {
    return [...placeholders.entries()]
      .map(([expression, counter]) => ({
        expression,
        calls: counter.calls,
        totalDurationMs: counter.totalDurationMs,
        maxDurationMs: counter.maxDurationMs,
      }))
      .sort((left, right) => {
        if (right.calls !== left.calls) {
          return right.calls - left.calls;
        }
        return right.totalDurationMs - left.totalDurationMs;
      });
  }

  /**
   * 現在時刻のタイムスタンプを返します。
   *
   * @returns ミリ秒
   */
  private static now(): number {
    return globalThis.performance?.now() ?? Date.now();
  }

  /**
   * 評価処理の所要時間を計測します。
   *
   * @param callback 計測対象
   * @returns 結果と所要時間
   */
  public static measure<T>(callback: () => T): {
    value: T;
    durationMs: number;
  } {
    if (!EvaluationProfileRegistry.isCollecting()) {
      // 集計していないときは時刻を読まない。式ごとに 2 回呼ぶため、宣言の多い画面では
      // 誰も見ない計測のために無視できない回数の呼び出しが積み上がる。
      return {value: callback(), durationMs: 0};
    }
    const startedAt = EvaluationProfileRegistry.now();
    const value = callback();
    return {
      value,
      durationMs: EvaluationProfileRegistry.now() - startedAt,
    };
  }

  /**
   * エレメント識別子を生成します。
   *
   * @param element 対象エレメント
   * @returns 識別子
   */
  private static createElementId(element: HTMLElement): string {
    const segments: string[] = [];
    let current: Element | null = element;
    while (current) {
      let segment = current.tagName.toLowerCase();
      const rawId = current.getAttribute('id') || '';
      if (rawId.trim() !== '') {
        segment += `#${rawId.trim()}`;
        segments.unshift(segment);
        break;
      }
      const deriveName = current.getAttribute(`${Env.prefix}derive-name`);
      if (deriveName && deriveName.trim() !== '') {
        segment += `[${Env.prefix}derive-name="${deriveName.trim()}"]`;
      }
      const parent: Element | null = current.parentElement;
      if (parent) {
        segment += `:nth-child(${[...parent.children].indexOf(current) + 1})`;
      }
      segments.unshift(segment);
      current = parent;
    }
    return segments.join(' > ');
  }
}

/**
 * 属性評価結果の詳細です。
 */
export interface AttributeEvaluationDetail {
  /** 評価済みの値 */
  value: string | false | unknown | null;

  /** 未解決参照が含まれていたかどうか */
  hasUnresolvedReference: boolean;
}

/**
 * 配下を評価しない宣言の属性名。`data-prefix` の接頭辞に従いません
 * （仕様「`data-no-eval`」）。
 */
export const NO_EVAL_ATTRIBUTE = 'data-no-eval';

/**
 * 仮想DOMのフラグメントの抽象クラス。
 */
export default abstract class Fragment {
  /** フラグメントの対象ノードに対するキャッシュ */
  protected static readonly FRAGMENT_CACHE = new WeakMap<Node, Fragment>();

  /**
   * フラグメントを取得もしくは作成します。
   *
   * @param node 対象ノード
   * @returns フラグメント
   */
  public static get(node: HTMLElement): ElementFragment;
  public static get(node: Text): TextFragment;
  public static get(node: Comment): CommentFragment;
  public static get(node: Node | null): Fragment | null;
  public static get(node: Node | null): Fragment | null {
    if (node == null) {
      return null;
    }
    if (Fragment.FRAGMENT_CACHE.has(node)) {
      return Fragment.FRAGMENT_CACHE.get(node)!;
    }
    let fragment;
    const nodeType = Fragment.readNodeType(node);
    switch (nodeType) {
      case Node.ELEMENT_NODE:
        fragment = new ElementFragment(node as HTMLElement);
        break;
      case Node.TEXT_NODE:
        fragment = new TextFragment(node as Text);
        break;
      case Node.COMMENT_NODE:
        fragment = new CommentFragment(node as Comment);
        break;
      default:
        Log.warn('[Haori]', 'Unsupported node type:', nodeType);
        return null;
    }
    return fragment;
  }

  /**
   * ノードの種類を、`<form>` の名前付きの欄に隠されない方法で読みます。
   *
   * ブラウザは `<form>` の中の名前付きの欄を同じ名前のプロパティとして `<form>` に
   * 持たせるため、`name="nodeType"` の欄があると `form.nodeType` は欄を返します
   * （仕様「`name`」）。`Node.prototype` の getter を直接呼んで、本来の値を読みます。
   *
   * @param node 対象ノード
   * @returns ノードの種類（`Node.ELEMENT_NODE` など）
   */
  private static readNodeType(node: Node): number {
    const descriptor = Object.getOwnPropertyDescriptor(
      Node.prototype,
      'nodeType',
    )!;
    return descriptor.get!.call(node) as number;
  }

  /**
   * キャッシュ済みのフラグメントを返します。無ければ作成せず `null` を返します。
   *
   * `get()` はフラグメントを作成するため、「Haori が既に知っているノードか」の
   * 判定には使えません。
   *
   * @internal 監視と木の組み立てで、既知のノードかを判定するために使います。
   * @param node 対象ノード
   * @returns キャッシュ済みのフラグメント。無ければ `null`
   */
  public static peek(node: Node): Fragment | null {
    return Fragment.FRAGMENT_CACHE.get(node) ?? null;
  }

  /** 親フラグメント */
  protected parent: ElementFragment | null = null;

  /** 対象ノード */
  protected readonly target: Node;

  /** フラグメントがDOMにマウントされているかどうか */
  protected mounted = false;

  /** ノード更新スキップフラグ（オブザーバーによる無限ループ対応） */
  protected skipMutationNodes = false;

  /** エンジン自身が出し入れしている最中の子ノード（観測の取り込み対象外） */
  private readonly skipMutationNodeSet = new Set<Node>();

  /**
   * フラグメントのコンストラクタ。
   *
   * @param target 対象ノード
   */
  protected constructor(target: Node) {
    this.target = target;
    Fragment.FRAGMENT_CACHE.set(target, this);
  }

  /**
   * 指定した子ノードを、エンジン自身が出し入れしている最中かどうかを返します。
   *
   * @param node 判定する子ノード
   * @returns エンジンが出し入れ中なら true
   */
  public isSkipMutationNode(node: Node): boolean {
    return this.skipMutationNodeSet.has(node);
  }

  /**
   * 子ノードを「エンジンが出し入れ中」として登録します。
   *
   * @param node 対象の子ノード
   * @returns 戻り値はありません。
   */
  protected holdSkipMutationNode(node: Node): void {
    this.skipMutationNodeSet.add(node);
  }

  /**
   * 子ノードの「エンジンが出し入れ中」の登録を外します。
   *
   * @param node 対象の子ノード
   * @returns 戻り値はありません。
   */
  protected releaseSkipMutationNode(node: Node): void {
    this.skipMutationNodeSet.delete(node);
  }

  /**
   * フラグメントをDOMから除去します。
   *
   * @return 除去のPromise
   */
  public unmount(): Promise<void> {
    if (!this.mounted || this.skipMutationNodes) {
      return Promise.resolve();
    }
    if (this.parent) {
      const parent = this.parent;
      const prevSkip = parent.skipMutationNodes;
      parent.holdSkipMutationNode(this.target);
      return Queue.enqueue(() => {
        parent.skipMutationNodes = true;
        if (this.target.parentNode === parent.getTarget()) {
          parent.getTarget().removeChild(this.target);
        }
        this.mounted = false;
      }).finally(() => {
        parent.skipMutationNodes = prevSkip;
        parent.releaseSkipMutationNode(this.target);
      }) as Promise<void>;
    } else {
      // 親フラグメント情報が無くても、DOM 上に親ノードが存在する場合は安全に除去する。
      const host = this.target.parentNode as HTMLElement | null;
      if (host) {
        return Queue.enqueue(() => {
          if (this.target.parentNode === host) {
            host.removeChild(this.target);
          }
          this.mounted = false;
        }) as Promise<void>;
      }
      this.mounted = false;
    }
    return Promise.resolve();
  }

  /**
   * フラグメントをDOMに追加します。
   *
   * @return 追加のPromise
   */
  public mount(): Promise<void> {
    if (this.mounted || this.skipMutationNodes) {
      return Promise.resolve();
    }
    if (this.parent) {
      const parent = this.parent;
      const prevSkip = parent.skipMutationNodes;
      parent.holdSkipMutationNode(this.target);
      return Queue.enqueue(() => {
        parent.skipMutationNodes = true;
        if (this.target.parentNode !== parent.getTarget()) {
          // 既に同じ親なら何もしない
          parent.getTarget().appendChild(this.target);
        }
        this.mounted = true;
      }).finally(() => {
        parent.skipMutationNodes = prevSkip;
        parent.releaseSkipMutationNode(this.target);
      }) as Promise<void>;
    }
    return Promise.resolve();
  }

  /**
   * フラグメントのマウント状態を取得します。
   *
   * @returns マウント状態
   */
  public isMounted(): boolean {
    return this.mounted;
  }

  /**
   * フラグメントのマウント状態を設定します。
   *
   * @param mounted マウント状態
   */
  public setMounted(mounted: boolean): void {
    this.mounted = mounted;
  }

  /**
   * フラグメントをクローンします。
   *
   * @returns クローンされたフラグメント
   */
  public abstract clone(): Fragment;

  /**
   * フラグメントとノードを削除します。
   *
   * @param unmount DOMからの除去を行うかどうか（内部の子呼び出しの場合のみfalseとする）
   * @return 除去のPromise
   */
  public remove(unmount = true): Promise<void> {
    if (this.parent) {
      this.parent.removeChild(this);
    }
    Fragment.FRAGMENT_CACHE.delete(this.target);
    if (unmount) {
      return this.unmount();
    }
    return Promise.resolve();
  }

  /**
   * 対象ノードを取得します。
   *
   * @returns 対象ノード
   */
  public getTarget(): Node {
    return this.target;
  }

  /**
   * 親フラグメントを取得します。
   *
   * @returns 親フラグメント
   */
  public getParent(): ElementFragment | null {
    return this.parent;
  }

  /**
   * 親フラグメントを設定します。
   *
   * @param parent 親フラグメント
   */
  public setParent(parent: ElementFragment | null): void {
    this.parent = parent;
  }
}

/**
 * エレメントフラグメント。
 * DOM要素を表現し、子ノードを持つことができます。
 */
export class ElementFragment extends Fragment {
  /**
   * `<input type="number">` が値として受け付ける文字列の形。
   *
   * 省略可の `-`、数字列、省略可の小数部、省略可の指数部で、先頭が `.` の小数も
   * 受け付けます（Chromium で実測した受理範囲）。`+5` / `5.` / `0x10` / `1_000` /
   * 前後に空白のある数字 / `Infinity` はブラウザが空表示にするため受け付けません。
   * ここを緩めると、画面に出ていない値が収集・送信されます（仕様「収集は DOM を
   * 真とする」）。
   */
  private static readonly NUMBER_INPUT_PATTERN =
    /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  /** `data-value-type` で宣言できる収集値の型（仕様「`data-value-type`」） */
  private static readonly VALUE_TYPE_NAMES: ReadonlySet<string> = new Set([
    'boolean',
    'number',
    'string',
    'lines',
  ]);

  /**
   * `data-no-eval` の断片を 1 つでも作ったかどうか。作っていなければ、内側かどうかの
   * 判定で祖先をたどらずに済みます。
   */
  private static noEvalCreated = false;

  /** `data-value-type` の宣言について警告済みのキー（同じ宣言で繰り返さない） */
  private static readonly loggedValueTypeDeclarations = new Set<string>();

  /** HTML 真偽属性名のセット */
  private static readonly BOOLEAN_ATTRIBUTES = new Set([
    'allowfullscreen',
    'async',
    'autofocus',
    'autoplay',
    'checked',
    'controls',
    'default',
    'defer',
    'disabled',
    'hidden',
    'inert',
    'ismap',
    'loop',
    'multiple',
    'muted',
    'nomodule',
    'novalidate',
    'open',
    'playsinline',
    'readonly',
    'required',
    'reversed',
    'selected',
  ]);

  /**
   * URL を値に取る属性。
   *
   * 式を含む宣言の評価結果が `javascript:` / `vbscript:` なら属性を削除します
   * （仕様「プレースホルダ解決規則」の URL 属性）。
   */
  private static readonly URL_ATTRIBUTES = new Set([
    'href',
    'src',
    'action',
    'formaction',
    'xlink:href',
    'poster',
    'data',
    'cite',
    'background',
  ]);

  /** inputイベントを発生させるタイプ */
  private static readonly INPUT_EVENT_TYPES = [
    'text',
    'password',
    'email',
    'url',
    'tel',
    'search',
    'number',
    'range',
    'color',
    'date',
    'datetime-local',
    'month',
    'time',
    'week',
  ];

  /** 子フラグメントのリスト */
  private readonly children: Fragment[] = [];

  /** 属性名に対する属性情報のマップ */
  private readonly attributeMap = new Map<string, AttributeContents>();

  /** バインドデータ */
  private bindingData: Record<string, unknown> | null = null;

  /**
   * バインドデータ更新（DOM 反映・再評価）を呼出順（FIFO）で直列化するための
   * チェーン。同一フラグメントへの並行呼出による適用順の逆転を防ぐ。
   */
  private bindingWorkChain: Promise<void> = Promise.resolve();

  /**
   * 実行中のバインドワーク（`Core.setBindingData` の work）の入れ子数。
   * await をまたぐワークの全期間にわたって 0 より大きくなる。`> 0` の間は、
   * このフラグメントのバインドワークが（配下の `data-fetch` 等を）await しながら
   * 実行中であることを表す。マネージド fetch の bind-back が同一フラグメントを
   * 指す場合に、FIFO キューへ積むと自己デッドロックするため、この状態を見て
   * 即時実行（reentrant）へ切り替える判定に使う。
   */
  private bindingWorkActive = 0;

  /**
   * このフラグメントへ最後に適用された明示的な値の供給の通番（未適用は 0）。
   *
   * 供給同士は後勝ちです（仕様「反映待ちの間に起きた変化」）。古い供給が後から届いた供給を上書きしない
   * よう、供給を起こした操作の通番と比べて判定します。初期化も 1 つの供給として
   * 同じ列で数えます（`isSupplyStale()`）。
   */
  private lastSupplySequence = 0;

  /**
   * このフラグメントが最後に初期化された時点の通番（未初期化は 0）。
   *
   * バインドデータ更新（`Core.setBindingData()`）は「data-bind 属性の反映 → 入力欄
   * への書き戻し → 再評価（行生成）→ 載らなかった書き込みの載せ直し」を非同期に
   * 行うため、呼び出しの後もしばらく DOM を書き換え続けます。この途中で初期化が
   * 始まると、初期化でクリアした値が後段で書き戻され、クリアが効かなくなります。
   * 更新の開始時点の通番と比べて「その後に初期化されたか」を判定するために使います。
   */
  private lastResetSequence = 0;

  /** 生成時点の data-bind 属性の生値（リセット時の初期状態復元用） */
  private readonly initialBindAttribute: string | null = null;

  /** 子孫要素へ公開する派生バインドデータ */
  private derivedBindingData: Record<string, unknown> | null = null;

  /** バインドデータのキャッシュ */
  private bindingDataCache: Record<string, unknown> | null = null;

  /** 子孫要素向けバインドデータのキャッシュ */
  private descendantBindingDataCache: Record<string, unknown> | null = null;

  /**
   * 配下を評価しない宣言（`data-no-eval`）の内側にある要素かどうか。
   *
   * 真の断片は属性も子も取り込まないため、自身と配下の式・宣言は働きません
   * （仕様「`data-no-eval`」）。作った時点で決め、後から属性を付け外ししても
   * 変えません。
   */
  private readonly noEval: boolean;

  /** 表示状態 */
  private visible = true;

  /** 元の display 値 */
  private display: string | null = null;

  /** 元の display の優先度 */
  private displayPriority: string | null = null;

  /** each用のテンプレート */
  private template: ElementFragment | null = null;

  /**
   * each テンプレートが行スコープの値だけで描画できるかどうか（未判定は null）。
   * テンプレートは差し替えられるまで不変なので、判定結果を保持して再利用する。
   */
  private rowLocalTemplate: boolean | null = null;

  /** each比較用のキー */
  private listKey: string | null = null;

  /** 直近に描画した each 行の入力署名 */
  private renderSignature: string | null = null;

  /** 直近に描画した data-each 全体の入力署名 */
  private eachInputSignature: string | null = null;

  /** 直近に公開した data-derive subtree の入力署名 */
  private deriveSubtreeSignature: string | null = null;

  /** 直近に評価した data-derive の入力署名 */
  private deriveInputSignature: string | null = null;

  /** fresh clone 初期化を subtree ごと省略できるかどうか */
  private freshInitializationSkippable = false;

  /**
   * 走査（初期化）を済ませたかどうか。
   *
   * 優先属性（`data-bind` / `data-url-param` など）を反映した時点で立てます。
   * バインド更新に伴う `data-fetch` / `data-import` の再評価は、これが立った要素
   * だけを対象にします。複製では引き継ぎません（複製は自分の初期化で立てます）。
   */
  private initialized = false;

  /**
   * 自分の属性を反映している最中で、子の走査がまだ始まっていないかどうか。
   *
   * これが立った要素の配下は、まだ走査していない。描画の再評価がその配下を
   * 評価しても、未解決参照の警告は出さず、配下の走査での評価に任せる（仕様
   * 「`data-fetch`」の「ただし、まだ走査していない子孫の評価では、未解決参照の
   * 警告を出しません」）。
   */
  private childInitializationPending = false;

  /** valueプロパティの値（複数選択 select は文字列配列を保持する） */
  private value: string | number | boolean | string[] | null = null;

  /**
   * 自身が書き込み中の属性名（オブザーバーによる無限ループ対応）。
   *
   * Haori が属性へ書き込むと `MutationObserver` がその変化を観測し、同じ属性へ
   * 書き戻そうとします。書き込みが完了するまで**その属性名**を記録しておき、記録に
   * ある属性への書き込みは行いません。
   *
   * **属性名ごとに持ちます。** 要素ごとの真偽値 1 つにすると、キュー待ちの書き込みが
   * ある間はその要素の**別の属性**への書き込みまで捨ててしまいます（`data-fetch` の
   * 評価結果を属性へ書いている最中に、応答の self-bind が `data-bind` 属性へ
   * ミラーできず、属性と in-memory が食い違って残る不具合になっていました）。
   *
   * 値は書き込みの完了 Promise です。**同じ属性へ内部から届いた書き込みは捨てず**、
   * この Promise を待ってから改めて反映します（後勝ち、仕様「反映待ちの間に起きた変化」）。捨てるのは
   * オブザーバー由来の書き戻し（＝自分の書き込みのエコー。ここがループの断ち口）と
   * 削除だけです。
   */
  private readonly selfWritingAttributes = new Map<string, Promise<void>>();

  /** 値変更スキップフラグ（更新イベントによる無限ループ対応） */
  private skipChangeValue = false;

  /**
   * 直近に Haori 自身が書き込んだ値を DOM が受け付けられなかったかどうか。
   *
   * `<select>` は該当する `<option>` が無いと値の代入が無視され、空のままになります
   * （候補を `data-each` で流し込む構成では、入力欄への書き戻しが行生成より前に走る
   * ため起こり得ます）。この状態では DOM が内部値を表現できていないため、収集時に
   * DOM を真として読むと、供給された値が画面に見えている別の値へ化けます。
   * DOM を読んでよいかを判断するために記録します（`getValueForCollection()` を参照）。
   */
  private valueWriteUnapplied = false;

  /**
   * 直近の書き込みを DOM が受け付けなかったフラグメントの集合。
   *
   * 候補が揃った後に載せ直せるよう、再試行の対象として控えます
   * （`retryUnappliedValueWrites()` を参照）。載った時点、および DOM から値を
   * 取り込んだ時点で外します。
   */
  private static readonly UNAPPLIED_VALUE_WRITES = new Set<ElementFragment>();

  /**
   * 描画キュー待ちの値の書き込み（無い場合は null）。
   *
   * 待っている間に別の値が要求されたとき、その完了を待ってから改めて反映するために
   * 保持します。捨ててしまうと、最後に供給された値が画面にもバインドにも載りません。
   */
  private pendingValueWrite: Promise<void> | null = null;

  /**
   * 値に影響する事象の通番の発番元（全フラグメント共通、単調増加）。
   *
   * ユーザー編集と明示的な値の供給（初期化を含む）を**同じ 1 本の列**で数えます。
   * 系統を分けると「編集と初期化のどちらが先か」を比較できず、互いを見られない
   * まま別々に判定することになります（`docs/ja/値の供給と権威解決の設計書.md`）。
   */
  private static sequenceCounter = 0;

  /**
   * この入力欄を最後にユーザーが編集したときの通し番号（未編集は 0）。
   * 「ある時点より後に編集されたか」を比較するために使う。
   */
  private userEditSequence = 0;

  /**
   * 明示的な値の供給を最後に受けた時点のユーザー編集通し番号（未受領は 0）。
   * これより大きい `userEditSequence` を持つ入力欄は「まだ供給で上書きされて
   * いない編集を抱えている」とみなし、宣言バインドの再適用対象から外す。
   */
  private authoritativeValueSequence = 0;

  /**
   * この入力欄へ最後に適用した権威ある値の通番（未適用は 0）。
   *
   * 「権威ある値」は供給と編集だけです（`ValueChangeKind`）。非供給更新は台帳を
   * 更新しません。更新させると、絶えず走る宣言バインドの再評価が最新の通番を
   * 記録してしまい、後から届く正当な供給を古いと誤判定します。
   */
  private lastValueSequence = 0;

  /**
   * この入力欄へ最後に適用した権威ある値の種別。
   * `edit` のあいだは「まだ供給で上書きされていない編集を抱えている」状態です。
   */
  private lastValueKind: ValueChangeKind = 'nonSupply';

  /**
   * エレメントフラグメントのコンストラクタ。
   * アトリビュートや子フラグメントの作成も行います。
   *
   * @param target 対象エレメント
   */
  public constructor(target: HTMLElement) {
    super(target);
    this.noEval =
      target.hasAttribute(NO_EVAL_ATTRIBUTE) ||
      ElementFragment.isWithinNoEval(target.parentNode);
    if (this.noEval) {
      ElementFragment.noEvalCreated = true;
      return;
    }
    // 属性を取り込む前に、DOM に残っている追随結果を落とす。
    // 取り込むと宣言として焼き付き、属性の再適用が判定の結果を書き戻す。
    ElementFragment.dropFollowUpArtifacts(target);
    this.syncValue();
    this.initialBindAttribute = target.getAttribute(`${Env.prefix}bind`);
    target.getAttributeNames().forEach(name => {
      const value = target.getAttribute(name);
      if (value !== null && !this.attributeMap.has(name)) {
        const contents = new AttributeContents(name, value);
        this.attributeMap.set(name, contents);
      }
    });
    let previousParent: ElementFragment | null = null;
    const adopted: Fragment[] = [];
    target.childNodes.forEach(node => {
      if (ElementFragment.isOwnedWithinExternal(node)) {
        return;
      }
      // 断片を作る前に、既に別の親へ属しているかを見る（`Fragment.get()` は
      // 作ったうえで親を付け替えるため、後からでは分からない）。
      const owner = Fragment.peek(node)?.getParent() ?? null;
      const childFragment = Fragment.get(node);
      if (owner !== null && owner !== this) {
        // 既に別の親に属していた子を取り込んだ（外部ライブラリが包んだ場合など）。
        previousParent = previousParent ?? owner;
        if (owner === previousParent) {
          adopted.push(childFragment!);
        }
      }
      childFragment!.setParent(this);
      this.children.push(childFragment!);
    });
    if (previousParent !== null) {
      this.takeOverPlaceOf(previousParent, adopted);
    }
  }

  /**
   * 取り込んだ子が元の親で占めていた位置を、この断片が引き継ぎます。
   *
   * 外部ライブラリが既存の要素を生成コンテナで包むと、その生成コンテナの断片が
   * 作られたときに、既知の子（包まれた入力欄）の断片を取り込みます。元の親の子の
   * 一覧を直さないと、入力欄の親はどの木にも繋がらない生成コンテナになり、祖先の
   * バインドデータが見えなくなります（双方向バインディングと属性の再評価が働かな
   * くなる。課題 46）。元の親の一覧では、取り込んだ子をこの断片で置き換えます。
   *
   * @param previousParent 取り込んだ子が属していた親
   * @param adopted 取り込んだ子
   * @returns 戻り値はありません。
   */
  private takeOverPlaceOf(
    previousParent: ElementFragment,
    adopted: Fragment[],
  ): void {
    const siblings = previousParent.children;
    const positions = adopted
      .map(child => siblings.indexOf(child))
      .filter(index => index >= 0)
      .sort((left, right) => left - right);
    if (positions.length === 0) {
      return;
    }
    const index = positions[0];
    // 後ろから外すと、前に残る位置がずれない。
    positions
      .slice()
      .reverse()
      .forEach(at => siblings.splice(at, 1));
    siblings.splice(index, 0, this);
    this.setParent(previousParent);
  }

  /**
   * ノードが、配下を評価しない宣言（`data-no-eval`）の内側にあるかを返します。
   *
   * 宣言した要素自身も内側に含みます。判断は断片の印で行うため、走査した後に
   * 属性を付け外ししても結果は変わりません（仕様「`data-no-eval`」の「後から属性を
   * 付け外ししても扱いは変わりません」）。
   *
   * @param node 調べるノード
   * @returns 内側なら true
   */
  public static isWithinNoEval(node: Node | null): boolean {
    return ElementFragment.findNoEvalRoot(node) !== null;
  }

  /**
   * ノードを含む、配下を評価しない宣言（`data-no-eval`）の最も外側の要素を返します。
   *
   * @param node 調べるノード
   * @returns 宣言の要素。内側でなければ null
   */
  public static findNoEvalRoot(node: Node | null): HTMLElement | null {
    if (!ElementFragment.noEvalCreated) {
      // 宣言の無いページでは祖先をたどらない。
      return null;
    }
    let root: HTMLElement | null = null;
    for (let current = node; current; current = current.parentNode) {
      const fragment = Fragment.peek(current);
      if (fragment instanceof ElementFragment && fragment.noEval) {
        root = fragment.getTarget();
      }
    }
    return root;
  }

  /**
   * ノードの断片が、同じ `data-external` の要素の内側で既に別の親に属しているかを返します。
   *
   * 外部ライブラリが `data-external` の配下に生成したコンテナの断片が、内部の走査
   * （全要素に `Fragment.get()` を呼ぶ処理など）で作られると、そのコンストラクタが
   * 既知の子（書いた `<select>` など）の断片を奪い、元の親の子の一覧と親の指す先が
   * 食い違います。その後の移動で、書いた入力が収集から落ちます（仕様「`data-external`」、
   * 課題 #43）。`data-external` の外では従来どおり奪います（移動の処理がこの付け替えに
   * 依存しているため）。親がその子を一覧に載せているかは確かめません（`data-external`
   * の内側で断片の親が古くなる経路は無く、確かめる行を外しても結果が変わらないことを
   * 確認済み）。
   *
   * @param node 子ノード
   * @returns 取り込まない場合 true
   */
  private static isOwnedWithinExternal(node: Node): boolean {
    const owned = Fragment.peek(node);
    const owner = owned?.getParent() ?? null;
    if (owner === null) {
      return false;
    }
    const externalRoot = owner.getTarget().closest(`[${Env.prefix}external]`);
    return externalRoot !== null && externalRoot.contains(node);
  }

  /**
   * 子フラグメントのリストを取得します。
   *
   * @returns 子フラグメントのリスト
   */
  public getChildren(): Fragment[] {
    return this.children;
  }

  /**
   * 子エレメントフラグメントのリストを取得します。
   *
   * @returns 子エレメントフラグメントのリスト
   */
  public getChildElementFragments(): ElementFragment[] {
    return this.children.filter(
      child => child instanceof ElementFragment,
    ) as ElementFragment[];
  }

  /**
   * 子フラグメントをリストに追加します。
   * DOMの追加は行いません。
   *
   * @param child 追加する子フラグメント
   */
  public pushChild(child: Fragment) {
    this.children.push(child);
    child.setParent(this);
  }

  /**
   * 子フラグメントをリストから削除します。
   * DOMからの削除は行いません。
   *
   * @param child 削除する子フラグメント
   */
  public removeChild(child: Fragment): void {
    const index = this.children.indexOf(child);
    if (index < 0) {
      Log.warn('[Haori]', 'Child fragment not found.', child);
      return;
    }
    this.children.splice(index, 1);
    child.setParent(null);
  }

  /**
   * フラグメントをクローンします。
   *
   * @returns クローンされたフラグメント
   */
  public clone(): ElementFragment {
    // `data-no-eval` の断片は子の断片を持たないため、配下は DOM ごと複製する。
    const clone = new ElementFragment(
      this.target.cloneNode(this.noEval) as HTMLElement,
    );
    // DOM 属性は評価後の値になっているため、
    // クローンでは attributeMap をコピーしてテンプレート式を保持します。
    this.attributeMap.forEach((contents, name) => {
      clone.attributeMap.set(name, contents);
    });
    this.children.forEach(child => {
      const childClone = child.clone();
      clone.getTarget().appendChild(childClone.getTarget());
      clone.pushChild(childClone);
    });
    clone.mounted = false;
    clone.bindingData = this.bindingData;
    clone.derivedBindingData = this.derivedBindingData;
    clone.clearBindingDataCache();
    clone.visible = true;
    // `display` / `displayPriority` の控えは引き継がない。複製は表示状態から始まり、
    // 控えを読むのは `show()` だけで、そこへ至る唯一の経路である `hide()` が両方を
    // 取り直すため、引き継いだ値は観測できない（2 行を外して全テストが緑）。
    clone.template = this.template;
    // 行スコープ判定はテンプレートと each 属性から決まり、どちらも複製されるため
    // 判定結果もそのまま引き継げる。
    clone.rowLocalTemplate = this.rowLocalTemplate;
    clone.renderSignature = this.renderSignature;
    clone.eachInputSignature = this.eachInputSignature;
    clone.deriveSubtreeSignature = null;
    clone.deriveInputSignature = null;
    clone.freshInitializationSkippable = this.freshInitializationSkippable;
    return clone;
  }

  /**
   * エンジンが判定の結果として DOM へ書いた属性（追随結果）を落とします。
   *
   * 追随結果は宣言ではないため、内部状態を持たない要素（フラグメントを作る時点の
   * 要素、複製した要素）に残っていても取り込みません（仕様「data-if の動作」の
   * 「追随結果を取り込まない範囲は、DOM の監視だけでなく**要素の内部状態を作る
   * 時点**（走査・複製）にも及びます」）。Haori が出力した HTML を保存して再配信
   * する構成、`innerHTML` でコピーした断片、`data-import` で取り込む断片が該当
   * します。
   *
   * @param target 対象エレメント
   * @returns 戻り値はありません。
   */
  private static dropFollowUpArtifacts(target: HTMLElement): void {
    ElementFragment.dropIfVisibilityArtifacts(target);
    // `data-each-done` は描画完了の通知であって宣言ではない（仕様「`data-each`」の
    // 「**markup が持ち込んだ `data-each-done` は宣言として取り込みません。**」）。
    // 残すと行を 1 つも描いていない状態で完了を主張し、`[data-each-done]` を待つ
    // 外部テストや外部ウィジェットが古い状態を完了と見なす。描き終えた時点で
    // `data-each` が付け直すため、落としても完了の通知は失われない。
    target.removeAttribute(`${Env.prefix}each-done`);
    // `data-importing` は読み込み中の表示（追随結果）であって宣言ではない
    // （仕様「`data-import`」の「**markup が持ち込んだ `data-importing` は宣言と
    // して取り込みません。**」）。仕様は `[data-importing] { visibility: hidden }`
    // を案内しているため、残すと読み込み中の見た目のまま恒久的に固定される。
    target.removeAttribute(`${Env.prefix}importing`);
  }

  /**
   * `data-if` の非表示化が DOM へ書いた追随結果を落とします。
   *
   * 仕様「data-if の動作」の「判定の基準は内部状態であり、`style.display` や
   * `data-if-false` は追随結果として扱う」に従います。内部状態を持たない要素
   * （フラグメントを作る時点の要素、複製した要素）に追随結果が残っていると、
   * 内部状態は「表示」なのに DOM は非表示という食い違いになり、`show()` は内部状態を
   * 基準に何もしないため**表示に戻れません**。
   *
   * @param target 対象エレメント
   * @returns 戻り値はありません。
   */
  private static dropIfVisibilityArtifacts(target: HTMLElement): void {
    // 判定は `data-if-false` の有無だけで行う。`display: none` だけを根拠にすると、
    // 利用者が「初期状態で隠しておく」ために書いた `style="display: none"` を追随結果と
    // 取り違えて剥がしてしまう（`hide()` は両方を必ず書くので、印の有無で足りる）。
    if (!target.hasAttribute(`${Env.prefix}if-false`)) {
      return;
    }
    target.style.removeProperty('display');
    if (target.getAttribute('style')?.trim() === '') {
      // 空の `style` を残すと、それが宣言として属性マップへ入り、属性の再適用が
      // `hide()` の書いた `display: none` を消してしまう（`data-if` が偽の要素が
      // `data-if-false` だけ付いた状態で見えてしまう）。
      target.removeAttribute('style');
    }
    target.removeAttribute(`${Env.prefix}if-false`);
    ElementFragment.forEachFormControlInBranch(target, element => {
      if (!element.hasAttribute(IF_DISABLED_MARKER)) {
        return;
      }
      // 印を先に外す（`restoreFormControlsDisabledByIf()` と同じ理由）。
      element.removeAttribute(IF_DISABLED_MARKER);
      element.removeAttribute('disabled');
    });
  }

  /**
   * フラグメントとノードを削除します。
   *
   * @param unmount DOMからの除去を行うかどうか（内部の子呼び出しの場合のみfalseとする）
   * @return 除去のPromise
   */
  public remove(unmount = true): Promise<void> {
    const promises: Promise<void>[] = [];
    if (unmount) {
      // DOM から外れる要素の外部ライブラリ連携を破棄する（子孫を含む）。
      // 子の再帰呼び出し（unmount=false）では、起点の走査でまとめて破棄済み。
      Enhance.destroySubtree(this.getTarget());
    }
    if (this.getTarget().hasAttribute(`${Env.prefix}external`)) {
      return this.detachPreservingSubtree(unmount);
    }
    // 子の `remove()` は親の `children` から自分を取り除くため、配列をそのまま
    // たどると 1 つおきにしか外れない（課題 45）。複製をたどる。
    this.children.slice().forEach(child => {
      promises.push(child.remove(false));
    });
    this.children.length = 0;
    this.attributeMap.clear();
    this.bindingData = null;
    this.bindingDataCache = null;
    this.derivedBindingData = null;
    this.descendantBindingDataCache = null;
    if (this.template) {
      promises.push(this.template.remove(false));
      this.template = null;
    }
    this.eachInputSignature = null;
    this.deriveSubtreeSignature = null;
    this.deriveInputSignature = null;
    // 載せ直しの対象から外す（DOM から外れた要素は載せ直す先が無い）。
    this.clearUnappliedValueWrite();
    promises.push(super.remove(unmount));
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 監視が観測した取り外しを、内部の木を保ったまま反映します。
   *
   * 外部のスクリプトによる移動は「取り外し → 追加」として観測されます。木を捨てると、
   * 付け直しで描画済みの DOM から作り直すことになり、描いた結果を宣言として読み込み
   * ます（仕様「監視対象」の「走査した要素を外部のスクリプトが DOM の中で移したり、
   * 外して後で戻したりしても、宣言は保ちます」）。付け直しでは `Core.addNode()` が
   * この断片をそのまま木へつなぎ直して走査します。
   *
   * DOM は既に動いているため、DOM からの除去は行いません（同じ親の中で順を変えた
   * 場合、ノードはまだ親の下にあります）。外部ライブラリ連携は、DOM から外れる要素と
   * 同じく破棄します。
   *
   * @returns 戻り値はありません。
   */
  public detachObserved(): void {
    Enhance.destroySubtree(this.getTarget());
    const parent = this.getParent();
    if (parent) {
      parent.removeChild(this);
    }
  }

  /**
   * `data-external` の要素を、内部のフラグメント木を保ったまま親から外します。
   *
   * 外した木を捨てると、付け直し（移動を含む）で DOM から組み立て直すことになり、
   * 外部ライブラリが配下に生成した DOM ごと取り込んでフォーム値の収集に載せます
   * （仕様「`data-external`」の「付け直した場合も、配下は走査した時点の構成のまま
   * 扱う」、課題 #42）。子の断片・属性・キャッシュ登録は保ち、付け直しでは
   * `Core.addNode()` がこの断片をそのまま木へつなぎ直して走査します。バインドデータの
   * キャッシュは、付け直しで親を設定するとき（`setParent()`）に部分木ごと捨てられる
   * ため、ここでは捨てません（捨てる行を外しても結果が変わらないことを確認済み）。
   *
   * @param unmount DOM からの除去を行うかどうか
   * @returns 除去の Promise
   */
  private detachPreservingSubtree(unmount: boolean): Promise<void> {
    const parent = this.getParent();
    if (parent) {
      parent.removeChild(this);
    }
    return unmount ? this.unmount() : Promise.resolve();
  }

  /**
   * フラグメントの対象エレメントを取得します。
   *
   * @returns フラグメントの対象エレメント
   */
  public getTarget(): HTMLElement {
    return this.target as HTMLElement;
  }

  /**
   * 継承を考慮したバインドデータを取得します。
   *
   * @returns バインドデータのオブジェクト
   */
  public getBindingData(): Record<string, unknown> {
    if (this.bindingDataCache) {
      return this.bindingDataCache;
    }
    this.bindingDataCache = {};
    if (this.parent) {
      Object.assign(
        this.bindingDataCache,
        this.parent.getDescendantBindingData(),
      );
    }
    if (this.bindingData) {
      Object.assign(this.bindingDataCache, this.bindingData);
    }
    return this.bindingDataCache;
  }

  /**
   * 子孫要素向けのバインドデータを取得します。
   *
   * @returns 子孫要素向けのバインドデータ
   */
  public getDescendantBindingData(): Record<string, unknown> {
    if (this.descendantBindingDataCache) {
      return this.descendantBindingDataCache;
    }
    this.descendantBindingDataCache = {...this.getBindingData()};
    if (this.derivedBindingData) {
      Object.assign(this.descendantBindingDataCache, this.derivedBindingData);
    }
    return this.descendantBindingDataCache;
  }

  /**
   * 生のバインドデータを取得します。
   *
   * @returns 生のバインドデータ
   */
  public getRawBindingData(): Record<string, unknown> | null {
    return this.bindingData;
  }

  /**
   * Haori 自身が `data-bind` 属性へ書き込んだ値の多重集合。MutationObserver が
   * 自身の書き込みのエコーを in-memory へ再取り込みして、並行更新時に古い値へ
   * 巻き戻すのを防ぐために使う。外部からの `data-bind` 変更（記録に無い値）は
   * 従来どおり取り込む。
   */
  private readonly selfWrittenBind = new Map<string, number>();

  /**
   * `data-bind` 属性への自己書き込みを記録します（DOM へ実際に書き込んだ時に呼ぶ）。
   *
   * @param value 書き込んだ属性値
   */
  public recordSelfWrittenBind(value: string): void {
    // 取りこぼし（書き込みに対応する mutation が届かない）による無限増加の安全弁。
    // Fix A により属性は常に最新 in-memory を反映するため、稀なクリアで自己エコーを
    // 取り込んでも最新値の再適用となり無害。
    if (this.selfWrittenBind.size > 64) {
      this.selfWrittenBind.clear();
    }
    this.selfWrittenBind.set(value, (this.selfWrittenBind.get(value) ?? 0) + 1);
  }

  /**
   * 指定値が Haori 自身の `data-bind` 書き込みのエコーかどうかを判定し、該当すれば
   * 記録を 1 つ消費します。
   *
   * @param value MutationObserver が観測した属性値
   * @returns 自己書き込みのエコーであれば true（再取り込みをスキップしてよい）
   */
  public consumeSelfWrittenBind(value: string): boolean {
    const count = this.selfWrittenBind.get(value);
    if (count === undefined) {
      return false;
    }
    if (count <= 1) {
      this.selfWrittenBind.delete(value);
    } else {
      this.selfWrittenBind.set(value, count - 1);
    }
    return true;
  }

  /**
   * 生の派生バインドデータを取得します。
   *
   * @returns 生の派生バインドデータ
   */
  public getRawDerivedBindingData(): Record<string, unknown> | null {
    return this.derivedBindingData;
  }

  /**
   * バインドデータを設定します。
   *
   * 予約キー（`_` 始まりのエンジン管理変数）は、新しいデータが同じキーを持たない
   * 限り引き継ぎます（仕様「`data-bind`」）。予約キーは `data-bind` 属性へ書き出さ
   * ないため、宣言を取り込む側も外部から属性を書き換える側もこの値を運べません。
   * 引き継がないと、`data-if` が真になったときの子の初期化や外部からの書き換えの
   * たびに `_fetch` / `_poll` が消え、注入した状態が「まだ何も起きていない」状態と
   * 区別できなくなります。明示的に落とす場合はキー自体を持たせてください
   * （`{_fetch: undefined}`）。
   *
   * @param data バインドデータ
   */
  public setBindingData(data: Record<string, unknown>): void {
    this.bindingData = this.withRetainedReservedKeys(data);
    this.clearBindingDataCache();
  }

  /**
   * 新しいバインドデータへ、現在の予約キーのうち引き継ぐものを足します。
   *
   * @param data 新しいバインドデータ
   * @returns 予約キーを引き継いだバインドデータ
   */
  private withRetainedReservedKeys(
    data: Record<string, unknown>,
  ): Record<string, unknown> {
    const previous = this.bindingData;
    if (previous === null) {
      return data;
    }
    // 新しいデータが同じキーを持つ場合は、下の展開で新しい値が後勝ちする。
    // 「新しいデータが持つキーは引き継がない」判定を足しても結果は変わらない
    // （外して全テストが緑）ため置いていない。
    const retained: Record<string, unknown> = {};
    for (const key of Object.keys(previous)) {
      if (ElementFragment.isReservedBindingKey(key)) {
        retained[key] = previous[key];
      }
    }
    return {...retained, ...data};
  }

  /**
   * 予約キー（エンジン管理変数）かどうかを判定します。
   *
   * `_fetch` / `_poll` など、Haori が実行時に注入し、`data-bind` 属性へ書き出さない
   * 値が対象です（仕様「`data-bind`」）。`data-bind` 属性へのミラー
   * （`Core.setBindingData()`）も同じ判定で対象から外します。式の診断と判定を揃える
   * ため、実体は `Expression.isReservedBindingKey()` に置いています。
   *
   * @param key 判定対象のキー
   * @returns 予約キーなら true
   */
  public static isReservedBindingKey(key: string): boolean {
    return Expression.isReservedBindingKey(key);
  }

  /**
   * バインドデータ更新に伴う DOM 反映・再評価を、同一フラグメントでは呼出順
   * （FIFO）で直列実行します。並行呼出による適用順の逆転（古いデータが後から
   * 適用されて新しい値を上書きする現象）を防ぎます。
   *
   * 純粋な FIFO（並行呼出を決して即時インライン実行しない）です。以前は実行中
   * フラグでの「再入即時実行」を行っていましたが、await をまたいで届く**独立した
   * 並行呼出**まで再入扱いしてインライン実行し、書き込み中の属性として記録されて
   * いる間の `data-bind` 書き込みが破棄されて古い値が後勝ちする競合の原因に
   * なっていました（記録は `selfWritingAttributes` で属性名ごとに持つようになり、
   * 別の属性の書き込みに巻き込まれることは無くなっています）。真の再入
   * （`data-url-param` の再評価、マネージド `data-fetch` の同一フラグメントへの
   * bind-back）は呼出側が `reentrant=true` でキューを介さず実行するため、ここでは
   * 一律にチェーンへ積みます。
   *
   * @param work 直列化したいバインドデータ更新処理
   * @returns work の完了 Promise
   */
  /**
   * このフラグメントのバインドワークが実行中（await をまたぐ期間を含む）かどうかを
   * 返します。マネージド `data-fetch` の bind-back を reentrant 実行へ切り替えるべきか
   * の判定に使います。
   *
   * @return 実行中なら true
   */
  public isExecutingBindingWork(): boolean {
    return this.bindingWorkActive > 0;
  }

  /**
   * 全フラグメントで実行中のバインドワークの数。
   *
   * `nextOperationSequence()` が保留中の外部変更を同期的に取り込んでよいかの判定に
   * 使います（`ElementFragment.isExecutingAnyBindingWork()`）。
   */
  private static bindingWorkActiveCount = 0;

  /**
   * どこかでバインドワークが実行中かどうかを返します。
   *
   * @returns 実行中なら true
   */
  public static isExecutingAnyBindingWork(): boolean {
    return ElementFragment.bindingWorkActiveCount > 0;
  }

  /**
   * バインドワークの実行開始を記録します（`Core.setBindingData` の work 開始時に呼ぶ）。
   */
  public markBindingWorkStart(): void {
    this.bindingWorkActive++;
    ElementFragment.bindingWorkActiveCount++;
  }

  /**
   * バインドワークの実行終了を記録します（work 完了時に呼ぶ）。
   */
  public markBindingWorkEnd(): void {
    if (this.bindingWorkActive > 0) {
      this.bindingWorkActive--;
      ElementFragment.bindingWorkActiveCount--;
    }
  }

  /**
   * このフラグメントへ供給が適用されたことを記録します。
   *
   * すでに新しい供給が記録されている場合は下げません（単調増加）。
   *
   * @param sequence その供給を起こした操作の通番（`nextSequence()` で発番したもの）
   * @returns 戻り値はありません。
   */
  public markSupplyApplied(sequence: number): void {
    if (sequence > this.lastSupplySequence) {
      this.lastSupplySequence = sequence;
    }
  }

  /**
   * 指定した通番の供給がすでに古くなっているかを返します。
   *
   * 真の場合、その供給より後の供給がこの宛先へ適用済みです。古い供給を載せると
   * 「最後に供給された値が残る」（仕様「反映待ちの間に起きた変化」）が崩れるため、適用してはいけません。
   *
   * @param sequence 判定したい供給の通番
   * @returns より新しい供給が適用済みなら true
   */
  public isSupplyStale(sequence: number): boolean {
    return this.lastSupplySequence > sequence;
  }

  /**
   * このフラグメントが初期化されたことを記録します。
   *
   * @param sequence `nextSequence()` で発番した、初期化を要求した操作の通番
   * @returns 戻り値はありません。
   */
  public markResetAt(sequence: number): void {
    this.lastResetSequence = sequence;
  }

  /**
   * 指定した時点より後にこのフラグメントが初期化されたかを返します。
   *
   * 真の場合、その時点で始まったバインドデータ更新が運ぶ値は初期化前の状態なので、
   * 入力欄へ書き戻してはいけません（クリアしたはずの値が復活するため）。
   *
   * @param sequence 比較する時点の初期化の通番
   * @returns その後に初期化されていれば true
   */
  public wasResetAfter(sequence: number): boolean {
    return this.lastResetSequence > sequence;
  }

  /**
   * バインドデータ更新のワークを FIFO で直列化して実行します。
   *
   * @param work 実行するワーク
   * @returns ワークの完了 Promise（失敗した場合は reject する）
   */
  public enqueueBindingWork(work: () => Promise<void>): Promise<void> {
    const next = this.bindingWorkChain.then(work, work);
    // 失敗してもチェーンを継続させる（個々の呼出には next で結果を返す）。
    this.bindingWorkChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /**
   * 生成時点の data-bind 属性の生値を取得します。
   * 実行時のバインドデータ更新で data-bind 属性が書き換えられた後も、
   * 宣言時の初期状態（リセット時の復元先）を参照できます。
   *
   * @returns 生成時点の data-bind 属性値。宣言がない場合は null。
   */
  public getInitialBindAttribute(): string | null {
    return this.initialBindAttribute;
  }

  /**
   * 子孫要素向けの派生バインドデータを設定します。
   *
   * @param data 派生バインドデータ。解除する場合は null
   */
  public setDerivedBindingData(data: Record<string, unknown> | null): void {
    this.derivedBindingData = data;
    this.clearBindingDataCache();
  }

  /**
   * 親フラグメントを設定します。バインドデータキャッシュをクリアします。
   *
   * @param parent 親フラグメント
   */
  public override setParent(parent: ElementFragment | null): void {
    if (this.parent === parent) {
      return;
    }
    this.parent = parent;
    this.clearBindingDataCache();
  }

  /**
   * バインドデータのキャッシュをクリアします。
   */
  public clearBindingDataCache(): void {
    this.bindingDataCache = null;
    this.descendantBindingDataCache = null;
    this.children.forEach(child => {
      if (child instanceof ElementFragment) {
        child.clearBindingDataCache();
      }
    });
  }

  /**
   * フラグメントのテンプレートを取得します。
   *
   * @returns テンプレート
   */
  public getTemplate(): ElementFragment | null {
    return this.template;
  }

  /**
   * フラグメントのテンプレートを設定します。
   *
   * @param template フラグメントのテンプレート
   */
  public setTemplate(template: ElementFragment | null): void {
    this.template = template;
    // テンプレートが変われば行スコープ判定もやり直す。
    this.rowLocalTemplate = null;
  }

  /**
   * `data-each` テンプレートが行スコープの値だけで描画できるかの判定結果を返します。
   *
   * @returns 判定済みなら真偽値、未判定なら null
   */
  public getRowLocalTemplate(): boolean | null {
    return this.rowLocalTemplate;
  }

  /**
   * `data-each` テンプレートが行スコープの値だけで描画できるかの判定結果を保存します。
   *
   * @param rowLocal 行スコープだけで描画できるなら true
   */
  public setRowLocalTemplate(rowLocal: boolean | null): void {
    this.rowLocalTemplate = rowLocal;
  }

  /**
   * 比較用リストキーを設定します。
   *
   * @param key 比較用リストキー
   */
  public setListKey(key: string): void {
    this.listKey = key;
  }

  /**
   * 比較用リストキーを取得します。
   *
   * @returns 比較用リストキー
   */
  public getListKey(): string | null {
    return this.listKey;
  }

  /**
   * 直近に描画した each 行の入力署名を取得します。
   *
   * @returns 入力署名
   */
  public getRenderSignature(): string | null {
    return this.renderSignature;
  }

  /**
   * 直近に描画した each 行の入力署名を設定します。
   *
   * @param signature 入力署名
   */
  public setRenderSignature(signature: string | null): void {
    this.renderSignature = signature;
  }

  /**
   * 直近に描画した data-each 全体の入力署名を取得します。
   *
   * @returns 入力署名
   */
  public getEachInputSignature(): string | null {
    return this.eachInputSignature;
  }

  /**
   * 直近に描画した data-each 全体の入力署名を設定します。
   *
   * @param signature 入力署名
   */
  public setEachInputSignature(signature: string | null): void {
    this.eachInputSignature = signature;
  }

  /**
   * 直近に公開した data-derive subtree の入力署名を取得します。
   *
   * @returns 入力署名
   */
  public getDeriveSubtreeSignature(): string | null {
    return this.deriveSubtreeSignature;
  }

  /**
   * 直近に公開した data-derive subtree の入力署名を設定します。
   *
   * @param signature 入力署名
   */
  public setDeriveSubtreeSignature(signature: string | null): void {
    this.deriveSubtreeSignature = signature;
  }

  /**
   * 直近に評価した data-derive の入力署名を取得します。
   *
   * @returns 入力署名
   */
  public getDeriveInputSignature(): string | null {
    return this.deriveInputSignature;
  }

  /**
   * 直近に評価した data-derive の入力署名を設定します。
   *
   * @param signature 入力署名
   */
  public setDeriveInputSignature(signature: string | null): void {
    this.deriveInputSignature = signature;
  }

  /**
   * fresh clone 初期化を subtree ごと省略できるかどうかを返します。
   *
   * @returns 省略可能なら true
   */
  public isFreshInitializationSkippable(): boolean {
    return this.freshInitializationSkippable;
  }

  /**
   * fresh clone 初期化を subtree ごと省略できるかどうかを設定します。
   *
   * @param skippable 省略可能なら true
   */
  public setFreshInitializationSkippable(skippable: boolean): void {
    this.freshInitializationSkippable = skippable;
  }

  /**
   * 走査（初期化）を済ませたかどうかを返します。
   *
   * @returns 優先属性の反映を済ませていれば true
   */
  public isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * 走査（初期化）を済ませたことを記録します。
   */
  public markInitialized(): void {
    this.initialized = true;
  }

  /**
   * 子の走査を待っているかどうかを返します。
   *
   * @returns 自分の属性を反映している最中で、子の走査がまだ始まっていなければ true
   */
  public isChildInitializationPending(): boolean {
    return this.childInitializationPending;
  }

  /**
   * 子の走査を待っているかどうかを設定します。
   *
   * 待っている要素の数を `Expression` へ伝え、待っているあいだは開発モードの
   * 集約警告を見送らせる（仕様「未解決参照の診断」）。立てたら必ず下ろすこと。
   *
   * @param pending 子の走査を待っているなら true
   */
  public setChildInitializationPending(pending: boolean): void {
    this.childInitializationPending = pending;
    if (pending) {
      Expression.beginChildScanWait();
    } else {
      Expression.endChildScanWait();
    }
  }

  /**
   * まだ走査していない配下にいるかどうかを返します。
   *
   * @returns 祖先のどれかが子の走査を待っていれば true
   */
  private isInUnscannedSubtree(): boolean {
    for (
      let ancestor = this.getParent();
      ancestor;
      ancestor = ancestor.getParent()
    ) {
      if (ancestor.isChildInitializationPending()) {
        return true;
      }
    }
    return false;
  }

  /**
   * 入力エレメントに値を設定します。
   * チェックボックとラジオボタンの場合は値に一致するかどうかでチェック状態を変更します。
   *
   * @param value 値
   * @param origin 値の由来（通番と種別）。渡すと宛先の台帳で適用可否を判定します。
   *     省略した場合は判定せず、従来どおり「要求後の編集だけ」を守ります
   * @returns エレメントの更新のPromise
   */
  public setValue(
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    return this.applyValue(value, true, origin);
  }

  /**
   * 入力エレメントに値をイベントなしで設定します。
   * フォームの bindingData 反映時に内部同期として利用します。
   *
   * @param value 値
   * @param origin 値の由来（通番と種別）。渡すと宛先の台帳で適用可否を判定します
   * @returns エレメントの更新のPromise
   */
  public syncBindingValue(
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    return this.applyValue(value, false, origin);
  }

  /**
   * 入力エレメントに値を設定します。
   * 必要に応じて入力系イベントも発火します。
   * 配列はチェックボックスグループ用で、自身の value が配列に含まれるかで
   * チェック状態を決定します。
   *
   * @param value 値
   * @param dispatchEvents input/change イベントを発火するかどうか
   * @param origin 値の由来（通番と種別）。渡すと宛先の台帳で適用可否を判定します
   * @returns エレメントの更新のPromise
   */
  private applyValue(
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
    dispatchEvents: boolean,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    if (this.skipChangeValue) {
      // 反映待ちの間に来た値は捨てず、書き込みの完了を待って改めて反映する
      // （後勝ち）。捨てると、最後に供給された値が画面にもバインドにも載らない
      // まま失われる。
      return (this.pendingValueWrite ?? Promise.resolve()).then(() =>
        this.applyValue(value, dispatchEvents, origin),
      );
    }
    if (origin && !this.canApplyValue(origin)) {
      // この宛先には、より新しい値が既に適用されている（または確定した編集が
      // ある）。内部値を書き換える前に返す。書き換えると、後続の値収集が古い値を
      // 拾って確定させてしまう。
      return Promise.resolve();
    }
    if (origin) {
      this.markValueApplied(origin);
    }
    if (this.value === value) {
      return Promise.resolve();
    }
    const element = this.getTarget();
    // input[type=file] はセキュリティ上、任意の値を設定できない（非空文字を代入すると
    // ブラウザが InvalidStateError を投げる）。クリア（null / 空文字）のみ受け付け、
    // それ以外の値の反映は警告して無視する。バインドデータに File が入っている状態で
    // 双方向バインディングが値を書き戻そうとしても例外にならないようにする。
    if (element instanceof HTMLInputElement && element.type === 'file') {
      if (value === null || value === '') {
        this.value = null;
        if (element.value === '') {
          return Promise.resolve();
        }
        return Queue.enqueue(() => {
          element.value = '';
        }) as Promise<void>;
      }
      Log.warn(
        '[Haori]',
        'A value cannot be assigned to input[type=file]; only clearing is' +
          ' supported.',
        element,
      );
      return Promise.resolve();
    }
    if (
      element instanceof HTMLInputElement &&
      (element.type === 'checkbox' || element.type === 'radio')
    ) {
      // チェック状態の判定に使う送信値。`value` 属性を宣言している場合はその評価値を
      // 使い（テンプレートを含む場合も、DOM への書き込み待ちの間は評価値の方が新しい）、
      // 宣言が無い場合は DOM の `element.value` を使う。`data-attr-value` で値を与える
      // 構成（`data-each` の行ごとに異なる値を持たせる場合など）では属性マップに
      // `value` が無く、null と比較して常に不一致となり、チェックが落ちてしまう。
      const result = this.hasAttribute('value')
        ? this.getAttribute('value')
        : element.value;
      const isBooleanCheckbox =
        element.type === 'checkbox' && result === 'true';
      let newChecked: boolean;
      if (isBooleanCheckbox) {
        newChecked = value === true || value === 'true';
      } else if (result === 'false') {
        newChecked = value === false;
      } else if (Array.isArray(value)) {
        newChecked = value.map(String).includes(String(result));
      } else {
        newChecked = result === String(value);
      }
      // 内部値の決定:
      // - boolean チェックボックスはチェック状態をそのまま保持する。
      // - 未チェックは null。
      // - チェック済みは、配列（チェックボックスグループ）なら自身の value
      //   （文字列）を、単一指定ならその値を保持する。
      if (isBooleanCheckbox) {
        this.value = newChecked;
      } else if (!newChecked) {
        this.value = null;
      } else if (Array.isArray(value)) {
        this.value = String(result);
      } else {
        this.value = value;
      }
      if (element.checked === newChecked) {
        return Promise.resolve();
      }
      const requested = this.userEditSequence;
      return this.enqueueValueWrite(() => {
        if (this.isSupersededByUserEdit(requested)) {
          return;
        }
        if (origin && !this.canApplyValue(origin)) {
          return;
        }
        element.checked = newChecked;
        if (dispatchEvents) {
          element.dispatchEvent(new Event('change', {bubbles: true}));
        }
      });
    } else if (element instanceof HTMLSelectElement && element.multiple) {
      const selectedValues = (
        Array.isArray(value) ? value : value === null ? [] : [value]
      ).map(String);
      return this.writeSelectedValues(selectedValues, dispatchEvents, origin);
    } else if (this.collectsLines()) {
      return this.writeLinesValue(value, dispatchEvents, origin);
    } else if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      // チェックボックスグループ以外に配列が渡された場合は文字列化する
      return this.writeScalarValue(
        Array.isArray(value) ? value.join(',') : value,
        dispatchEvents,
        origin,
      );
    } else {
      Log.warn(
        '[Haori]',
        'setValue is not supported for this element type.',
        element,
      );
      return Promise.resolve();
    }
  }

  /**
   * 値を行の配列で収集する入力欄（`data-value-type="lines"` の textarea）かどうかを
   * 判定します。
   *
   * @returns 行の配列で収集する場合 true
   */
  public collectsLines(): boolean {
    const element = this.getTarget();
    return (
      element instanceof HTMLTextAreaElement &&
      ElementFragment.resolveDeclaredValueType(element) === 'lines'
    );
  }

  /**
   * `data-value-type="lines"` の textarea へ、行の配列を反映します。
   *
   * 改行でつないで書きます。DOM の内容が同じ行の配列を表している場合は書き換え
   * ません。利用者が書いた空の行や前後の空白を、コミットの書き戻しで消さない
   * ためです（仕様「`data-value-type`」）。
   *
   * @param value 反映する値（配列、または改行区切りの文字列）
   * @param dispatchEvents input/change イベントを発火するかどうか
   * @param origin 値の由来（通番と種別）
   * @returns 反映完了の Promise
   */
  private writeLinesValue(
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
    dispatchEvents: boolean,
    origin: ValueChangeOrigin | null,
  ): Promise<void> {
    const element = this.getTarget() as HTMLTextAreaElement;
    const lines = ElementFragment.normalizeLinesValue(value);
    const text = lines.join('\n');
    if (
      ElementFragment.normalizeLinesValue(element.value).join('\n') === text
    ) {
      this.value = lines;
      return Promise.resolve();
    }
    return this.writeScalarValue(text, dispatchEvents, origin);
  }

  /**
   * 値を持つ入力エレメント（テキスト系 / textarea / 単一選択 select）へ値を反映します。
   *
   * 内部値は同期的に確定し、DOM への書き込みは描画キューへ積みます。
   *
   * @param scalarValue 反映する値
   * @param dispatchEvents input/change イベントを発火するかどうか
   * @param origin 値の由来（通番と種別）。書き込み直前にも適用可否を判定します
   * @returns 反映完了の Promise
   */
  private writeScalarValue(
    scalarValue: string | number | boolean | null,
    dispatchEvents: boolean,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    const element = this.getTarget() as
      | HTMLInputElement
      | HTMLTextAreaElement
      | HTMLSelectElement;
    const domValue = scalarValue === null ? '' : String(scalarValue);
    // type="number" は内部値を数値へ正規化して保持する（送信時に数値型になる）
    this.value = this.normalizeValueForElement(element, scalarValue);
    const requested = this.userEditSequence;
    return this.enqueueValueWrite(() => {
      if (this.isSupersededByUserEdit(requested)) {
        return;
      }
      if (origin && !this.canApplyValue(origin)) {
        return;
      }
      const previous = element.value;
      element.value = domValue;
      // 書き込んだ値を DOM が受け付けたかを記録する（`valueWriteUnapplied` 参照）。
      this.recordValueWriteResult(element.value === domValue);
      if (element.value !== previous) {
        ElementFragment.notifyValueToEnhancers(element);
      }
      if (dispatchEvents) {
        if (
          (element instanceof HTMLInputElement &&
            ElementFragment.INPUT_EVENT_TYPES.includes(element.type)) ||
          element instanceof HTMLTextAreaElement
        ) {
          element.dispatchEvent(new Event('input', {bubbles: true}));
        }
        element.dispatchEvent(new Event('change', {bubbles: true}));
      }
    });
  }

  /**
   * 複数選択 `<select>` へ選択状態を反映します。
   *
   * `option` を都度走査して冪等に適用し、実際に選択が変化した場合のみ change を
   * 発火します（バインド反映ループでの不要な再発火を防ぐため）。
   *
   * @param selectedValues 選択したい値（文字列）の配列
   * @param dispatchEvents change イベントを発火するかどうか
   * @param origin 値の由来（通番と種別）。書き込み直前にも適用可否を判定します
   * @returns 反映完了の Promise
   */
  private writeSelectedValues(
    selectedValues: string[],
    dispatchEvents: boolean,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    const element = this.getTarget() as HTMLSelectElement;
    this.value = selectedValues.slice();
    const requested = this.userEditSequence;
    return this.enqueueValueWrite(() => {
      if (this.isSupersededByUserEdit(requested)) {
        return;
      }
      if (origin && !this.canApplyValue(origin)) {
        return;
      }
      let changed = false;
      const applied = new Set<string>();
      Array.from(element.options).forEach(option => {
        const shouldSelect = selectedValues.includes(option.value);
        if (option.selected !== shouldSelect) {
          option.selected = shouldSelect;
          changed = true;
        }
        if (shouldSelect) {
          applied.add(option.value);
        }
      });
      // 選択したい値に対応する option が無ければ、その値は DOM に載っていない。
      this.recordValueWriteResult(
        selectedValues.every(selected => applied.has(selected)),
      );
      if (changed) {
        ElementFragment.notifyValueToEnhancers(element);
      }
      if (changed && dispatchEvents) {
        element.dispatchEvent(new Event('change', {bubbles: true}));
      }
    });
  }

  /**
   * 値の DOM 書き込みを描画キューへ積み、反映待ちの状態を記録します。
   *
   * 書き込みの間は `skipChangeValue` を立て、自分が起こした変更を利用者の操作と
   * 取り違えないようにします。
   *
   * @param task DOM への書き込み
   * @returns 反映完了の Promise
   */
  private enqueueValueWrite(task: () => void): Promise<void> {
    this.skipChangeValue = true;
    const write = (Queue.enqueue(task) as Promise<void>).finally(() => {
      this.skipChangeValue = false;
    }) as Promise<void>;
    this.pendingValueWrite = write;
    return write;
  }

  /**
   * 反映を要求した後に利用者が編集したかを返します。
   *
   * 描画キュー待ちの間に確定した入力を、待っていた書き込みが上書きすると、利用者
   * には「入力した値が勝手に消える」現象として現れます。要求時点の通し番号と比べて
   * 判定します（要求より前の編集は、明示的な値の供給が権威なので上書きします）。
   *
   * @param requestedSequence 反映を要求した時点のユーザー編集の通し番号
   * @returns 要求後に編集されていた場合 true
   */
  private isSupersededByUserEdit(requestedSequence: number): boolean {
    return this.userEditSequence !== requestedSequence;
  }

  /**
   * DOM が受け付けられなかった値の書き込みを再試行します。
   *
   * 候補を `data-each` で流し込む `<select>` では、入力欄への書き戻しが行生成より
   * 前に走るため、代入した時点で該当する `<option>` がまだありません。`<select>` は
   * 候補に無い値の代入を無視するので、供給された値が画面に載らないまま（ブラウザが
   * 先頭の候補を自動選択したまま）になります。行生成の後に呼び出して、載せられる
   * ようになった値を載せ直します。
   *
   * 対象は `<select>` だけです。テキスト系の入力は同じ値を書き直しても結果が変わり
   * ません。候補がまだ揃っていない場合は書き込まず、次の機会に持ち越します（現在の
   * 選択を消さないため）。
   *
   * 呼び出し元の更新が始まった後に初期化された入力欄は対象外とし、記録も破棄します。
   * 載せ直すと、クリアしたはずの値が初期化の後に復活してしまうためです。
   *
   * @param root 再試行の対象とする部分木の起点エレメント
   * @param resetSequence 呼び出し元の更新が始まった時点の初期化の通番
   * @returns 再試行の完了 Promise
   */
  public static retryUnappliedValueWrites(
    root: HTMLElement,
    resetSequence: number,
  ): Promise<void> {
    if (ElementFragment.UNAPPLIED_VALUE_WRITES.size === 0) {
      return Promise.resolve();
    }
    const promises: Promise<void>[] = [];
    for (const fragment of Array.from(ElementFragment.UNAPPLIED_VALUE_WRITES)) {
      const element = fragment.getTarget();
      if (fragment.wasResetAfter(resetSequence)) {
        // 初期化でクリアされた入力欄。この更新が運ぶ値は初期化前の状態なので、
        // 載せ直すとクリアが取り消される。
        fragment.clearUnappliedValueWrite();
        continue;
      }
      if (!element.isConnected) {
        // DOM から外れた要素は載せ直す先が無い。集合に残すと解放されない。
        fragment.clearUnappliedValueWrite();
        continue;
      }
      if (!root.contains(element)) {
        continue;
      }
      promises.push(fragment.retryValueWrite());
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * この入力欄で、載らなかった値の書き込みを再試行します。
   *
   * @returns 再試行の完了 Promise
   */
  private retryValueWrite(): Promise<void> {
    const element = this.getTarget();
    if (this.skipChangeValue || !(element instanceof HTMLSelectElement)) {
      // 書き込みが進行中ならその結果に任せる。select 以外は再試行しても変わらない。
      return Promise.resolve();
    }
    if (element.multiple) {
      const selectedValues = Array.isArray(this.value)
        ? this.value.slice()
        : [];
      if (
        !selectedValues.every(selected =>
          Array.from(element.options).some(option => option.value === selected),
        )
      ) {
        return Promise.resolve();
      }
      return this.writeSelectedValues(selectedValues, false);
    }
    const desired = this.value === null ? '' : String(this.value);
    if (!Array.from(element.options).some(option => option.value === desired)) {
      // 候補がまだ揃っていない。書き込むと現在の選択まで外れる。
      return Promise.resolve();
    }
    return this.writeScalarValue(
      this.value as string | number | boolean | null,
      false,
    );
  }

  /**
   * Haori が値を書いた入力欄を、適用済みの外部ライブラリ連携へ知らせます。
   *
   * `init` の後に Haori が値を変えた場合（宣言バインドやフェッチ応答の反映など）、
   * `init` の時点の選択を自分の管理へ取り込む連携（`<option>` を移すものなど）は、
   * 知らせないと新しい値を画面に出せません（仕様「`data-enhance`」の契機の表、
   * 課題 44）。
   *
   * 未適用の要素では何もしません（`init` は走査の最後に呼ばれ、その時点の値を読む
   * ため。課題 54）。
   *
   * @param element 値を書いた入力エレメント
   * @returns 戻り値はありません。
   */
  private static notifyValueToEnhancers(element: HTMLElement): void {
    if (!Enhance.isApplied(element)) {
      return;
    }
    Enhance.refreshSubtree(element);
  }

  /**
   * 「載らなかった書き込み」の記録を解除します。
   *
   * @returns 戻り値はありません。
   */
  private clearUnappliedValueWrite(): void {
    this.valueWriteUnapplied = false;
    ElementFragment.UNAPPLIED_VALUE_WRITES.delete(this);
  }

  /**
   * 入力エレメントの値を取得します。
   * DOM要素の現在の値と同期します。
   *
   * @returns 入力エレメントの値
   */
  public getValue(): string | number | boolean | string[] | null {
    return this.value;
  }

  /**
   * 現在のユーザー編集の通し番号を返します。
   *
   * 通信を開始した時点の番号を控えておき、応答が届いたときに各入力欄の
   * `getUserEditSequence()` と比べることで「リクエスト送出後に編集されたか」を
   * 判定できます。
   *
   * @returns 直近に発番した通番（未発番なら 0）
   */
  public static currentSequence(): number {
    return ElementFragment.sequenceCounter;
  }

  /**
   * 新しい通番を発番します。
   *
   * **操作が起きた時点で呼び出してください。** 非同期の処理が宛先へ到達した時点で
   * 発番すると、先に起きた操作が後の番号を得て、権威の判定が逆転します。
   *
   * 利用者の操作を起点に発番する場合は `nextOperationSequence()` を使ってください。
   *
   * @returns 発番した通番
   */
  public static nextSequence(): number {
    ElementFragment.sequenceCounter += 1;
    return ElementFragment.sequenceCounter;
  }

  /**
   * 保留中の外部 DOM 変更を同期的に取り込む処理（`Observer` が登録する）。
   *
   * `Observer` を直接参照すると循環参照になるため、フックとして受け取ります。
   */
  private static pendingMutationFlusher: (() => void) | null = null;

  /**
   * 保留中の外部 DOM 変更を取り込む処理を登録します。
   *
   * @param flusher 取り込み処理。解除する場合は `null`
   * @returns 戻り値はありません。
   */
  public static setPendingMutationFlusher(flusher: (() => void) | null): void {
    ElementFragment.pendingMutationFlusher = flusher;
  }

  /**
   * 利用者の操作を起点とする通番を発番します。
   *
   * 発番の前に、保留中の外部 DOM 変更を同期的に取り込んで**先に**番号付けします。
   * `MutationObserver` は非同期にしか通知しないため、これを行わないと「属性を書き
   * 換えた直後にクリックした」場合に、先に起きた外部の書き換えが後の番号を得て
   * 権威が逆転します（`docs/ja/値の供給と権威解決の設計書.md`「段構成の訂正」）。
   *
   * **バインドワークが実行中のときは取り込みを行いません。** 取り込みは
   * `Core.setAttribute()` → `Core.setBindingData()` を同期的に呼ぶため、ワークの
   * 内部で行うと実行中のワークへ再入します。以前はこれを「イベント起点からだけ
   * 呼ぶ」という呼び出し側の規約で守っていましたが、規約は強制されないため
   * 構造で防ぐようにしました（`isExecutingAnyBindingWork()`）。順序の逆転が問題に
   * なるのは「外部が書き換えた直後に利用者が操作した」場合だけで、その時点で
   * バインドワークが走っていることはありません。
   *
   * @returns 発番した通番
   */
  public static nextOperationSequence(): number {
    if (
      ElementFragment.pendingMutationFlusher &&
      !ElementFragment.isExecutingAnyBindingWork()
    ) {
      ElementFragment.pendingMutationFlusher();
    }
    return ElementFragment.nextSequence();
  }

  /**
   * この入力欄へ値を適用してよいかを返します。
   *
   * 入力欄フラグメントは値の宛先の 1 つで、適用可否の判定はここに集約します
   * （`docs/ja/値の供給と権威解決の設計書.md`）。判定の規則は 1 文です。
   *
   * > 各宛先には、最後に適用された通番より新しい書き込みだけを適用する。ただし
   * > 非供給更新は、その宛先に編集が確定していれば通番によらず適用しない。
   * > 同じ通番では編集が勝つ。
   *
   * 同じ通番の供給を再度受け付けるのは、1 つの供給が同じ入力欄へ二度書くことが
   * あるためです（`Form.syncValues()` の後に `retryUnappliedValueWrites()` が
   * `<select>` の候補が揃ってから載せ直す）。二度目を弾くと供給された値が画面に
   * 載りません。
   *
   * **双方向コミットが運ぶ値は、この入力欄が自身の編集より後に初期化されていれば
   * 適用しません。** コミット（`change` / `input`）はフォーム全体の収集値を運びますが、
   * その値を読んだのは編集の時点です。`change` はフォーカスを外した時点で発火する
   * ため、読んだ後・書き戻す前に初期化が挟まることがあります。呼び出しの時点だけで
   * 比べると「初期化より後に始まった更新」と見なされ、クリアした値が復活します
   * （仕様「`data-{event}-reset`」の「進行中のバインドデータ更新は書き戻しません」）。
   * 初期化より後に行われた編集（`userEditSequence` の方が新しい欄）は対象外なので、
   * クリアの途中に打った文字はそのまま残ります。
   *
   * @param origin 適用しようとしている値の由来
   * @returns 適用してよい場合は true
   */
  public canApplyValue(origin: ValueChangeOrigin): boolean {
    if (
      origin.kind === 'nonSupply' &&
      origin.editedPaths !== undefined &&
      this.userEditSequence > 0 &&
      this.wasResetAfter(this.userEditSequence)
    ) {
      return false;
    }
    return ElementFragment.isApplicable(
      {sequence: this.lastValueSequence, kind: this.lastValueKind},
      origin,
    );
  }

  /**
   * 宛先の判定規則そのものです。入力欄と経路のどちらの宛先でも同じ規則を使います。
   *
   * @param last その宛先へ最後に適用された値の由来（未適用なら null）
   * @param origin 適用しようとしている値の由来
   * @returns 適用してよい場合は true
   */
  private static isApplicable(
    last: ValueChangeOrigin | null,
    origin: ValueChangeOrigin,
  ): boolean {
    if (last === null) {
      return true;
    }
    if (origin.kind === 'nonSupply' && last.kind === 'edit') {
      // 非供給更新は、確定した編集に通番によらず負ける（要件 R7）。
      return false;
    }
    if (origin.sequence > last.sequence) {
      return true;
    }
    if (origin.sequence === last.sequence) {
      // 同じ通番では編集が勝つ。1 つの操作が同じ宛先へ二度書く場合
      // （`Form.syncValues()` と `retryUnappliedValueWrites()`）もここを通る。
      return last.kind !== 'edit' || origin.kind === 'edit';
    }
    return false;
  }

  /**
   * バインドデータの経路ごとの最終適用記録。
   *
   * 宛先をキー単位ではなく**経路単位**（`a.b.c`、配列は `rows[#id=3].title`）に
   * するのは、`data-form-arg` フォームが配下だけを所有する構成と、行配列の要素の
   * 競合を同じ仕組みで扱うためです（`docs/ja/値の供給と権威解決の設計書.md` の
   * 決定済みの論点 2）。変化した経路だけを記録し、変化しなかった経路には触りません。
   */
  private readonly lastPathApplied = new Map<string, ValueChangeOrigin>();

  /**
   * このフラグメントのバインドデータの、指定した経路へ値を適用してよいかを返します。
   *
   * @param path 対象の経路（`a.b.c`）
   * @param origin 適用しようとしている値の由来
   * @returns 適用してよい場合は true
   */
  public canApplyPath(path: string, origin: ValueChangeOrigin): boolean {
    return ElementFragment.isApplicable(
      this.lastPathApplied.get(path) ?? null,
      origin,
    );
  }

  /**
   * このフラグメントのバインドデータの、指定した経路へ値を適用したことを記録します。
   *
   * 非供給更新は記録しません（入力欄の台帳と同じ理由。絶えず走る再評価が最新の
   * 通番を記録すると、後から届く正当な供給を古いと誤判定します）。
   *
   * @param path 対象の経路
   * @param origin 適用した値の由来
   * @returns 戻り値はありません。
   */
  public markPathApplied(path: string, origin: ValueChangeOrigin): void {
    if (origin.kind === 'nonSupply') {
      return;
    }
    const last = this.lastPathApplied.get(path) ?? null;
    if (
      last === null ||
      origin.sequence > last.sequence ||
      (origin.sequence === last.sequence && origin.kind === 'edit')
    ) {
      this.lastPathApplied.set(path, {
        sequence: origin.sequence,
        kind: origin.kind,
      });
    }
  }

  /**
   * この入力欄へ値を適用したことを記録します。
   *
   * 非供給更新は記録しません（`lastValueSequence` の説明を参照）。
   *
   * @param origin 適用した値の由来
   * @returns 戻り値はありません。
   */
  public markValueApplied(origin: ValueChangeOrigin): void {
    if (origin.kind === 'nonSupply') {
      return;
    }
    if (
      origin.sequence > this.lastValueSequence ||
      (origin.sequence === this.lastValueSequence && origin.kind === 'edit')
    ) {
      this.lastValueSequence = origin.sequence;
      this.lastValueKind = origin.kind;
    }
  }

  /**
   * この入力欄がユーザーに編集されたことを記録します。
   *
   * DOM で `change` / `input` が発火した時点に呼び出します。イベントを伴って値を
   * 反映した場合（`Form.setValues()` など）も、その発火を通じて呼ばれます。
   * イベントを伴わない反映（`syncBindingValue()` や `Core.setBindingData()` 由来の
   * 書き戻し）では呼び出しません。
   *
   * 内部値の同期（`syncValue()`）とは独立です。手続きを起動しない `input` では
   * 発番だけを行い、内部値は同期しません（`EventDispatcher.recordUserEdit()`）。
   *
   * @returns 発番した編集の通番
   */
  public markUserEdit(): number {
    this.userEditSequence = ElementFragment.nextSequence();
    // 宛先の台帳へも記録する。以降、この編集より古い供給と、すべての非供給更新は
    // この入力欄へ適用されない。
    this.markValueApplied({sequence: this.userEditSequence, kind: 'edit'});
    return this.userEditSequence;
  }

  /**
   * 直前の `change` による編集の記録で使った通番。
   *
   * その後に打鍵（`input`）があったかどうかを `markUserEditOnChange()` で判定します。
   */
  private lastChangeSequence = 0;

  /**
   * `change` によるユーザー編集を記録します。
   *
   * **`change` の発火そのものは編集の時点になりません。** 編集の時点は値が変わった
   * 時点で、打鍵なら `input` が記録しています（仕様「ユーザー編集と宣言バインドの
   * 権威」の「印は打鍵ごと（`input`）に付きます」）。`change` はフォーカスを外した
   * 時点でしか発火しないため、そこで打ち直すと、打鍵の後・`change` の前に要求された
   * 供給（`data-{event}-reset` など）よりも新しい編集に見え、その供給が「要求より後の
   * 編集」として棄却されてしまいます（仕様「反映待ちの間に起きた変化」）。
   *
   * したがって直前の `change` より後に打鍵があれば、**その打鍵の時点**を編集の時点
   * とします。打鍵が無い場合（外部ライブラリが `<select>` の値を差し替えたときなど）
   * は、値が変わったことをここで初めて知るため、この時点を編集として記録します。
   *
   * @returns この編集の通番
   */
  public markUserEditOnChange(): number {
    const typedSinceLastChange =
      this.userEditSequence > this.lastChangeSequence;
    const sequence = typedSinceLastChange
      ? this.userEditSequence
      : this.markUserEdit();
    this.lastChangeSequence = sequence;
    return sequence;
  }

  /**
   * 初期化中に受けた `change` によるユーザー編集を、受けた時点で記録します。
   *
   * 初期化中は `change` の手続きを `release()` まで保留しますが、編集の印まで保留
   * すると、初回の取得の応答を反映する再評価が宣言バインドの評価結果で入力した値を
   * 上書きします。そこで印だけを先に付けます。
   *
   * 時点の決め方は `markUserEditOnChange()` と同じで、直前の `change` より後に打鍵が
   * あれば何もしません（打鍵の時点が記録済み）。**直前の `change` の記録は進めません。**
   * 再生した手続きの `markUserEditOnChange()` がここで付けた印を「直前の `change` より
   * 後の編集」として引き継ぎ、時点を再生の時点へ打ち直さないようにするためです。
   *
   * @returns 戻り値はありません。
   */
  public markUserEditOnDeferredChange(): void {
    if (this.userEditSequence <= this.lastChangeSequence) {
      this.markUserEdit();
    }
  }

  /**
   * この入力欄を最後にユーザーが編集したときの通し番号を返します。
   *
   * @returns ユーザー編集の通し番号（未編集なら 0）
   */
  public getUserEditSequence(): number {
    return this.userEditSequence;
  }

  /**
   * 宣言バインドの再適用を抑止すべきユーザー編集を抱えているかを返します。
   *
   * `change` / `input` で確定した値は、明示的な値の供給（フェッチ応答や
   * `data-{event}-bind` の反映、`data-{event}-reset`、`data-{event}-copy`、
   * `data-each` の行データ差し替え）を受けるまで権威を持ちます。評価結果が
   * 変わらない再評価で書き戻すと、利用者には「別の欄を触ったら入力が元へ戻る」
   * 現象として現れるため、その再適用を抑止します。
   *
   * @returns 未確定のユーザー編集がある場合は true
   */
  public hasPendingUserEdit(): boolean {
    return this.userEditSequence > this.authoritativeValueSequence;
  }

  /**
   * ユーザー編集の印を解除します。
   *
   * 解除後の再評価では宣言バインドの評価結果が入力欄へ再適用されます。
   * フェッチ応答の反映ではリクエスト送出時点の通し番号を渡します。応答より後に
   * 行われた編集の印は残るため、飛行中の通信の応答で新しい編集が消えることは
   * ありません。
   *
   * @param upTo この通し番号までの編集を解除対象とする（既定は現在の最新）
   * @return 戻り値はありません。
   */
  public clearUserEditMark(
    upTo: number = ElementFragment.currentSequence(),
  ): void {
    if (upTo > this.authoritativeValueSequence) {
      this.authoritativeValueSequence = upTo;
    }
    if (this.lastValueKind === 'edit' && this.lastValueSequence <= upTo) {
      // 供給が編集の権威を引き取った。この宛先はもう「供給で上書きされていない
      // 編集」を抱えていないため、宣言バインドの再評価（非供給更新）も適用できる。
      // 通番は下げない（引き取った時点より前の供給を復活させないため）。
      this.lastValueKind = 'supply';
    }
  }

  /**
   * 未解決参照により属性の反映を見送ったことを報告済みの宣言。
   * 再評価ごとに警告すると開発コンソールが埋まるため、同じ宣言は一度だけ報告する。
   */
  private static readonly loggedUnresolvedAttributes = new Set<string>();

  /**
   * 未解決参照により属性の反映を見送ったことを開発モードで警告します。
   *
   * 未解決参照のときは属性を削除し、値の同期対象では値も空へ揃えます。式の書き
   * 間違いやバインドキーの供給漏れが原因の場合、画面上は「なぜか空になる」ように
   * しか見えず、原因の宣言に辿り着けません。そのため原因の属性とテンプレートを
   * 名指しで報告します。`Log.warn` は開発モードでのみ出力します。
   *
   * @param rawName 生の属性名
   * @param targetName 反映先の属性名
   * @param template 宣言されたテンプレート
   * @param element 対象エレメント
   * @return 戻り値はありません。
   */
  private static warnUnresolvedAttribute(
    rawName: string,
    targetName: string,
    template: string,
    element: Element,
  ): void {
    if (!Dev.isEnabled()) {
      return;
    }
    const key = `${rawName} ${template}`;
    if (ElementFragment.loggedUnresolvedAttributes.has(key)) {
      return;
    }
    ElementFragment.loggedUnresolvedAttributes.add(key);
    Log.warn(
      '[Haori]',
      `Attribute "${targetName}" was not applied because the expression has` +
        ' an unresolved reference; the attribute is removed and the' +
        ` synchronized value is emptied: ${rawName}="${template}"`,
      element,
    );
  }

  /**
   * 型の食い違う厳密比較を報告済みの宣言。
   * 再評価ごとに警告すると開発コンソールが埋まるため、同じ宣言は一度だけ報告する。
   */
  private static readonly loggedTypeMismatchedComparisons = new Set<string>();

  /**
   * 開発モードで、型の食い違う厳密比較を警告します。
   *
   * `===` / `!==` の両辺の型が違うと、値が同じでも比較は必ず偽になります。API 由来
   * の数値の `id` と、フォームの収集値（文字列）を比べる宣言で起きやすく、
   * `data-attr-selected` / `data-attr-checked` では「選択やチェックが付かない」、
   * その他の `data-attr-*` では「属性が消える」という形でしか現れません。原因の
   * 属性とテンプレート、両辺の型を名指しで報告します。
   *
   * @param rawName 生の属性名
   * @param template 宣言されたテンプレート
   * @param types 両辺の型
   * @param element 対象エレメント
   * @return 戻り値はありません。
   */
  private static warnTypeMismatchedComparison(
    rawName: string,
    template: string,
    types: {left: string; right: string},
    element: Element,
  ): void {
    const key = `${rawName} ${template}`;
    if (ElementFragment.loggedTypeMismatchedComparisons.has(key)) {
      return;
    }
    ElementFragment.loggedTypeMismatchedComparisons.add(key);
    Log.warn(
      '[Haori]',
      'The strict comparison compares different types' +
        ` (${types.left} vs ${types.right}), so it is always false even` +
        ' though the values match. Align the types (for example with' +
        ` ${Env.prefix}value-type) or compare converted values:` +
        ` ${rawName}="${template}"`,
      element,
    );
  }

  /**
   * チェック状態の宣言バインドについて、再適用を抑止すべきかを判定します。
   *
   * `option` の `selected` はユーザー操作で変化するのが所属する `<select>` の
   * 値なので、印も `<select>` 側で判定します。
   *
   * @param forSelectedOption `option` の `selected` を反映する場合に true
   * @returns 未確定のユーザー編集がある場合は true
   */
  private hasPendingCheckableUserEdit(forSelectedOption: boolean): boolean {
    if (!forSelectedOption) {
      return this.hasPendingUserEdit();
    }
    const select = (this.getTarget() as HTMLOptionElement).closest('select');
    if (!select) {
      return false;
    }
    const selectFragment = Fragment.get(select);
    return selectFragment instanceof ElementFragment
      ? selectFragment.hasPendingUserEdit()
      : false;
  }

  /**
   * `<select>` の今の選択を控え、その状態へ戻す関数を返します。
   *
   * @param select 対象の `<select>`
   * @returns 控えた選択へ戻す関数
   */
  private static captureSelection(select: HTMLSelectElement): () => void {
    const options = Array.from(select.options);
    const selected = options.map(option => option.selected);
    return () => {
      options.forEach((option, index) => {
        option.selected = selected[index];
      });
    };
  }

  /**
   * ラジオボタンの群の今の選択を控え、その状態へ戻す関数を返します。
   *
   * 控えるのは同名のラジオボタンです。フォームでは絞りません。`checked` 属性の
   * 書き込みで選択が変わるのは同じ群（同じフォームの同名の欄）だけで、ほかの欄は
   * 控えた状態のまま戻すことになり、結果が変わらないためです。名前で絞るのは
   * 走査する欄を減らすためです。
   *
   * @param radio 群に属するラジオボタン
   * @returns 控えた選択へ戻す関数
   */
  private static captureRadioGroup(radio: HTMLInputElement): () => void {
    const root = radio.getRootNode() as Document | ShadowRoot;
    const members = Array.from(
      root.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ).filter(member => member.name === radio.name);
    const checked = members.map(member => member.checked);
    return () => {
      members.forEach((member, index) => {
        member.checked = checked[index];
      });
    };
  }

  /**
   * チェック状態の宣言バインドについて、利用者の操作を記録する入力欄の編集の
   * 通し番号を返します。
   *
   * `option` の `selected` は所属する `<select>` の操作で変化するため、`<select>`
   * 側の通し番号を返します（`hasPendingCheckableUserEdit()` と同じ対応）。
   *
   * @param forSelectedOption `option` の `selected` を反映する場合に true
   * @returns 編集の通し番号。所属する `<select>` が無い場合は null
   */
  private getCheckableUserEditSequence(
    forSelectedOption: boolean,
  ): number | null {
    if (!forSelectedOption) {
      return this.userEditSequence;
    }
    const selectFragment = Fragment.get(
      (this.getTarget() as HTMLOptionElement).closest('select'),
    );
    return selectFragment instanceof ElementFragment
      ? selectFragment.userEditSequence
      : null;
  }

  /**
   * 内部の値をクリアします。エレメントのvalue値は変化しません。
   *
   * 載せ直し待ちの書き込みも破棄します。クリアした値を後から載せ直すと、初期化
   * したはずの入力欄がクリア前の値へ戻ってしまうためです。
   */
  public clearValue() {
    this.value = null;
    this.clearUnappliedValueWrite();
  }

  /**
   * 入力要素の種別と `data-value-type` の宣言に応じて値を正規化します。
   *
   * `type="number"` の input では、文字列の入力値・バインド値を数値へ変換します
   * （DTO が数値型を期待する場合に文字列で送られるのを防ぐため）。数値として採用
   * するのは、ブラウザが `<input type="number">` の値として受け付ける文字列だけで
   * す（`NUMBER_INPUT_PATTERN`）。空文字・`null`・受け付けない文字列・有限でない数値
   * は `null` を返します。
   *
   * `data-value-type` を宣言した入力欄では、宣言した型へ正規化します（仕様
   * 「`data-value-type`」）。宣言は `type` より優先するため、`type="number"` へ
   * `string` を宣言した場合は文字列になります。`lines` を宣言した textarea では、
   * 行の配列になります。それ以外の要素では値をそのまま返します。
   *
   * @param element 対象の入力要素
   * @param value 正規化する値
   * @returns 正規化後の値（宣言または `type="number"` に従う）
   */
  private normalizeValueForElement(
    element: HTMLElement,
    value: string | number | boolean | null,
  ): string | number | boolean | string[] | null {
    const declared = ElementFragment.resolveDeclaredValueType(element);
    if (declared === 'lines') {
      return ElementFragment.normalizeLinesValue(value);
    }
    if (declared === 'boolean') {
      return ElementFragment.normalizeBooleanValue(value);
    }
    if (declared === 'string') {
      // 宣言が `type` より優先するため、`type="number"` でも文字列で保持する。
      return value === null ? null : String(value);
    }
    if (
      declared === 'number' ||
      (declared === null &&
        element instanceof HTMLInputElement &&
        element.type === 'number')
    ) {
      return ElementFragment.normalizeNumberValue(value);
    }
    return value;
  }

  /**
   * 値を行の配列へ正規化します。
   *
   * 改行で分け、各行の前後の空白を除き、空の行は捨てます（`\r\n` の `\r` は
   * 前後の空白として除かれます）。配列が渡された場合は、各要素を行として同じ規則を
   * 適用します。`null` と、配列の `null` の要素は空として扱います（仕様
   * 「`data-value-type`」）。
   *
   * @param value 正規化する値
   * @returns 行の配列
   */
  private static normalizeLinesValue(
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
  ): string[] {
    const items = Array.isArray(value)
      ? value.filter(item => item !== null).map(String)
      : value === null
        ? []
        : String(value).split('\n');
    return items.map(line => line.trim()).filter(line => line !== '');
  }

  /**
   * 値を数値へ正規化します。
   *
   * 数値として採用するのは、ブラウザが `<input type="number">` の値として受け付ける
   * 文字列だけです（`NUMBER_INPUT_PATTERN`）。空文字・`null`・受け付けない文字列・
   * 有限でない数値は `null` になります（仕様「収集は DOM を真とする」）。
   *
   * @param value 正規化する値
   * @returns 数値。数値として採用できない場合は null
   */
  private static normalizeNumberValue(
    value: string | number | boolean | null,
  ): number | null {
    if (value === null || value === '') {
      return null;
    }
    if (typeof value === 'number') {
      // `Infinity` / `NaN` は `JSON.stringify` で `null` に潰れるため、
      // 送信値と収集値が食い違わないよう先に `null` へそろえる。
      return Number.isFinite(value) ? value : null;
    }
    if (
      typeof value !== 'string' ||
      !ElementFragment.NUMBER_INPUT_PATTERN.test(value)
    ) {
      return null;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  /**
   * 値を真偽値へ正規化します。
   *
   * `"true"` / `"false"` を大文字小文字の区別なく判定します。空文字・`null`・それ以外
   * の文字列（`"1"` / `"on"` など）は `null` です。未入力を `false` として送らない
   * ため、また画面に出ていない値を送らないためで、真偽値がそのまま渡された場合は
   * その値を使います（仕様「`data-value-type`」）。
   *
   * @param value 正規化する値
   * @returns 真偽値。判定できない場合は null
   */
  private static normalizeBooleanValue(
    value: string | number | boolean | null,
  ): boolean | null {
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value !== 'string') {
      return null;
    }
    const name = value.toLowerCase();
    if (name === 'true') {
      return true;
    }
    return name === 'false' ? false : null;
  }

  /**
   * 入力欄に宣言された収集値の型（`data-value-type`）を解決します。
   *
   * 宣言は静的なものとして扱い、DOM の属性から直接読みます。宣言できるのは
   * `boolean` / `number` / `string` / `lines` で、対象は値を持つ入力（`<input>` の
   * うち `checkbox` / `radio` / `file` を除くもの、`<textarea>`、単一選択の
   * `<select>`）です。`lines` は `<textarea>` だけです。対象外の要素や未知の型は
   * 宣言が無いものとして扱い、開発モードで警告します（仕様「`data-value-type`」）。
   *
   * @param element 対象の要素
   * @returns 宣言された型。宣言が無い場合と無視する場合は null
   */
  private static resolveDeclaredValueType(
    element: HTMLElement,
  ): 'boolean' | 'number' | 'string' | 'lines' | null {
    const declared = element.getAttribute(`${Env.prefix}value-type`);
    if (declared === null) {
      return null;
    }
    const name = declared.trim().toLowerCase();
    if (!ElementFragment.VALUE_TYPE_NAMES.has(name)) {
      ElementFragment.warnValueTypeDeclaration(
        element,
        declared,
        'boolean / number / string / lines のいずれかを指定してください',
      );
      return null;
    }
    if (name === 'lines' && !(element instanceof HTMLTextAreaElement)) {
      // `<input>` は改行を持てないため、行に分ける宣言は textarea だけにする。
      ElementFragment.warnValueTypeDeclaration(
        element,
        declared,
        'lines は <textarea> にのみ指定できます',
      );
      return null;
    }
    if (!ElementFragment.acceptsDeclaredValueType(element)) {
      ElementFragment.warnValueTypeDeclaration(
        element,
        declared,
        '値を持つ入力（checkbox / radio / file と複数選択の select を除く）' +
          'にのみ指定できます',
      );
      return null;
    }
    return name as 'boolean' | 'number' | 'string' | 'lines';
  }

  /**
   * `data-value-type` の宣言を受け付ける要素かどうかを判定します。
   *
   * チェック状態を収集する `checkbox` / `radio`、ファイルを収集する `file`、値を配列
   * で収集する複数選択の `<select>` は、宣言した型へ正規化する対象になりません
   * （仕様「`data-value-type`」）。
   *
   * @param element 対象の要素
   * @returns 受け付ける場合は true
   */
  private static acceptsDeclaredValueType(element: HTMLElement): boolean {
    if (element instanceof HTMLInputElement) {
      return (
        element.type !== 'checkbox' &&
        element.type !== 'radio' &&
        element.type !== 'file'
      );
    }
    if (element instanceof HTMLSelectElement) {
      return !element.multiple;
    }
    return element instanceof HTMLTextAreaElement;
  }

  /**
   * `data-value-type` の宣言を無視したことを開発モードで警告します。
   *
   * 値の読み取りごとに解決するため、同じ宣言では一度だけ報告します。
   *
   * @param element 宣言した要素
   * @param declared 宣言された値
   * @param reason 無視した理由
   * @returns 戻り値はありません。
   */
  private static warnValueTypeDeclaration(
    element: HTMLElement,
    declared: string,
    reason: string,
  ): void {
    if (!Dev.isEnabled()) {
      return;
    }
    const type =
      element instanceof HTMLInputElement ? `[type=${element.type}]` : '';
    const key = `${element.tagName}${type} ${declared} ${reason}`;
    if (ElementFragment.loggedValueTypeDeclarations.has(key)) {
      return;
    }
    ElementFragment.loggedValueTypeDeclarations.add(key);
    Log.warn(
      'Haori',
      `${Env.prefix}value-type="${declared}" を無視しました（${reason}）:`,
      element,
    );
  }

  /**
   * `value` の宣言バインド（テンプレート式・`data-attr-value`）で DOM プロパティと
   * 内部値を同期する対象要素かどうかを判定します。
   *
   * `value` 属性の反映だけでは `element.value` や内部値（値収集や式評価が参照する値）が
   * 更新されないため、これらの要素では属性に加えてプロパティも揃えます。
   * `type="hidden"` は利用者が編集できず送信される値を持つため対象に含めます
   * （`INPUT_EVENT_TYPES` は `input` イベント発火の可否を決める別目的の一覧なので、
   * そちらへは追加しません）。checkbox / radio の `value` は送信値であってチェック
   * 状態ではないため対象外です（状態は `checked` の同期で扱います）。
   *
   * @param element 判定対象のエレメント
   * @returns 同期対象の場合true
   */
  public static isValuePropertyTarget(
    element: Element,
  ): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
    if (element instanceof HTMLInputElement) {
      return (
        ElementFragment.INPUT_EVENT_TYPES.includes(element.type) ||
        element.type === 'hidden'
      );
    }
    return (
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    );
  }

  /**
   * 利用者が打鍵で値を変えられる入力欄かどうかを判定します。
   *
   * `readonly` の欄は打鍵で値が変わらないため、宣言バインドの再適用から守るべき
   * 未コミットの入力を持ちません。それでいて `disabled` と違いタブ移動の対象には
   * なるため、フォーカスを保護の条件にすると「算出値を入れた欄がタブ移動の行き先に
   * なっただけで評価結果に追従しなくなる」ことになります。そこで `readonly` の欄は
   * 保護の対象外とします（仕様「`data-attr-*`」）。
   *
   * `<select>` に `readonly` はないため常に編集できる扱いです。`disabled` も対象に
   * しません。`disabled` の要素はフォーカスされないため保護に掛かる経路が無く、
   * 「編集した欄を送信中だけ `disabled` にする」使い方で入力を評価結果へ巻き戻して
   * しまう恐れがあるためです。
   *
   * @param element 判定対象のエレメント
   * @returns 利用者が打鍵で値を変えられる場合 true
   */
  private static isUserEditableValue(element: Element): boolean {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement
    ) {
      return !element.readOnly;
    }
    return true;
  }

  /**
   * 内部の値をDOMの値と同期します。
   * changeイベント時など、DOM値が変更された後に呼び出されます。
   */
  public syncValue() {
    // DOM の値を取り込んだ時点で、内部値は DOM が表現できる値に揃う。
    this.clearUnappliedValueWrite();
    this.value = this.readValueFromDom();
  }

  /**
   * DOM の状態から、内部値として保持すべき値を読み取ります。
   *
   * 内部状態は変更しません。`syncValue()`（DOM → 内部値の取り込み）と、値収集で
   * DOM を真として読む経路（`getValueForCollection()`）の双方から使います。
   *
   * @returns DOM から読み取った値。値を持たない要素では現在の内部値
   */
  private readValueFromDom(): string | number | boolean | string[] | null {
    const element = this.getTarget();
    // 宣言（`data-value-type`）の妥当性はここで検査する。正規化を通らない要素
    // （`checkbox` / `radio` / `file` / 複数選択の `<select>`）へ宣言した場合も、
    // 無視したことを開発モードで報告するため（仕様「`data-value-type`」）。
    ElementFragment.resolveDeclaredValueType(element);
    if (element instanceof HTMLInputElement) {
      if (element.type === 'checkbox' || element.type === 'radio') {
        const isBooleanCheckbox =
          element.type === 'checkbox' && element.value === 'true';
        const value = element.value;
        if (element.checked) {
          if (isBooleanCheckbox) {
            return true;
          } else if (value === 'false') {
            return false;
          }
          return value;
        }
        // チェックボックスがOFFの場合
        if (isBooleanCheckbox) {
          return false;
        } else if (value === 'false') {
          return true;
        }
        return null;
      } else if (element.type === 'file') {
        // input[type=file] の element.value は `C:\fakepath\...` の擬似パスにしかならず
        // 送信にも表示にも使えないため内部値には保持しない。実ファイルの収集は
        // Form が DOM の files から直接行う。選択有無だけを式で判定できるよう、
        // 選択済みならファイル名、未選択なら null を保持する。
        const files = element.files;
        return files && files.length > 0 ? files[0].name : null;
      }
      // type="number" は数値へ正規化し、それ以外は文字列のまま保持する
      return this.normalizeValueForElement(element, element.value);
    } else if (element instanceof HTMLTextAreaElement) {
      // `data-value-type` の宣言があれば宣言した型へ正規化する（無ければそのまま）。
      return this.normalizeValueForElement(element, element.value);
    } else if (element instanceof HTMLSelectElement) {
      // 複数選択 select は選択済み option の値を文字列配列として保持する
      // （外部ウィジェットを含む選択変更をフォーム値へ配列で反映するため）。
      if (element.multiple) {
        return Array.from(element.selectedOptions).map(option => option.value);
      }
      return this.normalizeValueForElement(element, element.value);
    }
    return this.value;
  }

  /**
   * 直近の値の書き込みが DOM に載ったかを記録します。
   *
   * 「載らなかった」と記録するのは、内部値が空でない場合だけです。DOM が受け付け
   * なかった結果として双方が空になる場合（`type="number"` へ数値化できない値を
   * 書いた場合など）は、DOM が内部値を表現できているため取り込みを妨げません。
   *
   * @param applied 書き込んだ値が DOM に載った場合 true
   * @returns 戻り値はありません。
   */
  private recordValueWriteResult(applied: boolean): void {
    if (!applied && this.value !== null && this.value !== '') {
      this.valueWriteUnapplied = true;
      // 候補が揃った後に載せ直せるよう、再試行の対象として控える。
      ElementFragment.UNAPPLIED_VALUE_WRITES.add(this);
      return;
    }
    this.clearUnappliedValueWrite();
  }

  /**
   * 値収集で使う値を返します。
   *
   * 外部ライブラリ（住所補完・select 拡張など）やブラウザの自動入力は
   * `element.value` へ直接代入するため、`change` / `input` が発火せず内部値が
   * 更新されません。収集が内部値だけを見ると、画面に表示されている値が送信・保存
   * されないまま欠落します。チェック状態（checkbox / radio）と `input[type=file]`
   * がすでに DOM を真として収集しているのと扱いを揃え、値も画面の見たままを
   * 収集できるようにします。
   *
   * ただし次の場合は DOM を読まず内部値を返します。DOM が内部値より古い、または
   * 内部値を表現できない状態で読むと、供給された値を失うためです。
   *
   * - Haori 自身の書き込みが描画キュー待ちの間（`skipChangeValue`）
   * - 直近の書き込みを DOM が受け付けなかった場合（`valueWriteUnapplied`）
   *
   * 内部値は**更新しません**。収集は読み取りであり、ここで内部値を書き換えると
   * 「バインドデータには載っていないのに内部値だけが新しい」状態が生まれ、次の
   * 逆方向同期（`Form.syncValues`）が古いバインドデータで入力欄を上書きして値を
   * 失います（`data-validity` の条件評価のように、バインドへ反映しない収集が
   * あるため）。DOM の値がバインドデータへ載るのは収集結果を通じてだけです。
   *
   * @returns 収集する値
   */
  public getValueForCollection(): string | number | boolean | string[] | null {
    if (this.skipChangeValue || this.valueWriteUnapplied) {
      return this.value;
    }
    if (!ElementFragment.isValuePropertyTarget(this.getTarget())) {
      // チェック状態と input[type=file] は収集側が DOM を直接読むため対象外。
      return this.value;
    }
    return this.readValueFromDom();
  }

  /**
   * チェック状態の DOM 反映に合わせて内部値を DOM から同期します。
   *
   * `checked` を反映した場合は自身の内部値を、`option` の `selected` を反映した
   * 場合は所属する `<select>` の内部値を同期します（option 自身は値収集の対象では
   * なく、選択によって変化するのは select の値のため）。
   *
   * @param forSelectedOption `option` の `selected` を反映した場合に true
   */
  private syncCheckableValueFromDom(forSelectedOption: boolean): void {
    if (!forSelectedOption) {
      this.syncValue();
      return;
    }
    const select = (this.getTarget() as HTMLOptionElement).closest('select');
    if (!select) {
      return;
    }
    const selectFragment = Fragment.get(select);
    if (selectFragment instanceof ElementFragment) {
      selectFragment.syncValue();
    }
  }

  /**
   * 指定した属性のいずれかを自身が書き込み中なら、その完了 Promise を返します。
   *
   * @param names 対象の属性名
   * @returns 書き込み中ならその完了 Promise。書き込み中でなければ null
   */
  private getSelfWritingAttribute(
    names: readonly string[],
  ): Promise<void> | null {
    for (const name of names) {
      const pending = this.selfWritingAttributes.get(name);
      if (pending !== undefined) {
        return pending;
      }
    }
    return null;
  }

  /**
   * 指定した属性を「自身が書き込み中」として記録します。
   *
   * @param names 対象の属性名
   * @param write 書き込みの完了 Promise（解放まで含めて完了するもの）
   */
  private holdSelfWritingAttributes(
    names: readonly string[],
    write: Promise<void>,
  ): void {
    for (const name of names) {
      this.selfWritingAttributes.set(name, write);
    }
  }

  /**
   * 「自身が書き込み中」の記録を外します。
   *
   * @param names 対象の属性名
   */
  private releaseSelfWritingAttributes(names: readonly string[]): void {
    for (const name of names) {
      this.selfWritingAttributes.delete(name);
    }
  }

  /**
   * 属性の値を評価して設定します。
   * 評価値がfalseの場合は属性を削除します。
   * 矯正評価属性の場合は元の値を設定します。
   *
   * @param name 属性名
   * @param value 属性値
   * @returns 属性の更新のPromise
   */
  public setAttribute(
    name: string,
    value: string | null,
    fromObserver = false,
  ): Promise<void> {
    return this.setAttributeInternal(name, name, value, true, fromObserver);
  }

  /**
   * data-attr-* の生値を保持しつつ、別名の属性へ評価結果を反映します。
   *
   * @param rawName 生の属性名
   * @param targetName 反映先の属性名
   * @param value 生の属性値
   * @param fromObserver MutationObserver 経由の書き戻しかどうか
   * @returns 属性更新の Promise
   */
  public setAliasedAttribute(
    rawName: string,
    targetName: string,
    value: string | null,
    fromObserver = false,
  ): Promise<void> {
    // 値プロパティの同期は通常の属性経路と同じく有効にする。`value` 属性の反映だけ
    // では `element.value` が更新されない要素（textarea / select）があり、また内部値
    // （値収集や式評価が参照する値）も更新されないため、`data-attr-value` で設定した
    // 値が送信データに載らない。
    return this.setAttributeInternal(
      rawName,
      targetName,
      value,
      true,
      fromObserver,
    );
  }

  /**
   * data-attr-* の生属性と反映先属性を同時に削除します。
   *
   * DOM に残っている属性だけを削除対象にします。すでに無い属性はキューへ積まず、
   * 内部の属性マップの更新だけを行います（後続の書き込みを消さないため）。
   *
   * @param rawName 生の属性名
   * @param targetName 反映先の属性名
   * @returns 属性削除の Promise
   */
  public removeAliasedAttribute(
    rawName: string,
    targetName: string,
  ): Promise<void> {
    const heldNames = [rawName, targetName];
    // 削除は待って載せ直さない。待つあいだに他の経路が同じ属性へ書いた値を、あとから
    // 走る削除が消してしまう（下の `requires*Removal` と同じ理由）。
    if (this.getSelfWritingAttribute(heldNames) !== null) {
      return Promise.resolve();
    }
    this.attributeMap.delete(rawName);
    const element = this.getTarget();
    // DOM に残っている属性だけを削除対象にする（判定は setAttributeInternal の
    // requires*Write と同じ方式）。既に無い属性まで削除タスクを積むと、実行までの
    // あいだに他の経路が同じ属性へ書き込んだ値を、あとから走る削除が消してしまう。
    const requiresRawRemoval = element.hasAttribute(rawName);
    const requiresTargetRemoval =
      targetName !== rawName && element.hasAttribute(targetName);
    if (!requiresRawRemoval && !requiresTargetRemoval) {
      return Promise.resolve();
    }
    const removal = (
      Queue.enqueue(() => {
        if (requiresRawRemoval) {
          element.removeAttribute(rawName);
        }
        if (requiresTargetRemoval) {
          element.removeAttribute(targetName);
        }
      }) as Promise<void>
    ).finally(() => {
      this.releaseSelfWritingAttributes(heldNames);
    }) as Promise<void>;
    this.holdSelfWritingAttributes(heldNames, removal);
    return removal;
  }

  /**
   * 手続きが押した時点や使用する直前に評価し直す属性の、イベント名より後ろの部分。
   *
   * 仕様「バインド後に実行するアクションの評価タイミング」の表の属性と、押した時点で
   * 評価する `-clipboard`（仕様「`data-{event}-clipboard`」）です。
   * `-error-toast` とステータスごとの組（`-error-404-toast`）、
   * `-clipboard-error-toast` は `-toast` / `-toast-level` で終わるため、ここに
   * 含まれます。`Procedure` が読み取る属性と
   * 揃えてください。
   */
  private static readonly PROCEDURE_EVALUATED_ATTRIBUTE_SUFFIX = new RegExp(
    '^.+-(?:dialog|toast|toast-level|history|scroll|' +
      'redirect|redirect-replace|redirect-return-param|clipboard)$',
  );

  /**
   * 手続きが押した時点や使用する直前に評価し直す属性（`data-{event}-redirect`・
   * `data-{event}-clipboard` など）かどうかを判定します。
   *
   * @param name 属性名
   * @returns 手続きが評価し直す属性なら true
   */
  private static isProcedureEvaluatedAttribute(name: string): boolean {
    return (
      name.startsWith(Env.prefix) &&
      ElementFragment.PROCEDURE_EVALUATED_ATTRIBUTE_SUFFIX.test(
        name.slice(Env.prefix.length),
      )
    );
  }

  /**
   * 生の属性値を保持しつつ、必要に応じて別名属性へ評価結果を反映します。
   *
   * @param rawName 生の属性名
   * @param targetName 反映先の属性名
   * @param value 生の属性値
   * @param syncValueProperty value 属性更新時に DOM property も同期するかどうか
   * @param fromObserver MutationObserver 経由の書き戻しかどうか
   * @returns 属性更新の Promise
   */
  private setAttributeInternal(
    rawName: string,
    targetName: string,
    value: string | null,
    syncValueProperty: boolean,
    fromObserver = false,
  ): Promise<void> {
    // 書き込み中かどうかは属性名ごとに見る（`selfWritingAttributes` 参照）。別名属性は
    // 生属性と反映先の 2 つへ書くため、その両方を対象にする。
    const heldNames = [rawName, targetName];
    const pendingWrite = this.getSelfWritingAttribute(heldNames);
    if (pendingWrite !== null) {
      if (fromObserver || value === null) {
        // オブザーバー由来の書き戻しは自分の書き込みのエコー。ここで捨てるのが
        // `MutationObserver` のループの断ち口である。削除も捨てる（待って載せ直すと、
        // 待つあいだに他の経路が書いた値を消してしまう）。
        return Promise.resolve();
      }
      // 内部からの書き込みは捨てない。先の書き込みの完了を待ってから改めて反映する
      // （後勝ち、仕様「反映待ちの間に起きた変化」）。捨てると、最後に供給された値が属性へ載らないまま
      // in-memory と食い違って残る。待ち合わせの登録順＝呼出順なので、複数が待っても
      // 最後に呼ばれた値が最後に書かれる。
      return pendingWrite.then(() =>
        this.setAttributeInternal(
          rawName,
          targetName,
          value,
          syncValueProperty,
          fromObserver,
        ),
      );
    }
    if (value === null) {
      if (rawName === targetName) {
        return this.removeAttribute(rawName);
      }
      return this.removeAliasedAttribute(rawName, targetName);
    }
    const contents = new AttributeContents(rawName, value);
    if (fromObserver) {
      // MutationObserver経由の書き戻し（展開済み値）でテンプレート式を含む既存エントリを上書きしない。
      // （例: href="...{{customerCode}}..." が展開された後にObserverが展開済み値を再セットするのを防ぐ）
      const existing = this.attributeMap.get(rawName);
      if (
        existing &&
        (existing.isEvaluate || existing.isForceEvaluation()) &&
        !contents.isEvaluate &&
        !contents.isForceEvaluation()
      ) {
        const idle = (Queue.enqueue(() => {}) as Promise<void>).finally(() => {
          this.releaseSelfWritingAttributes(heldNames);
        }) as Promise<void>;
        this.holdSelfWritingAttributes(heldNames, idle);
        return idle;
      }
    }
    this.attributeMap.set(rawName, contents);
    const element = this.getTarget();
    const evaluate = () =>
      contents.evaluateDetailed(this.getBindingData(), {
        kind: 'attribute',
        element,
        rawName,
        template: value,
      });
    // 手続きが押した時点や使用する直前に評価し直す属性は、描画のときにキーがまだ
    // 無いのが正常なので、未解決参照の診断に記録せず、反映を見送った警告も出さない
    // （仕様「未解決参照の診断」「`data-attr-*`」）。診断は手続きの評価で行う。
    const procedureEvaluated =
      ElementFragment.isProcedureEvaluatedAttribute(rawName);
    const detail = procedureEvaluated
      ? Expression.withoutDiagnosis(evaluate)
      : evaluate();
    const hasTemplateExpression = contents.isEvaluate || contents.isRawEvaluate;
    const isBooleanAttribute =
      rawName === targetName &&
      ElementFragment.BOOLEAN_ATTRIBUTES.has(targetName.toLowerCase());
    const isSingleExpression = contents.isSingleExpression();
    const joinedValue = TextContents.joinEvaluateResults(detail.results);
    const evaluatedValue =
      detail.results.length === 1 ? detail.results[0] : joinedValue;
    // `data-value-type="boolean"` を宣言した入力欄の `value` では、`false` は「値が
    // 無い」ではなく送信すべき値なので属性削除にしない（仕様「`data-value-type`」）。
    // `null` / `undefined` / 未解決参照は従来どおり空にし、収集値を `null` にする。
    const keepsFalseAsValue =
      targetName === 'value' &&
      ElementFragment.resolveDeclaredValueType(element) === 'boolean';
    const removesFalse = evaluatedValue === false && !keepsFalseAsValue;
    const shouldRemoveTarget =
      !contents.isForceEvaluation() &&
      (targetName !== rawName
        ? detail.hasUnresolvedReference ||
          evaluatedValue === null ||
          evaluatedValue === undefined ||
          removesFalse
        : isBooleanAttribute
          ? detail.hasUnresolvedReference ||
            evaluatedValue === null ||
            evaluatedValue === undefined ||
            evaluatedValue === false
          : isSingleExpression
            ? detail.hasUnresolvedReference ||
              evaluatedValue === null ||
              evaluatedValue === undefined ||
              removesFalse
            : hasTemplateExpression && joinedValue === '');
    if (
      shouldRemoveTarget &&
      detail.hasUnresolvedReference &&
      !procedureEvaluated &&
      !this.isInUnscannedSubtree()
    ) {
      // 未解決参照が原因で反映を見送った場合だけ報告する（評価結果が素直に
      // null / false になった場合は宣言どおりの動作なので報告しない）。
      // まだ走査していない配下では、自分の `data-bind` を取り込む前に評価して
      // いることがあるため報告せず、配下の走査での評価で報告する。
      ElementFragment.warnUnresolvedAttribute(
        rawName,
        targetName,
        value,
        element,
      );
    }
    if (Dev.isEnabled() && evaluatedValue === false && isSingleExpression) {
      // 評価結果が偽になった単一の厳密比較は、型の食い違いで「値は同じなのに必ず
      // 偽」になる書き方の可能性がある。属性の削除・選択やチェックの解除という形で
      // しか現れないため、原因を名指しで報告する（仕様「`data-attr-*`」）。
      const expressionText = contents.getSingleExpression();
      const mismatch =
        expressionText === null
          ? null
          : Expression.diagnoseStrictComparison(
              expressionText,
              this.getBindingData(),
            );
      if (mismatch !== null) {
        ElementFragment.warnTypeMismatchedComparison(
          rawName,
          value,
          mismatch,
          element,
        );
      }
    }
    const result = contents.isForceEvaluation()
      ? value
      : isSingleExpression
        ? evaluatedValue
        : joinedValue;
    // 同期対象の判定は isValuePropertyTarget に集約する（Form 側の宣言バインド判定と
    // 対象要素を揃えるため）。
    const shouldSyncValueProperty =
      syncValueProperty &&
      contents.isEvaluate &&
      targetName === 'value' &&
      ElementFragment.isValuePropertyTarget(element);
    // フォーカス中（ユーザー編集中）の入力には value を再適用しない。
    // 別要素起因の再評価や data-fetch 完了で、ユーザーの未コミット入力が
    // 巻き戻る問題を防ぐ。コミットは change イベントでバインド側へ反映される。
    // getRootNode().activeElement で light DOM / Shadow DOM 双方のフォーカスを判定する。
    // 確定済み（change / input を通した）編集も、明示的な値の供給を受けるまでは
    // 同様に守る。評価結果が変わらない再評価で書き戻すと、フォーカスが外れた後に
    // 「別の欄を触ったら前の欄が元へ戻る」現象になり、送信値も古くなる。
    // ただし `readonly` の欄は守るべき入力を持たないため対象外とする
    // （`isUserEditableValue()`）。
    const rootNode = element.getRootNode() as Document | ShadowRoot;
    // 評価した時点の編集の通し番号。書き込みは描画キューで後から行うため、その間に
    // 確定した入力を書き込みの時点で見分ける（仕様「反映待ちの間に起きた変化」）。
    const requestedEditSequence = this.userEditSequence;
    const skipValueReapply =
      shouldSyncValueProperty &&
      ElementFragment.isUserEditableValue(element) &&
      (element === rootNode.activeElement || this.hasPendingUserEdit());
    const evaluatedString =
      shouldRemoveTarget ||
      result === null ||
      (result === false && !keepsFalseAsValue)
        ? null
        : String(result);
    // 値から組み立てた URL がスクリプトの実行になる場合は、属性を反映しない。
    const blocksScriptUrl =
      contents.isEvaluate &&
      evaluatedString !== null &&
      ElementFragment.URL_ATTRIBUTES.has(targetName) &&
      Url.hasScriptScheme(evaluatedString);
    if (blocksScriptUrl) {
      Log.warn(
        '[Haori]',
        `Attribute "${targetName}" was removed because the evaluated URL uses` +
          ` a script scheme: ${rawName}="${value}" -> ${evaluatedString}`,
        element,
      );
    }
    const stringResult = blocksScriptUrl ? null : evaluatedString;
    const requiresRawAttributeWrite =
      rawName !== targetName && element.getAttribute(rawName) !== value;
    const requiresTargetAttributeWrite =
      stringResult === null
        ? element.hasAttribute(targetName)
        : element.getAttribute(targetName) !== stringResult;
    // `data-if` が偽のあいだエンジンが付けた `disabled` を、宣言が評価したら宣言の
    // ものとして引き取る（印を外す）。`data-if` を宣言した要素自身の属性は
    // `data-if` の判定より先に評価されるため、印を残すと、表示へ戻す処理が宣言の
    // `disabled` まで外してしまう（仕様「`data-if-false` 分岐とフォーム送信」の
    // 「`data-attr-disabled` の評価結果を含む」）。
    const takesOverIfDisabled =
      targetName === 'disabled' && element.hasAttribute(IF_DISABLED_MARKER);
    // 属性削除（評価結果が null / undefined / false / 未解決参照）となる場合も値を
    // 空へ揃える。属性だけを削除すると内部値（値収集や式評価が参照する値）が旧値の
    // まま残り、画面と送信内容が食い違う。仕様書は属性削除については未解決参照も
    // null と同じ扱いとしているため、ここでも区別しない。
    const desiredValueProperty = stringResult === null ? '' : stringResult;
    const requiresValuePropertyWrite =
      shouldSyncValueProperty &&
      !skipValueReapply &&
      element.value !== desiredValueProperty;
    // checked / selected は真偽属性で、setAttribute では DOM プロパティ
    // （element.checked / option.selected）が変わらない。属性反映に加えて
    // プロパティも同期し、radio/checkbox の checked と option の selected を
    // 宣言バインド（checked="{{式}}" / data-attr-checked など）で制御できるようにする。
    const isCheckedTarget =
      targetName === 'checked' &&
      element instanceof HTMLInputElement &&
      (element.type === 'checkbox' || element.type === 'radio');
    const isSelectedTarget =
      targetName === 'selected' && element instanceof HTMLOptionElement;
    // 操作中（フォーカス中）の要素には選択／チェック状態を再適用しない。value の
    // skipValueReapply と挙動を統一し、ユーザーが操作中の選択が再評価で巻き戻る
    // 問題を防ぐ。checkbox/radio は自身が、option は所属する select がフォーカス
    // 中かで判定する。確定済みの編集も、明示的な値の供給を受けるまでは守る。
    const activeElement = rootNode.activeElement;
    // activeElement が null のときに closest('select') の null と一致して誤って
    // スキップしないよう、フォーカス要素が存在する場合のみ判定する。
    const skipCheckableReapply =
      (activeElement !== null &&
        ((isCheckedTarget && element === activeElement) ||
          (isSelectedTarget &&
            (element as HTMLOptionElement).closest('select') ===
              activeElement))) ||
      ((isCheckedTarget || isSelectedTarget) &&
        this.hasPendingCheckableUserEdit(isSelectedTarget));
    const requestedCheckableEditSequence =
      this.getCheckableUserEditSequence(isSelectedTarget);
    // 真偽属性の有無（= stringResult が null でない）が望ましいチェック状態。
    const checkableDesiredState = stringResult !== null;
    // マークアップに書いた `checked` / `selected`（式を含まない宣言）は既定値であり、
    // 供給された値を打ち消さない。属性（`defaultChecked` / `defaultSelected`）は
    // 従来どおり設定し、DOM プロパティへの同期は式のときだけ行う（`value` 属性と
    // 同じ扱い。仕様「初期 `data-bind` からの入力欄復元」）。
    const requiresCheckedPropertyWrite =
      isCheckedTarget &&
      contents.isEvaluate &&
      !skipCheckableReapply &&
      (element as HTMLInputElement).checked !== checkableDesiredState;
    const requiresSelectedPropertyWrite =
      isSelectedTarget &&
      contents.isEvaluate &&
      !skipCheckableReapply &&
      (element as HTMLOptionElement).selected !== checkableDesiredState;
    if (
      !requiresRawAttributeWrite &&
      !requiresTargetAttributeWrite &&
      !takesOverIfDisabled &&
      !requiresValuePropertyWrite &&
      !requiresCheckedPropertyWrite &&
      !requiresSelectedPropertyWrite
    ) {
      if (shouldSyncValueProperty && !skipValueReapply) {
        // 属性評価で value を同期する場合も type="number" は数値へ正規化する
        this.value = this.normalizeValueForElement(
          element,
          desiredValueProperty,
        );
        // ここは DOM 書き込みが不要（= 既に一致）な経路なので、内部値は DOM が
        // 表現できている（`valueWriteUnapplied` 参照）。
        this.clearUnappliedValueWrite();
      }
      // DOM 書き込みが不要な場合でも、内部値が DOM のチェック状態と食い違って
      // いれば揃える（下の書き込み経路と同じ理由。詳細はそちらのコメント参照）。
      if ((isCheckedTarget || isSelectedTarget) && !skipCheckableReapply) {
        this.syncCheckableValueFromDom(isSelectedTarget);
      }
      return Promise.resolve();
    }
    const write = (
      Queue.enqueue(() => {
        // 評価の後に操作されたチェック・選択は、評価の時点の判定と同じ理由で戻さない。
        const checkableSuperseded =
          this.getCheckableUserEditSequence(isSelectedTarget) !==
          requestedCheckableEditSequence;
        // `option` の `selected` 属性の付け外しは、利用者が選んでいない `option` では
        // 選択そのものを変える（HTML 仕様の選択状態の「dirtiness」）。守るべき選択が
        // ある間は、属性を書いた後に所属する `<select>` の選択を書く前の状態へ戻す
        // （仕様「ユーザー編集と宣言バインドの権威」の「印がある間も属性の反映は
        // 行われますが、DOM の値・チェック状態と内部値（収集値）は編集値のまま
        // 保たれます」）。
        // ラジオボタンの `checked` 属性も同じで、利用者が直接操作していない欄（排他で
        // 外れた欄）へ付けると、その欄が選ばれて利用者の選んだ欄が外れる。初期化中は
        // 初回の評価が取得の応答の後に走るため、操作の後に初めて属性を書くことがある。
        const keepsCheckable = skipCheckableReapply || checkableSuperseded;
        const keptSelection = !keepsCheckable
          ? null
          : isSelectedTarget
            ? ElementFragment.captureSelection(
                // 守るべき選択があるのは所属する `<select>` があるときだけ。
                (element as HTMLOptionElement).closest(
                  'select',
                ) as HTMLSelectElement,
              )
            : isCheckedTarget && (element as HTMLInputElement).type === 'radio'
              ? ElementFragment.captureRadioGroup(element as HTMLInputElement)
              : null;
        if (requiresRawAttributeWrite) {
          element.setAttribute(rawName, value);
        }
        if (takesOverIfDisabled) {
          element.removeAttribute(IF_DISABLED_MARKER);
        }
        if (stringResult === null) {
          element.removeAttribute(targetName);
        } else if (requiresTargetAttributeWrite) {
          element.setAttribute(targetName, stringResult);
          // data-bind への自己書き込みを記録し、MutationObserver による自身の
          // エコーの再取り込み（並行更新時の巻き戻し）を防ぐ。
          if (targetName === `${Env.prefix}bind`) {
            this.recordSelfWrittenBind(stringResult);
          }
        }
        if (targetName === 'style') {
          // `style` は属性ごと置き換わるため、`hide()` が書いた追随結果
          // （`display: none !important`）も一緒に捨てられる。判定の基準は内部状態
          // なので `show()` は何もせず、`data-if-false` は付いているのに要素は
          // 見えたままになる（仕様「data-if の動作」の「`style.display = 'none'`
          // を設定」に反する）。追随結果は宣言より優先するため、書き戻す。
          // `data-attr-style` の書き込みも解決後の名前が `style` になるため、この
          // 1 つの判定で足りる（`rawName === 'style'` を足しても結果は変わらず、
          // 外して全テストが緑だったため置いていない）。
          this.captureAndHideDisplay();
        }
        keptSelection?.();
        // element.setAttribute('value', ...) は defaultValue のみ更新するため、
        // setValue と同じ対象には element.value も反映して DOM と内部状態を揃える。
        // 属性削除となる場合は空へ揃える（属性の有無と値の食い違いを残さない）。
        // フォーカス中（編集中）の入力は skipValueReapply で再適用しない。
        // 評価の後に確定した入力も、評価の時点の判定と同じ理由で上書きしない。
        if (
          shouldSyncValueProperty &&
          !skipValueReapply &&
          !(
            ElementFragment.isUserEditableValue(element) &&
            this.isSupersededByUserEdit(requestedEditSequence)
          )
        ) {
          // 内部値は type="number" のとき数値化し、DOM 表示は文字列のままにする
          this.value = this.normalizeValueForElement(
            element,
            desiredValueProperty,
          );
          if (requiresValuePropertyWrite) {
            element.value = desiredValueProperty;
          }
          // 書き込んだ値を DOM が受け付けたかを記録する（`valueWriteUnapplied` 参照）。
          this.recordValueWriteResult(element.value === desiredValueProperty);
        }
        const writesChecked =
          requiresCheckedPropertyWrite && !checkableSuperseded;
        const writesSelected =
          requiresSelectedPropertyWrite && !checkableSuperseded;
        // checked / selected の DOM プロパティを真偽属性の有無に合わせて同期する
        // （属性の付与・削除どちらの場合も反映する）。
        if (writesChecked) {
          (element as HTMLInputElement).checked = checkableDesiredState;
        }
        if (writesSelected) {
          (element as HTMLOptionElement).selected = checkableDesiredState;
        }
        // 内部値（値収集や式評価が参照する値）も DOM のチェック状態へ揃える。
        // value 属性の同期（上記 shouldSyncValueProperty）は内部値を更新するのに、
        // checked / selected は DOM だけ書き換えていたため、宣言バインドで
        // チェック状態を変えると「画面と内部値が食い違ったまま残る」経路があった。
        // option の selected は所属する select の内部値が変わるため、そちらを同期する。
        if (requiresCheckedPropertyWrite || requiresSelectedPropertyWrite) {
          this.syncCheckableValueFromDom(requiresSelectedPropertyWrite);
        }
      }) as Promise<void>
    ).finally(() => {
      this.releaseSelfWritingAttributes(heldNames);
    }) as Promise<void>;
    this.holdSelfWritingAttributes(heldNames, write);
    return write;
  }

  /**
   * 属性の値を削除します。
   *
   * DOM に属性が無い場合はキューへ削除タスクを積まず、内部の属性マップの更新だけを
   * 行います。キュー待ちの削除が、その間に他の経路（優先実行の直接書き込みなど）で
   * 書き込まれた値を消してしまうのを防ぐためです。
   *
   * @param name 属性名
   * @returns 属性の削除のPromise
   */
  public removeAttribute(name: string): Promise<void> {
    // 削除は待って載せ直さない（下の `hasAttribute` の判定と同じ理由）。
    if (this.getSelfWritingAttribute([name]) !== null) {
      return Promise.resolve();
    }
    this.attributeMap.delete(name);
    const element = this.getTarget();
    // DOM に属性が無ければ削除タスクを積まない。積むと、キューでの実行を待つあいだに
    // 他の経路（Haori.addMessage などキュー先頭へ挿入する直接書き込み）が同じ属性へ
    // 書き込んだ値を、あとから走る削除が消してしまう。MutationObserver は「属性が
    // 消えた」状態を観測してこの経路を呼ぶため、この短絡が通常の経路になる。
    if (!element.hasAttribute(name)) {
      return Promise.resolve();
    }
    const removal = (
      Queue.enqueue(() => {
        element.removeAttribute(name);
      }) as Promise<void>
    ).finally(() => {
      this.releaseSelfWritingAttributes([name]);
    }) as Promise<void>;
    this.holdSelfWritingAttributes([name], removal);
    return removal;
  }

  /**
   * 属性の評価された値を取得します。
   * 複数の評価値がある場合は結合して返します。
   *
   * @param name 属性名
   * @returns 評価された値
   */
  public getAttribute(name: string): string | false | unknown | null {
    const detail = this.getAttributeEvaluation(name);
    return detail?.value ?? null;
  }

  /**
   * 属性の評価値と未解決参照の有無を取得します。
   *
   * @param name 属性名
   * @returns 属性評価の詳細。属性が存在しない場合は null
   */
  public getAttributeEvaluation(
    name: string,
  ): AttributeEvaluationDetail | null {
    const contents = this.attributeMap.get(name);
    if (contents === undefined) {
      return null;
    }
    const detail = contents.evaluateDetailed(this.getBindingData(), {
      kind: 'attribute',
      element: this.getTarget(),
      rawName: name,
      template: contents.getValue(),
    });
    if (detail.results.length === 1) {
      return {
        value: detail.results[0],
        hasUnresolvedReference: detail.hasUnresolvedReference,
      };
    }
    return {
      value: TextContents.joinEvaluateResults(detail.results),
      hasUnresolvedReference: detail.hasUnresolvedReference,
    };
  }

  /**
   * 属性の生の値を取得します。
   *
   * @param name 属性名
   * @returns 生の属性値
   */
  public getRawAttribute(name: string): string | null {
    const contents = this.attributeMap.get(name);
    if (contents === undefined) {
      return null;
    }
    return contents.getValue();
  }

  /**
   * 属性名のリストを取得します。
   *
   * @return 属性名のリスト
   */
  public getAttributeNames(): string[] {
    return Array.from(this.attributeMap.keys());
  }

  /**
   * 属性の有無を確認します。
   *
   * @param name 属性名
   * @returns 属性の有無
   */
  public hasAttribute(name: string): boolean {
    return this.attributeMap.has(name);
  }

  /**
   * DOM上の順序から、参照フラグメントに対応する children 配列の挿入位置を推定します。
   *
   * @param referenceChild 参照フラグメント
   * @param insertAfter 参照位置の後ろに挿入するかどうか
   * @returns 挿入位置。解決できない場合はnull
   */
  private resolveInsertionPointFromDom(
    referenceChild: Fragment,
    insertAfter: boolean,
  ): {index: number; referenceNode: Node | null} | null {
    const referenceNode = referenceChild.getTarget();
    if (referenceNode.parentNode !== this.target) {
      return null;
    }

    const insertionReferenceNode = insertAfter
      ? referenceNode.nextSibling
      : referenceNode;

    let nextTrackedNode = insertAfter
      ? referenceNode.nextSibling
      : referenceNode;
    while (nextTrackedNode !== null) {
      const childFragment = Fragment.get(nextTrackedNode);
      if (childFragment !== null) {
        const childIndex = this.children.indexOf(childFragment);
        if (childIndex !== -1) {
          return {index: childIndex, referenceNode: insertionReferenceNode};
        }
      }
      nextTrackedNode = nextTrackedNode.nextSibling;
    }

    return {index: this.children.length, referenceNode: insertionReferenceNode};
  }

  /**
   * 子ノードを HTML で置き換えます（`{{{ }}}` の描画）。
   *
   * 外す子ノードと挿入した子ノードは、監視の取り込みの対象外へ登録します。取り込むと、
   * 式を持つテキストの断片が取り外しとして木から外れ、挿入した HTML が新しい子として
   * 走査されます。以降のバインドの更新で式が評価されなくなり、挿入した HTML の中まで
   * 評価されます（仕様「`{{{ expression }}}`」の「バインドの更新のたびに評価し直し」と
   * 「挿入した HTML は走査の対象外です」）。
   *
   * 描画キューの中から呼びます。登録は、監視が書き込みを処理した後に、戻り値の関数で
   * 解除します。
   *
   * @param html 挿入する HTML
   * @returns 監視の除外の登録を解除する関数
   */
  public replaceChildNodesWithHtml(html: string): () => void {
    const removed = Array.from(this.target.childNodes);
    removed.forEach(node => this.holdSkipMutationNode(node));
    (this.target as HTMLElement).innerHTML = html;
    const added = Array.from(this.target.childNodes);
    added.forEach(node => this.holdSkipMutationNode(node));
    return () => {
      removed.forEach(node => this.releaseSkipMutationNode(node));
      added.forEach(node => this.releaseSkipMutationNode(node));
    };
  }

  /**
   * 子ノードを参照ノードの前に挿入します。
   * 参照ノードがnullの場合、親の最後に追加されます。
   *
   * @param newChild 新しい子ノード
   * @param referenceChild 参照ノード
   * @return 挿入のPromise
   */
  public insertBefore(
    newChild: Fragment,
    referenceChild: Fragment | null,
    referenceNodeOverride?: Node | null,
  ): Promise<void> {
    if (this.isSkipMutationNode(newChild.getTarget())) {
      return Promise.resolve();
    }

    // 循環参照チェック
    if (newChild === this) {
      Log.error('[Haori]', 'Cannot insert element as child of itself');
      return Promise.reject(new Error('Self-insertion not allowed'));
    }

    // 祖先チェック
    const ancestors = new Set<Fragment>();
    let ancestor = this.parent;
    while (ancestor) {
      ancestors.add(ancestor);
      ancestor = ancestor.getParent();
    }
    if (ancestors.has(newChild)) {
      Log.error('[Haori]', 'Cannot create circular reference');
      return Promise.reject(new Error('Circular reference detected'));
    }

    const referenceNode = this.linkChild(
      newChild,
      referenceChild,
      referenceNodeOverride,
    );

    const prevSkip = this.skipMutationNodes;
    this.skipMutationNodes = true;
    this.holdSkipMutationNode(newChild.getTarget());
    return Queue.enqueue(() => {
      this.target.insertBefore(newChild.getTarget(), referenceNode);
    }).finally(() => {
      this.skipMutationNodes = prevSkip;
      this.releaseSkipMutationNode(newChild.getTarget());
    }) as Promise<void>;
  }

  /**
   * 監視が観測した追加を、DOM を動かさずに内部の木へ反映します。
   *
   * ノードは既に DOM 上の追加された位置にあります。DOM から外して付け直すと、開いた
   * popover・`showModal()` で開いた `<dialog>` のモーダル状態・フォーカスが失われます
   * （仕様「監視対象」の「外部のスクリプトが DOM に追加したノードは、追加された位置の
   * まま取り込み、DOM から外して付け直すことはしません」）。
   *
   * @param newChild 追加された子ノード
   * @param referenceChild 追加された位置の次の子ノード（末尾の場合は null）
   * @returns 戻り値はありません。
   */
  public attachObserved(
    newChild: Fragment,
    referenceChild: Fragment | null,
  ): void {
    this.linkChild(newChild, referenceChild);
  }

  /**
   * 子ノードを内部の木の参照ノードの前へつなぎます。DOM は操作しません。
   *
   * @param newChild 新しい子ノード
   * @param referenceChild 参照ノード（末尾の場合は null）
   * @param referenceNodeOverride DOM で挿入する位置の次のノード（省略時は参照ノード）
   * @returns DOM で挿入する位置の次のノード
   */
  private linkChild(
    newChild: Fragment,
    referenceChild: Fragment | null,
    referenceNodeOverride?: Node | null,
  ): Node | null {
    // 同じ親内での移動かどうかを確認
    const isSameParent = newChild.getParent() === this;
    let newChildIndex = -1;
    let referenceIndex = -1;

    if (isSameParent) {
      newChildIndex = this.children.indexOf(newChild);
      if (referenceChild !== null) {
        referenceIndex = this.children.indexOf(referenceChild);
      }
    }

    const newChildParent = newChild.getParent();
    if (newChildParent !== null) {
      // 既存の親から削除
      newChildParent.removeChild(newChild);
    }

    let referenceNode: Node | null =
      referenceNodeOverride === undefined
        ? referenceChild?.getTarget() || null
        : referenceNodeOverride;

    if (referenceChild === null) {
      this.children.push(newChild);
    } else {
      let index: number;
      if (isSameParent) {
        // 同じ親内での移動の場合、削除後のインデックスを調整
        if (newChildIndex !== -1 && newChildIndex < referenceIndex) {
          // 削除する要素が参照要素より前にあった場合、インデックスは1つ減る
          index = referenceIndex - 1;
        } else {
          index = referenceIndex;
        }
      } else {
        index = this.children.indexOf(referenceChild);
      }

      if (index === -1) {
        const insertionPoint = this.resolveInsertionPointFromDom(
          referenceChild,
          false,
        );
        if (insertionPoint === null) {
          Log.warn(
            '[Haori]',
            'Reference child not found in children.',
            referenceChild,
          );
          this.children.push(newChild);
        } else {
          this.children.splice(insertionPoint.index, 0, newChild);
          referenceNode = insertionPoint.referenceNode;
        }
      } else {
        this.children.splice(index, 0, newChild);
      }
    }

    newChild.setParent(this);
    newChild.setMounted(this.mounted);
    return referenceNode;
  }

  /**
   * 指定した参照ノードの後に子ノードを挿入します。
   *
   * @param newChild 子ノード
   * @param referenceChild 参照ノード
   * @returns 挿入のPromise
   */
  public insertAfter(
    newChild: Fragment,
    referenceChild: Fragment | null,
  ): Promise<void> {
    if (referenceChild == null) {
      return this.insertBefore(newChild, null);
    }
    const index = this.children.indexOf(referenceChild);
    if (index === -1) {
      const insertionPoint = this.resolveInsertionPointFromDom(
        referenceChild,
        true,
      );
      if (insertionPoint === null) {
        Log.warn(
          '[Haori]',
          'Reference child not found in children.',
          referenceChild,
        );
        return this.insertBefore(newChild, null);
      }
      return this.insertBefore(
        newChild,
        this.children[insertionPoint.index] || null,
        insertionPoint.referenceNode,
      );
    }
    return this.insertBefore(newChild, this.children[index + 1] || null);
  }

  /**
   * 前のエレメントフラグメントを取得します。
   * 存在しない場合はnullを返します。
   *
   * @return 前のエレメントフラグメントまたはnull
   */
  public getPrevious(): ElementFragment | null {
    const parent = this.getParent();
    if (parent === null) {
      return null;
    }
    const siblings = parent.getChildElementFragments();
    const index = siblings.indexOf(this);
    if (index <= 0) {
      return null;
    }
    return siblings[index - 1];
  }

  /**
   * 次のエレメントフラグメントを取得します。
   * 存在しない場合はnullを返します。
   *
   * @return 次のエレメントフラグメントまたはnull
   */
  public getNext(): ElementFragment | null {
    const parent = this.getParent();
    if (parent === null) {
      return null;
    }
    const siblings = parent.getChildElementFragments();
    const index = siblings.indexOf(this);
    if (index < 0 || index + 1 >= siblings.length) {
      return null;
    }
    return siblings[index + 1];
  }

  /**
   * 表示状態を返します。
   *
   * @returns 表示状態
   */
  public isVisible(): boolean {
    return this.visible;
  }

  /**
   * 宣言の `display` を控えて、非表示の追随結果を書きます。
   *
   * 非表示化の不変条件（控えを取る → `display: none !important` を書く）は、
   * ここ 1 か所に置きます。`hide()` と `style` の再適用の両方から呼ぶため、
   * 分けて持つと片方だけ直したときに食い違います（再適用側で控えを取り直して
   * いなかったのが課題 37 です）。表示中の要素には触りません（利用者の
   * `display` の宣言が権威です）。
   *
   * `style` 属性の再適用は属性ごと置き換わるため、書いた追随結果
   * （`display: none !important`）は宣言の内容にかかわらず捨てられます（空の
   * 宣言でも同じです）。内部状態が非表示のあいだは追随結果を宣言より優先する
   * ため、書き直します。
   *
   * 控え（`display` / `displayPriority`）は、書くたびに**そのときの宣言から
   * 取り直します**。`hide()` の時点で固定すると、非表示のあいだに宣言が変わって
   * も控えが古いまま残り、表示へ戻したときに宣言が失われます（初期走査で
   * `hide()` が宣言の書き込みより先に走る構成では、控えが空のままになります）。
   * `show()` が戻すべきは「隠す直前の宣言」ではなく「最新の宣言」です。呼び出し
   * 時点の DOM は宣言をそのまま書いた直後なので、読み取る値は宣言の内容です。
   *
   * 対になる `hideDisplayWithoutCapture()` は、DOM にあるのが宣言でない場合
   * （外部のスクリプトによる書き換え）に使います。2 つの違いは控えを取るかどうかで、
   * 「DOM にいま入っている値が宣言かどうか」で選びます。
   *
   * @returns 戻り値はありません。
   */
  private captureAndHideDisplay(): void {
    if (this.visible) {
      return;
    }
    const style = this.getTarget().style;
    this.display = style.getPropertyValue('display');
    this.displayPriority = style.getPropertyPriority('display');
    style.setProperty('display', 'none', 'important');
  }

  /**
   * 外部が書き換えた `display` を、非表示の追随結果へ戻します。
   *
   * DOM の監視は、非表示のあいだの `style` を宣言として取り込みません（取り込むと
   * `display: none` が宣言として焼き付き、表示へ戻した分岐を引き戻します）。ただし
   * 取り込まないだけでは、外部のスクリプトが `display` を直接書き換えたときに
   * `data-if-false` が付いたまま要素が見えてしまいます。判定の基準は内部状態なので、
   * 追随結果を書き直します（仕様「data-if の動作」の「非表示のあいだに外部から
   * `style.display` を書き換えた場合は、追随結果を書き直して非表示へ戻します」）。
   *
   * 控え（`display` / `displayPriority`）は**取り直しません**。外部の書き換えは宣言
   * ではないため、取り直すと表示へ戻したときに宣言でない値が復元されます。
   *
   * すでに追随結果どおりなら何もしません。エンジン自身の書き込みもこの監視に乗る
   * ため、無条件に書くと書き込みが次の監視を呼ぶ繰り返しになります（この判定を
   * 外して測ると、テストが完走しなくなります）。
   *
   * @returns 戻り値はありません。
   */
  private hideDisplayWithoutCapture(): void {
    if (this.visible) {
      return;
    }
    const style = this.getTarget().style;
    if (
      style.getPropertyValue('display') === 'none' &&
      style.getPropertyPriority('display') === 'important'
    ) {
      return;
    }
    style.setProperty('display', 'none', 'important');
  }

  /**
   * 要素の非表示の追随結果を書き直します。
   *
   * 監視側から呼びます。内部状態を持たない要素や表示中の要素では何もしません。
   *
   * @param target 対象エレメント
   * @returns 戻り値はありません。
   */
  public static reassertHiddenDisplay(target: HTMLElement): void {
    const fragment = Fragment.get(target);
    if (!(fragment instanceof ElementFragment)) {
      return;
    }
    fragment.hideDisplayWithoutCapture();
  }

  /**
   * エレメントを非表示にします。
   *
   * @returns エレメントの非表示のPromise
   */
  public hide(): Promise<void> {
    if (!this.visible) {
      return Promise.resolve();
    }
    this.visible = false;
    const target = this.getTarget();
    // 内部状態を非表示にした後に呼ぶ（表示中は何もしないため）。
    this.captureAndHideDisplay();
    target.setAttribute(`${Env.prefix}if-false`, '');
    // 非表示分岐の入力を制約検証の対象から外す（値収集の除外と基準を揃える）。
    ElementFragment.disableFormControlsInBranch(target);
    return Promise.resolve();
  }

  /**
   * 分岐配下のフォームコントロールを順に処理します。
   *
   * 入れ子の `data-if` が偽の分岐には踏み込みません。その分岐の入力は、内側の
   * `hide()` / `show()` が管理します（外側の表示で一括復帰させると、内側が偽の
   * ままでも `disabled` が外れてしまいます）。
   *
   * @param root 分岐の根要素
   * @param visit 各フォームコントロールへの処理
   * @returns 戻り値はありません。
   */
  private static forEachFormControlInBranch(
    root: HTMLElement,
    visit: (element: HTMLElement) => void,
  ): void {
    if (root.matches(FORM_CONTROL_SELECTOR)) {
      visit(root);
    }
    const walk = (parent: Element): void => {
      Array.from(parent.children).forEach(child => {
        if (child.hasAttribute(`${Env.prefix}if-false`)) {
          return;
        }
        if (
          child instanceof HTMLElement &&
          child.matches(FORM_CONTROL_SELECTOR)
        ) {
          visit(child);
        }
        walk(child);
      });
    };
    walk(root);
  }

  /**
   * 非表示分岐配下のフォームコントロールを検証対象から外します。
   *
   * すでに `disabled` が付いている要素（利用者が指定したもの、`data-attr-disabled`
   * の評価結果を含む）には印を付けません。表示へ戻すときに復帰させないためです。
   *
   * 逆に、非表示になった後でその `disabled` が外れた要素（クリック実行ロックの解除、
   * 外部管理 DOM の作り替えなど）は無効化されないまま残ります。`data-{event}-validate`
   * は走査側でも `data-if-false` 配下を除外するため影響しませんが、ネイティブの
   * `checkValidity()` では検証対象に戻ります。ボタンは制約検証の対象外のため、
   * 実際に問題になるのは非表示中に入力の `disabled` を外した場合に限られます。
   *
   * @param root 分岐の根要素
   * @returns 戻り値はありません。
   */
  private static disableFormControlsInBranch(root: HTMLElement): void {
    ElementFragment.forEachFormControlInBranch(root, element => {
      if (element.hasAttribute('disabled')) {
        return;
      }
      element.setAttribute(IF_DISABLED_MARKER, '');
      element.setAttribute('disabled', '');
    });
  }

  /**
   * 非表示分岐で外した検証対象を復帰させます。
   *
   * `show()` から呼ぶほか、表示へ戻す評価が始まる前にも呼びます（`Core.evaluateIf`）。
   * 子の評価より後に復帰させると、`data-attr-disabled` の適用と競合します。
   * 印が無い要素には触れないため、何度呼んでも結果は変わりません。
   *
   * @returns 戻り値はありません。
   */
  public restoreFormControlsDisabledByIf(): void {
    ElementFragment.forEachFormControlInBranch(this.getTarget(), element => {
      if (!element.hasAttribute(IF_DISABLED_MARKER)) {
        return;
      }
      // 印を先に外す。オブザーバーは印の有無で「エンジンが付けた disabled」を
      // 判定するため、印が残っている状態で disabled を外すと属性処理が走る。
      element.removeAttribute(IF_DISABLED_MARKER);
      element.removeAttribute('disabled');
    });
  }

  /**
   * エレメントを表示します。
   *
   * @return エレメントの表示のPromise
   */
  public show(): Promise<void> {
    if (this.visible) {
      return Promise.resolve();
    }
    const target = this.getTarget();
    if (this.display === null || this.display === '') {
      target.style.removeProperty('display');
    } else {
      target.style.setProperty(
        'display',
        this.display,
        this.displayPriority ?? '',
      );
    }
    this.display = null;
    this.displayPriority = null;
    target.removeAttribute(`${Env.prefix}if-false`);
    this.restoreFormControlsDisabledByIf();
    this.visible = true;
    return Promise.resolve();
  }

  /**
   * 指定した属性名を持つ最も近い親要素を返します。
   * 見つからない場合はnullを返します。
   *
   * @param name 属性名
   * @returns 最も近い親要素またはnull
   */
  public closestByAttribute(name: string): ElementFragment | null {
    if (this.hasAttribute(name)) {
      return this;
    }
    const parent = this.getParent();
    if (parent === null) {
      return null;
    }
    return parent.closestByAttribute(name);
  }
}

/**
 * テキストフラグメント。
 * テキストノードを表現します。
 */
export class TextFragment extends Fragment {
  /** 未評価のテキスト文字列 */
  private text: string;

  /** コンテンツ */
  private contents: TextContents;

  /** 更新スキップフラグ（オブザーバーによる無限ループ対応） */
  private skipMutation = false;

  /** 直近に描画した文字列 */
  private renderedText: string | null = null;

  /**
   * テキストフラグメントのコンストラクタ。
   * 対象テキストノードの内容を初期化します。
   *
   * @param target 対象テキストノード
   */
  public constructor(target: Text) {
    super(target);
    this.text = target.textContent || '';
    this.contents = new TextContents(this.text);
  }

  /**
   * フラグメントをクローンします。
   *
   * @returns クローンされたフラグメント
   */
  public clone(): TextFragment {
    const clone = new TextFragment(this.target.cloneNode(true) as Text);
    clone.mounted = false;
    clone.text = this.text;
    clone.contents = this.contents;
    clone.renderedText = this.renderedText;
    return clone;
  }

  /**
   * フラグメントの対象ノードを取得します。
   *
   * @returns フラグメントの対象ノード
   */
  public getTarget(): Text {
    return this.target as Text;
  }

  /**
   * テキストに評価式が含まれているかどうかを返します。
   *
   * @returns 評価式を含むなら true
   */
  public hasDynamicContent(): boolean {
    return this.contents.isEvaluate || this.contents.isRawEvaluate;
  }

  /**
   * 評価前の生のテキストを返します。
   *
   * `{{式}}` を展開する前の宣言そのものです。テンプレートが参照している識別子を
   * 静的に調べる用途で使います。
   *
   * @returns 評価前のテキスト
   */
  public getRawText(): string {
    return this.text;
  }

  /**
   * コンテンツを更新します。
   *
   * @param text テキスト
   * @returns 更新のPromise
   */
  public setContent(text: string): Promise<void> {
    if (this.skipMutation || this.text === text) {
      return Promise.resolve();
    }
    this.text = text;
    this.contents = new TextContents(text);
    return this.evaluate();
  }

  /**
   * フラグメントを評価します。
   *
   * @returns 評価結果のPromise
   */
  public evaluate(): Promise<void> {
    if (this.contents.isRawEvaluate && this.parent === null) {
      return Promise.reject(
        new Error('Parent fragment is required for raw evaluation'),
      );
    }
    // `{{{ }}}` の書き込みで監視の除外に登録したノードの解除。監視が書き込みを処理した
    // 後（描画キューの完了後）に解除する。
    let releaseRawNodes: (() => void) | null = null;
    return Queue.enqueue(() => {
      this.skipMutation = true;
      let nextText = this.text;
      // `{{{ }}}` も `{{ }}` と同じ規則で文字列にする（仕様「`{{{ expression }}}`」の
      // 「評価結果の扱いは `{{ }}` と同じです」）。
      if (this.contents.isEvaluate) {
        nextText = TextContents.joinEvaluateResults(
          this.contents.evaluate(this.parent!.getBindingData(), {
            kind: 'text',
            element: this.parent!.getTarget(),
            childIndex: this.parent!.getChildren().indexOf(this),
            template: this.text,
          }),
        );
      }
      const currentText = this.contents.isRawEvaluate
        ? this.parent!.getTarget().innerHTML
        : this.target.textContent || '';
      if (this.renderedText === nextText && currentText === nextText) {
        return;
      }
      if (this.contents.isRawEvaluate) {
        releaseRawNodes = this.parent!.replaceChildNodesWithHtml(nextText);
      } else {
        this.target.textContent = nextText;
      }
      this.renderedText = nextText;
    }).finally(() => {
      this.skipMutation = false;
      releaseRawNodes?.();
    }) as Promise<void>;
  }
}

/**
 * コメントフラグメント。
 * コメントノードを表現します。
 */
export class CommentFragment extends Fragment {
  /** コメント文字列 */
  private text: string;

  /** 更新スキップフラグ（オブザーバーによる無限ループ対応） */
  private skipMutation = false;

  /**
   * コメントフラグメントのコンストラクタ。
   * 対象コメントノードの内容を初期化します。
   *
   * @param target 対象コメントノード
   */
  public constructor(target: Comment) {
    super(target);
    this.text = target.textContent || '';
  }

  /**
   * フラグメントをクローンします。
   *
   * @returns クローンされたフラグメント
   */
  public clone(): Fragment {
    const clone = new CommentFragment(this.target.cloneNode(true) as Comment);
    clone.mounted = false;
    clone.text = this.text;
    return clone;
  }

  /**
   * フラグメントの対象ノードを取得します。
   *
   * @returns フラグメントの対象ノード
   */
  public getTarget(): Comment {
    return this.target as Comment;
  }

  /**
   * コンテンツを更新します。
   *
   * @param text テキスト
   * @return 更新のPromise
   */
  public setContent(text: string): Promise<void> {
    if (this.skipMutation || this.text === text) {
      return Promise.resolve();
    }
    this.text = text;
    return Queue.enqueue(() => {
      this.skipMutation = true;
      this.target.textContent = this.text;
    }).finally(() => {
      this.skipMutation = false;
    }) as Promise<void>;
  }
}

/**
 * 値の種別。
 */
enum ExpressionType {
  /** テキスト */
  TEXT,

  /** 評価式 */
  EXPRESSION,

  /** 生の評価式 */
  RAW_EXPRESSION,
}

/**
 * コンテンツのインターフェース。
 */
interface Content {
  /** コンテンツの内容 */
  text: string;

  /** 値の種別 */
  type: ExpressionType;
}

/**
 * テキストコンテンツを管理するクラスです。
 * 一度生成されると内部は変更しません。
 */
class TextContents {
  /** プレースホルダ検出用の正規表現 */
  protected static readonly PLACEHOLDER_REGEX =
    /\{\{\{([\s\S]+?)\}\}\}|\{\{([\s\S]+?)\}\}/g;

  /** 空白だけの文字（HTML の空白文字。`&nbsp;` は含めない） */
  private static readonly WHITESPACE_REGEX = /^[ \t\n\f\r]*$/;

  /**
   * 評価結果を結合して文字列にします。
   *
   * @param contents 評価結果の配列
   * @returns 結合された文字列
   */
  public static joinEvaluateResults(contents: unknown[] | null): string {
    if (contents === null || contents.length === 0) {
      return '';
    }
    return contents
      .map(c => {
        if (c === null || c === undefined || c === false || Number.isNaN(c)) {
          return '';
        } else if (typeof c !== 'string') {
          return String(c);
        } else {
          return c;
        }
      })
      .join('');
  }

  /** コンテンツのリスト */
  protected readonly contents: Content[] = [];

  /** 評価式が含まれるかどうか */
  public readonly isEvaluate: boolean = false;

  /** 生の評価式が含まれるかどうか */
  public readonly isRawEvaluate: boolean = false;

  /** 評価前の値 */
  private readonly value: string;

  /**
   * コンストラクタ。
   *
   * @param text テキスト
   * @param literal プレースホルダを解釈せず、文字のまま扱うかどうか
   */
  constructor(text: string, literal = false) {
    this.value = text;
    if (literal) {
      this.contents.push({text, type: ExpressionType.TEXT});
      return;
    }

    const matches = [...text.matchAll(TextContents.PLACEHOLDER_REGEX)];
    let lastIndex = 0;

    let hasEvaluate = false;
    for (const match of matches) {
      // プレースホルダ前の通常テキスト
      if (match.index > lastIndex) {
        this.contents.push({
          text: text.slice(lastIndex, match.index),
          type: ExpressionType.TEXT,
        });
      }
      // プレースホルダ本体
      const content = {
        text: match[1] ?? match[2],
        type: match[1]
          ? ExpressionType.RAW_EXPRESSION
          : ExpressionType.EXPRESSION,
      };
      hasEvaluate = true;
      this.contents.push(content);
      lastIndex = match.index! + match[0].length;
    }
    // 最後のプレースホルダ以降の通常テキスト
    if (lastIndex < text.length) {
      this.contents.push({
        text: text.slice(lastIndex),
        type: ExpressionType.TEXT,
      });
    }
    this.isEvaluate = hasEvaluate;
    // 混ざった `{{{ }}}` は `{{ }}` に直すので、HTML として描くかどうかは直した後の
    // 結果で決める（仕様「`{{{ expression }}}`」）。
    this.isRawEvaluate = this.checkRawExpressions();
  }

  /**
   * 評価前の値を取得します。
   *
   * @returns 評価前の値
   */
  public getValue(): string {
    return this.value;
  }

  /**
   * 単体プレースホルダのみで構成されているかどうかを返します。
   *
   * @returns 単体プレースホルダなら true
   */
  public isSingleExpression(): boolean {
    return (
      this.contents.length === 1 &&
      (this.contents[0].type === ExpressionType.EXPRESSION ||
        this.contents[0].type === ExpressionType.RAW_EXPRESSION)
    );
  }

  /**
   * 単体プレースホルダの式テキストを返します。
   *
   * @returns 単体プレースホルダなら式テキスト。そうでなければ null
   */
  public getSingleExpression(): string | null {
    return this.isSingleExpression() ? this.contents[0].text : null;
  }

  /**
   * RAW_EXPRESSION のチェックを行います。
   *
   * HTML として描けるのは、プレースホルダが `{{{ }}}` の 1 つだけで、前後の文字が
   * 空白（スペース・タブ・改行など）だけのときです。ほかの文字や別のプレースホルダと
   * 混ざった `{{{ }}}` は、エラーを出して `{{ }}` と同じ文字の式に直します
   * （仕様「`{{{ expression }}}`」）。
   *
   * @returns HTML として描く `{{{ }}}` が残っていれば true
   */
  protected checkRawExpressions(): boolean {
    let placeholderCount = 0;
    let hasOtherText = false;
    for (const content of this.contents) {
      if (content.type === ExpressionType.TEXT) {
        hasOtherText ||= !TextContents.WHITESPACE_REGEX.test(content.text);
      } else {
        placeholderCount++;
      }
    }
    if (placeholderCount === 1 && !hasOtherText) {
      return this.contents.some(
        content => content.type === ExpressionType.RAW_EXPRESSION,
      );
    }
    for (const content of this.contents) {
      if (content.type === ExpressionType.RAW_EXPRESSION) {
        Log.error(
          '[Haori]',
          'Raw expressions are not allowed in multi-content expressions.',
        );
        content.type = ExpressionType.EXPRESSION;
      }
    }
    return false;
  }

  /**
   * 式評価を行い、結果を返します。
   *
   * @param bindingValues バインディングされた値のオブジェクト
   * @returns 評価結果のリスト
   */
  public evaluate(
    bindingValues: Record<string, unknown>,
    profileContext?: EvaluationProfileContext,
  ): unknown[] {
    return this.evaluateDetailed(bindingValues, profileContext).results;
  }

  /**
   * 式評価を行い、未解決参照の有無を含む結果を返します。
   *
   * @param bindingValues バインディングされた値のオブジェクト
   * @returns 評価結果と未解決参照の有無
   */
  public evaluateDetailed(
    bindingValues: Record<string, unknown>,
    profileContext?: EvaluationProfileContext,
  ): {
    results: unknown[];
    hasUnresolvedReference: boolean;
  } {
    if (!this.isEvaluate && !this.isRawEvaluate) {
      return {
        results: this.contents.map(c => c.text),
        hasUnresolvedReference: false,
      };
    }
    return this.evaluateWithProfile(
      bindingValues,
      profileContext,
      content =>
        content.type === ExpressionType.EXPRESSION ||
        content.type === ExpressionType.RAW_EXPRESSION,
      'text',
    );
  }

  /**
   * 式評価と profiler 記録をまとめて実行します。
   *
   * @param bindingValues バインディングされた値のオブジェクト
   * @param profileContext profiler 用コンテキスト
   * @param shouldEvaluate 評価対象判定
   * @param errorKind エラーログ種別
   * @returns 評価結果と未解決参照の有無
   */
  protected evaluateWithProfile(
    bindingValues: Record<string, unknown>,
    profileContext: EvaluationProfileContext | undefined,
    shouldEvaluate: (content: Content) => boolean,
    errorKind: 'text' | 'attribute',
  ): {
    results: unknown[];
    hasUnresolvedReference: boolean;
  } {
    const results: unknown[] = [];
    const profileExpressions: Array<{expression: string; durationMs: number}> =
      [];
    let totalDurationMs = 0;
    let hasUnresolvedReference = false;
    this.contents.forEach(content => {
      try {
        if (shouldEvaluate(content)) {
          const measured = EvaluationProfileRegistry.measure(() =>
            Expression.evaluateDetailed(content.text, bindingValues),
          );
          const result = measured.value;
          totalDurationMs += measured.durationMs;
          profileExpressions.push({
            expression: content.text,
            durationMs: measured.durationMs,
          });
          hasUnresolvedReference =
            hasUnresolvedReference || result.unresolvedReference;
          results.push(result.value);
        } else {
          results.push(content.text);
        }
      } catch (error) {
        Log.error(
          '[Haori]',
          `Error evaluating ${errorKind} expression: ${content.text}`,
          error,
        );
        profileExpressions.push({
          expression: content.text,
          durationMs: 0,
        });
        results.push('');
      }
    });
    EvaluationProfileRegistry.record(
      profileContext,
      profileExpressions,
      totalDurationMs,
    );
    return {results, hasUnresolvedReference};
  }
}

/**
 * 属性のコンテンツを管理するクラスです。
 * 一度生成されると内部は変更しません。
 *
 * パッケージの入口からは公開しません。警告済みの記録が本番で増えないことを
 * テストから確かめるためだけに export します。
 */
export class AttributeContents extends TextContents {
  /** 強制評価する属性の接尾辞（プレースホルダが無くても式として評価する） */
  private static readonly FORCE_EVALUATION_SUFFIXES = ['if', 'each', 'derive'];

  /** 接尾辞と組み合わせる接頭辞（`data-prefix` で変えた接頭辞と既定・旧称） */
  private static readonly FORCE_EVALUATION_PREFIXES = ['data-', 'hor-'];

  /** 強制評価する属性名の集合（`Env.prefix` ごとに作り置きする） */
  private static forceEvaluationNames: Set<string> | null = null;

  /** {@link forceEvaluationNames} を作ったときの接頭辞 */
  private static forceEvaluationPrefix: string | null = null;

  /** 強制評価フラグ（プレースホルダでなくても評価する） */
  private readonly forceEvaluation: boolean;

  /** 警告済みの「イベントハンドラ属性に書いた `{{`」（属性名と値の組） */
  private static readonly WARNED_EVENT_HANDLER_PLACEHOLDERS = new Set<string>();

  /** 警告済みの「URL のパスに埋め込んだ値」（属性名・式・値の組） */
  private static readonly WARNED_URL_PATH_VALUES = new Set<string>();

  /** 属性名 */
  private readonly name: string;

  /** URL のパスに埋め込んだ値を診断する属性（取得先の URL）かどうか */
  private readonly checksUrlPath: boolean;

  /**
   * コンストラクタ。
   *
   * @param name 属性名
   * @param text 属性値
   */
  constructor(name: string, value: string) {
    // `data-bind` の値は式として評価しない（仕様「`data-bind`」の「値は式として評価
    // しません」）。評価すると、値に含まれる `{{ }}` が属性の上でだけ評価され、
    // 利用者の入力が式として実行される。イベントハンドラ属性も、値がそのまま
    // コードになるため評価しない（仕様「プレースホルダ解決規則」の「評価しない属性」）。
    const isEventHandler = AttributeContents.isEventHandlerAttribute(name);
    super(value, name === `${Env.prefix}bind` || isEventHandler);
    this.name = name;
    this.forceEvaluation = AttributeContents.needsForceEvaluation(name);
    this.checksUrlPath = AttributeContents.isRequestUrlAttribute(name);
    if (isEventHandler && Dev.isEnabled() && value.includes('{{')) {
      AttributeContents.warnEventHandlerPlaceholder(name, value);
    }
  }

  /**
   * イベントハンドラ属性（名前が `on` で始まる属性と `data-attr-on*`）かどうかを
   * 判定します。
   *
   * @param name 属性名
   * @returns イベントハンドラ属性なら true
   */
  private static isEventHandlerAttribute(name: string): boolean {
    const aliasPrefix = `${Env.prefix}attr-`;
    const target = name.startsWith(aliasPrefix)
      ? name.slice(aliasPrefix.length)
      : name;
    return target.startsWith('on');
  }

  /**
   * 取得先の URL を持つ属性（`data-fetch`・`data-{event}-fetch`・`data-import`）かどうかを
   * 判定します。
   *
   * @param name 属性名
   * @returns 取得先の URL を持つ属性なら true
   */
  private static isRequestUrlAttribute(name: string): boolean {
    return (
      name === `${Env.prefix}import` ||
      (name.startsWith(Env.prefix) && name.endsWith('fetch'))
    );
  }

  /**
   * イベントハンドラ属性に書いた `{{` を、属性名と値の組ごとに一度だけ警告します。
   *
   * @param name 属性名
   * @param value 属性値
   */
  private static warnEventHandlerPlaceholder(
    name: string,
    value: string,
  ): void {
    const key = `${name}\u0000${value}`;
    if (AttributeContents.WARNED_EVENT_HANDLER_PLACEHOLDERS.has(key)) {
      return;
    }
    AttributeContents.WARNED_EVENT_HANDLER_PLACEHOLDERS.add(key);
    Log.warn(
      '[Haori]',
      'Placeholders in event handler attributes are not evaluated:' +
        ` ${name}="${value}". Use ${Env.prefix}{event}-run, or read the bound` +
        ' value inside the called function.',
    );
  }

  /**
   * URL のパスに埋め込んだ値が送り先のパスを変える場合に警告します（開発モード）。
   *
   * 値は URL エンコードしないため、`/` や `..` を含む値は別のパスへの要求になります
   * （仕様「9. URL に埋め込む値」）。書いた文字の後ろで、`?`・`#` より前に埋め込んだ
   * 値だけを対象にします。
   *
   * @param results 内容ごとの評価結果
   */
  private diagnoseUrlPathValues(results: unknown[]): void {
    let hasLiteralBefore = false;
    let preceding = '';
    this.contents.forEach((content, index) => {
      const text = String(results[index]);
      if (content.type === ExpressionType.TEXT) {
        hasLiteralBefore = true;
      } else if (
        hasLiteralBefore &&
        !/[?#]/.test(preceding) &&
        AttributeContents.changesUrlPath(text)
      ) {
        const key = `${this.name}\u0000${this.getValue()}\u0000${text}`;
        if (!AttributeContents.WARNED_URL_PATH_VALUES.has(key)) {
          AttributeContents.WARNED_URL_PATH_VALUES.add(key);
          Log.warn(
            '[Haori]',
            'A value embedded in the URL path is not URL-encoded and changes' +
              ` the request path: ${this.name}="${this.getValue()}", value:` +
              ` ${text}. Encode it with encodeURIComponent, or send it as a` +
              ' query.',
          );
        }
      }
      preceding += text;
    });
  }

  /**
   * URL のパスに埋め込むと送り先のパスを変える値かどうかを判定します。
   *
   * @param value 埋め込む値
   * @returns `/`・`\`・`?`・`#` を含むか、`.`・`..`（`%2e` を含む）そのものなら true
   */
  private static changesUrlPath(value: string): boolean {
    return /[/\\?#]/.test(value) || /^(?:\.|%2e){1,2}$/i.test(value);
  }

  /**
   * 属性名が強制評価の対象かどうかを判定します。
   *
   * `data-prefix` で接頭辞を変えた場合にも追従する必要があるため、実行時の
   * `Env.prefix` と既定・旧称の接頭辞を組み合わせて判定します。属性ごとに
   * 呼ばれるため、名前の集合は接頭辞が変わるまで作り置きします。
   *
   * @param name 属性名
   * @returns 強制評価の対象なら true
   */
  private static needsForceEvaluation(name: string): boolean {
    if (
      AttributeContents.forceEvaluationNames === null ||
      AttributeContents.forceEvaluationPrefix !== Env.prefix
    ) {
      const names = new Set<string>();
      for (const prefix of [
        Env.prefix,
        ...AttributeContents.FORCE_EVALUATION_PREFIXES,
      ]) {
        for (const suffix of AttributeContents.FORCE_EVALUATION_SUFFIXES) {
          names.add(`${prefix}${suffix}`);
        }
      }
      AttributeContents.forceEvaluationNames = names;
      AttributeContents.forceEvaluationPrefix = Env.prefix;
    }
    return AttributeContents.forceEvaluationNames.has(name);
  }

  /**
   * 強制評価フラグを取得します。
   *
   * @returns 強制評価フラグ
   */
  public isForceEvaluation(): boolean {
    return this.forceEvaluation;
  }

  /**
   * 式評価を行い、結果を返します。
   *
   * @param bindingValues バインディングされた値のオブジェクト
   * @returns 評価結果のリスト
   */
  public evaluate(
    bindingValues: Record<string, unknown>,
    profileContext?: EvaluationProfileContext,
  ): unknown[] {
    return this.evaluateDetailed(bindingValues, profileContext).results;
  }

  /**
   * 式評価を行い、未解決参照の有無を含む結果を返します。
   *
   * @param bindingValues バインディングされた値のオブジェクト
   * @returns 評価結果と未解決参照の有無
   */
  public evaluateDetailed(
    bindingValues: Record<string, unknown>,
    profileContext?: EvaluationProfileContext,
  ): {
    results: unknown[];
    hasUnresolvedReference: boolean;
  } {
    if (!this.isEvaluate && !this.forceEvaluation) {
      return {
        results: this.contents.map(c => c.text),
        hasUnresolvedReference: false,
      };
    }
    const detail = this.evaluateWithProfile(
      bindingValues,
      profileContext,
      content =>
        (this.forceEvaluation && content.type === ExpressionType.TEXT) ||
        content.type === ExpressionType.EXPRESSION ||
        content.type === ExpressionType.RAW_EXPRESSION,
      'attribute',
    );
    if (this.checksUrlPath && Dev.isEnabled()) {
      this.diagnoseUrlPathValues(detail.results);
    }
    if (this.forceEvaluation && detail.results.length > 1) {
      Log.error(
        '[Haori]',
        'each or if expressions must have a single content.',
        detail.results,
      );
      return {
        results: [detail.results[0]],
        hasUnresolvedReference: detail.hasUnresolvedReference,
      };
    }
    return detail;
  }
}
