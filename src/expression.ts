/**
 * @fileoverview 式評価エンジン
 *
 * 式評価システムです。
 * XSS攻撃やコードインジェクションを防ぐためのセキュリティ機能と、
 * パフォーマンス向上のためのキャッシュ機能を提供します。
 */

import Log from './log';
import Builtins from './builtins';
import Dev from './dev';
import Env from './env';
import Queue from './queue';
import ExpressionInterpreter, {
  CompiledExpression,
  MissingIdentifierError,
} from './expression_interpreter';
import {
  ALLOWED_GLOBAL_IDENTIFIERS,
  DISALLOWED_KEYWORDS,
  FORBIDDEN_NAMES,
  FORBIDDEN_PROPERTY_NAMES,
  REBINDABLE_FORBIDDEN_NAMES,
  STRICT_FORBIDDEN_NAMES,
  STRICT_RESERVED_WORDS,
} from './expression_rules';

/**
 * 式評価結果の詳細です。
 */
export interface ExpressionEvaluationDetail {
  /** 評価結果 */
  value: unknown;

  /** 未解決参照が含まれていたかどうか */
  unresolvedReference: boolean;
}

type ExpressionTokenType =
  | 'identifier'
  | 'number'
  | 'string'
  | 'regexp'
  | 'operator';

interface ExpressionToken {
  type: ExpressionTokenType;
  value: string;
  position: number;
}

interface ExpressionEvaluatorSetup {
  bindKeys: string[];
  /** 従来の方式の評価関数（CSP モードとコンパイルの失敗では null） */
  evaluator: ((...args: unknown[]) => unknown) | null;
  compileFailed: boolean;
  /** CSP モードで評価器が変換した式（従来の方式では無い） */
  compiled?: CompiledExpression;
}

/**
 * 式の文字列だけで決まる、評価の準備に使う判定。
 *
 * 一覧では同じ式を行の数だけ評価するため、式ごとに一度だけ求めて控えます
 * （`Expression.getExpressionProfile()`）。
 */
interface ExpressionProfile {
  /** 危険なパターンを含むか（`containsDangerousPatterns()`） */
  dangerous: boolean;

  /** 予約名前空間 `haori` を独立した識別子として参照するか */
  referencesBuiltins: boolean;

  /** `haori.data` を参照するか */
  referencesBuiltinData: boolean;

  /** 未宣言識別子の補完を試みてよい式か */
  allowMissingIdentifierRecovery: boolean;

  /** 評価中に prototype 系プロパティの生アクセスを遮断する必要があるか */
  needsPropertyBlocking: boolean;

  /** 評価関数の引数にする名前の候補（式が値として参照し得る名前。重複なし） */
  parameterCandidates: readonly string[];
}

type GroupContext = 'paren' | 'array' | 'member' | 'object';

export default class Expression {
  /** 未宣言識別子の自動補完を試みる最大回数 */
  private static readonly MAX_IDENTIFIER_RECOVERY_COUNT = 8;

  /** 組み込みヘルパーを公開する予約名前空間 */
  private static readonly BUILTIN_NAMESPACE = 'haori';

  /**
   * 式スコープへ注入する組み込みヘルパー。公開 API の凍結オブジェクトをそのまま
   * 注入すると、評価時の Proxy ラップが「read-only プロパティに別値を返せない」と
   * いう Proxy 不変条件に違反するため、非凍結の浅いコピーを用いる。
   */
  private static readonly BUILTIN_HELPERS: Record<string, unknown> = {
    ...Builtins,
  };

  /**
   * 式が予約名前空間 `haori` を独立した識別子として参照しているか判定する正規表現。
   * `foo.haori` のようなプロパティアクセスは対象外とする。
   */
  private static readonly BUILTIN_REFERENCE_PATTERN =
    /(^|[^\w$.])haori(?![\w$])/;

  /**
   * 組み込みヘルパーの名前空間に載せる、要素データ参照用のプロパティ名。
   *
   * 識別子として書けないキー（`customer.email` のようにドットや記号を含む
   * `name` 由来のキー）は式の引数にできないため、`haori.data['customer.email']`
   * の形で読めるようにします。
   */
  private static readonly BUILTIN_DATA_PROPERTY = 'data';

  /**
   * 式が `haori.data` を参照しているか判定する正規表現。
   *
   * 参照している式にだけ要素データを載せるための判定です。ブラケット記法
   * （`haori['data']`）は文字列リテラルを除去した検出用テキストでは判別できないため、
   * `haori` へのブラケットアクセス全体を対象に含めて安全側へ倒します。
   */
  private static readonly BUILTIN_DATA_REFERENCE_PATTERN =
    /(^|[^\w$.])haori\s*(\.\s*data(?![\w$])|\[)/;

  /**
   * 単一の識別子名だけで構成されるかを判定する正規表現。
   *
   * `new Function` は `a,b` のような複数引数や `{a}` / `a=1` のような引数パターンも
   * 受け付けてしまう（引数の位置がずれて他のキーの値が壊れる、あるいは同名の
   * バインドキーを遮蔽する）ため、構造を持つキーはここで弾く。Unicode の識別子
   * （`氏名` など）は妥当なので通す。
   */
  private static readonly IDENTIFIER_NAME_PATTERN =
    /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u;

  /**
   * strict モードの関数で引数名にできない予約語です（CSP モードのキーの判定に使う）。
   *
   * ECMAScript の予約語と、strict モードだけの予約語、`eval` / `arguments` です。
   * `await` は非同期でない関数の引数名にできるため含めません。
   */
  private static readonly STRICT_PARAMETER_RESERVED_WORDS: ReadonlySet<string> =
    new Set([
      ...[...DISALLOWED_KEYWORDS].filter(keyword => keyword !== 'await'),
      ...STRICT_RESERVED_WORDS,
      ...STRICT_FORBIDDEN_NAMES,
      'extends',
      'true',
      'false',
      'null',
    ]);

  /** `new Function` が CSP に拒否されたことを報告済みか */
  private static evalBlockedReported = false;

  /** キーが関数の引数名として使えるかの判定キャッシュ */
  private static readonly usableBindingKeyCache = new Map<string, boolean>();

  /** 引数名に使えないキーとして警告済みのキー集合（開発モードの重複抑止） */
  private static readonly loggedUnusableBindingKeys = new Set<string>();

  /** コンパイルに失敗した式の集合（診断メッセージの切り替えに用いる） */
  private static readonly compileFailedExpressions = new Set<string>();

  /** 危険値チェック結果の短命キャッシュ */
  private static forbiddenBindingValueCache = new WeakMap<object, boolean>();

  /** 現在の microtask で使う危険値の集合（未作成は null） */
  private static forbiddenBindingValueSet: ReadonlySet<unknown> | null = null;

  /** 危険値チェックキャッシュのクリア予約済みフラグ */
  private static forbiddenBindingValueCacheResetScheduled = false;

  /** 同一 microtask 内で重複出力を抑止する、出力済み禁止キー署名の集合 */
  private static readonly loggedForbiddenKeySignatures = new Set<string>();

  /** 禁止キーログ抑止集合のクリア予約済みフラグ */
  private static loggedForbiddenKeyResetScheduled = false;

  /** Haoriで禁止すべき識別子一覧（eval と arguments は strict モードで無効化） */
  private static readonly FORBIDDEN_NAMES: readonly string[] = [
    ...FORBIDDEN_NAMES,
  ];

  /** strict モードで禁止される識別子 */
  private static readonly STRICT_FORBIDDEN_NAMES: readonly string[] = [
    ...STRICT_FORBIDDEN_NAMES,
  ];

  /**
   * 明示バインド時のみ利用を許可する衝突名。
   *
   * グローバル名前空間と衝突するが「実行系・プロトタイプ脱出」ではない、データ/
   * ナビゲーション/ストレージ系の名前を列挙します。これらはバインドキーとして渡すと
   * 関数引数が式中でグローバルを遮蔽するため、実グローバルへは到達できず安全です
   * （`history` のようなトップレベルキーをそのまま `data-each` で使えるようにする）。
   * `window`/`self`/`globalThis`/`Object`/`Function`/`eval`/`constructor` などの
   * 実行系・プロトタイプ脱出名は再バインドを許可しません。
   */
  private static readonly REBINDABLE_FORBIDDEN_NAMES =
    REBINDABLE_FORBIDDEN_NAMES;

  /** バインド識別子としては拒否する名前 */
  private static readonly FORBIDDEN_BINDING_NAMES = new Set([
    ...Expression.FORBIDDEN_NAMES.filter(
      name => !Expression.REBINDABLE_FORBIDDEN_NAMES.has(name),
    ),
    'constructor',
    '__proto__',
    'prototype',
    ...Expression.STRICT_FORBIDDEN_NAMES,
  ]);

  /**
   * 明示バインド内に持ち込まれてはならない危険値を返します。
   *
   * ストレージ（`localStorage` / `sessionStorage`）は含めません。値の同一性ではなく
   * 種類で判定するためです（`isForbiddenStorage()`）。
   *
   * @returns 危険値の配列
   */
  private static getForbiddenBindingValues(): unknown[] {
    const scope = globalThis as typeof globalThis & {
      window?: Window;
      document?: Document;
      navigator?: Navigator;
      history?: History;
      fetch?: typeof fetch;
    };
    const candidates: unknown[] = [
      scope,
      scope.window,
      scope.document,
      scope.navigator,
      scope.history,
      scope.fetch,
      scope.Function,
      scope.setTimeout,
      scope.setInterval,
      scope.requestAnimationFrame,
      scope.alert,
      scope.confirm,
      scope.prompt,
    ];
    if (scope.window?.location) {
      candidates.push(scope.window.location);
    }
    return candidates.filter(value => value !== undefined && value !== null);
  }

  /**
   * 値がストレージ（`Storage`）かどうかを返します。
   *
   * ストレージは同一性ではなく種類で判定します。`localStorage` / `sessionStorage` の
   * 読み出しは高く（危険値の集合を作るたびに読むと、式の評価の時間の 1 割を超える）、
   * `allow-same-origin` の無い sandbox iframe などでは参照しただけで `SecurityError`
   * になるためです。種類で判定すれば読み出しが要らず、読めない環境でも、先に
   * 取り出されたストレージを止められます。
   *
   * `Storage` の無い環境（ブラウザ以外）では、ストレージは存在しないため false です。
   *
   * @param value 判定する値
   * @returns ストレージなら true
   */
  private static isForbiddenStorage(value: object): boolean {
    const storage = (globalThis as {Storage?: typeof Storage}).Storage;
    return storage !== undefined && value instanceof storage;
  }

  /**
   * 現在の評価サイクルで利用する危険値集合を返します。
   *
   * @returns 危険値の集合
   */
  private static getForbiddenBindingValueSet(): ReadonlySet<unknown> {
    if (this.forbiddenBindingValueSet === null) {
      this.forbiddenBindingValueSet = new Set(this.getForbiddenBindingValues());
    }
    return this.forbiddenBindingValueSet;
  }

  /**
   * 危険値チェック用の短命キャッシュと危険値の集合を次の microtask で破棄します。
   *
   * 危険値の集合も同じ寿命にします。`fetch` などは差し替えられることがあるため、
   * 集合を作り直さないと、差し替えた後の値を危険値として扱えません。
   */
  private static scheduleForbiddenBindingValueCacheReset(): void {
    if (this.forbiddenBindingValueCacheResetScheduled) {
      return;
    }
    this.forbiddenBindingValueCacheResetScheduled = true;
    queueMicrotask(() => {
      this.forbiddenBindingValueCache = new WeakMap<object, boolean>();
      this.forbiddenBindingValueSet = null;
      this.forbiddenBindingValueCacheResetScheduled = false;
    });
  }

  /**
   * 禁止キー警告の重複抑止用集合を次の microtask で破棄します。
   *
   * 禁止キーは継承スコープを通じて配下の全式評価に現れ得るため、同一キー集合の
   * エラーが氾濫しないよう microtask 単位で 1 回だけ出力するための仕組みです。
   */
  private static scheduleForbiddenKeyLogReset(): void {
    if (this.loggedForbiddenKeyResetScheduled) {
      return;
    }
    this.loggedForbiddenKeyResetScheduled = true;
    queueMicrotask(() => {
      this.loggedForbiddenKeySignatures.clear();
      this.loggedForbiddenKeyResetScheduled = false;
    });
  }

  /** プロパティアクセスで拒否する名前 */
  private static readonly FORBIDDEN_PROPERTY_NAMES = FORBIDDEN_PROPERTY_NAMES;

  /** object literal のプロパティ定義で前置修飾子として扱う識別子 */
  private static readonly OBJECT_PROPERTY_MODIFIERS = new Set([
    'get',
    'set',
    'async',
  ]);

  /** 式構文として許可しない予約語 */
  private static readonly DISALLOWED_KEYWORDS = DISALLOWED_KEYWORDS;

  /**
   * 未知の識別子であっても宣言によって遮蔽してはならない名前。
   *
   * リテラル（`true` / `undefined` など）は宣言すると意味が変わり、予約語は
   * `let` 宣言そのものが構文エラーになるため、遮蔽の対象から除外します。
   * `DISALLOWED_KEYWORDS` は式構文の検証段階で弾かれますが、多層防御として
   * ここでも除外します。
   */
  private static readonly NON_SHADOWABLE_IDENTIFIERS = new Set([
    // リテラル・グローバル定数
    'true',
    'false',
    'null',
    'undefined',
    'NaN',
    'Infinity',
    // strict モードの予約語（`let` 宣言が構文エラーになる）
    ...STRICT_RESERVED_WORDS,
  ]);

  /**
   * 式から参照してよい標準組み込みグローバル。
   *
   * `Math.max(...)` や `JSON.stringify(...)` のように、ECMAScript の標準組み込みは
   * 式から利用できます（危険なものは `FORBIDDEN_NAMES` で個別に遮断済み）。
   * バインドに無い識別子の遮蔽対象からは、この一覧を除外します。ここに漏れがあると
   * その組み込みを使う式が未解決参照になるため、追加時は仕様書の一覧も更新します。
   */
  private static readonly ALLOWED_GLOBAL_IDENTIFIERS =
    ALLOWED_GLOBAL_IDENTIFIERS;

  /**
   * 評価関数の `this` に渡す、標準組み込みの値の置き場。
   *
   * 式が参照する標準組み込みは、評価関数の中で `const` として宣言し、ここから
   * 値を受け取ります（`buildBuiltinConstants()`）。
   * 宣言しないと標準組み込みはグローバルへ解決されるため、`Math++` がページ全体の
   * `Math` を書き換えてしまいます（仕様「バインドに無い識別子の扱い」の
   * 「標準組み込みは書き換えられません」）。
   *
   * 値は読むたびにグローバルから取ります（後から読み込んだ polyfill も反映する）。
   * 式は `this` を書けないため（使用できないキーワード）、式からは届きません。
   */
  private static readonly BUILTIN_HOLDER: Readonly<Record<string, unknown>> =
    Object.freeze(
      Object.defineProperties(
        {},
        Object.fromEntries(
          [...Expression.ALLOWED_GLOBAL_IDENTIFIERS].map(name => [
            name,
            {
              get: () => (globalThis as Record<string, unknown>)[name],
              enumerable: true,
            },
          ]),
        ),
      ),
    );

  /** 式 → 評価関数のグローバルキャッシュ */
  private static readonly EXPRESSION_CACHE = new Map<
    string,
    (...args: unknown[]) => unknown
  >();

  /** 式 → 自由識別子一覧のキャッシュ */
  private static readonly FREE_IDENTIFIER_CACHE = new Map<string, string[]>();

  /** 式 → 許可構文の検証結果のキャッシュ（`hasAllowedSyntax()`） */
  private static readonly ALLOWED_SYNTAX_CACHE = new Map<string, boolean>();

  /** 式 → 式が値として参照し得る名前のキャッシュ */
  private static readonly REFERENCED_NAME_CACHE = new Map<
    string,
    readonly string[]
  >();

  /** 式 → 式の文字列だけで決まる判定のキャッシュ（`getExpressionProfile()`） */
  private static readonly PROFILE_CACHE = new Map<string, ExpressionProfile>();

  /** 式ごとの「式の中で束縛された識別子」のキャッシュ */
  private static readonly BOUND_IDENTIFIER_CACHE = new Map<
    string,
    ReadonlySet<string>
  >();

  /** 式ごとの「オブジェクトのキーとしてだけ現れる名前」のキャッシュ */
  private static readonly OBJECT_KEY_ONLY_CACHE = new Map<
    string,
    ReadonlySet<string>
  >();

  /** 式 → 暗黙のオプショナルチェーン変換後の式のキャッシュ */
  private static readonly OPTIONAL_CHAIN_CACHE = new Map<string, string>();

  /** 式 → 計算プロパティ名の検査を挿入した後の式のキャッシュ */
  private static readonly GUARDED_MEMBER_CACHE = new Map<string, string>();

  /**
   * 計算プロパティ名を検査する関数の開き側。
   *
   * `obj[` の直後へ挿入し、`]` の直前で閉じます（`toGuardedMemberExpression()`）。
   * 引数名 `_hk` はアロー関数の引数なので、同名のバインドキーがあっても
   * 呼び出し側の引数式は外側のスコープで評価され、値は取り違えません。
   *
   * キーは比べる前にプロパティのキー（シンボル以外は文字列）へ変換します。変換
   * しないと、`""[["constructor"]]` のように配列で書いた名前が比較をすり抜け、
   * 参照の時点で `"constructor"` へ変換されて届いてしまいます（仕様「評価
   * メカニズム」の「7 は名前の書き方に依存しません」）。変換はテンプレート
   * リテラルで行います。`String()` はバインドのキーで差し替えられるためです。
   * 変換後の文字列をそのままキーにするため、`toString()` が呼ばれる回数は
   * 変換しない場合と同じ 1 回です。
   */
  private static readonly MEMBER_KEY_GUARD_OPEN =
    "(_hk=>(_hk=typeof _hk==='symbol'?_hk:`${_hk}`)==='constructor'" +
    "||_hk==='__proto__'||_hk==='prototype'?undefined:_hk)(";

  /**
   * ブロック識別子の検出に使う正規表現。
   *
   * 直前が単語構成文字・`$`・`.` でなく、直後が単語構成文字・`$` でない、独立した
   * 識別子としての出現だけを検出します。評価のたびに生成しないよう事前に作ります。
   */
  private static readonly FORBIDDEN_NAME_PATTERNS =
    Expression.FORBIDDEN_NAMES.map(name => ({
      name,
      pattern: new RegExp(`(^|[^\\w$.])${name}(?![\\w$])`),
    }));

  /** 式 → 参照しているブロック識別子一覧のキャッシュ */
  private static readonly FORBIDDEN_IDENTIFIER_CACHE = new Map<
    string,
    string[]
  >();

  /** まだ報告していない未解決識別子名 */
  private static readonly pendingUnresolvedIdentifiers = new Set<string>();

  /**
   * 診断のために式の一部を評価している最中かどうか。
   *
   * 厳密比較の型の診断は、比較の各辺を改めて評価します。その評価は宣言した式では
   * ないため、未解決参照や別スコープの診断に記録しません。記録すると、判定する式
   * として結論が出た宣言（`state.loading === true`）が、宣言に無い式
   * （`state.loading`）の未解決参照として警告されます。
   */
  private static evaluatingForDiagnosis = false;

  /** 未解決識別子の集約報告をスケジュール済みかどうか */
  private static unresolvedReportScheduled = false;

  /**
   * 子の走査を待っている要素の数。
   *
   * まだ走査していない子孫は、自分の `data-bind` を取り込む前に評価されることが
   * あり、そこで宣言したキーが未解決参照として記録される。祖先の取得の応答が遅いと、
   * 子孫の走査より先に描画が落ち着くため、待っている要素が残っているあいだは集約
   * 報告を出さない（仕様「未解決参照の診断」）。
   */
  private static childScanWaitCount = 0;

  /**
   * いずれかのスコープで供給されたことがあるキー名（開発モードのみ記録）。
   * 「このスコープには無いが別のスコープにはある」を判定するために使います。
   */
  private static readonly suppliedIdentifiers = new Set<string>();

  /**
   * スコープ外のキーを参照している式（開発モードのみ）。
   * キーは式そのもので、値はその式がスコープに持たないキー名の一覧です。
   * 同じ式の評価でキーが解決したら記録を取り消します。
   */
  private static readonly pendingScopeMissingIdentifiers = new Map<
    string,
    Set<string>
  >();

  /** スコープ外キーの集約報告をスケジュール済みかどうか */
  private static scopeMissingReportScheduled = false;

  /**
   * `data-each` の行スコープとして公開される名前（開発モードのみ記録）。
   * 「別のスコープでは供給されているキー」の診断から除外するために使います。
   */
  private static readonly rowScopeIdentifiers = new Set<string>();

  /** スコープ外キーとして報告済みの「式 + キー名」 */
  private static readonly loggedScopeMissingIdentifiers = new Set<string>();

  /** ブロック識別子の警告を出力済みの式 */
  private static readonly loggedBlockedIdentifierExpressions =
    new Set<string>();

  /**
   * 式が参照している自由識別子（バインドで解決されるべき名前）を返します。
   *
   * プロパティアクセスの右辺（`foo.bar` の `bar`）、リテラル、予約語、
   * 遮蔽対象外の組み込み名は含みません。式が解析できない場合は空配列を返すため、
   * 「この式は何も参照していない」と「解析できなかった」は区別できません。
   * 参照の有無で最適化を判断する用途では、空配列を安全側（= 参照あり）として
   * 扱うか、別途式の有無を確認してください。
   *
   * @param expression 評価対象の式
   * @returns 自由識別子の一覧（重複なし、出現順）
   */
  public static getFreeIdentifiers(expression: string): string[] {
    return this.extractFreeIdentifiers(expression);
  }

  /**
   * 式のコンパイルに失敗した記録があるかを返します。
   *
   * コンパイルに失敗した式の評価結果は `null` になるため、`data-if` などの診断で
   * 「値が falsy だった」と「そもそも評価できていない」を区別するために使います。
   *
   * @param expression 評価対象の式
   * @returns コンパイルに失敗した記録があれば true
   */
  public static hasCompileFailure(expression: string): boolean {
    return this.compileFailedExpressions.has(expression);
  }

  /**
   * バインドキーが関数の引数名として使えるかを返します。
   *
   * 評価器の引数は式が参照する名前（識別子の字句）から選ぶため、引数名にできない
   * キー（`customer.email` のようにドットを含むもの、ハイフン、空白、先頭が数字、
   * 予約語など）は引数になりません。この判定は、そうしたキーを開発モードで報告
   * するために使います（`reportUnusableBindingKeys()`）。
   *
   * 判定は 2 段で行います。実際に `new Function` へ通して予約語（`class` など）と
   * 識別子として不正な文字を弾き、あわせて単一の識別子名かを検査して `a,b`
   * （複数引数になる）や `{a}` / `a=1`（引数パターンになる）を弾きます。正規表現
   * だけでは予約語を通してしまい、`new Function` だけでは構造を持つキーを通します。
   * CSP モードでは `new Function` を使えないため、2 段目を予約語の一覧
   * （`STRICT_PARAMETER_RESERVED_WORDS`）との照合に替えます。
   * 結果はキー単位でキャッシュするため、評価ごとのコストは無視できます。
   *
   * @param key 判定するバインドキー
   * @returns 引数名として使える場合は true
   */
  private static isUsableBindingKey(key: string): boolean {
    const cached = this.usableBindingKeyCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    let usable = this.IDENTIFIER_NAME_PATTERN.test(key);
    if (usable && Env.csp) {
      // CSP モードでは `new Function` を使えないため、strict モードで引数名に
      // できない予約語の一覧で判定する。
      usable = !this.STRICT_PARAMETER_RESERVED_WORDS.has(key);
    } else if (usable) {
      try {
        // 評価関数の本体は strict モードなので、strict モードだけの予約語
        // （`public` など）も弾けるよう同じモードで通す。
        new Function(key, '"use strict"');
      } catch {
        usable = false;
      }
    }
    this.usableBindingKeyCache.set(key, usable);
    return usable;
  }

  /**
   * 引数名に使えないため式のスコープへ載せなかったキーを開発モードで報告します。
   *
   * キーごとに一度だけ出力します。除外したキーは式から参照できないため、
   * 「値はあるのに式から見えない」原因に辿り着けるようにします。
   *
   * @param keys 除外したキーの一覧
   * @returns 戻り値はありません。
   */
  private static reportUnusableBindingKeys(keys: string[]): void {
    if (keys.length === 0) {
      return;
    }
    const unlogged = keys.filter(
      key => !this.loggedUnusableBindingKeys.has(key),
    );
    if (unlogged.length === 0) {
      return;
    }
    unlogged.forEach(key => this.loggedUnusableBindingKeys.add(key));
    Log.warn(
      '[Haori]',
      'Binding key(s) that cannot be used as identifiers are excluded from' +
        ` expressions: ${unlogged.join(', ')}.` +
        " Read them as haori.data['key'], or use" +
        ` ${Env.prefix}form-object to collect nested values.`,
    );
  }

  /**
   * 現在のバインド識別子に含まれない禁止グローバルを遮断するコードを生成します。
   *
   * @param bindKeys 現在の式で利用するバインド識別子一覧
   * @returns 評価前に挿入する初期化コード
   */
  private static buildAssignments(bindKeys: string[]): string {
    const bindKeySet = new Set(bindKeys);
    return this.FORBIDDEN_NAMES.filter(name => !bindKeySet.has(name))
      .map(name => `const ${name} = undefined`)
      .join(';\n');
  }

  /**
   * 式が参照する標準組み込みを `const` として宣言するコードを生成します。
   *
   * `const` にした名前へ `++` / `--` を書くと `TypeError` になり、グローバルは
   * 書き換わりません。バインドのキーと同じ名前は引数が遮蔽するため宣言しません
   * （宣言すると引数と重複して構文エラーになります）。
   *
   * @param expression 評価対象の式
   * @param bindKeySet 現在の式で利用するバインド識別子
   * @returns 評価前に挿入する宣言。対象が無ければ空文字
   */
  private static buildBuiltinConstants(
    expression: string,
    bindKeySet: ReadonlySet<string>,
  ): string {
    const names = this.extractFreeIdentifiers(expression).filter(
      name =>
        this.ALLOWED_GLOBAL_IDENTIFIERS.has(name) && !bindKeySet.has(name),
    );
    if (names.length === 0) {
      return '';
    }
    return `const ${names.map(name => `${name} = this.${name}`).join(', ')};\n`;
  }

  /**
   * 式の中で「使用できない（ブロックされた）グローバル識別子」を参照しているものを
   * 検出します。`Object` などは評価時に `undefined` へ遮断されるため、`Object.assign`
   * のように使うと原因の分かりにくい `TypeError` になります。エラー時のヒント表示に
   * 用います。プロパティアクセス（`foo.Object`）は対象外です。
   *
   * @param expression 評価対象の式
   * @returns 式が参照しているブロック済み識別子の一覧
   */
  private static detectForbiddenIdentifiers(expression: string): string[] {
    const cached = this.FORBIDDEN_IDENTIFIER_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const found = this.FORBIDDEN_NAME_PATTERNS.filter(item =>
      item.pattern.test(expression),
    ).map(item => item.name);
    this.FORBIDDEN_IDENTIFIER_CACHE.set(expression, found);
    return found;
  }

  /**
   * 式が参照している自由識別子（バインドで解決されるべき名前）を抽出します。
   *
   * プロパティアクセス（`foo.bar` の `bar`）とリテラル・予約語は除外します。
   * 抽出結果は「遮蔽してよい名前」の候補として使うため、取りこぼしても従来の
   * 挙動に戻るだけで、余分に含んでも参照されなければ影響しません（安全側）。
   * オブジェクトリテラルのキーは除外しませんが、キーとしてしか現れない名前は
   * 評価時に参照されないため遮蔽しても影響しません。
   *
   * @param expression 評価対象の式
   * @returns 自由識別子の一覧（重複なし、出現順）
   */
  private static extractFreeIdentifiers(expression: string): string[] {
    const cached = this.FREE_IDENTIFIER_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }

    const tokens = this.tokenizeExpression(expression);
    const found: string[] = [];
    if (tokens !== null) {
      let previous: ExpressionToken | null = null;
      for (const token of tokens) {
        const isProperty = previous?.value === '.' || previous?.value === '?.';
        if (
          token.type === 'identifier' &&
          !isProperty &&
          !this.NON_SHADOWABLE_IDENTIFIERS.has(token.value) &&
          !this.DISALLOWED_KEYWORDS.has(token.value) &&
          !this.STRICT_FORBIDDEN_NAMES.includes(token.value) &&
          /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(token.value) &&
          !found.includes(token.value)
        ) {
          found.push(token.value);
        }
        previous = token;
      }
    }

    this.FREE_IDENTIFIER_CACHE.set(expression, found);
    return found;
  }

  /**
   * 式の中で束縛された識別子（アロー関数の引数）を返します。
   *
   * `items.find(p => p.id === target)` の `p` のように、値がバインドではなく式の
   * 中で決まる名前です。バインドに無い名前として遮蔽の対象にはしますが（アロー
   * 関数の内側では引数が遮蔽を上書きするため評価には影響しません）、
   * 「別のスコープでは供給されているキー」の診断からは外します。外さないと、
   * 同じ名前を `data-{event}-arg` に使う兄弟要素があるだけで、正しく動いている
   * 式に対して誤った警告が出ます。
   *
   * 引数リストは `=>` の直前から読み取ります。`(a, b) => …` は対応する `(` まで、
   * `p => …` は識別子ひとつです。分割代入（`({a, b}) => …`）は区切りの直後に
   * 現れる識別子を束縛として扱います。既定値（`(a = x) => …`）の `x` は区切りの
   * 直後ではないため束縛に含めません。
   *
   * @param expression 評価対象の式
   * @returns 束縛された識別子の集合（無ければ空集合）
   */
  private static extractBoundIdentifiers(
    expression: string,
  ): ReadonlySet<string> {
    const cached = this.BOUND_IDENTIFIER_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const bound = new Set<string>();
    const tokens = this.tokenizeExpression(expression);
    if (tokens !== null) {
      /** 引数リストの区切り（この直後の識別子は束縛） */
      const separators = new Set(['(', ',', '{', '[']);
      for (let index = 0; index < tokens.length; index += 1) {
        if (tokens[index].value !== '=>') {
          continue;
        }
        const previous = tokens[index - 1];
        if (previous === undefined) {
          continue;
        }
        if (previous.type === 'identifier') {
          // `p => …`（括弧なしの単一引数）
          bound.add(previous.value);
          continue;
        }
        if (previous.value !== ')') {
          continue;
        }
        // `(…) => …`。対応する `(` まで戻りながら束縛位置の識別子を集める。
        // depth は引数リストの終わりを見つけるための全種類の入れ子、parenDepth は
        // 丸括弧だけの入れ子。分割代入（`({a}) => …` / `([a]) => …`）の中は束縛
        // だが、既定値の中の呼び出し（`(a = f(b)) => …` の `b`）は束縛ではない。
        // 前者は parenDepth が増えず、後者は増えることで区別できる。
        let depth = 0;
        let parenDepth = 0;
        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
          const value = tokens[cursor].value;
          if (value === ')' || value === ']' || value === '}') {
            depth += 1;
            if (value === ')') {
              parenDepth += 1;
            }
            continue;
          }
          if (value === '(' || value === '[' || value === '{') {
            depth -= 1;
            if (value === '(') {
              parenDepth -= 1;
            }
            if (depth === 0) {
              break;
            }
            continue;
          }
          if (
            parenDepth === 1 &&
            tokens[cursor].type === 'identifier' &&
            separators.has(tokens[cursor - 1]?.value ?? '')
          ) {
            bound.add(tokens[cursor].value);
          }
        }
      }
    }
    this.BOUND_IDENTIFIER_CACHE.set(expression, bound);
    return bound;
  }

  /**
   * オブジェクトのキーとしてだけ現れる名前を返します。
   *
   * `({...response, confirmed: false})` の `confirmed` はキー名で、バインドの参照では
   * ありません。「別のスコープでは供給されているキー」の診断から外すために使います。
   * 値の側や省略記法（`({a})`）でも現れる名前は、参照しているため含めません。
   *
   * キーは「直前が `{` か `,`、直後が `:`」の識別子です。三項演算子の `:` の直前の
   * 識別子は、直前が `?` や演算子などになるため当たりません。
   *
   * @param expression 評価対象の式
   * @returns キーとしてだけ現れる名前の集合（無ければ空集合）
   */
  private static extractObjectKeyOnlyNames(
    expression: string,
  ): ReadonlySet<string> {
    const cached = this.OBJECT_KEY_ONLY_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const keys = new Set<string>();
    const references = new Set<string>();
    const tokens = this.tokenizeExpression(expression) ?? [];
    tokens.forEach((token, index) => {
      const previous = tokens[index - 1]?.value;
      if (
        token.type !== 'identifier' ||
        previous === '.' ||
        previous === '?.'
      ) {
        return;
      }
      const isKey =
        (previous === '{' || previous === ',') &&
        tokens[index + 1]?.value === ':';
      (isKey ? keys : references).add(token.value);
    });
    references.forEach(name => keys.delete(name));
    this.OBJECT_KEY_ONLY_CACHE.set(expression, keys);
    return keys;
  }

  /**
   * 未知の識別子をスコープ内へ宣言して遮蔽するコードを生成します。
   *
   * 式の後ろへ `let` 宣言を置くことで、対象の識別子は関数スコープに属しつつ
   * 評価時点では未初期化（TDZ）になります。実際に参照された場合だけ
   * `ReferenceError` となるため、`window` の named access などグローバルへの
   * 解決を断ちながら、短絡評価で参照されない識別子は従来どおり無害に通せます。
   *
   * @param shadowNames 遮蔽する識別子の一覧
   * @returns 式の後ろへ挿入する宣言コード。対象が無い場合は空文字
   */
  private static buildShadowDeclarations(shadowNames: string[]): string {
    if (shadowNames.length === 0) {
      return '';
    }
    return `\nlet ${shadowNames.join(', ')};`;
  }

  /**
   * 使用できない（ブロックされた）識別子を参照している式に警告を出します。
   *
   * `Object` などは評価時に `undefined` へ遮断されるため、暗黙のオプショナル
   * チェーンと組み合わさると例外にもならず静かに `undefined` になります。原因が
   * 分からなくならないよう、式ごとに 1 度だけヒントを出力します。
   *
   * @param expression 評価対象の式
   * @return 戻り値はありません。
   */
  private static warnBlockedIdentifiers(expression: string): void {
    if (this.loggedBlockedIdentifierExpressions.has(expression)) {
      return;
    }
    const blocked = this.detectForbiddenIdentifiers(expression);
    if (blocked.length === 0) {
      return;
    }
    this.loggedBlockedIdentifierExpressions.add(expression);
    Log.warn(
      '[Haori]',
      'Expression references blocked identifier(s): ' +
        blocked.join(', ') +
        '. These are blocked in expressions and evaluate to' +
        ' undefined (often the cause of an empty result).' +
        ' Use spread {...a, ...b} instead of Object.assign.',
      expression,
    );
  }

  /**
   * 丸括弧が関数・メソッド呼び出しの開始かどうかを判定します。
   *
   * 直前が識別子・`)`・`]` のときだけ呼び出しとみなします。アロー関数の
   * 引数リストやグループ化の括弧は直前が演算子または先頭になるため除外されます。
   *
   * @param previous 直前のトークン
   * @returns 呼び出しの開始であれば true
   */
  private static startsCall(previous: ExpressionToken | null): boolean {
    if (previous === null) {
      return false;
    }
    if (previous.type === 'identifier') {
      // `true(...)` のようなリテラル・予約語直後は呼び出しではない。
      return !this.NON_SHADOWABLE_IDENTIFIERS.has(previous.value);
    }
    return previous.value === ')' || previous.value === ']';
  }

  /**
   * `(` がアロー関数の引数リストの開始かどうかを判定します。
   *
   * `async (x) => x` の `(x)` は引数リストで、呼び出しではありません（仕様
   * 「暗黙のオプショナルチェーン」の「アロー関数の引数リストやグループ化の丸括弧は
   * 呼び出しとみなしません」）。呼び出しの位置（直前が識別子・`)`・`]`）にある
   * `(` のうち、対応する `)` の直後が `=>` のものだけを引数リストとみなします
   * （`async` 以外の名前の後では構文エラーの式で、どちらとみなしても結果は
   * 同じです）。引数の既定値は書けないため、引数リストの中に丸括弧は現れず、
   * 最初の `)` が対応する `)` です。
   *
   * @param tokens 式のトークン列
   * @param index `(` の位置
   * @returns 引数リストの開始であれば true
   */
  private static startsArrowParameters(
    tokens: ExpressionToken[],
    index: number,
  ): boolean {
    const close = tokens.findIndex(
      (token, cursor) => cursor > index && token.value === ')',
    );
    return tokens[close + 1]?.value === '=>';
  }

  /**
   * メンバーアクセスを暗黙のオプショナルチェーンへ変換します。
   *
   * `a.b` を `a?.b`、`a[i]` を `a?.[i]`、`a.b()` を `a?.b?.()` へ書き換えます。
   * これにより、値がまだ供給されていない途中経路（`null` / `undefined`）を
   * 参照しても `TypeError` にならず、結果が `undefined` になります。テンプレート
   * 側で `?.` を書く必要をなくすための変換です。
   *
   * 変換はトークン位置に基づく差し替えのみで行い、それ以外の文字列は元のまま
   * 保持します。トークン化できない式は変換せずそのまま返します。
   *
   * @param expression 変換対象の式
   * @returns 変換後の式
   */
  private static toOptionalChainExpression(expression: string): string {
    const cached = this.OPTIONAL_CHAIN_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }

    const tokens = this.tokenizeExpression(expression);
    let converted = expression;
    if (tokens !== null) {
      const edits: {start: number; end: number; text: string}[] = [];
      let previous: ExpressionToken | null = null;
      for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        // すでに `?.` が書かれている箇所へ二重に挿入しない。
        if (token.type === 'operator' && previous?.value !== '?.') {
          if (token.value === '.') {
            edits.push({
              start: token.position,
              end: token.position + 1,
              text: '?.',
            });
          } else if (
            (token.value === '[' && this.startsMemberAccess(previous)) ||
            (token.value === '(' &&
              this.startsCall(previous) &&
              !this.startsArrowParameters(tokens, index))
          ) {
            edits.push({
              start: token.position,
              end: token.position,
              text: '?.',
            });
          }
        }
        previous = token;
      }
      for (let index = edits.length - 1; index >= 0; index -= 1) {
        const edit = edits[index];
        converted =
          converted.slice(0, edit.start) +
          edit.text +
          converted.slice(edit.end);
      }
    }

    this.OPTIONAL_CHAIN_CACHE.set(expression, converted);
    return converted;
  }

  /**
   * 計算プロパティ名を評価時に検査する形へ書き換えます。
   *
   * `obj[key]` を `obj[(_hk=>禁止名なら undefined:_hk)(key)]` へ包み、キーの評価結果が
   * `constructor` / `__proto__` / `prototype` のときプロパティ名を `undefined` へ
   * 差し替えます（仕様「評価メカニズム」の「`constructor`、`__proto__`、`prototype`
   * へのアクセスを遮断」。遮断されたアクセスは同節のとおり `undefined` になります）。
   *
   * 静的な検証（`hasAllowedSyntax()`）は文字列リテラルのトークンを 1 個ずつ照合する
   * ため、`["con"+"structor"]` のように**式で組み立てた名前**を検出できません。連結・
   * `String.fromCharCode`・`join`・Unicode エスケープと作り方は無限にあるので、名前が
   * 確定する評価時に見るのが唯一の確実な位置です。
   *
   * 書き換えはメンバーアクセスの `[` … `]` に限り、配列リテラルには触れません。
   * トークン位置に基づく差し替えのみで行い、それ以外の文字列は元のまま保持します。
   *
   * @param expression 変換対象の式（暗黙のオプショナルチェーン変換の後）
   * @returns 変換後の式
   */
  private static toGuardedMemberExpression(expression: string): string {
    const cached = this.GUARDED_MEMBER_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }

    const tokens = this.tokenizeExpression(expression);
    let converted = expression;
    if (tokens !== null) {
      const edits: {start: number; end: number; text: string}[] = [];
      /** 開いている括弧の種別。`true` はメンバーアクセスの `[` */
      const brackets: boolean[] = [];
      let previous: ExpressionToken | null = null;
      for (const token of tokens) {
        if (token.value === '[') {
          const isMember = this.startsMemberAccess(previous);
          brackets.push(isMember);
          if (isMember) {
            edits.push({
              start: token.position + 1,
              end: token.position + 1,
              text: Expression.MEMBER_KEY_GUARD_OPEN,
            });
          }
        } else if (token.value === ']') {
          if (brackets.pop() === true) {
            edits.push({
              start: token.position,
              end: token.position,
              text: ')',
            });
          }
        }
        previous = token;
      }
      for (let index = edits.length - 1; index >= 0; index -= 1) {
        const edit = edits[index];
        converted =
          converted.slice(0, edit.start) +
          edit.text +
          converted.slice(edit.end);
      }
    }

    this.GUARDED_MEMBER_CACHE.set(expression, converted);
    return converted;
  }

  /**
   * TDZ の `ReferenceError` から実際に参照された識別子名を取り出します。
   *
   * メッセージ書式はブラウザごとに異なるため、引用符で囲まれた名前のうち
   * 遮蔽対象に含まれるものだけを採用します。取り出せない場合は遮蔽対象を
   * すべて返します。識別子名には `$` を含み得るため、正規表現ではなく
   * 文字列一致で判定します。
   *
   * @param error 発生した ReferenceError
   * @param shadowNames 遮蔽した識別子の一覧
   * @returns 未解決として報告する識別子名の一覧
   */
  private static extractUninitializedIdentifiers(
    error: ReferenceError,
    shadowNames: string[],
  ): string[] {
    if (error instanceof MissingIdentifierError) {
      // CSP モードの評価器は、参照された名前をエラーに持たせる。
      return [error.identifier];
    }
    const message = String(error.message || '');
    const matched = shadowNames.filter(name =>
      ["'", '"', '`'].some(quote =>
        message.includes(`${quote}${name}${quote}`),
      ),
    );
    return matched.length > 0 ? matched : shadowNames;
  }

  /**
   * バインドに無いキーを参照したことを記録します。
   *
   * 既定では初期表示時の一過性の未解決参照を騒がせないため、その場では出力せず
   * 描画が落ち着いた時点で集約して 1 度だけ警告します。厳格バインドモード
   * （`data-strict-bind`）では検出時点で `error` を出力します。
   *
   * @param names 未解決だった識別子名の一覧
   * @param expression 評価対象の式
   * @return 戻り値はありません。
   */
  private static recordUnresolvedIdentifiers(
    names: string[],
    expression: string,
  ): void {
    if (names.length === 0 || this.evaluatingForDiagnosis) {
      return;
    }
    if (Env.strictBind) {
      Log.error(
        '[Haori]',
        'Expression references key(s) that are not in the binding data: ' +
          names.join(', ') +
          '. The result is treated as an unresolved reference.',
        expression,
      );
      return;
    }
    if (!Dev.isEnabled()) {
      // 本番では未解決参照は正常系として扱い、一切出力しない。
      return;
    }
    names.forEach(name => {
      this.pendingUnresolvedIdentifiers.add(name);
    });
    this.scheduleUnresolvedIdentifierReport();
  }

  /**
   * 子の走査を待ち始めたことを記録します。
   *
   * @return 戻り値はありません。
   */
  public static beginChildScanWait(): void {
    this.childScanWaitCount++;
  }

  /**
   * 子の走査を待ち終えたことを記録します。待っている要素が無くなったら、
   * 見送っていた集約報告をスケジュールします。
   *
   * @return 戻り値はありません。
   */
  public static endChildScanWait(): void {
    this.childScanWaitCount--;
    // 要素を走査するたびに 0 へ戻るため、ためたものがある（開発モードで記録した）
    // ときだけ予約する。本番で走査のたびに待ち合わせを作らないため。
    if (
      this.childScanWaitCount === 0 &&
      this.pendingUnresolvedIdentifiers.size > 0
    ) {
      this.scheduleUnresolvedIdentifierReport();
    }
  }

  /**
   * 未解決識別子の集約報告をスケジュールします。
   *
   * @return 戻り値はありません。
   */
  private static scheduleUnresolvedIdentifierReport(): void {
    if (this.unresolvedReportScheduled) {
      return;
    }
    this.unresolvedReportScheduled = true;
    void Queue.waitForIdle().then(() => {
      this.unresolvedReportScheduled = false;
      this.reportUnresolvedIdentifiers();
    });
  }

  /**
   * 描画完了時点でも一度も供給されなかった識別子名をまとめて警告します。
   *
   * @return 戻り値はありません。
   */
  private static reportUnresolvedIdentifiers(): void {
    if (
      this.pendingUnresolvedIdentifiers.size === 0 ||
      this.childScanWaitCount > 0
    ) {
      return;
    }
    const names = Array.from(this.pendingUnresolvedIdentifiers);
    this.pendingUnresolvedIdentifiers.clear();
    Log.warn(
      '[Haori]',
      'Expression key(s) were never provided by any binding: ' +
        names.join(', ') +
        '. They are treated as unresolved references (rendered as empty).' +
        ' Check for typos if this is unexpected.',
    );
  }

  /**
   * 供給されたキー名を記録します（開発モードのみ）。
   *
   * 「このスコープには無いが、別のスコープでは供給されている」キーを見分けるための
   * 材料です。バインド先を兄弟要素にしてしまった宣言は、`??` などで既定値を書いて
   * いると値のある式として評価が通るため、未解決参照の診断では検出できません。
   *
   * @param bindings 評価に用いるバインド値
   * @return 戻り値はありません。
   */
  private static recordSuppliedIdentifiers(
    bindings: Record<string, unknown>,
  ): void {
    for (const key of Object.keys(bindings)) {
      this.suppliedIdentifiers.add(key);
    }
  }

  /**
   * `data-each` の行スコープとして公開される名前を記録します（開発モードのみ）。
   *
   * 行スコープの名前（`data-each-arg` / `data-each-index`）は、行の描画より前に
   * 行テンプレートが評価される状況ではスコープに入りません（`data-each` が未マウント
   * などで待機している間、テンプレートはコンテナのスコープで評価されます）。行が
   * 描画されれば供給されるため、そのまま扱うと「別のスコープでは供給されている」
   * 診断の条件を満たしてしまいます。行スコープの名前は応答のバインド先を取り違えた
   * 宣言では供給されないため、診断の対象から外します。
   *
   * @param names 行スコープとして公開される名前（`null` と空文字は無視します）
   * @return 戻り値はありません。
   */
  public static recordRowScopeIdentifiers(
    names: readonly (string | null | undefined)[],
  ): void {
    if (!Dev.isEnabled()) {
      // 本番では診断を行わないため、常駐量を増やさない。
      return;
    }
    for (const name of names) {
      if (typeof name === 'string' && name !== '') {
        this.rowScopeIdentifiers.add(name);
      }
    }
  }

  /**
   * 式がスコープに持たないキー名を記録します（開発モードのみ）。
   *
   * 同じ式の評価でキーが揃った場合は記録を取り消します。行ごとに応答を取得する
   * 構成では、ある行が先に解決している間、別の行の同じ宣言は一時的にスコープ外に
   * なるためです。取り消しは式単位なので、同じ宣言が複数の行にある場合はどれか 1 つが
   * 解決すると報告しません（誤検知より見落としを選びます）。
   *
   * @param names スコープに無いキー名の一覧（空なら記録を取り消す）
   * @param expression 評価対象の式
   * @return 戻り値はありません。
   */
  private static recordScopeMissingIdentifiers(
    names: string[],
    expression: string,
  ): void {
    if (this.evaluatingForDiagnosis) {
      return;
    }
    if (names.length === 0) {
      this.pendingScopeMissingIdentifiers.delete(expression);
      return;
    }
    this.pendingScopeMissingIdentifiers.set(expression, new Set(names));
    if (this.scopeMissingReportScheduled) {
      return;
    }
    this.scopeMissingReportScheduled = true;
    void Queue.waitForIdle().then(() => {
      this.scopeMissingReportScheduled = false;
      this.reportScopeMissingIdentifiers();
    });
  }

  /**
   * 描画完了時点で「別のスコープでは供給されているキー」を参照している式を警告します。
   *
   * 応答のバインド先を兄弟要素にしてしまった宣言（バインド先は自要素または祖先で
   * なければ評価スコープに入りません）を名指しするための診断です。同じ式とキーの
   * 組は一度だけ報告します。
   *
   * @return 戻り値はありません。
   */
  private static reportScopeMissingIdentifiers(): void {
    if (this.pendingScopeMissingIdentifiers.size === 0) {
      return;
    }
    const records = Array.from(this.pendingScopeMissingIdentifiers.entries());
    this.pendingScopeMissingIdentifiers.clear();
    for (const [expression, names] of records) {
      const reported: string[] = [];
      for (const name of names) {
        if (!this.suppliedIdentifiers.has(name)) {
          // どこにも供給されていないキーは未解決参照の集約報告が扱う。
          continue;
        }
        if (this.rowScopeIdentifiers.has(name)) {
          // 行スコープの名前は、行の描画より前のテンプレート評価では必ず
          // スコープ外になる。バインド先の取り違えでは供給されない名前なので
          // 報告しない（`recordRowScopeIdentifiers()` を参照）。
          continue;
        }
        const key = `${name}\n${expression}`;
        if (this.loggedScopeMissingIdentifiers.has(key)) {
          continue;
        }
        this.loggedScopeMissingIdentifiers.add(key);
        reported.push(name);
      }
      if (reported.length === 0) {
        continue;
      }
      Log.warn(
        '[Haori]',
        'Expression key(s) are missing from this scope but are provided in' +
          ` another scope: ${reported.join(', ')}.` +
          ' A binding is visible only to the target element itself and its' +
          ' descendants, so bind the response to this element or one of its' +
          ' ancestors (data-fetch-bind / data-{event}-bind):',
        expression,
      );
    }
  }

  /**
   * 未解決参照の診断に記録せずに評価します。
   *
   * 宣言を描くための評価ではないもの（入力欄の値を決めるための確認や、使用する直前に
   * 評価し直す属性の描画のときの評価）に使います（仕様「未解決参照の診断」）。
   * 入れ子にはできません（内側の呼び出しが終わると記録を再開します）。
   *
   * @param callback 評価を行う関数
   * @returns `callback` の戻り値
   */
  public static withoutDiagnosis<T>(callback: () => T): T {
    Expression.evaluatingForDiagnosis = true;
    try {
      return callback();
    } finally {
      Expression.evaluatingForDiagnosis = false;
    }
  }

  /**
   * 予約キー（エンジン管理変数）かどうかを判定します。
   *
   * `_fetch` / `_poll` など、Haori が実行時に要素ごとに注入する値です（仕様
   * 「`data-bind`」）。`ElementFragment.isReservedBindingKey()` はこの判定を使います。
   *
   * @param key 判定対象のキー
   * @returns 予約キーなら true
   */
  public static isReservedBindingKey(key: string): boolean {
    return key.startsWith('_');
  }

  /**
   * バインドに無いキーを `undefined` とみなして、判定結果が出るかを試します。
   *
   * 「無いものを表示する」式は未解決参照（空表示）が妥当ですが、「無いものを
   * 判定する」式は `false` などの結論が出せます。そのため、未宣言キーを
   * `undefined` として評価し直し、結果が真偽値になった場合だけ採用します。
   * 文字列連結（`'x' + missing`）や算術（`a + b`）は真偽値にならないため、
   * `'xundefined'` や `NaN` が表示されることはありません。
   *
   * @param expression 評価する式
   * @param bindings 現在のバインド値
   * @param shadowNames バインドに無い識別子の一覧
   * @returns 真偽値として結論が出た場合はその値。出ない場合は undefined
   */
  private static evaluateAsCondition(
    expression: string,
    bindings: Record<string, unknown>,
    shadowNames: string[],
  ): boolean | undefined {
    const fallbackBindings: Record<string, unknown> = {...bindings};
    shadowNames.forEach(name => {
      fallbackBindings[name] = undefined;
    });
    const setup = this.prepareEvaluator(expression, fallbackBindings);
    if (setup.compileFailed) {
      return undefined;
    }
    try {
      const value = this.runEvaluator(expression, setup, fallbackBindings);
      return typeof value === 'boolean' ? value : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * 供給されたキーを未解決識別子の報告対象から取り除きます。
   *
   * 初期表示では未解決でも、後続の `data-fetch` や `data-bind` 更新で解決した
   * キーは報告しません。
   *
   * @param bindings 評価に用いるバインド値
   * @return 戻り値はありません。
   */
  private static pruneResolvedIdentifiers(
    bindings: Record<string, unknown>,
  ): void {
    if (this.pendingUnresolvedIdentifiers.size === 0) {
      return;
    }
    this.pendingUnresolvedIdentifiers.forEach(name => {
      if (name in bindings) {
        this.pendingUnresolvedIdentifiers.delete(name);
      }
    });
  }

  /**
   * 式を評価します。
   *
   * @param expression 評価する式文字列
   * @param bindedValue バインドされた値のオブジェクト
   */
  public static evaluate(
    expression: string,
    bindedValues: Record<string, unknown> = {},
  ): unknown {
    return this.evaluateDetailed(expression, bindedValues).value;
  }

  /**
   * 式を評価し、未解決参照の有無を含む詳細結果を返します。
   *
   * @param expression 評価する式文字列
   * @param bindedValues バインドされた値のオブジェクト
   * @returns 評価結果と未解決参照の有無
   */
  public static evaluateDetailed(
    expression: string,
    bindedValues: Record<string, unknown> = {},
  ): ExpressionEvaluationDetail {
    this.scheduleForbiddenBindingValueCacheReset();
    if (expression.trim() === '') {
      Log.warn('[Haori]', expression, 'Expression is empty');
      return {value: null, unresolvedReference: false};
    }
    const profile = this.getExpressionProfile(expression);
    if (profile.dangerous) {
      const keywords = this.detectDisallowedKeywords(expression);
      if (keywords.length > 0) {
        // function 宣言・return・各種ステートメント系キーワードは式構文として
        // 使用できない。よくある原因は function(){return ...} の使用なので、
        // アロー関数への置き換えを促す具体的なヒントを併記する。
        const hint = keywords.some(k => k === 'function' || k === 'return')
          ? ' Statement keywords are not allowed in expressions;' +
            ' use an arrow function such as `x => ({key: value})`' +
            ' instead of `function(x){ return {key: value}; }`.'
          : ' These are statement keywords and cannot be used in expressions.';
        Log.warn(
          '[Haori]',
          expression,
          'Expression uses disallowed keyword(s): ' +
            keywords.join(', ') +
            '.' +
            hint,
        );
      } else {
        Log.warn(
          '[Haori]',
          expression,
          'Expression contains dangerous patterns',
        );
      }
      return {value: null, unresolvedReference: false};
    }
    // トップレベルキーに拒否名（実行系・プロトタイプ脱出名など、明示バインドでも
    // 許可しない名前）が含まれていても、バインド全体を破棄せず該当キーのみ無視する。
    // 該当キーは prepareEvaluator で引数から除外され buildAssignments で undefined に
    // 遮蔽されるため、残りの正常なキーはそのまま評価・描画される。原因特定のため
    // error ログに該当キー名を明示する（無言の空描画を避ける）。
    const forbiddenKeys = this.collectForbiddenKeys(bindedValues);
    if (forbiddenKeys.length > 0) {
      // 同一キー集合のエラーは microtask 単位で 1 回だけ出力し、継承スコープ経由の
      // 多発（配下の全式評価で再発火）によるログの氾濫を防ぐ。
      const signature = forbiddenKeys.join(',');
      if (!this.loggedForbiddenKeySignatures.has(signature)) {
        this.loggedForbiddenKeySignatures.add(signature);
        this.scheduleForbiddenKeyLogReset();
        Log.error(
          '[Haori]',
          'Binding keys are reserved and ignored: ' +
            forbiddenKeys.join(', ') +
            '. These collide with blocked global/prototype names and cannot' +
            ' be used as top-level binding keys; the remaining keys are still' +
            ' evaluated.',
        );
      }
    }
    // 式が参照する名前の値だけを調べる。式は名前を書かずにほかの引数へ届かない
    // （`arguments` と `eval` は strict モードで封じ、`this` は書けない）ため、
    // 参照しない名前の値に危険値があっても、その式へは渡らない。スコープ全体を
    // 毎回調べると、行のスコープへ継承された一覧の全体を行の式の数だけ調べ直す。
    // 要素データの複製（`haori.data`）はすべての名前を運ぶため、全体を調べる。
    const referencesBuiltinData = profile.referencesBuiltinData;
    const referencedNames = referencesBuiltinData
      ? null
      : this.getReferencedNames(expression);
    if (this.containsForbiddenReferencedValues(bindedValues, referencedNames)) {
      Log.warn(
        '[Haori]',
        bindedValues,
        'Binded values contain forbidden values',
      );
      return {value: null, unresolvedReference: false};
    }

    // 式が予約名前空間 `haori` を参照している場合のみ組み込みヘルパーを注入する。
    // 参照していない式に無駄な引数・Proxy ラップを増やさないための最適化。
    const referencesBuiltins = profile.referencesBuiltins;
    if (referencesBuiltins && this.BUILTIN_NAMESPACE in bindedValues) {
      Log.warn(
        '[Haori]',
        `Binding key "${this.BUILTIN_NAMESPACE}" is reserved for built-in` +
          ' helpers; the bound value is ignored in expressions.',
      );
    }
    // 多層防御: 拒否名（再バインド不可）のキーは評価用の作業オブジェクトから物理的に
    // 取り除く。引数除外（prepareEvaluator）・undefined 遮蔽（buildAssignments）に加え、
    // 危険キーが Proxy ラップや Function の引数空間へ一切入らないようにする
    // （下流レイヤのいずれかが将来退行しても安全側に倒す）。`__proto__` 等は
    // FORBIDDEN_BINDING_NAMES に含まれるため、ここでの代入経路にも乗らない。
    const runtimeBindings: Record<string, unknown> = {};
    for (const key of Object.keys(bindedValues)) {
      if (!this.FORBIDDEN_BINDING_NAMES.has(key)) {
        runtimeBindings[key] = (bindedValues as Record<string, unknown>)[key];
      }
    }
    if (referencesBuiltins) {
      // `haori.data` を参照する式にだけ、そのスコープの要素データを載せる。
      // 識別子として書けないキー（`customer.email` など）は引数にできず式から
      // 参照できないため、ブラケット記法で読める経路を用意する。
      // 参照しない式では静的な組み込みヘルパーをそのまま渡し、評価ごとの
      // オブジェクト生成を増やさない（`haori.date` などの既存の式が該当）。
      if (referencesBuiltinData) {
        // 要素データの複製は名前空間の代入より前に評価されるため、`haori` 自身は
        // 複製に入らない（自己参照にならない）。
        runtimeBindings[this.BUILTIN_NAMESPACE] = {
          ...this.BUILTIN_HELPERS,
          [this.BUILTIN_DATA_PROPERTY]: {...runtimeBindings},
        };
      } else {
        runtimeBindings[this.BUILTIN_NAMESPACE] = this.BUILTIN_HELPERS;
      }
    }
    this.pruneResolvedIdentifiers(runtimeBindings);
    if (Dev.isEnabled()) {
      // 未解決参照の遮蔽（下の `unknownIdentifiers`）を加える前のスコープを記録する。
      this.recordSuppliedIdentifiers(runtimeBindings);
    }
    const allowMissingIdentifierRecovery =
      profile.allowMissingIdentifierRecovery;

    // バインドに無い識別子は、そのままでは関数のスコープチェーンを通ってグローバルへ
    // 解決される。`id="foo"` の要素が `window.foo` として見える named access や、
    // `name` / `status` / `length` のような window の既存プロパティが該当し、
    // 未解決参照が「値のある参照」に化けてしまう（要素オブジェクトが値として
    // 書き込まれ、必須検証も通ってしまう）。ここでスコープ内へ引き込んで遮蔽する。
    const unknownIdentifiers = this.extractFreeIdentifiers(expression).filter(
      name =>
        !(name in runtimeBindings) &&
        // 禁止グローバルは buildAssignments が `const` で遮蔽するため対象外
        // （二重宣言は構文エラーになる）。
        !this.FORBIDDEN_NAMES.includes(name) &&
        // 標準組み込み（`Math` など）は式から参照できる仕様のため遮蔽しない。
        !this.ALLOWED_GLOBAL_IDENTIFIERS.has(name),
    );
    // 「別のスコープでは供給されている」診断の対象。評価の結果で絞るため、記録は
    // 評価の後に行う。
    let scopeMissingNames: string[] | null = null;
    if (Dev.isEnabled()) {
      // 「このスコープには無いが別のスコープでは供給されている」キーの診断材料。
      // `??` などで既定値を書いた式は値のある結果になるため、未解決参照の診断では
      // 検出できない（バインド先を兄弟要素にした宣言が無言で既定値のままになる）。
      //
      // 式の中で束縛される名前（アロー関数の引数）は診断対象から外す。バインドで
      // 解決されるべき名前ではないため、同じ名前を `data-each-arg` に使う兄弟要素が
      // あるだけで誤った警告になる。遮蔽（グローバルへの解決の遮断）は名前だけでは
      // 束縛の範囲を判断できないため、上の一覧のまま行う。
      // オブジェクトのキーとしてだけ現れる名前（`({a: 1})` の `a`）も参照ではない。
      const bound = this.extractBoundIdentifiers(expression);
      const keyOnly = this.extractObjectKeyOnlyNames(expression);
      scopeMissingNames = unknownIdentifiers.filter(
        name => !bound.has(name) && !keyOnly.has(name),
      );
    }
    const detail = this.evaluateWithShadowing(
      expression,
      runtimeBindings,
      unknownIdentifiers,
      allowMissingIdentifierRecovery,
    );
    if (scopeMissingNames !== null) {
      this.recordScopeMissingIdentifiers(
        typeof detail.value === 'boolean'
          ? // 判定する式として結論が出た評価では、予約キーが無いのは正常
            // （注入より前の状態）なので報告しない（仕様「未解決参照の診断」）。
            scopeMissingNames.filter(name => !this.isReservedBindingKey(name))
          : scopeMissingNames,
        expression,
      );
    }
    return detail;
  }

  /**
   * バインドに無い識別子を遮蔽して式を評価します。
   *
   * @param expression 評価する式
   * @param runtimeBindings 評価に用いるバインド値（回復のため書き換えます）
   * @param unknownIdentifiers バインドに無い識別子の一覧
   * @param allowMissingIdentifierRecovery 未宣言識別子を undefined として評価を
   *   続けてよい式か
   * @returns 評価結果と未解決参照の有無
   */
  private static evaluateWithShadowing(
    expression: string,
    runtimeBindings: Record<string, unknown>,
    unknownIdentifiers: string[],
    allowMissingIdentifierRecovery: boolean,
  ): ExpressionEvaluationDetail {
    if (allowMissingIdentifierRecovery) {
      // `?.` / `??` / `||` / `&&` を含む式は、従来から未宣言識別子を undefined と
      // して評価を続ける。事前に undefined を渡せば ReferenceError による再試行が
      // 不要になり、グローバルへも解決されない。
      unknownIdentifiers.forEach(name => {
        runtimeBindings[name] = undefined;
      });
    }
    // 回復対象外の式では TDZ による遮蔽を使う。実際に参照されたときだけ
    // ReferenceError になるため、短絡評価で参照されない識別子の扱いは変わらない。
    const shadowNames = allowMissingIdentifierRecovery
      ? []
      : unknownIdentifiers;

    for (
      let recoveryCount = 0;
      recoveryCount <= this.MAX_IDENTIFIER_RECOVERY_COUNT;
      recoveryCount += 1
    ) {
      const setup = this.prepareEvaluator(
        expression,
        runtimeBindings,
        shadowNames,
      );
      if (setup.compileFailed) {
        return {value: null, unresolvedReference: false};
      }
      try {
        const value = this.runEvaluator(expression, setup, runtimeBindings);
        if (value === undefined) {
          // ブロック識別子が原因で静かに undefined になった場合のヒント。
          this.warnBlockedIdentifiers(expression);
        }
        return {
          value,
          // `undefined` になる参照は「値が無い」状態であり、未解決参照として扱う。
          // 暗黙のオプショナルチェーンにより、`null` / `undefined` を経由した
          // メンバーアクセスもここへ集約される。
          unresolvedReference: value === undefined,
        };
      } catch (error) {
        if (allowMissingIdentifierRecovery && error instanceof ReferenceError) {
          const missingIdentifier = this.extractMissingIdentifier(error);
          if (
            missingIdentifier !== null &&
            this.canRecoverMissingIdentifier(missingIdentifier, runtimeBindings)
          ) {
            runtimeBindings[missingIdentifier] = undefined;
            continue;
          }
        }
        // 式が使用できない（ブロックされた）識別子を参照している場合は、
        // 原因が分かりにくい TypeError になりがちなため明示的なヒントを出す。
        this.warnBlockedIdentifiers(expression);
        if (error instanceof ReferenceError && shadowNames.length > 0) {
          // 遮蔽した識別子を実際に参照した場合は TDZ の ReferenceError になる。
          // これは「バインドに無いキーを参照した」だけの正常系なので、エラーには
          // せず未解決参照として返し、診断は集約報告へ委ねる。
          const decided = this.evaluateAsCondition(
            expression,
            runtimeBindings,
            shadowNames,
          );
          if (decided !== undefined) {
            // 判定する式（`!x` や比較など）は「無い＝偽」として結論が出せる。
            return {value: decided, unresolvedReference: false};
          }
          this.recordUnresolvedIdentifiers(
            this.extractUninitializedIdentifiers(error, shadowNames),
            expression,
          );
          return {value: undefined, unresolvedReference: true};
        }
        Log.error('[Haori]', 'Expression evaluation error:', expression, error);
        if (error instanceof ReferenceError) {
          // ReferenceError（未定義変数）はundefinedを返す
          return {value: undefined, unresolvedReference: true};
        }
        return {value: null, unresolvedReference: false};
      }
    }

    Log.error(
      '[Haori]',
      'Failed to recover missing identifiers:',
      expression,
      runtimeBindings,
    );
    return {value: undefined, unresolvedReference: true};
  }

  /**
   * 式の文字列だけで決まる判定を返します（式ごとに一度だけ求めて控えます）。
   *
   * @param expression 評価する式
   * @returns 式の判定
   */
  private static getExpressionProfile(expression: string): ExpressionProfile {
    const cached = this.PROFILE_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    // 文字列リテラル（'...' / "..."）内の `haori` は識別子ではないので検出から除外する
    // （テンプレートリテラル内の ${haori...} を壊さないようバッククォートは残す）。
    const expressionForDetection = expression.replace(
      /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g,
      '',
    );
    const profile: ExpressionProfile = {
      dangerous: this.containsDangerousPatterns(expression),
      referencesBuiltins: this.BUILTIN_REFERENCE_PATTERN.test(
        expressionForDetection,
      ),
      referencesBuiltinData: this.BUILTIN_DATA_REFERENCE_PATTERN.test(
        expressionForDetection,
      ),
      allowMissingIdentifierRecovery:
        this.canAttemptMissingIdentifierRecovery(expression),
      needsPropertyBlocking: this.needsPropertyBlocking(expression),
      parameterCandidates: [...new Set(this.getReferencedNames(expression))],
    };
    this.PROFILE_CACHE.set(expression, profile);
    return profile;
  }

  /**
   * 評価中に prototype 系プロパティの生アクセスを遮断する必要がある式かを返します。
   *
   * 遮断（`withBlockedPropertyAccess()`）が守るのは、式の外のコード（標準組み込みの
   * メソッドなど）が評価中に `constructor` や `__proto__` を読む経路です。式に書いた
   * メンバーアクセスは、構文の検証・Proxy・計算プロパティ名の検査が遮断します。
   * 式の外のコードが `constructor` などを読むのは、`map` などの標準組み込みの
   * メソッドを呼んだときです（`new` とテンプレートリテラルは書けません）。
   * スプレッドも反復のメソッドを呼ぶため含めます。どちらも無い式は遮断しても
   * 結果が変わらないため、評価のたびに `Object.prototype` と `Function.prototype`
   * を書き換えません。
   *
   * 呼び出しは、`(` の直前が識別子・`)`・`]`・`?.` のときとみなします。
   * `startsCall()` と違い `undefined` などの直後も呼び出しに数えます（同名の
   * バインドキーに関数を渡せるためです）。
   *
   * 字句に分けられない式は `false` を返しますが、そうした式は許可構文の検証
   * （`hasAllowedSyntax()`）で拒否されるため評価されません。
   *
   * @param expression 評価する式
   * @returns 遮断が必要であれば true
   */
  private static needsPropertyBlocking(expression: string): boolean {
    let previous: ExpressionToken | null = null;
    for (const token of this.tokenizeExpression(expression) ?? []) {
      if (token.value === '...') {
        return true;
      }
      if (
        token.value === '(' &&
        previous !== null &&
        (previous.type === 'identifier' ||
          [')', ']', '?.'].includes(previous.value))
      ) {
        return true;
      }
      previous = token;
    }
    return false;
  }

  /**
   * 引数の値を Proxy でラップし、評価関数を実行します。
   *
   * @param expression 評価する式
   * @param setup 評価関数の準備結果（評価関数があること）
   * @param bindings 評価に用いるバインド値
   * @returns 評価結果
   */
  private static runEvaluator(
    expression: string,
    setup: ExpressionEvaluatorSetup,
    bindings: Record<string, unknown>,
  ): unknown {
    const cache = new WeakMap<object, unknown>();
    const argValues = setup.bindKeys.map(key =>
      this.wrapBoundValue(bindings[key], cache),
    );
    let run: () => unknown;
    const compiled = setup.compiled;
    if (compiled !== undefined) {
      // CSP モードの評価器へは、引数にする名前だけを載せたスコープを渡す。
      const scope: Record<string, unknown> = {};
      setup.bindKeys.forEach((key, index) => {
        scope[key] = argValues[index];
      });
      run = () => ExpressionInterpreter.run(compiled, scope);
    } else {
      run = () => setup.evaluator!.call(this.BUILTIN_HOLDER, ...argValues);
    }
    return this.getExpressionProfile(expression).needsPropertyBlocking
      ? this.withBlockedPropertyAccess(run)
      : run();
  }

  /**
   * 現在のバインド集合で evaluator を取得または生成します。
   *
   * @param expression 評価する式
   * @param bindedValues バインドされた値のオブジェクト
   * @param shadowNames グローバル解決を断つため関数スコープへ宣言する識別子
   * @returns evaluator 準備結果
   */
  private static prepareEvaluator(
    expression: string,
    bindedValues: Record<string, unknown>,
    shadowNames: string[] = [],
  ): ExpressionEvaluatorSetup {
    // 引数にするのは、式が値として参照し得る名前のうちバインドにあるものだけ。
    // 式は名前を書かずにほかの引数へ届かない（`arguments` と `eval` は strict
    // モードで封じ、`this` は書けない）ため、参照しない名前を渡しても結果は
    // 変わらない。スコープの全キーを渡すと、一覧の行の式ごとにキーの数だけ
    // 並べ替え・連結・Proxy ラップを繰り返す。候補は識別子の字句なので、引数名に
    // できない形（`customer.email` など）は含まない。
    const bindKeys = this.getExpressionProfile(
      expression,
    ).parameterCandidates.filter(
      name =>
        Object.prototype.propertyIsEnumerable.call(bindedValues, name) &&
        !this.FORBIDDEN_BINDING_NAMES.has(name),
    );
    if (Dev.isEnabled()) {
      this.reportUnusableBindingKeys(
        Object.keys(bindedValues).filter(key => !this.isUsableBindingKey(key)),
      );
    }
    if (Env.csp) {
      return this.prepareInterpretedEvaluator(expression, bindKeys);
    }
    const bindKeySet = new Set(bindKeys);
    // 引数・`const` 遮蔽と重複する宣言は構文エラーになるため取り除く。
    const declarations = shadowNames.filter(name => !bindKeySet.has(name));
    const cacheKey = `${expression}:${bindKeys.join(',')}:${declarations.join(
      ',',
    )}`;

    let evaluator = this.EXPRESSION_CACHE.get(cacheKey) || null;
    if (evaluator !== null) {
      // このバインド集合ではコンパイルできているため、別集合で失敗した記録は
      // 診断を誤らせる（下のコンパイル成功時と同じ扱いにする）。
      this.compileFailedExpressions.delete(expression);
      return {
        bindKeys,
        evaluator,
        compileFailed: false,
      };
    }

    const assignments = this.buildAssignments(bindKeys);
    const builtinConstants = this.buildBuiltinConstants(expression, bindKeySet);
    const shadowDeclarations = this.buildShadowDeclarations(declarations);
    // メンバーアクセスは暗黙のオプショナルチェーンへ変換し、さらに計算プロパティ名の
    // 検査（禁止プロパティ名の遮断）を挿入してから評価する。
    const source = this.toGuardedMemberExpression(
      this.toOptionalChainExpression(expression),
    );
    // 再バインドできない禁止識別子は引数から外しているため、`assignments` は
    // 空にならない（空の場合の分岐は持たない）。
    const body =
      '"use strict";\n' +
      `${assignments};\n${builtinConstants}return (${source});` +
      shadowDeclarations;
    try {
      evaluator = new Function(...bindKeys, body) as (
        ...args: unknown[]
      ) => unknown;
      this.EXPRESSION_CACHE.set(cacheKey, evaluator);
      // 別のバインド集合で失敗した記録が残っていると診断を誤らせるため取り消す。
      this.compileFailedExpressions.delete(expression);
      return {
        bindKeys,
        evaluator,
        compileFailed: false,
      };
    } catch (error) {
      if (declarations.length > 0) {
        // 遮蔽用の宣言が構文エラーになった場合（予期しない識別子名など）は、
        // 式自体を壊さないよう遮蔽なしで再生成する。グローバルへ解決される
        // 従来の挙動には戻るが、式が評価できなくなる退行は避ける。
        Log.warn(
          '[Haori]',
          'Failed to shadow undeclared identifier(s): ' +
            declarations.join(', ') +
            '. Falling back to evaluation without shadowing.',
          expression,
        );
        return this.prepareEvaluator(expression, bindedValues, []);
      }
      if (error instanceof EvalError) {
        this.reportEvalBlocked();
      }
      Log.error('[Haori]', 'Failed to compile expression:', expression, error);
      this.compileFailedExpressions.add(expression);
      return {
        bindKeys,
        evaluator: null,
        compileFailed: true,
      };
    }
  }

  /**
   * `new Function` が CSP に拒否されたことを、対処とあわせて一度だけ報告します。
   *
   * 拒否されると式ごとに「コンパイル失敗」が出るだけで、原因が CSP だと分からない
   * ためです（仕様「CSP モード」）。
   *
   * @return 戻り値はありません。
   */
  private static reportEvalBlocked(): void {
    if (this.evalBlockedReported) {
      return;
    }
    this.evalBlockedReported = true;
    Log.error(
      '[Haori]',
      'Expressions cannot be compiled because the Content Security Policy' +
        " does not allow 'unsafe-eval'. Use the CSP mode (the default) by" +
        ' removing data-csp="false" from the <script> or not calling' +
        ' Haori.setCsp(false).',
    );
  }

  /**
   * CSP モードの評価器で式を変換します（仕様「CSP モードの式評価」）。
   *
   * `new Function` を使わないため、従来の方式の式の書き換え（暗黙のオプショナル
   * チェーン・計算プロパティ名の検査・グローバルの遮蔽）は評価器が受け持ちます。
   * 変換の結果は評価器が式ごとに控えます。受け付けない式は、従来の方式の
   * コンパイル失敗と同じく記録してログに出します。変換の成否は式だけで決まる
   * ため、従来の方式と違い、失敗の記録を取り消す場面はありません。
   *
   * @param expression 評価する式
   * @param bindKeys 評価器のスコープへ載せる名前
   * @returns evaluator 準備結果
   */
  private static prepareInterpretedEvaluator(
    expression: string,
    bindKeys: string[],
  ): ExpressionEvaluatorSetup {
    try {
      const compiled = ExpressionInterpreter.compile(expression);
      return {bindKeys, evaluator: null, compileFailed: false, compiled};
    } catch (error) {
      Log.error('[Haori]', 'Failed to compile expression:', expression, error);
      this.compileFailedExpressions.add(expression);
      return {bindKeys, evaluator: null, compileFailed: true};
    }
  }

  /**
   * ReferenceError から未宣言識別子名を抽出します。
   *
   * @param error 発生した ReferenceError
   * @returns 識別子名。抽出できない場合は null
   */
  private static extractMissingIdentifier(
    error: ReferenceError,
  ): string | null {
    const message = String(error.message || '');
    const match = message.match(/^([A-Za-z_$][A-Za-z0-9_$]*) is not defined$/);
    return match?.[1] || null;
  }

  /**
   * 未宣言識別子を undefined バインドとして補完可能かを返します。
   *
   * @param identifier 識別子名
   * @param bindedValues 現在のバインド値
   * @returns 補完可能なら true
   */
  private static canRecoverMissingIdentifier(
    identifier: string,
    bindedValues: Record<string, unknown>,
  ): boolean {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(identifier)) {
      return false;
    }
    return (
      bindedValues[identifier] === undefined && !(identifier in bindedValues)
    );
  }

  /**
   * 未宣言識別子の補完を試みてよい式かを返します。
   *
   * @param expression 評価する式
   * @returns 補完を試みてよい場合は true
   */
  private static canAttemptMissingIdentifierRecovery(
    expression: string,
  ): boolean {
    return (
      expression.includes('?.') ||
      expression.includes('??') ||
      expression.includes('||') ||
      expression.includes('&&')
    );
  }

  /**
   * 式にevalや危険な構文が含まれているかチェックします。
   *
   * @param expression チェック対象の式文字列
   * @return 危険なパターンが含まれている場合はtrue
   */
  protected static containsDangerousPatterns(expression: string): boolean {
    if (!this.hasAllowedSyntax(expression)) {
      return true;
    }
    const dangerousPatterns = [
      /\beval\s*\(/, // eval(...)
      /\barguments\s*\[/, // arguments[...]
      /\barguments\s*\./, // arguments.xxx
    ];
    return dangerousPatterns.some(pattern => pattern.test(expression));
  }

  /**
   * 式の中で使用されている「使用できないキーワード」を検出します。
   * 文字列リテラルやプロパティ名は対象外とするため、トークナイザを用いて
   * 識別子トークンのみを判定します。エラー時のヒント表示に使用します。
   *
   * @param expression 検査対象の式
   * @returns 式に現れた使用できないキーワードの一覧（重複なし、出現順）
   */
  private static detectDisallowedKeywords(expression: string): string[] {
    // トークナイザは `;` など式構文外の文字で null を返すため、ここでは独立した
    // 識別子としての出現を正規表現で検出する。直前が単語構成文字・`$`・`.`（プロパティ
    // アクセス）でなく、直後が単語構成文字・`$` でないものだけを対象にする。
    const found: string[] = [];
    this.DISALLOWED_KEYWORDS.forEach(keyword => {
      const pattern = new RegExp(`(^|[^\\w$.])${keyword}(?![\\w$])`);
      if (pattern.test(expression)) {
        found.push(keyword);
      }
    });
    return found;
  }

  /**
   * 許可する式構文かどうかを検証します。
   *
   * 結果は式の文字列だけで決まるため、式ごとに控えます（仕様「評価メカニズム」）。
   * 評価のたびに字句へ分け直すと、同じ式を行の数だけ評価する一覧で時間がかさみます。
   *
   * @param expression 検証対象の式
   * @returns 許可する構文であればtrue
   */
  private static hasAllowedSyntax(expression: string): boolean {
    const cached = this.ALLOWED_SYNTAX_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const allowed = this.checkAllowedSyntax(expression);
    this.ALLOWED_SYNTAX_CACHE.set(expression, allowed);
    return allowed;
  }

  /**
   * 許可する式構文かどうかを、字句に分けて検証します（`hasAllowedSyntax()` の本体）。
   *
   * @param expression 検証対象の式
   * @returns 許可する構文であればtrue
   */
  private static checkAllowedSyntax(expression: string): boolean {
    const tokens = this.tokenizeExpression(expression);
    if (tokens === null || tokens.length === 0) {
      return false;
    }

    const groups: GroupContext[] = [];
    let previous: ExpressionToken | null = null;

    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      const next = tokens[index + 1] || null;

      const activeGroup = groups[groups.length - 1] || null;
      const beforePrevious = tokens[index - 2] || null;
      const thirdPrevious = tokens[index - 3] || null;

      if (
        this.startsObjectKey(
          activeGroup,
          previous,
          beforePrevious,
          thirdPrevious,
        )
      ) {
        if (token.value === '[') {
          return false;
        }
        if (
          token.type === 'identifier' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(token.value)
        ) {
          return false;
        }
        if (
          token.type === 'string' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(
            this.decodeStringLiteral(token.value),
          )
        ) {
          return false;
        }
      }

      if (token.type === 'identifier') {
        if (this.DISALLOWED_KEYWORDS.has(token.value)) {
          return false;
        }
        if (this.STRICT_FORBIDDEN_NAMES.includes(token.value)) {
          return false;
        }
        if (
          (previous?.value === '.' || previous?.value === '?.') &&
          this.FORBIDDEN_PROPERTY_NAMES.has(token.value)
        ) {
          return false;
        }
      }

      if (activeGroup === 'member' && token.value !== ']') {
        if (
          token.type === 'string' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(
            this.decodeStringLiteral(token.value),
          )
        ) {
          return false;
        }
      }

      if (token.value === '.' && next?.type !== 'identifier') {
        return false;
      }

      if (
        token.value === '?.' &&
        next?.type !== 'identifier' &&
        next?.value !== '[' &&
        next?.value !== '('
      ) {
        return false;
      }

      switch (token.value) {
        case '(':
          groups.push('paren');
          break;
        case ')': {
          const group = groups.pop();
          if (group !== 'paren') {
            return false;
          }
          break;
        }
        case '[': {
          const group: GroupContext = this.startsMemberAccess(previous)
            ? 'member'
            : 'array';
          groups.push(group);
          break;
        }
        case '{':
          groups.push('object');
          break;
        case ']': {
          const group = groups.pop();
          if (group === undefined) {
            return false;
          }
          break;
        }
        case '}': {
          const group = groups.pop();
          if (group !== 'object') {
            return false;
          }
          break;
        }
      }

      previous = token;
    }

    return groups.length === 0;
  }

  /**
   * 厳密比較の両辺で型が食い違っていないかを診断します。
   *
   * `opt.id === m.material.id` のように `===` の両辺の型が違うと、値が同じでも比較
   * は必ず偽になります。API 由来の数値の `id` とフォームの収集値（文字列）を比べる
   * 宣言で起きやすく、`data-attr-selected` や `data-attr-checked` では「選択や
   * チェックが付かない」という形でしか現れないため原因に辿り着きにくいため、開発
   * モードの診断で名指しできるようにします。
   *
   * 診断するのは `===` だけです。`!==` は型が違えば常に**真**になるため、この診断
   * を呼ぶ条件（評価結果が偽）に当てはまりません。
   *
   * 報告するのは「両辺の型が違う」かつ「緩い比較（`==`）なら真になる」場合だけ
   * です。値そのものが違うなら偽になるのは宣言どおりで、報告する意味がありません。
   * 未解決参照を含む辺は対象外にします（値の無いキーを含む比較は「型が違う」以前に
   * 宣言かデータの問題で、既存の未解決参照の警告が報告します）。単一の厳密比較
   * でない式（論理演算・三項演算・算術演算・別の比較を含む式）も、全体の結果を
   * 厳密比較だけでは決められないため対象外です。
   *
   * @param expression 診断する式
   * @param bindedValues 評価に使うスコープ
   * @returns 食い違っている場合は両辺の型。該当しない場合は null
   */
  public static diagnoseStrictComparison(
    expression: string,
    bindedValues: Record<string, unknown> = {},
  ): {left: string; right: string} | null {
    const split = Expression.splitStrictComparison(expression);
    if (split === null) {
      return null;
    }
    // 各辺は宣言した式ではないため、未解決参照などの診断に記録しない。
    const [left, right] = Expression.withoutDiagnosis(() => [
      Expression.evaluateDetailed(split.left, bindedValues),
      Expression.evaluateDetailed(split.right, bindedValues),
    ]);
    if (left.unresolvedReference || right.unresolvedReference) {
      return null;
    }
    const leftValue = left.value;
    const rightValue = right.value;
    if (typeof leftValue === typeof rightValue) {
      return null;
    }
    if (!Expression.isLooselyEqual(leftValue, rightValue)) {
      return null;
    }
    return {left: typeof leftValue, right: typeof rightValue};
  }

  /**
   * 型をまたいだ緩い比較（`==`）を行います。
   *
   * 厳密比較の診断では「型は違うが値は同じ」を判定する必要があるため、意図して
   * 緩い比較を使います。
   *
   * @param left 左辺の値
   * @param right 右辺の値
   * @returns 緩い比較で等しい場合 true
   */
  private static isLooselyEqual(left: unknown, right: unknown): boolean {
    return (left as never) == (right as never);
  }

  /**
   * 式全体の結果を単一の厳密比較だけでは決められなくなる演算子。
   *
   * 論理演算・三項演算・算術演算・他の比較を含みます。オプショナルチェーン
   * （`?.`）はメンバーアクセスなので含めません。`&&` は「左側が偽なら全体が偽」
   * なので打ち切らず、左側を診断します（`splitStrictComparison()`）。
   */
  private static readonly COMPOSING_OPERATORS: ReadonlySet<string> = new Set([
    '||',
    '?',
    ':',
    '==',
    '!=',
    '>=',
    '<=',
    '>',
    '<',
    '=>',
    ',',
    '!',
    '+',
    '-',
    '*',
    '/',
    '%',
    '...',
  ]);

  /**
   * 式を単一の厳密比較として左辺と右辺へ分割します。
   *
   * 括弧・配列・オブジェクトの内側は対象にしません（入れ子の比較は全体の結果を
   * 決めないため）。`式 && 追加` の形は、`&&` の左側が偽なら全体が偽になるので、
   * 左側だけを診断します（`data-attr-selected="{{a === b && 'selected'}}"` の
   * 書き方に対応するため）。
   *
   * @param expression 対象の式
   * @returns 左辺と右辺。単一の厳密比較でない場合は null
   */
  private static splitStrictComparison(
    expression: string,
  ): {left: string; right: string} | null {
    const cached = Expression.strictComparisonSplits.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const split = Expression.computeStrictComparisonSplit(expression);
    Expression.strictComparisonSplits.set(expression, split);
    return split;
  }

  /**
   * 分割結果の記憶。式のテキストだけで決まるため、開発モードの診断が再評価ごとに
   * 分解し直さないよう覚えておきます（診断は評価結果が偽になるたびに走るため、
   * 大きな一覧では宣言の数だけ分解が繰り返されます）。
   */
  private static readonly strictComparisonSplits = new Map<
    string,
    {left: string; right: string} | null
  >();

  /**
   * 式を単一の厳密比較として分割します（記憶しない実体）。
   *
   * @param expression 対象の式
   * @returns 左辺と右辺。単一の厳密比較でない場合は null
   */
  private static computeStrictComparisonSplit(
    expression: string,
  ): {left: string; right: string} | null {
    const tokens = Expression.tokenizeExpression(expression);
    if (tokens === null) {
      return null;
    }
    let depth = 0;
    let comparison: ExpressionToken | null = null;
    for (const token of tokens) {
      if (token.type !== 'operator') {
        continue;
      }
      if (token.value === '(' || token.value === '[' || token.value === '{') {
        depth += 1;
        continue;
      }
      if (token.value === ')' || token.value === ']' || token.value === '}') {
        depth -= 1;
        continue;
      }
      if (depth !== 0) {
        continue;
      }
      if (token.value === '&&') {
        // 左側が偽なら全体が偽になるため、左側だけを診断する。
        return Expression.splitStrictComparison(
          expression.slice(0, token.position),
        );
      }
      if (token.value === '===') {
        if (comparison !== null) {
          return null;
        }
        comparison = token;
        continue;
      }
      if (Expression.COMPOSING_OPERATORS.has(token.value)) {
        return null;
      }
    }
    if (comparison === null) {
      return null;
    }
    const left = expression.slice(0, comparison.position).trim();
    const right = expression
      .slice(comparison.position + comparison.value.length)
      .trim();
    if (left === '' || right === '') {
      return null;
    }
    return {left, right};
  }

  /**
   * 式をトークン列に分解します。
   *
   * @param expression 評価前に検証する式
   * @returns 分解結果。未対応構文を含む場合はnull
   */
  private static tokenizeExpression(
    expression: string,
  ): ExpressionToken[] | null {
    const tokens: ExpressionToken[] = [];
    const operators = [
      '===',
      '!==',
      '...',
      '?.',
      '&&',
      '||',
      '>=',
      '<=',
      '==',
      '!=',
      '=>',
    ];
    const singleCharacters = new Set([
      '(',
      ')',
      '{',
      '}',
      '[',
      ']',
      '.',
      ',',
      '?',
      ':',
      '+',
      '-',
      '*',
      '/',
      '%',
      '!',
      '>',
      '<',
    ]);
    let index = 0;

    while (index < expression.length) {
      const current = expression[index];

      if (/\s/.test(current)) {
        index += 1;
        continue;
      }

      if (
        current === '/' &&
        (expression[index + 1] === '/' || expression[index + 1] === '*')
      ) {
        return null;
      }

      if (current === '/' && this.startsRegexpLiteral(tokens)) {
        const regexpToken = this.readRegexpToken(expression, index);
        if (regexpToken === null) {
          return null;
        }
        tokens.push(regexpToken.token);
        index = regexpToken.nextIndex;
        continue;
      }

      if (current === '"' || current === "'") {
        const stringToken = this.readStringToken(expression, index);
        if (stringToken === null) {
          return null;
        }
        tokens.push(stringToken.token);
        index = stringToken.nextIndex;
        continue;
      }

      const operator = operators.find(item =>
        expression.startsWith(item, index),
      );
      if (operator) {
        tokens.push({type: 'operator', value: operator, position: index});
        index += operator.length;
        continue;
      }

      if (/[0-9]/.test(current)) {
        const numberToken = this.readNumberToken(expression, index);
        tokens.push(numberToken.token);
        index = numberToken.nextIndex;
        continue;
      }

      if (/[A-Za-z_$]/.test(current)) {
        const identifierToken = this.readIdentifierToken(expression, index);
        tokens.push(identifierToken.token);
        index = identifierToken.nextIndex;
        continue;
      }

      if (singleCharacters.has(current)) {
        tokens.push({type: 'operator', value: current, position: index});
        index += 1;
        continue;
      }

      return null;
    }

    return tokens;
  }

  /**
   * `/` が正規表現リテラルの開始かどうかを判定します。
   *
   * 正規表現リテラルは「値が来る位置」にだけ現れます。直前が値（識別子・数値・
   * 文字列・正規表現リテラル）またはグループの閉じ（`)` / `]` / `}`）であれば、
   * その `/` は除算演算子です（仕様「正規表現リテラル」の「`/` が正規表現
   * リテラルの開始になるのは、値が来る位置に限られます」）。
   *
   * 後置の `++` / `--` も値を返すため除算です。トークン列は空白を落としているので
   * `a++ /` と `a + + /` を区別できませんが、除算へ倒せば従来どおり評価でき、
   * 中身も通常のトークンとして検証されます（リテラルへ倒すと検証を飛ばした本体を
   * JavaScript が除算として実行し得るため、安全側は除算です）。
   *
   * @param tokens ここまでに読み取ったトークン列
   * @returns 正規表現リテラルの開始であれば true
   */
  private static startsRegexpLiteral(tokens: ExpressionToken[]): boolean {
    const previous = tokens[tokens.length - 1];
    if (previous === undefined) {
      return true;
    }
    if (previous.type !== 'operator') {
      return false;
    }
    if (
      previous.value === ')' ||
      previous.value === ']' ||
      previous.value === '}'
    ) {
      return false;
    }
    const beforePrevious = tokens[tokens.length - 2];
    return !(
      (previous.value === '+' || previous.value === '-') &&
      beforePrevious?.value === previous.value
    );
  }

  /**
   * 正規表現リテラルを読み取ります。
   *
   * 本体は `\` エスケープと `[…]` 文字クラスを追跡して終端の `/` を探します。
   * 文字クラスの中の `/` は終端になりません（仕様「正規表現リテラル」の
   * 「文字クラスの中の `/` は終端になりません」）。終端に続く英字はフラグです。
   *
   * **本体の改行は判定しません。** 改行を含む正規表現リテラルは JavaScript の
   * 構文として不正なので、読み取りを打ち切っても打ち切らなくても式は評価できず
   * （打ち切れば許可構文の検証で、読み切ればコンパイルで失敗する）、観測できる
   * 差がありません。
   *
   * @param expression 式全体
   * @param start 開始位置（`/` の位置）
   * @returns トークンと次の位置。終端の `/` が無い場合は null
   */
  private static readRegexpToken(
    expression: string,
    start: number,
  ): {token: ExpressionToken; nextIndex: number} | null {
    let index = start + 1;
    /** 文字クラス（`[…]`）の内側かどうか */
    let inCharacterClass = false;

    while (index < expression.length) {
      const current = expression[index];
      if (current === '\\') {
        // エスケープされた文字は、終端（`\/`）にも文字クラスの境界（`\[`）にも
        // ならないため 1 文字まとめて読み飛ばす。
        index += 2;
        continue;
      }
      if (current === '[') {
        inCharacterClass = true;
      } else if (current === ']') {
        inCharacterClass = false;
      } else if (current === '/' && !inCharacterClass) {
        index += 1;
        // フラグまでを 1 個のトークンに含める。切り離すとフラグが識別子トークンに
        // なり、`getFreeIdentifiers()` が式の参照名として報告してしまう。
        while (
          index < expression.length &&
          /[A-Za-z]/.test(expression[index])
        ) {
          index += 1;
        }
        return {
          token: {
            type: 'regexp',
            value: expression.slice(start, index),
            position: start,
          },
          nextIndex: index,
        };
      }
      index += 1;
    }

    // 終端の `/` が無い場合。式は許可構文の検証でも拒否されるため、ここを
    // トークンとして返しても評価結果は変わらないが、読み取りに失敗したことを
    // 呼び出し側へ伝える経路として null を返す。
    return null;
  }

  /**
   * 文字列リテラルを読み取ります。
   *
   * @param expression 式全体
   * @param start 開始位置
   * @returns トークンと次の位置
   */
  private static readStringToken(
    expression: string,
    start: number,
  ): {token: ExpressionToken; nextIndex: number} | null {
    const quote = expression[start];
    let index = start + 1;

    while (index < expression.length) {
      const current = expression[index];
      if (current === '\\') {
        index += 2;
        continue;
      }
      if (current === quote) {
        return {
          token: {
            type: 'string',
            value: expression.slice(start, index + 1),
            position: start,
          },
          nextIndex: index + 1,
        };
      }
      index += 1;
    }

    return null;
  }

  /**
   * 数値リテラルを読み取ります。
   *
   * @param expression 式全体
   * @param start 開始位置
   * @returns トークンと次の位置
   */
  private static readNumberToken(
    expression: string,
    start: number,
  ): {token: ExpressionToken; nextIndex: number} {
    let index = start;
    while (index < expression.length && /[0-9_]/.test(expression[index])) {
      index += 1;
    }
    if (expression[index] === '.') {
      index += 1;
      while (index < expression.length && /[0-9_]/.test(expression[index])) {
        index += 1;
      }
    }
    return {
      token: {
        type: 'number',
        value: expression.slice(start, index),
        position: start,
      },
      nextIndex: index,
    };
  }

  /**
   * 識別子を読み取ります。
   *
   * @param expression 式全体
   * @param start 開始位置
   * @returns トークンと次の位置
   */
  private static readIdentifierToken(
    expression: string,
    start: number,
  ): {token: ExpressionToken; nextIndex: number} {
    let index = start;
    while (
      index < expression.length &&
      /[A-Za-z0-9_$]/.test(expression[index])
    ) {
      index += 1;
    }
    return {
      token: {
        type: 'identifier',
        value: expression.slice(start, index),
        position: start,
      },
      nextIndex: index,
    };
  }

  /**
   * 角括弧がメンバーアクセスかどうかを判定します。
   *
   * 文字列リテラルも基点に含めます。含めないと `""["constructor"]` の `[` を配列
   * リテラルの開始と誤って分類し、メンバーアクセスに対する禁止プロパティ名の検証
   * （`hasAllowedSyntax()`）を素通りして `String` へ到達できてしまいます。
   * 正規表現リテラルも同じ理由で基点に含めます（`/a/["constructor"]`）。
   *
   * @param previous 直前のトークン
   * @returns メンバーアクセスであればtrue
   */
  private static startsMemberAccess(previous: ExpressionToken | null): boolean {
    if (previous === null) {
      return false;
    }
    if (
      previous.type === 'identifier' ||
      previous.type === 'number' ||
      previous.type === 'string' ||
      previous.type === 'regexp'
    ) {
      return true;
    }
    return (
      previous.value === ')' ||
      previous.value === ']' ||
      previous.value === '?.'
    );
  }

  /**
   * object literal 内で次のトークンがキー位置かどうかを判定します。
   *
   * @param activeGroup 現在のグループ種別
   * @param previous 直前のトークン
   * @returns object literal のキー位置であれば true
   */
  private static startsObjectKey(
    activeGroup: GroupContext | null,
    previous: ExpressionToken | null,
    beforePrevious: ExpressionToken | null,
    thirdPrevious: ExpressionToken | null,
  ): boolean {
    if (activeGroup !== 'object') {
      return false;
    }
    if (previous?.value === '{' || previous?.value === ',') {
      return true;
    }

    if (
      previous?.type === 'identifier' &&
      this.OBJECT_PROPERTY_MODIFIERS.has(previous.value) &&
      (beforePrevious?.value === '{' || beforePrevious?.value === ',')
    ) {
      return true;
    }

    if (previous?.value !== '*') {
      return false;
    }

    if (beforePrevious?.value === '{' || beforePrevious?.value === ',') {
      return true;
    }

    return (
      beforePrevious?.type === 'identifier' &&
      beforePrevious.value === 'async' &&
      (thirdPrevious?.value === '{' || thirdPrevious?.value === ',')
    );
  }

  /**
   * 文字列リテラルをプレーン文字列へ変換します。
   *
   * @param literal 文字列リテラル
   * @returns デコード後の文字列
   */
  private static decodeStringLiteral(literal: string): string {
    return literal
      .slice(1, -1)
      .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, code: string) =>
        String.fromCodePoint(parseInt(code, 16)),
      )
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, code: string) =>
        String.fromCharCode(parseInt(code, 16)),
      )
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, code: string) =>
        String.fromCharCode(parseInt(code, 16)),
      )
      .replace(/\\(["'\\bfnrtv0])/g, (_, escaped: string) => {
        switch (escaped) {
          case 'b':
            return '\b';
          case 'f':
            return '\f';
          case 'n':
            return '\n';
          case 'r':
            return '\r';
          case 't':
            return '\t';
          case 'v':
            return '\v';
          case '0':
            return '\0';
          default:
            return escaped;
        }
      });
  }

  /**
   * この仕組みで作ったラップ済みの値。再ラップの判定に使います。
   *
   * 弱参照なので、値が使われなくなれば一緒に回収されます。
   */
  private static readonly WRAPPED_VALUES = new WeakSet<object>();

  /**
   * 危険なプロパティアクセスを防ぐために値を再帰的にラップします。
   *
   * **ラップは冪等です。** すでにこの仕組みでラップした値は、新しい層を重ねずに
   * そのまま返します（仕様「評価メカニズム」の「すでにこの仕組みでラップした値を
   * もう一度ラップの対象にしたときは、同じ Proxy をそのまま返します」）。式の
   * 評価結果はラップ済みの値なので、それが何らかの経路でバインドデータへ入ると
   * 次の評価で層が 1 つ増えます。層が増えるとプロパティアクセス 1 回あたりの
   * トラップ通過数が層の数だけ増え、操作を重ねるほど再評価が遅くなります。
   * 遮断の内容は層の数によらないため、重ねる意味はありません。
   *
   * @param value ラップ対象の値
   * @param cache 既存Proxyのキャッシュ
   * @returns ラップ済みの値
   */
  private static wrapBoundValue(
    value: unknown,
    cache: WeakMap<object, unknown>,
  ): unknown {
    if (!this.shouldWrapValue(value)) {
      return value;
    }

    const target = value as object;
    if (this.WRAPPED_VALUES.has(target)) {
      return target;
    }
    const cachedValue = cache.get(target);
    if (cachedValue !== undefined) {
      return cachedValue;
    }

    const proxy = new Proxy(target, {
      get: (currentTarget, property, receiver) => {
        if (
          typeof property === 'string' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(property)
        ) {
          return undefined;
        }
        const result = Reflect.get(currentTarget, property, receiver);
        if (typeof property === 'symbol') {
          return result;
        }
        return this.wrapBoundValue(result, cache);
      },
      has: (currentTarget, property) => {
        if (
          typeof property === 'string' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(property)
        ) {
          return false;
        }
        return Reflect.has(currentTarget, property);
      },
      getOwnPropertyDescriptor: (currentTarget, property) => {
        if (
          typeof property === 'string' &&
          this.FORBIDDEN_PROPERTY_NAMES.has(property)
        ) {
          return undefined;
        }
        return Reflect.getOwnPropertyDescriptor(currentTarget, property);
      },
      apply: (currentTarget, thisArg, argArray) => {
        const result = Reflect.apply(
          currentTarget as (...args: unknown[]) => unknown,
          thisArg,
          argArray,
        );
        if (this.isIteratorLike(result)) {
          return result;
        }
        return this.wrapBoundValue(result, cache);
      },
      construct: (currentTarget, argArray, newTarget) => {
        return this.wrapBoundValue(
          Reflect.construct(
            currentTarget as new (...args: unknown[]) => object,
            argArray,
            newTarget,
          ),
          cache,
        ) as object;
      },
    });

    this.WRAPPED_VALUES.add(proxy);
    cache.set(target, proxy);
    return proxy;
  }

  /**
   * Proxy ラップ対象の値かどうかを判定します。
   *
   * @param value 判定対象
   * @returns ラップ対象であればtrue
   */
  private static shouldWrapValue(value: unknown): value is object {
    if (typeof value === 'function') {
      return true;
    }
    if (value === null || typeof value !== 'object') {
      return false;
    }
    if (Array.isArray(value)) {
      return true;
    }

    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  /**
   * 評価中のみ prototype 系プロパティへの生アクセスを抑止します。
   *
   * @param callback 実行する処理
   * @returns 処理結果
   */
  private static withBlockedPropertyAccess<T>(callback: () => T): T {
    const blockedDescriptors = [
      {target: Object.prototype, property: 'constructor'},
      {target: Function.prototype, property: 'constructor'},
      {target: Object.prototype, property: '__proto__'},
    ] as const;
    const originals = blockedDescriptors
      .map(item => ({
        ...item,
        descriptor: Object.getOwnPropertyDescriptor(item.target, item.property),
      }))
      .filter(item => item.descriptor?.configurable === true);

    originals.forEach(({target, property}) => {
      Object.defineProperty(target, property, {
        configurable: true,
        enumerable: false,
        get: () => undefined,
        set: () => undefined,
      });
    });

    try {
      return callback();
    } finally {
      originals.forEach(({target, property, descriptor}) => {
        if (descriptor !== undefined) {
          Object.defineProperty(target, property, descriptor);
        }
      });
    }
  }

  /**
   * イテレータ互換オブジェクトかどうかを判定します。
   *
   * @param value 判定対象
   * @returns イテレータ互換であればtrue
   */
  private static isIteratorLike(value: unknown): boolean {
    if (value === null || typeof value !== 'object') {
      return false;
    }

    return typeof (value as Iterator<unknown>).next === 'function';
  }

  /**
   * トップレベルのバインド識別子に拒否対象名が含まれていないかを判定します。
   * ネストしたオブジェクトのプロパティ名は識別子として評価されないため、ここでは拒否しません。
   *
   * @param obj チェック対象のオブジェクト
   * @return 禁止識別子が含まれていればtrue
   */
  protected static containsForbiddenKeys(obj: unknown): boolean {
    return this.collectForbiddenKeys(obj).length > 0;
  }

  /**
   * トップレベルのバインドキーのうち、拒否対象名（実行系・プロトタイプ脱出名など、
   * 明示バインドでも許可しない名前）を列挙します。ネストしたオブジェクトのプロパティ名は
   * 識別子として評価されないため対象外です。
   *
   * @param obj チェック対象のオブジェクト
   * @return 拒否対象のトップレベルキー名の配列
   */
  protected static collectForbiddenKeys(obj: unknown): string[] {
    if (!obj || typeof obj !== 'object') {
      return [];
    }
    return Object.keys(obj as object).filter(key =>
      this.FORBIDDEN_BINDING_NAMES.has(key),
    );
  }

  /**
   * 式が値として参照し得る名前を返します。
   *
   * プロパティアクセスの右辺（`foo.bar` の `bar`）を除いた識別子をすべて返します。
   * オブジェクトリテラルのキーやアロー関数の引数も含みますが、余分に含んでも
   * 調べる値が増えるだけです。重複も除きません（2 回目は検査結果のキャッシュで
   * 済みます）。
   *
   * 字句に分けられない式は空配列を返しますが、そうした式は危険値の検査より前に
   * 許可構文の検証（`hasAllowedSyntax()`）で拒否されるため、ここへは来ません。
   *
   * @param expression 評価対象の式
   * @returns 名前の一覧
   */
  private static getReferencedNames(expression: string): readonly string[] {
    const cached = this.REFERENCED_NAME_CACHE.get(expression);
    if (cached !== undefined) {
      return cached;
    }
    const tokens = this.tokenizeExpression(expression);
    const names: string[] = [];
    let previous: ExpressionToken | null = null;
    for (const token of tokens ?? []) {
      const isProperty = previous?.value === '.' || previous?.value === '?.';
      if (token.type === 'identifier' && !isProperty) {
        names.push(token.value);
      }
      previous = token;
    }
    this.REFERENCED_NAME_CACHE.set(expression, names);
    return names;
  }

  /**
   * 式が参照する名前の値に、危険値が含まれていないかを判定します。
   *
   * @param bindedValues バインドされた値のオブジェクト
   * @param referencedNames 式が参照する名前。null はスコープ全体を調べる
   * @returns 危険値が含まれていれば true
   */
  private static containsForbiddenReferencedValues(
    bindedValues: Record<string, unknown>,
    referencedNames: readonly string[] | null,
  ): boolean {
    const forbiddenBindingValues = this.getForbiddenBindingValueSet();
    const seen = new WeakSet<object>();
    if (referencedNames === null) {
      return this.containsForbiddenBindingValues(
        bindedValues,
        seen,
        forbiddenBindingValues,
      );
    }
    // バインドに無い名前（プロトタイプの名前を含む）は、危険な値を返さないため
    // 区別せずに調べる。
    for (const name of referencedNames) {
      const value = bindedValues[name];
      if (typeof value === 'function') {
        if (forbiddenBindingValues.has(value)) {
          return true;
        }
        continue;
      }
      if (
        this.containsForbiddenBindingValues(value, seen, forbiddenBindingValues)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * バインド値に危険なホストオブジェクトやグローバル関数が含まれていないかを再帰的に判定します。
   *
   * 循環参照は、たどっている途中の祖先へ戻った時点で打ち切ります。打ち切った
   * 部分木の「含まない」は、祖先のほかの子を調べ終えるまで確定しないため
   * キャッシュしません（A→B→A で A だけが危険値を持つ場合、B を「含まない」と
   * 控えると、B を起点にした検査が A の危険値を見逃します）。
   *
   * @param obj チェック対象の値
   * @param seen 循環参照検出用の訪問済み集合
   * @param forbiddenValues 危険値の集合。省略すると組み立てる。再帰呼び出しでは
   *   作り直さないよう、組み立てた集合を引き回す
   * @param cut 打ち切りの記録。部分木で打ち切りが起きたら `cut` を true にする
   * @return 危険値が含まれていればtrue
   */
  protected static containsForbiddenBindingValues(
    obj: unknown,
    seen: WeakSet<object> = new WeakSet<object>(),
    forbiddenValues?: ReadonlySet<unknown>,
    cut?: {cut: boolean},
  ): boolean {
    if (!obj || typeof obj !== 'object') {
      return false;
    }
    const forbiddenBindingValues =
      forbiddenValues ?? this.getForbiddenBindingValueSet();

    const cached = this.forbiddenBindingValueCache.get(obj as object);
    if (cached !== undefined) {
      return cached;
    }

    if (seen.has(obj as object)) {
      if (cut) {
        cut.cut = true;
      }
      return false;
    }
    seen.add(obj as object);

    if (
      forbiddenBindingValues.has(obj) ||
      this.isForbiddenStorage(obj as object)
    ) {
      this.forbiddenBindingValueCache.set(obj as object, true);
      return true;
    }

    const subtree = {cut: false};
    for (const value of Object.values(obj as Record<string, unknown>)) {
      if (typeof value === 'function') {
        if (forbiddenBindingValues.has(value)) {
          this.forbiddenBindingValueCache.set(obj as object, true);
          return true;
        }
        continue;
      }
      if (
        this.containsForbiddenBindingValues(
          value,
          seen,
          forbiddenBindingValues,
          subtree,
        )
      ) {
        this.forbiddenBindingValueCache.set(obj as object, true);
        return true;
      }
    }

    if (subtree.cut) {
      if (cut) {
        cut.cut = true;
      }
      return false;
    }
    this.forbiddenBindingValueCache.set(obj as object, false);
    return false;
  }
}
