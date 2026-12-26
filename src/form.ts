/**
 * @fileoverview フォーム双方向バインディング
 *
 * フォームと入力要素の双方向バインディングを実現します。
 */

import Core from './core';
import Dev from './dev';
import Enhance from './enhance';
import Env from './env';
import Expression from './expression';
import Fragment, {ElementFragment} from './fragment';
import type {ValueChangeOrigin} from './fragment';
import Haori from './haori';
import Log from './log';
import Queue from './queue';

/** `data-validity` のメッセージを省略したときの既定文言 */
const DEFAULT_VALIDITY_MESSAGE = '入力内容を確認してください';

type FormHaoriApi = Pick<typeof Haori, 'addErrorMessage' | 'clearMessages'>;

const FORM_HAORI_METHOD_NAMES = ['addErrorMessage', 'clearMessages'] as const;

/** 自動生成した DOM の `name` であることを示す内部マーカー属性名 */
const GENERATED_GROUP_NAME_MARKER = 'data-haori-group-name';

/**
 * リセットの要求より後に編集された入力欄の DOM の状態。
 *
 * ネイティブの `form.reset()` を挟んでも編集を残すために控えます
 * （`Form.collectEditsAfter()` を参照）。値・チェック状態・複数選択のいずれか 1 つを
 * 持ちます。
 */
interface EditedValueSnapshot {
  /** 対象の入力エレメント */
  readonly element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  /** テキスト系・単一選択の値 */
  readonly value?: string;
  /** checkbox / radio のチェック状態 */
  readonly checked?: boolean;
  /** `<select multiple>` の選択済みの値 */
  readonly selected?: readonly string[];
}

/**
 * Form から利用する Haori API を解決します。
 * window.Haori が差し替えられている場合はそちらを優先します。
 *
 * @returns Form が使用する Haori API。
 */
function resolveFormHaoriApi(): FormHaoriApi {
  const scope = globalThis as typeof globalThis & {
    window?: Window & {Haori?: unknown};
  };
  const candidate = scope.window?.Haori;
  const hasRequiredMethods = FORM_HAORI_METHOD_NAMES.every(
    methodName =>
      typeof (candidate as Record<string, unknown> | undefined)?.[
        methodName
      ] === 'function',
  );
  return hasRequiredMethods ? (candidate as FormHaoriApi) : Haori;
}

/**
 * Formクラスは、フォームの双方向バインディングを提供します。
 * 入力要素の値をフォームにバインドし、フォームのバインド値を入力要素に反映します。
 */
export default class Form {
  /**
   * 初期 `data-bind` からの入力欄復元を適用済みのフォーム要素。
   *
   * 復元は「そのフォームを初めてスキャンしたとき」の一度だけ行います。再スキャン
   * （`data-if` の表示切替など）で繰り返すと、利用者が編集した入力欄を初期値へ
   * 巻き戻してしまうためです。
   */
  private static readonly INITIAL_RESTORED_FORMS = new WeakSet<HTMLElement>();

  /**
   * `data-form-arg` のキーを祖先から流し込んだ最後の内容（JSON 文字列）。
   *
   * 祖先のバインド更新は、当該キーの値が実際に変わったときだけ入力欄へ反映します。
   * 変わっていない更新（同じ祖先の別キーの更新など）でも反映すると、利用者が
   * 確定した編集を同じ値で上書きし直して巻き戻してしまうためです。
   */
  private static readonly LAST_ANCESTOR_ARG_VALUES = new WeakMap<
    HTMLElement,
    string
  >();

  /**
   * フォーム内にある入力エレメントの値をオブジェクトとして取得します。
   * data-form-object属性があると、そのエレメント内の値はオブジェクトとして処理されます。
   * 入力エレメントにdata-form-list属性があると、そのエレメントの値はリストとして処理されます。
   * 入力エレメント以外にdata-form-list属性があると、そのエレメントの値はオブジェクトのリストとして処理されます。
   *
   * @param form フォームのElementFragment
   */
  public static getValues(form: ElementFragment): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    // `data-if-false` で除外したキーを階層ごとに控える（重ね合わせで土台の値を
    // 復活させないため。`Form.mergeCollectedValues()` を参照）。
    const excluded = new Set<string>();
    Form.getPartValues(form, values, null, excluded);
    Form.registerCollectedExcludedKeys(values, excluded);
    return values;
  }

  /**
   * 入力エレメントから収集する値を解決します。
   *
   * `input[type=file]` は選択されたファイルを File オブジェクトとして返します
   * （内部値は `C:\fakepath\...` の擬似パス文字列にしかならず送信に使えないため、
   * DOM の `files` から直接取得する）。`multiple` 指定時は File の配列、単一選択時は
   * File または未選択を表す null を返します。それ以外の要素は内部値を返します。
   *
   * 値を持つ入力（テキスト系 input / `type="hidden"` / textarea / select）は DOM の値を
   * 読んで返します（`ElementFragment.getValueForCollection()`）。外部ライブラリや
   * ブラウザの自動入力はイベントを伴わずに `element.value` へ代入するため、内部値
   * だけを見ると画面に見えている値が収集から欠落します。収集は読み取りに徹し、
   * 内部値は書き換えません（理由は同メソッドのコメントを参照）。
   *
   * @param fragment 対象のElementFragment
   * @returns 収集する値
   */
  private static resolveCollectedValue(fragment: ElementFragment): unknown {
    const element = fragment.getTarget();
    if (Form.isFileInput(fragment)) {
      const input = element as HTMLInputElement;
      const files = input.files ? Array.from(input.files) : [];
      if (input.multiple) {
        return files;
      }
      return files.length > 0 ? files[0] : null;
    }
    // boolean チェックボックスは DOM の checked を真として収集する。内部値は
    // バインドからの書き戻しで先に更新され DOM 反映が Queue 待ちになるなど、
    // DOM と食い違う瞬間があり、そこで収集すると「画面はチェック済みなのに
    // 送信値は false」という見た目と送信値の不一致になる。グループ扱いの
    // チェックボックス・ラジオ（isGroupedCheckable）が DOM を真としているのと
    // 扱いを揃え、チェック状態は常に画面の見たままを送るようにする。
    if (Form.isBooleanCheckbox(fragment)) {
      const input = element as HTMLInputElement;
      // value="false" は「チェック時に false」を表す反転指定。
      return input.value === 'false' ? !input.checked : input.checked;
    }
    // イベントを伴わない代入（外部ライブラリ・ブラウザの自動入力）も収集する。
    // DOM を読まず内部値を返す条件は getValueForCollection() 側にまとめている。
    return fragment.getValueForCollection();
  }

  /**
   * boolean 値として扱うチェックボックスかどうかを判定します。
   *
   * `value="true"` は「チェック時に `true`」、`value="false"` は「チェック時に
   * `false`」を表す単一の真偽値入力で、同名グループとしては扱いません。
   *
   * @param fragment 対象フラグメント
   * @returns boolean チェックボックスの場合 true
   */
  private static isBooleanCheckbox(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    return (
      element instanceof HTMLInputElement &&
      element.type === 'checkbox' &&
      (element.value === 'true' || element.value === 'false')
    );
  }

  /** ラジオグループのスコープへ割り当てた識別番号 */
  private static readonly GROUP_SCOPE_IDS = new WeakMap<
    ElementFragment,
    number
  >();

  /** ラジオグループのスコープ識別番号の連番 */
  private static groupScopeSequence = 0;

  /**
   * 入力要素の収集キーを解決します。
   *
   * `data-form-name` があればそれを収集キーとし、無ければ `name` 属性を使います。
   * ラジオボタンのように DOM の `name` がグループ化の意味を持つ場合に、収集キーと
   * DOM の `name` を分けるために使います。
   *
   * @param fragment 対象フラグメント
   * @returns 収集キー。どちらも無い場合は null
   */
  public static resolveFieldName(fragment: ElementFragment): unknown {
    const declared = fragment.getAttribute(`${Env.prefix}form-name`);
    if (declared) {
      return declared;
    }
    return fragment.getAttribute('name');
  }

  /**
   * 行の入力欄のうち、新しい要素データと値が食い違う収集キーに属するものだけ、
   * ユーザー編集の印を解除します。
   *
   * 行への `data-{event}-copy` で使います。コピーが優先するのは**コピーしたキー**
   * なので（仕様「編集可能な行への書き込み」）、行の印を丸ごと解除すると、コピー
   * していないキーの編集まで宣言バインドの評価結果へ明け渡してしまいます。評価が
   * 要素データと食い違う構成（数値の `id` と文字列の収集値を厳密比較する
   * `data-attr-selected` など）では、その欄の確定した編集が静かに消えます。
   *
   * 判定は**行の収集値と新しい要素データの突き合わせ**で行います。コピーしたキーは
   * 値が変わるため食い違い、コピーしていないキーは編集がすでに要素データへ確定して
   * いるため一致します。要素データが変わらない書き戻し（入力欄の状態が要素データへ
   * 確定していない構成）でも、画面と食い違うキーだけが対象になります。
   *
   * @param row 行のフラグメント
   * @param item 新しい要素データ
   * @returns 戻り値はありません。
   */
  public static clearRowUserEditMarksForChangedKeys(
    row: ElementFragment,
    item: Record<string, unknown>,
  ): void {
    const collected = Form.getValues(row);
    const changed = new Set<string>();
    for (const key of new Set([
      ...Object.keys(collected),
      ...Object.keys(item),
    ])) {
      if (!Form.isSameCollectedValue(collected[key], item[key])) {
        changed.add(key);
      }
    }
    if (changed.size === 0) {
      return;
    }
    Form.clearUserEditMarksForKeys(row, row, changed);
  }

  /**
   * 収集値と要素データの値が同じ内容かどうかを判定します。
   *
   * 直列化できない値（循環参照など）は「違う」と扱います。
   *
   * @param left 比較元の値
   * @param right 比較先の値
   * @returns 同じ内容なら true
   */
  private static isSameCollectedValue(left: unknown, right: unknown): boolean {
    if (left === right) {
      return true;
    }
    try {
      return JSON.stringify(left) === JSON.stringify(right);
    } catch {
      return false;
    }
  }

  /**
   * 指定した収集キーに属する部分木のユーザー編集の印を解除します。
   *
   * @param fragment 走査中のフラグメント
   * @param row 行のフラグメント（収集キーの起点）
   * @param keys 対象の収集キー
   * @returns 戻り値はありません。
   */
  private static clearUserEditMarksForKeys(
    fragment: ElementFragment,
    row: ElementFragment,
    keys: ReadonlySet<string>,
  ): void {
    const key = Form.resolveRowTopLevelKey(fragment, row);
    if (key !== null && keys.has(key)) {
      fragment.clearUserEditMark();
    }
    fragment.getChildElementFragments().forEach(child => {
      Form.clearUserEditMarksForKeys(child, row, keys);
    });
  }

  /**
   * 行の中の要素が属する、収集値の**最上位**キーを返します。
   *
   * 行から要素までの間にある `data-form-object` / `data-form-list` と `name`
   * （`data-form-name`）のうち、行に最も近いものが最上位キーです。
   *
   * @param fragment 対象フラグメント
   * @param row 行のフラグメント
   * @returns 最上位の収集キー。無い場合は null
   */
  private static resolveRowTopLevelKey(
    fragment: ElementFragment,
    row: ElementFragment,
  ): string | null {
    let key: string | null = null;
    let cursor: ElementFragment | null = fragment;
    while (cursor !== null && cursor !== row) {
      const name =
        cursor.getAttribute(`${Env.prefix}form-object`) ||
        cursor.getAttribute(`${Env.prefix}form-list`) ||
        Form.resolveFieldName(cursor);
      if (name !== null && name !== undefined && String(name) !== '') {
        key = String(name);
      }
      cursor = cursor.getParent();
    }
    return key;
  }

  /**
   * `data-form-name` の初期化を行います。
   *
   * 収集キーが空になる指定を開発モードで警告し、ラジオボタンにはグループ用の
   * DOM `name` を生成します。
   *
   * HTML のラジオグループは「同じフォームオーナー内の同名要素」で構成されるため、
   * `data-form-list` の行内で同じ `name` を使うと行をまたいで排他になり、1 行しか
   * 選択を保持できません。収集キーを `data-form-name` で宣言した場合は、DOM の
   * `name` を行ごとにユニークな値へ生成してグループを行単位に分けます。
   *
   * 作者が `name` を書いている場合は尊重して生成しません（行をまたぐグループを
   * 意図している場合があるため）。自動生成した `name` は内部マーカーで区別し、
   * 行の複製で引き継がれたものは作り直します。
   *
   * 処理が不要な場合は Promise を返しません。要素初期化の共通経路から呼ばれるため、
   * 対象外の要素で Promise を挟むと初期化の非同期段数が全要素で増えてしまいます。
   *
   * @param fragment 対象フラグメント
   * @returns 属性設定の Promise。処理が不要な場合は undefined
   */
  public static prepareFormName(
    fragment: ElementFragment,
  ): Promise<void> | void {
    // 大半の要素はここで抜ける（属性マップの参照のみ）。
    if (!fragment.hasAttribute(`${Env.prefix}form-name`)) {
      return;
    }
    const declared = fragment.getAttribute(`${Env.prefix}form-name`);
    if (!declared) {
      // 収集キーが空になる指定は、`name` が無ければその入力が値収集から静かに
      // 外れる。テンプレート式がまだ解決していない場合もここに来るため、開発
      // モードの警告に留める。
      Log.warn(
        'Haori',
        `${Env.prefix}form-name evaluated to an empty key;` +
          ' the field falls back to the name attribute or is not collected.',
        fragment.getTarget(),
      );
      return;
    }
    const element = fragment.getTarget();
    if (!(element instanceof HTMLInputElement) || element.type !== 'radio') {
      return;
    }
    if (
      element.hasAttribute('name') &&
      !element.hasAttribute(GENERATED_GROUP_NAME_MARKER)
    ) {
      return;
    }
    const scope = Form.resolveGroupScope(fragment);
    const generated = `${String(declared)}--haori${Form.resolveGroupScopeId(
      scope,
    )}`;
    if (element.getAttribute('name') === generated) {
      return;
    }
    return fragment
      .setAttribute(GENERATED_GROUP_NAME_MARKER, '')
      .then(() => fragment.setAttribute('name', generated));
  }

  /**
   * ラジオグループのスコープとなるフラグメントを解決します。
   *
   * `data-form-list` のコンテナ直下の要素（= 行）が祖先にあればその行を、無ければ
   * 最近傍のフォーム（`<form>` または `data-form`）をスコープとします。行の外では
   * 通常の HTML と同じくフォーム単位のグループになります。
   *
   * @param fragment 対象フラグメント
   * @returns スコープとなるフラグメント
   */
  private static resolveGroupScope(fragment: ElementFragment): ElementFragment {
    let current = fragment;
    let parent = current.getParent();
    while (parent !== null) {
      if (parent.hasAttribute(`${Env.prefix}form-list`)) {
        return current;
      }
      if (
        parent.getTarget() instanceof HTMLFormElement ||
        parent.hasAttribute(`${Env.prefix}form`)
      ) {
        return parent;
      }
      current = parent;
      parent = parent.getParent();
    }
    return current;
  }

  /**
   * ラジオグループのスコープへ識別番号を割り当てます。
   *
   * @param scope スコープとなるフラグメント
   * @returns スコープの識別番号
   */
  private static resolveGroupScopeId(scope: ElementFragment): number {
    const existing = Form.GROUP_SCOPE_IDS.get(scope);
    if (existing !== undefined) {
      return existing;
    }
    Form.groupScopeSequence += 1;
    Form.GROUP_SCOPE_IDS.set(scope, Form.groupScopeSequence);
    return Form.groupScopeSequence;
  }

  /**
   * 宣言バインドで値・状態が決まり、その評価が解決している入力かどうかを判定します。
   *
   * `data-each` の行へ値を反映するとき、この判定が真の入力は行データで上書きしま
   * せん。上書きすると、直前の再評価で入れた値を収集値（多くは空文字）で潰し、その
   * 空値が次の収集で行データへ焼き付いて以後ずっと空になります（行の中で候補から
   * 選択中の 1 件を引いて hidden へ載せる構成が該当します）。
   *
   * 評価が未解決のときは偽を返し、従来どおり行データを反映します。保存済みレコード
   * からの復元では、候補が届くまで式が解決しないため、ここで宣言バインドを権威に
   * すると復元した値を失います。
   *
   * @param fragment 対象フラグメント
   * @returns 宣言バインドで値・状態が決まり、その評価が解決している場合 true
   */
  private static hasResolvedDeclarativeState(
    fragment: ElementFragment,
  ): boolean {
    if (!Form.isDeclarativeStateBound(fragment)) {
      return false;
    }
    const element = fragment.getTarget();
    if (
      element instanceof HTMLInputElement &&
      (element.type === 'checkbox' || element.type === 'radio')
    ) {
      return Form.isDeclarationResolved(fragment, 'checked');
    }
    if (Form.hasDeclarativeBinding(fragment, 'value')) {
      return Form.isDeclarationResolved(fragment, 'value');
    }
    if (element instanceof HTMLSelectElement) {
      // 選択状態を宣言している `<option>` がすべて解決していれば、選択の権威は
      // option 側にある。1 つでも未解決なら行データへ委ねる。
      for (const option of Array.from(element.options)) {
        const optionFragment = Fragment.get(option);
        if (!(optionFragment instanceof ElementFragment)) {
          continue;
        }
        if (
          Form.hasDeclarativeBinding(optionFragment, 'selected') &&
          !Form.isDeclarationResolved(optionFragment, 'selected')
        ) {
          return false;
        }
      }
      return true;
    }
    return false;
  }

  /**
   * 宣言バインドの評価が解決しているかどうかを判定します。
   *
   * `data-attr-{name}` と `{name}="{{式}}"` のどちらの書き方でも、実際に評価して
   * 未解決参照が無いことを確認します。
   *
   * @param fragment 対象フラグメント
   * @param name 判定する属性名（`value` / `checked` / `selected`）
   * @returns 未解決参照が無い場合 true
   */
  private static isDeclarationResolved(
    fragment: ElementFragment,
    name: string,
  ): boolean {
    for (const attributeName of [`${Env.prefix}attr-${name}`, name]) {
      const evaluation = fragment.getAttributeEvaluation(attributeName);
      if (evaluation === null) {
        continue;
      }
      return !evaluation.hasUnresolvedReference;
    }
    return false;
  }

  /**
   * 値または状態が宣言バインドで決まる入力かどうかを判定します。
   *
   * 属性にテンプレート式を書いた場合、または対応する `data-attr-*` を持つ場合は、
   * その値・状態の権威はバインドの評価結果にあります。値収集側から空で上書きして
   * はいけません。
   *
   * 判定する属性は要素の種類で変わります。checkbox / radio の `value` は送信値で
   * あってチェック状態ではないため、`value` ではなく `checked` を見ます（`value` で
   * 判定すると、送信値をテンプレート式で決めているだけのチェックボックスが解除
   * されなくなり、前の行のチェック状態が残る）。`<select>` は自身の `value` に加えて、
   * 配下の `<option>` が `selected` を宣言している場合も対象とします。
   *
   * @param fragment 対象フラグメント
   * @returns 宣言バインドで値または状態が決まる場合 true
   */
  private static isDeclarativeStateBound(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    if (
      element instanceof HTMLInputElement &&
      (element.type === 'checkbox' || element.type === 'radio')
    ) {
      return Form.hasDeclarativeBinding(fragment, 'checked');
    }
    if (!ElementFragment.isValuePropertyTarget(element)) {
      return false;
    }
    if (Form.hasDeclarativeBinding(fragment, 'value')) {
      return true;
    }
    if (element instanceof HTMLSelectElement) {
      return Form.hasDeclarativeSelectedOption(element);
    }
    return false;
  }

  /**
   * 対象の部分木にある入力欄を、ネイティブのフォームリセットと同じ既定値へ戻します。
   *
   * `<form>` でない要素を初期化する場合に使います。`form.reset()` は「フォームに属する
   * 入力欄」しか戻せないため、以前は対象の要素を一時的な `<form>` へ移して呼び出して
   * いましたが、**要素を DOM から外すとフラグメントと実行時のバインドデータが破棄され**、
   * 同じ操作の後段の書き込みが空のバインドデータを土台にしてしまいます
   * （`data-fetch-bind` で寄せたキーが消える。仕様「`data-{event}-reset`」）。
   * そこで DOM の構造は変えず、HTML 仕様のリセットアルゴリズムと同じ既定値
   * （`defaultValue` / `defaultChecked` / `defaultSelected`）へ戻します。
   *
   * @param root 対象の要素（自身と配下すべてが対象）
   * @return 戻り値はありません。
   */
  private static restoreDefaultValues(root: HTMLElement): void {
    // 対象は値を持つ入力に限る。`<output>` は HTML 仕様のリセット対象だが、値モードを
    // 既定へ戻す手段がスクリプトに無く、Haori は収集もバインドもしないため扱わない。
    const selector = 'input, textarea, select';
    const targets: Element[] = [];
    if (root.matches(selector)) {
      // 入力欄自身を対象に指定した場合（`data-{event}-reset="#入力欄"`）。
      targets.push(root);
    }
    targets.push(...root.querySelectorAll(selector));
    for (const target of targets) {
      if (target instanceof HTMLInputElement) {
        if (target.type === 'checkbox' || target.type === 'radio') {
          target.checked = target.defaultChecked;
        } else if (target.type === 'file') {
          // ファイルの選択はネイティブのリセットでも空になる。
          target.value = '';
        } else {
          target.value = target.defaultValue;
        }
      } else if (target instanceof HTMLTextAreaElement) {
        target.value = target.defaultValue;
      } else if (target instanceof HTMLSelectElement) {
        Form.restoreDefaultSelection(target);
      }
    }
  }

  /**
   * `<select>` の選択状態を既定の選択（`defaultSelected`）へ戻します。
   *
   * 既定の選択が無い単一選択では、ブラウザのリセットと同じく先頭の選択できる
   * `<option>` を選びます（HTML 仕様のリセットアルゴリズム）。
   *
   * @param select 対象の select エレメント
   * @return 戻り値はありません。
   */
  private static restoreDefaultSelection(select: HTMLSelectElement): void {
    const options = Array.from(select.options);
    for (const option of options) {
      option.selected = option.defaultSelected;
    }
    if (!select.multiple && select.selectedIndex < 0) {
      const first = options.find(option => !option.disabled);
      if (first) {
        first.selected = true;
      }
    }
  }

  /**
   * 宣言バインドで値・状態が決まる入力について、DOM 側の値を空へ揃えます。
   *
   * `Form.reset()` から `form.reset()` の直後に呼び出します。評価結果の入れ直しは
   * 呼び出し元の再評価（`Core.evaluateAll`）が行うため、ここでは空へ揃えるだけです。
   *
   * @param fragment 対象フラグメント（配下すべてが対象）
   * @return 戻り値はありません。
   */
  private static clearDeclarativeStateFromDom(fragment: ElementFragment): void {
    if (Form.isDeclarativeStateBound(fragment)) {
      const element = fragment.getTarget();
      if (
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio')
      ) {
        element.checked = false;
      } else if (element instanceof HTMLSelectElement) {
        // 単一選択でも「どれも選ばれていない」状態にできるため、選択を全解除する。
        Array.from(element.options).forEach(option => {
          option.selected = false;
        });
        element.selectedIndex = -1;
      } else if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement
      ) {
        element.value = '';
      }
    }
    fragment.getChildren().forEach(child => {
      if (child instanceof ElementFragment) {
        Form.clearDeclarativeStateFromDom(child);
      }
    });
  }

  /**
   * 指定した属性が宣言バインド（テンプレート式または `data-attr-*`）かどうかを
   * 判定します。
   *
   * @param fragment 対象フラグメント
   * @param name 属性名
   * @returns 宣言バインドの場合 true
   */
  private static hasDeclarativeBinding(
    fragment: ElementFragment,
    name: string,
  ): boolean {
    if (fragment.hasAttribute(`${Env.prefix}attr-${name}`)) {
      return true;
    }
    const raw = fragment.getRawAttribute(name);
    return typeof raw === 'string' && raw.includes('{{');
  }

  /**
   * `<select>` 配下の `<option>` が選択状態を宣言バインドしているかどうかを
   * 判定します。
   *
   * `name` を持つ select の選択状態を `data-attr-selected` などで宣言している場合、
   * 選択の権威は option 側の式にあります。
   *
   * @param element 対象の select エレメント
   * @returns いずれかの option が selected を宣言している場合 true
   */
  private static hasDeclarativeSelectedOption(
    element: HTMLSelectElement,
  ): boolean {
    for (const option of Array.from(element.options)) {
      const fragment = Fragment.get(option);
      if (
        fragment instanceof ElementFragment &&
        Form.hasDeclarativeBinding(fragment, 'selected')
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * `input[type=file]` かどうかを判定します。
   *
   * @param fragment 対象フラグメント
   * @returns `input[type=file]` の場合 true
   */
  private static isFileInput(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    return element instanceof HTMLInputElement && element.type === 'file';
  }

  /**
   * 指定した基準より後にユーザーが編集した入力欄の値だけを収集します。
   *
   * 収集結果は `getValues()` と同じ入れ子構造になりますが、編集されていない
   * 入力欄のキーは含みません。`data-form-list` の行は位置がずれないよう、編集の
   * 無い行も空オブジェクトで場所を確保します。
   *
   * 飛行中の通信の応答をバインドする直前に、その通信を開始した後の編集だけを
   * 上書きし直す用途で使います。`data-poll` の応答では、利用者が要求していない
   * 自動取得なので基準に 0 を渡し、これまでの編集すべてを対象にします。
   *
   * @param fragment 対象のElementFragment
   * @param baseline ユーザー編集の通し番号の基準（これより大きいものが対象）
   * @returns 編集された入力欄だけを含む値のオブジェクト
   */
  public static getValuesEditedAfter(
    fragment: ElementFragment,
    baseline: number,
  ): Record<string, unknown> {
    return Form.getPartValues(fragment, {}, baseline);
  }

  /**
   * 利用者が編集した入力欄に対応するバインドデータの経路を集めます。
   *
   * 双方向コミットはフォーム全体の収集値を運ぶため、更新全体を「編集」として扱うと
   * 未編集の欄まで編集の権威を得てしまいます。編集された経路だけを示すために使います
   * （`ValueChangeOrigin.editedPaths`）。
   *
   * `data-if` が偽の分岐で収集から**除外された**キーの経路も含めます。除外は
   * 「その入力欄がフォームから外れた」ことを意味するため、以前その欄で行われた編集が
   * その経路の権威を持ち続けてはいけません。含めないと、非供給更新は「編集が確定した
   * 宛先へは適用しない」規則（仕様「ユーザー編集と宣言バインドの権威」）で棄却され、
   * 除外したキーが土台の値のまま
   * 残ります（表示条件から外れた項目が保存値・送信データに残る）。除外を引き起こした
   * のは利用者の編集（分岐の条件を変える操作）そのものです。
   *
   * 配列（`data-form-list` の行）は対象外です。行と配列要素の対応はリストキーで
   * 決まり、収集値からは同じ規則で経路を組み立てられません。行の編集は応答の反映側
   * （`Procedure` の `reconcileRowUserEdits()`）で保護します。
   *
   * 経路には**その編集が起きた時点**の通番を持たせます。コミットの通番で主張すると、
   * 編集の後・コミットの前に要求された供給（`data-{event}-reset` など）が「編集の方が
   * 新しい」と判定されて棄却されます（`ValueChangeOrigin.editedPaths`）。
   *
   * 走査は「編集の通番の種類数」だけ繰り返します（＝編集された欄の数が上限）。経路の
   * 組み立ては収集値の形に合わせる必要があり、収集は基準の通番で絞り込めるためこの形
   * にしています。呼び出しは `change` / `input` の確定ごとで、走査 1 回はフォーム配下の
   * 走査に相当します。
   *
   * @param form 対象のフォームフラグメント
   * @param updateSequence この更新（双方向コミット）の通番。編集そのものではなく
   *     「この更新が引き起こした」経路（非表示分岐で除外されたキー）に使います
   * @param prefix 経路の接頭辞（`data-form-arg` のキーなど。無い場合は空文字）
   * @param collected この更新が運ぶ収集値。除外されたキーの判定に使います。
   *     **重ね合わせへ渡すものと同じオブジェクトを渡してください**（明示的に与えた
   *     値が収集値へ重なっている場合、そのキーは除外の対象外になります）。省略時は
   *     ここで収集し直します
   * @returns 編集された経路と、その編集が起きた時点の通番
   */
  public static collectEditedPaths(
    form: ElementFragment,
    updateSequence: number,
    prefix: string = '',
    collected: Record<string, unknown> | null = null,
  ): ReadonlyMap<string, number> {
    const paths = new Map<string, number>();
    // 収集値の走査は基準の通番で絞れる（`getValuesEditedAfter`）。編集の通番を大きい
    // 順にたどり「その通番以降の編集」を集めると、各経路には最初に現れた時点＝自身の
    // 編集の通番が付く。基準を 0 にすれば「これまでに編集された欄すべて」になり、
    // 編集の権威は供給で明示的に引き取られるまで続く（仕様「ユーザー編集と宣言バインドの権威」）。
    for (const sequence of Form.collectUserEditSequences(form)) {
      const edited = new Set<string>();
      Form.walkEditedPaths(
        Form.getValuesEditedAfter(form, sequence - 1),
        prefix,
        edited,
      );
      for (const path of edited) {
        if (!paths.has(path)) {
          paths.set(path, sequence);
        }
      }
    }
    // 非表示分岐で除外されたキーは、除外を引き起こしたこの更新自体を編集として扱う
    // （どの入力欄の編集にも対応しないため、更新の通番を使う）。
    const excluded = new Set<string>();
    Form.walkExcludedPaths(collected ?? Form.getValues(form), prefix, excluded);
    for (const path of excluded) {
      if (!paths.has(path)) {
        paths.set(path, updateSequence);
      }
    }
    return paths;
  }

  /**
   * 部分木の入力欄が持つユーザー編集の通番を、大きい順の重複なしで返します。
   *
   * @param fragment 対象フラグメント（配下も辿る）
   * @returns 編集の通番の配列（降順）
   */
  private static collectUserEditSequences(fragment: ElementFragment): number[] {
    const sequences = new Set<number>();
    Form.walkUserEditSequences(fragment, sequences);
    return [...sequences].sort((left, right) => right - left);
  }

  /**
   * 部分木をたどってユーザー編集の通番を集めます。
   *
   * @param fragment 対象フラグメント
   * @param sequences 集める先
   * @returns 戻り値はありません。
   */
  private static walkUserEditSequences(
    fragment: ElementFragment,
    sequences: Set<number>,
  ): void {
    const sequence = fragment.getUserEditSequence();
    if (sequence > 0) {
      sequences.add(sequence);
    }
    for (const child of fragment.getChildElementFragments()) {
      Form.walkUserEditSequences(child, sequences);
    }
  }

  /**
   * 収集値をたどって、除外されたキーの経路を集めます。
   *
   * 除外は階層ごとに控えてあります（`COLLECTED_EXCLUDED_KEYS`）。表示中の分岐にも
   * 同じキーがある場合は収集値に現れるため、経路には加えません。
   *
   * @param value たどる値
   * @param path ここまでの経路
   * @param paths 集める先
   */
  private static walkExcludedPaths(
    value: unknown,
    path: string,
    paths: Set<string>,
  ): void {
    if (Array.isArray(value)) {
      // 配列（行）は `walkEditedPaths()` と同じ理由で対象外。
      return;
    }
    const record = Form.asPlainRecord(value);
    if (record === null) {
      return;
    }
    const excluded = Form.COLLECTED_EXCLUDED_KEYS.get(record);
    if (excluded) {
      for (const key of excluded) {
        if (!(key in record)) {
          paths.add(path === '' ? key : `${path}.${key}`);
        }
      }
    }
    for (const [key, child] of Object.entries(record)) {
      Form.walkExcludedPaths(
        child,
        path === '' ? key : `${path}.${key}`,
        paths,
      );
    }
  }

  /**
   * 収集した編集値をたどって葉の経路を集めます。
   *
   * @param value たどる値
   * @param path ここまでの経路
   * @param paths 集める先
   */
  private static walkEditedPaths(
    value: unknown,
    path: string,
    paths: Set<string>,
  ): void {
    if (Array.isArray(value)) {
      return;
    }
    const record = Form.asPlainRecord(value);
    if (record !== null) {
      for (const [key, child] of Object.entries(record)) {
        Form.walkEditedPaths(
          child,
          path === '' ? key : `${path}.${key}`,
          paths,
        );
      }
      return;
    }
    if (path !== '') {
      paths.add(path);
    }
  }

  /**
   * `Form.reset()` が起こしたネイティブのリセットかどうかの印。
   *
   * `data-{event}-reset` は内部で `form.reset()` を呼ぶため、ネイティブの
   * `reset` を監視する側と両方が再同期すると 2 度呼ばれます。こちらの経路では
   * すべての段が終わった時点で `Form.reset()` が呼ぶため、監視側は見送ります。
   */
  private static internalResetDepth = 0;

  /**
   * `Form.reset()` が起こしたリセットの最中かどうかを返します。
   *
   * @returns 最中なら true
   */
  public static isResettingInternally(): boolean {
    return Form.internalResetDepth > 0;
  }

  /**
   * フォーム内の各入力エレメントから値を取得し、オブジェクトとして返します。
   * 入力エレメントのname属性、data-form-object属性、data-form-list属性に基づいて値を整理します。
   *
   * @param fragment 対象のElementFragment
   * @param values オブジェクトに追加する値のオブジェクト
   * @param minUserEditSequence 指定した場合、この通し番号より後にユーザーが編集した
   *     入力欄だけを収集する（`data-form-list` の行位置は空オブジェクトで保持する）
   * @param excluded この階層で `data-if-false` により除外されたキーを集める先。
   *     null の場合は集めない（編集分だけの収集では使わない）
   * @returns values と同じオブジェクト
   */
  private static getPartValues(
    fragment: ElementFragment,
    values: Record<string, unknown>,
    minUserEditSequence: number | null = null,
    excluded: Set<string> | null = null,
  ): Record<string, unknown> {
    // 仕様「`data-form-detach`」の「バインディングから除外します」「`getValues()` で
    // 取得されない」。入力欄でもコンテナでも宣言でき、コンテナへ付けた場合は
    // 「その配下すべてが収集と書き戻しの対象から外れます」ので、子への再帰も
    // 行わない。判定は `hasAttribute` で行う（属性値を省略する印なので、値の有無で
    // 判定すると省略形を見落とす）。
    //
    // 除外したキーは `excluded` へ控えない。控えると重ね合わせで土台の値まで落ち、
    // 「収集されない」ではなく「バインドデータから消す」意味になってしまう。
    //
    // 非表示分岐（下の `data-if-false`）より先に判定する。detach した部分木は
    // そもそもバインディングの一部ではないため、非表示になったからといって同名の
    // キーをバインドデータから落としてはならない（そのキーの値は別の出どころが
    // 持っている）。
    if (fragment.hasAttribute(`${Env.prefix}form-detach`)) {
      return values;
    }
    // data-if が false の分岐（data-if-false 属性付き）配下の入力は値収集の
    // 対象外とする。非表示分岐の要素は DOM に残るため、同名入力を出し分けると
    // フォーム直列化で値が競合する。サブツリーごとスキップして除外を保証する。
    // data-if-false は hide() が DOM へ直接付与するため、属性マップを参照する
    // fragment.hasAttribute ではなく実 DOM 属性を確認する。
    if (fragment.getTarget().hasAttribute(`${Env.prefix}if-false`)) {
      // 除外したキーを控える。重ね合わせで土台の値が復活しないようにするためで、
      // 控えないと「非表示分岐の値との競合は発生しません」（仕様「`data-if-false` 分岐とフォーム送信」）が
      // 成り立たない（保存値・送信データに古い値が残る）。
      if (excluded !== null) {
        for (const key of Form.collectDeclaredKeysInFragment(fragment)) {
          excluded.add(key);
        }
      }
      return values;
    }
    const name = Form.resolveFieldName(fragment);
    const objectName = fragment.getAttribute(`${Env.prefix}form-object`);
    const listName = fragment.getAttribute(`${Env.prefix}form-list`);
    // 入力要素に付けた `data-form-list` は「この name を配列として集める」印で、
    // キーは name が決めるため属性値は省略できる（`<input name="tags"
    // data-form-list>`）。値の有無で判定すると省略形が配列にならず、同名の入力が
    // 互いを上書きして最後の 1 件だけが残る。
    const isValueList = fragment.hasAttribute(`${Env.prefix}form-list`);
    // 編集分だけを収集する場合、基準より後に編集されていない入力欄は値を出さない
    // （キー自体を出さないことで、上書き対象から外れる）。
    const skipAsUnedited =
      minUserEditSequence !== null &&
      fragment.getUserEditSequence() <= minUserEditSequence;
    if (name) {
      if (minUserEditSequence !== null && Form.isGroupedCheckable(fragment)) {
        // 仕様「反映待ちの間に起きた変化」の「**同名チェックボックス・ラジオの群は、
        // 欄ごとではなく群単位で保護します**」。欄ごとに出すと「3 つ選択済みのうち
        // 1 つを操作した瞬間に、その 1 つだけが残った集合」になってしまう。群の
        // いずれかが基準より後に操作されていれば現在の選択集合をそのまま出し、
        // 操作が無ければキーを出さない（上書き対象から外す）。
        //
        // 群の全員を見るため結果は欄の訪問順に依存しない。同じ群の各欄で同じ値を
        // 書くので、何度通っても結果は変わらない。
        const group = Form.collectGroupSelection(
          fragment,
          isValueList,
          minUserEditSequence,
        );
        if (group.edited) {
          values[String(name)] = group.value;
        }
      } else if (isValueList && Form.isGroupedCheckable(fragment)) {
        // 仕様「同名チェックボックス・ラジオの収集値の形」: `data-form-list` を併記
        // した群は常に配列で、チェック済みの送信値だけを詰める。未チェックの欄で
        // 場所を確保しない（選択状態は位置ではなく集合で決まるため、同じ収集キーの
        // 出現順に配る規則の対象外）。チェック状態と送信値は仕様「収集は DOM を真と
        // する」のとおり DOM から読む（内部値はイベントを伴わないチェックで更新され
        // ないため、読むと画面と食い違う）。
        const key = String(name);
        const element = fragment.getTarget() as HTMLInputElement;
        if (minUserEditSequence === null && !Array.isArray(values[key])) {
          // 全体の収集では 0 個でもキーを空配列で出す（仕様「`data-form-list`」の
          // 「行が 0 件の場合もキーは空配列として出力されます」と同じ理由）。編集分
          // だけの収集では作らない（作ると、編集の無い群のキーを空で上書きする）。
          values[key] = [];
        }
        if (!skipAsUnedited && element.checked) {
          if (!Array.isArray(values[key])) {
            values[key] = [];
          }
          (values[key] as unknown[]).push(element.value);
        }
      } else if (isValueList && skipAsUnedited) {
        // 同名リストでは、収集しない要素も位置を保つため null で場所を確保する。
        // 詰めて出すと、後段の位置合わせで別の要素の値として扱われてしまう。
        if (Array.isArray(values[String(name)])) {
          (values[String(name)] as unknown[]).push(null);
        } else {
          values[String(name)] = [null];
        }
      } else if (skipAsUnedited) {
        // 収集対象外。キーを出さないことで上書き対象から外す。
      } else if (isValueList) {
        const listValue = Form.resolveCollectedValue(fragment);
        // multiple の file input は File[] を返すため、そのまま push すると
        // 二重配列になり送信できない。ファイル単位に展開して 1 次元に保つ。
        const listItems =
          Form.isFileInput(fragment) && Array.isArray(listValue)
            ? listValue
            : [listValue];
        if (Array.isArray(values[String(name)])) {
          (values[String(name)] as unknown[]).push(...listItems);
        } else {
          values[String(name)] = listItems;
        }
      } else if (Form.isGroupedCheckable(fragment)) {
        // 同名のチェックボックス・ラジオボタングループ:
        // チェック済みの値だけを集め、未チェック（null）で既存値を上書きしない。
        // チェックボックスで複数チェックされている場合は配列にする。
        //
        // 内部値（this.value）は、ラジオの排他制御で未チェックになった同名要素では
        // change が発火せず古いまま残ることがある。その古い値をチェック済みとして
        // 収集すると同一キーに複数値が集まり配列累積を起こすため、DOM の checked を
        // 真として未チェック要素は null（未選択）扱いにする。
        //
        // チェック済みの値も DOM の `value` を使う。送信値は `value` 属性そのもので
        // あり、内部値はイベントを伴わないチェック（外部ライブラリの操作など）では
        // 更新されないため、チェック状態と同じく DOM を真とする。
        const element = fragment.getTarget();
        const checked =
          element instanceof HTMLInputElement ? element.checked : true;
        const domValue =
          element instanceof HTMLInputElement
            ? element.value
            : fragment.getValue();
        const value = checked ? domValue : null;
        const key = String(name);
        if (value === null) {
          if (!(key in values)) {
            values[key] = null;
          }
        } else if (values[key] === null || values[key] === undefined) {
          values[key] = value;
        } else if (Array.isArray(values[key])) {
          (values[key] as unknown[]).push(value);
        } else {
          values[key] = [values[key], value];
        }
      } else {
        values[String(name)] = Form.resolveCollectedValue(fragment);
      }
      if (objectName) {
        Log.warn(
          'Haori',
          `Element cannot have both ${Env.prefix}form-object` +
            ' and name attributes.',
        );
      }
      for (const child of fragment.getChildElementFragments()) {
        Form.getPartValues(child, values, minUserEditSequence, excluded);
      }
    } else if (objectName) {
      const childValues: Record<string, unknown> = {};
      // 入れ子のオブジェクトは収集値の別の階層になるため、除外キーも階層ごとに集める。
      const childExcluded = excluded === null ? null : new Set<string>();
      for (const child of fragment.getChildElementFragments()) {
        Form.getPartValues(
          child,
          childValues,
          minUserEditSequence,
          childExcluded,
        );
      }
      if (childExcluded !== null) {
        Form.registerCollectedExcludedKeys(childValues, childExcluded);
      }
      if (Object.keys(childValues).length > 0) {
        values[String(objectName)] = childValues;
      } else if (excluded !== null && (childExcluded?.size ?? 0) > 0) {
        // 配下の宣言がすべて非表示分岐だった。収集値へキー自体が出ないため、
        // 子の階層へ控えても重ね合わせには届かない。このキー全体が除外された
        // ものとして親の階層へ控える。
        excluded.add(String(objectName));
      }
      if (listName) {
        Log.warn(
          'Haori',
          `Element cannot have both ${Env.prefix}form-list` +
            ` and ${Env.prefix}form-object attributes.`,
        );
      }
    } else if (listName) {
      const childList: Record<string, unknown>[] = [];
      // 行を配列要素へ対応付けるためのリストキー（`data-each` が行へ付ける）。
      // 収集した行と同じ位置に並べて控え、重ね合わせで使う。
      const rowKeys: Array<string | null> = [];
      let hasCollectedRow = false;
      for (const child of fragment.getChildElementFragments()) {
        const childValues: Record<string, unknown> = {};
        // 行も収集値の別の階層。行ごとに除外キーを集める。
        const rowExcluded = excluded === null ? null : new Set<string>();
        Form.getPartValues(
          child,
          childValues,
          minUserEditSequence,
          rowExcluded,
        );
        if (rowExcluded !== null) {
          Form.registerCollectedExcludedKeys(childValues, rowExcluded);
        }
        if (Object.keys(childValues).length > 0) {
          hasCollectedRow = true;
          childList.push(childValues);
          rowKeys.push(child.getListKey());
        } else if (minUserEditSequence !== null) {
          // 編集分だけの収集では、行の位置がずれないよう空の行も場所を確保する。
          childList.push({});
          rowKeys.push(child.getListKey());
        }
      }
      if (minUserEditSequence === null) {
        // 識別情報を控えるのは、収集値をバインドデータへ重ねる経路（全件収集）だけ。
        // 編集分だけの収集（`getValuesEditedAfter()`）の結果は `mergeUserEdits()` へ
        // 流れ、重ね合わせには届かないため控えても使われない。
        const eachKey = fragment.getAttribute(`${Env.prefix}each-key`);
        Form.registerCollectedRowIdentity(
          childList,
          eachKey === null || eachKey === undefined ? null : String(eachKey),
          rowKeys,
          Form.isCollectedListFromEachSource(fragment),
        );
        Form.warnDerivedRowsWithoutKey(fragment);
        // 行が 0 件でもキー自体は空配列として出す。キーを落とすと、サーバ側で
        // 「0 件」と「そのフィールドが未送信」を区別できず、全件削除を表現できない。
        values[String(listName)] = childList;
      } else if (hasCollectedRow) {
        values[String(listName)] = childList;
      }
    } else {
      for (const child of fragment.getChildElementFragments()) {
        Form.getPartValues(child, values, minUserEditSequence, excluded);
      }
    }
    return values;
  }

  /**
   * フォーム内にある入力エレメントに値を設定します。
   * フォームのdata-bind属性に値が反映されます。
   *
   * @param form フォームのElementFragment
   * @param values フォームに設定する値のオブジェクト
   * @param force data-form-detach属性があるエレメントにも値を反映するかどうか
   * @returns Promise（DOMの更新が完了したら解決される）
   */
  public static setValues(
    form: ElementFragment,
    values: Record<string, unknown>,
    force: boolean = false,
  ): Promise<void> {
    return Form.setPartValues(form, values, force, true);
  }

  /**
   * 行を描いた後に、チェックボックス・ラジオボタンの群と複数選択の `<select>` へ、
   * もう一度値をイベントなしで設定します。
   *
   * 入力欄への書き戻し（`syncValues()`）は `data-each` の行を描く前に走るため、行と
   * 選択の値を 1 回の更新で入れると、その更新で描いた行の入力要素に選択が入り
   * ません（仕様「`data-each` で生成された行への値反映」の「行の中のチェック
   * ボックス・ラジオボタンと複数選択の `<select>` も、新しく描いた行へ値を入れます」）。
   * 選択を決める値は行の数に依らないため、描いた後に入れ直しても他の行の値を
   * ずらしません。
   *
   * `data-form-list` を付けた行のコンテナの配下は、行単位の反映が担うため扱い
   * ません。`data-form-detach` の配下と、値に無いキーも扱いません。適用の可否は
   * `origin` の通番で入力欄ごとに判定します。
   *
   * @param form フォームのElementFragment
   * @param values フォームに設定する値のオブジェクト
   * @param origin 値の由来（通番と種別）
   * @returns Promise（DOMの更新が完了したら解決される）
   */
  public static syncChoiceInputsAfterRender(
    form: ElementFragment,
    values: Record<string, unknown>,
    origin: ValueChangeOrigin,
  ): Promise<void> {
    const promises: Promise<void>[] = [];
    const visit = (
      fragment: ElementFragment,
      scope: Record<string, unknown>,
    ): void => {
      if (fragment.hasAttribute(`${Env.prefix}form-detach`)) {
        return;
      }
      const name = Form.resolveFieldName(fragment);
      const value = name ? scope[String(name)] : undefined;
      if (
        typeof value !== 'undefined' &&
        (Form.isGroupedCheckable(fragment) || Form.isMultipleSelect(fragment))
      ) {
        promises.push(
          Form.applyFragmentValue(
            fragment,
            value as string | number | boolean | null,
            false,
            origin,
          ),
        );
      }
      if (fragment.getAttribute(`${Env.prefix}form-list`)) {
        return;
      }
      const objectName = fragment.getAttribute(`${Env.prefix}form-object`);
      const childScope = objectName
        ? (Form.asPlainRecord(scope[String(objectName)]) ?? {})
        : scope;
      fragment
        .getChildElementFragments()
        .forEach(item => visit(item, childScope));
    };
    visit(form, values);
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * フォーム内にある入力エレメントに値をイベントなしで設定します。
   * フォーム bindingData からの内部同期に利用します。
   *
   * @param form フォームのElementFragment
   * @param values フォームに設定する値のオブジェクト
   * @param force data-form-detach属性があるエレメントにも値を反映するかどうか
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @returns Promise（DOMの更新が完了したら解決される）
   */
  public static syncValues(
    form: ElementFragment,
    values: Record<string, unknown>,
    force: boolean = false,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    return Form.setPartValues(
      form,
      values,
      force,
      false,
      false,
      new Map(),
      origin,
    );
  }

  /**
   * `data-form-list` の 1 行分の入力欄へ、その行の値をイベントなしで反映します。
   *
   * `data-each` が新しく生成した行に対して呼び出します。フォーム全体への逆方向同期
   * （`syncValues()`）は `Core.setBindingData()` の中で `data-each` の行生成より**前**に
   * 走るため、その更新で生成された行には値が入りません。行単位でここを補います。
   *
   * @param row 行のElementFragment
   * @param values 行に設定する値のオブジェクト
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @returns 反映完了の Promise
   */
  public static syncRowValues(
    row: ElementFragment,
    values: Record<string, unknown>,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    return Form.setPartValues(
      row,
      values,
      false,
      false,
      true,
      new Map(),
      origin,
    );
  }

  /**
   * バインディングデータから、入力欄へ書き戻す対象の値を切り出します。
   *
   * `data-form-arg` が指定されている場合はそのキー配下だけを対象とし、キーが
   * オブジェクトでなければ空オブジェクトを返します（フォーム外のキーを入力欄へ
   * 書き戻さないため）。指定が無ければバインディングデータ全体が対象です。
   *
   * フォーム自身が当該キーを持たない場合は、祖先の `data-bind` が所有する同名の
   * キーへフォールバックします（`resolveAncestorArgOwner()` を参照）。祖先が
   * レコードを所有し、フォームがそのキーを編集する構成を成立させるためです。
   *
   * @param form フォームのElementFragment
   * @param data 対象のバインディングデータ
   * @returns 入力欄へ書き戻す値
   */
  public static resolveSyncValues(
    form: ElementFragment,
    data: Record<string, unknown>,
  ): Record<string, unknown> {
    const arg = form.getAttribute(`${Env.prefix}form-arg`);
    if (!arg) {
      return data;
    }
    const key = String(arg);
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      // フォーム自身が所有するキーは祖先をシャドーする。
      return Form.asPlainRecord(data[key]) ?? {};
    }
    return Form.resolveAncestorArgOwner(form, key)?.value ?? {};
  }

  /**
   * キーを所有する祖先を、値の型を問わず解決します。
   *
   * 対象はフォームより外側の要素の**生バインドデータ**（`data-bind` で宣言・更新
   * された値）だけです。`data-derive` の派生データと `data-each` の行データは対象外
   * とします。どちらも描画のたびに作り直される仮想スコープで、行単位の書き戻しは
   * `data-form-list` が担うため、ここで扱うと反映が行生成と競合します。
   *
   * 最も近い所有者だけを見ます。所有者が `data-each` の行である場合は、より外側は
   * 探しません（近い方が権威というシャドーの規則に従うため）。
   *
   * 値の型を問わないのは、収集キーの土台を解決する用途があるためです
   * （仕様「祖先が所有する値の反映（`data-form-arg` なし）」の「土台に使う値の型は
   * 問いません」）。`data-form-list` の収集キーは配列になるので、レコード限定に
   * すると土台が解決できません。`data-form-arg` のキーはレコードに限るため、
   * そちらは `resolveAncestorArgOwner()` が絞り込みます。
   *
   * @param form フォームのElementFragment
   * @param key キー名
   * @returns 所有する祖先フラグメントとその値。見つからない場合は null
   */
  private static resolveAncestorKeyOwner(
    form: ElementFragment,
    key: string,
  ): {owner: ElementFragment; value: unknown} | null {
    let cursor = form.getParent();
    while (cursor) {
      const raw = cursor.getRawBindingData();
      if (raw && Object.prototype.hasOwnProperty.call(raw, key)) {
        if (cursor.getListKey() !== null) {
          // `data-each` の行データは対象外。
          return null;
        }
        return {owner: cursor, value: raw[key]};
      }
      cursor = cursor.getParent();
    }
    return null;
  }

  /**
   * `data-form-arg` のキーを所有する祖先を解決します。
   *
   * `data-form-arg` はフォームの入力欄が**そのキーの配下**に対応することを宣言する
   * ため、値はレコードに限ります。レコードでない値を所有している場合は所有者なしと
   * して扱い、開発モードで警告します。黙って退くと収集値がそのままそのキーへ入り、
   * 配列を宣言していた場合は**型がオブジェクトへ変わります**（一覧を描く式が壊れる）。
   *
   * @param form フォームのElementFragment
   * @param key `data-form-arg` で指定されたキー名
   * @returns 所有する祖先フラグメントとその値。見つからない場合は null
   */
  public static resolveAncestorArgOwner(
    form: ElementFragment,
    key: string,
  ): {owner: ElementFragment; value: Record<string, unknown>} | null {
    const owner = Form.resolveAncestorKeyOwner(form, key);
    if (owner === null) {
      return null;
    }
    const value = Form.asPlainRecord(owner.value);
    if (value === null) {
      Form.warnArgOwnerIsNotRecord(form, key, owner.value);
      return null;
    }
    return {owner: owner.owner, value};
  }

  /**
   * 収集キーの土台を祖先から解決する関数を返します。
   *
   * `data-form-arg` を宣言しないフォームでも、収集キーを祖先が所有する構成では
   * その値が土台になります（仕様「祖先が所有する値の反映（`data-form-arg` なし）」の
   * 「コミット時は**収集したキーごとに、最も近い所有者の値を土台に収集値を
   * 重ねます**」）。`Form.mergeCollectedValues()` へ渡して使います。
   *
   * @param form フォームのElementFragment
   * @returns キーを受け取り、祖先が所有する値を返す関数（所有者が無ければ undefined）
   */
  public static ancestorBaseResolver(
    form: ElementFragment,
  ): (key: string) => unknown {
    return key => Form.resolveAncestorKeyOwner(form, key)?.value;
  }

  /**
   * `data-form-arg` のキーをレコード以外で所有している構成を、開発モードで知らせます。
   *
   * @param form フォームのElementFragment
   * @param key `data-form-arg` で指定されたキー名
   * @param value 祖先が所有している値
   */
  private static warnArgOwnerIsNotRecord(
    form: ElementFragment,
    key: string,
    value: unknown,
  ): void {
    if (!Dev.isEnabled()) {
      return;
    }
    if (value === null || value === undefined) {
      // 「まだ値が無い」状態は想定内の構成なので警告しない（一覧から選ぶと値が入る
      // master-detail で、未選択を `{"detail":null}` と書くのは通常の書き方）。
      // 収集値がそのキーへ入って初期化されるだけで、型が変わる害も起きない。
      return;
    }
    const element = form.getTarget();
    const warned = Form.warnedArgOwnerNotRecord.get(element);
    if (warned?.has(key)) {
      return;
    }
    if (warned) {
      warned.add(key);
    } else {
      Form.warnedArgOwnerNotRecord.set(element, new Set([key]));
    }
    Log.warn(
      '[Haori]',
      `${Env.prefix}form-arg="${key}" のキーを祖先が` +
        `${Array.isArray(value) ? '配列' : `${typeof value} 型の値`}で` +
        '持っています。' +
        `${Env.prefix}form-arg はそのキーの配下に入力欄が対応することを宣言する` +
        'ため、値はレコード（オブジェクト）である必要があります。' +
        'このままでは収集値がそのキーへ直接入り、値の型が変わります。',
    );
  }

  /**
   * `data-form-arg` の所有者がレコードでないことを警告済みのキー。
   *
   * 同じ構成で毎回の収集ごとに警告しないよう、要素とキーの組で控えます。
   */
  private static readonly warnedArgOwnerNotRecord = new WeakMap<
    HTMLElement,
    Set<string>
  >();

  /**
   * 条件式（`data-validity` / `data-{event}-if`）の評価スコープを作ります。
   *
   * バインディングデータ（継承込み）を土台に、フォーム内で**宣言されている**収集
   * キーを収集値で置き換えます。クリック時点で最新なのは収集値だけです（属性の
   * 再描画は `requestAnimationFrame`、バインドデータへのコミットは非同期）。
   * 収集値に無いキーは未定義にします。土台の値を残すと、`data-if` で非表示に
   * なった入力欄の古い値で条件が誤判定されます。
   *
   * @param fragment 条件を宣言した要素のフラグメント
   * @param sourceOverride 収集値の取得元（`data-{event}-form` の指定など）。
   *     省略時は `data-form-list` の行、またはフォームコンテナから解決する
   * @returns 条件式の評価スコープ
   */
  public static buildConditionScope(
    fragment: ElementFragment,
    sourceOverride: ElementFragment | null = null,
  ): Record<string, unknown> {
    const scope: Record<string, unknown> = {...fragment.getBindingData()};
    const valueSource = sourceOverride
      ? {
          source: sourceOverride,
          argKey: Form.resolveFormArgKey(sourceOverride),
        }
      : Form.resolveConditionValueSource(fragment);
    if (!valueSource) {
      // 収集値の取得元が無い（フォーム外の手続き）。バインドデータだけで評価する。
      return scope;
    }
    const collected = Form.getValues(valueSource.source);
    const keys = Form.collectDeclaredFieldKeys(valueSource.source);
    if (valueSource.argKey === null) {
      for (const key of keys) {
        scope[key] = collected[key];
      }
      return scope;
    }
    // `data-form-arg` / `data-each-arg` 指定時は、そのキー配下が入力欄と対応する
    // （双方向コミットの書き込み先と揃える）。
    const scoped: Record<string, unknown> = {
      ...(Form.asPlainRecord(scope[valueSource.argKey]) ?? {}),
    };
    for (const key of keys) {
      scoped[key] = collected[key];
    }
    scope[valueSource.argKey] = scoped;
    return scope;
  }

  /**
   * 条件式で使う収集値の取得元を解決します。
   *
   * `data-form-list` の行の中では、その行の収集値が要素データに対応します。それ以外
   * はフォームコンテナ（`<form>` または `data-form`）を使います。`data-form-list` を
   * 伴わない `data-each` の行では入力欄と要素データが対応しないため、行を取得元には
   * しません（フォームコンテナへ遡ります）。
   *
   * @param fragment 条件を宣言した要素のフラグメント
   * @returns 取得元とキー名。取得元が無い場合は null
   */
  private static resolveConditionValueSource(
    fragment: ElementFragment,
  ): {source: ElementFragment; argKey: string | null} | null {
    let cursor: ElementFragment | null = fragment;
    while (cursor) {
      const parent: ElementFragment | null = cursor.getParent();
      if (
        parent &&
        parent.hasAttribute(`${Env.prefix}each`) &&
        parent.hasAttribute(`${Env.prefix}form-list`)
      ) {
        const arg = parent.getRawAttribute(`${Env.prefix}each-arg`);
        return {
          source: cursor,
          argKey: typeof arg === 'string' && arg !== '' ? arg : null,
        };
      }
      cursor = parent;
    }
    const form = Form.getFormFragment(fragment);
    return form ? {source: form, argKey: Form.resolveFormArgKey(form)} : null;
  }

  /**
   * フォームコンテナの `data-form-arg` のキー名を返します。
   *
   * @param form フォームコンテナのフラグメント
   * @returns キー名。指定が無い場合は null
   */
  private static resolveFormArgKey(form: ElementFragment): string | null {
    const arg = form.getAttribute(`${Env.prefix}form-arg`);
    return arg ? String(arg) : null;
  }

  /**
   * 収集対象として**宣言されている**最上位のキー名を列挙します。
   *
   * `data-if` が偽の分岐配下も対象にします。値収集（`getValues()`）はそれらを除外
   * するため、宣言だけを見て「そのキーは収集値が権威」と判断できるようにするため
   * です。`data-form-object` / `data-form-list` に囲まれている場合はその名前だけを
   * 加えます（キー全体が収集値で置き換わります）。
   *
   * 起点自身の `data-form-object` / `data-form-list` も同じ扱いです。フォームコンテナ
   * へ直接宣言した場合、収集値はすべてそのキー配下に入るため、最上位の宣言キーは
   * その 1 つだけになります。配下の `name` を挙げると収集値と対応が取れず、条件式が
   * バインドデータ（コミット済みの 1 手前の値）で評価されてしまいます。
   *
   * 走査は実 DOM に対して行います。`data-if` が偽の分岐はフラグメントの子を保持
   * しないことがあり、フラグメントだけを辿ると隠れた欄の宣言を取りこぼします。
   *
   * @param root 走査の起点フラグメント
   * @returns 宣言されている最上位のキー名
   */
  public static collectDeclaredFieldKeys(root: ElementFragment): Set<string> {
    return Form.collectDeclaredKeysInFragment(root);
  }

  /**
   * フラグメントの配下で収集対象として**宣言されている**最上位のキー名を列挙します。
   *
   * `collectDeclaredFieldKeys()` の実体です。収集で除外した部分木が宣言している
   * キーを知るために、除外側（`getPartValues()`）からも呼びます。
   *
   * @param root 走査の起点フラグメント
   * @returns 宣言されている最上位のキー名
   */
  private static collectDeclaredKeysInFragment(
    root: ElementFragment,
  ): Set<string> {
    const keys = new Set<string>();
    const rootElement = root.getTarget();
    const rootName = Form.resolveFieldName(root);
    if (rootName) {
      keys.add(String(rootName));
    }
    const objectAttribute = `${Env.prefix}form-object`;
    const listAttribute = `${Env.prefix}form-list`;
    const rootContainerName =
      rootElement.getAttribute(objectAttribute) ??
      rootElement.getAttribute(listAttribute);
    if (rootContainerName) {
      keys.add(rootContainerName);
      return keys;
    }
    // 収集対象になり得る要素だけを見る。`[name]` だけで拾うと `<button name>` の
    // ような収集されない要素までキーとして扱い、同名のバインドキーを未定義で
    // シャドーしてしまう。
    const selector =
      'input[name],select[name],textarea[name],' +
      `[${Env.prefix}form-name],[${objectAttribute}],[${listAttribute}]`;
    rootElement.querySelectorAll(selector).forEach(element => {
      // `data-no-eval` の配下の欄は収集しないため、キーとして挙げない（仕様
      // 「`data-no-eval`」）。挙げると、条件式のスコープで収集値の undefined が
      // バインドデータの値を隠す。
      if (
        !(element instanceof HTMLElement) ||
        ElementFragment.isWithinNoEval(element)
      ) {
        return;
      }
      // 最も外側の入れ子コンテナがあれば、そのキー全体が収集値で置き換わる。
      let outermost: HTMLElement | null = null;
      let detached = false;
      let cursor: HTMLElement | null = element;
      while (cursor && cursor !== rootElement) {
        if (cursor.hasAttribute(`${Env.prefix}form-detach`)) {
          detached = true;
        }
        if (
          cursor.hasAttribute(objectAttribute) ||
          cursor.hasAttribute(listAttribute)
        ) {
          outermost = cursor;
        }
        cursor = cursor.parentElement;
      }
      if (detached) {
        // 仕様「`data-form-detach`」の「バインディングから除外します」。収集されない
        // 欄の宣言は「そのキーは収集値が権威」の根拠にならない。挙げてしまうと、
        // 非表示分岐の除外でバインドデータからキーが落ち（本来の値の出どころは別）、
        // 条件式のスコープでも収集値の undefined がバインドデータの値を隠す。
        return;
      }
      const owner = outermost ?? element;
      const name =
        owner.getAttribute(objectAttribute) ||
        owner.getAttribute(listAttribute) ||
        owner.getAttribute(`${Env.prefix}form-name`) ||
        owner.getAttribute('name');
      if (name) {
        keys.add(name);
      }
    });
    return keys;
  }

  /**
   * `data-validity` の条件を評価し、`setCustomValidity()` へ反映します。
   *
   * 評価は呼び出し時点で**同期**に行います。属性の再描画を待つ実装にすると、
   * 「最後の欄を直してそのまま次へを押す」操作でクリック時点の状態が古くなり、
   * ブロックの判定を誤ります。
   *
   * @param root 走査の起点フラグメント
   * @returns 戻り値はありません。
   */
  public static applyCustomValidity(root: ElementFragment): void {
    const attribute = `${Env.prefix}validity`;
    const visit = (fragment: ElementFragment): void => {
      if (fragment.hasAttribute(attribute)) {
        Form.applyOneCustomValidity(fragment, attribute);
      }
      fragment.getChildElementFragments().forEach(visit);
    };
    visit(root);
  }

  /**
   * 1 つの入力欄へ `data-validity` の評価結果を反映します。
   *
   * @param fragment 対象フラグメント
   * @param attribute 属性名
   * @returns 戻り値はありません。
   */
  private static applyOneCustomValidity(
    fragment: ElementFragment,
    attribute: string,
  ): void {
    const element = fragment.getTarget();
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    ) {
      Log.warn(
        'Haori',
        `${attribute} は入力要素にのみ指定できます: ${element.tagName}`,
      );
      return;
    }
    const raw = fragment.getRawAttribute(attribute);
    if (typeof raw !== 'string' || raw.trim() === '') {
      element.setCustomValidity('');
      return;
    }
    const scope = Form.buildConditionScope(fragment);
    const result = Expression.evaluateDetailed(
      Form.unwrapConditionExpression(raw),
      scope,
    );
    if (result.unresolvedReference) {
      // ブロック目的の宣言なので、解決できない条件は「満たしていない」と扱う。
      Log.warn(
        'Haori',
        `${attribute} の参照が解決できないため無効として扱います: ${raw}`,
      );
      element.setCustomValidity(Form.resolveValidityMessage(fragment));
      return;
    }
    element.setCustomValidity(
      result.value ? '' : Form.resolveValidityMessage(fragment),
    );
  }

  /**
   * `data-validity-message` の文言を解決します。
   *
   * @param fragment 対象フラグメント
   * @returns 表示する文言
   */
  private static resolveValidityMessage(fragment: ElementFragment): string {
    const message = fragment.getAttribute(`${Env.prefix}validity-message`);
    if (typeof message === 'string' && message.trim() !== '') {
      return message;
    }
    return DEFAULT_VALIDITY_MESSAGE;
  }

  /**
   * 条件属性の値から式を取り出します。
   *
   * `{{式}}` の形でも、波括弧なしの式でも受け付けます。
   *
   * @param raw 属性の生値
   * @returns 式文字列
   */
  public static unwrapConditionExpression(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{{{') && trimmed.endsWith('}}}')) {
      return trimmed.slice(3, -3);
    }
    if (trimmed.startsWith('{{') && trimmed.endsWith('}}')) {
      return trimmed.slice(2, -2);
    }
    return trimmed;
  }

  /**
   * 検証が走らない構成で `data-validity` が宣言されている場合に警告します。
   *
   * `data-validity` はネイティブ検証（`data-{event}-validate`）に相乗りするため、
   * 検証を行わない手続きでは無言で効かなくなります。開発モードでのみ知らせます。
   *
   * @param root 走査の起点フラグメント
   * @param reason 検証が行われない理由
   * @returns 戻り値はありません。
   */
  public static warnUnvalidatedCustomValidity(
    root: ElementFragment | null,
    reason: string,
  ): void {
    if (!Dev.isEnabled() || !root) {
      return;
    }
    const attribute = `${Env.prefix}validity`;
    const has =
      root.hasAttribute(attribute) ||
      root.getTarget().querySelector(`[${attribute}]`) !== null;
    if (has) {
      Log.warn(
        'Haori',
        `${attribute} は指定されていますが検証は行われません（${reason}）。` +
          `${Env.prefix}{event}-validate を指定するか、` +
          `${Env.prefix}{event}-if を使用してください。`,
      );
    }
  }

  /**
   * 配列でないプレーンなオブジェクトであれば、その値を返します。
   *
   * @param value 判定する値
   * @returns オブジェクトの場合はその値。それ以外は null
   */
  private static asPlainRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  }

  /**
   * 重ね合わせで無視する、プロトタイプ汚染につながるキー。
   *
   * 入力欄の `name` はサーバ側の値から組み立てられることがあるため、収集値に
   * これらのキーが現れる可能性を排除できません。
   */
  private static readonly UNSAFE_MERGE_KEYS: ReadonlySet<string> = new Set([
    '__proto__',
    'constructor',
    'prototype',
  ]);

  /**
   * 収集した行配列に対応する行の識別情報。
   *
   * 収集値は素の配列なので、それ単体では「どの配列要素から来た行か」が分かりません。
   * 収集の時点でしか分からない対応（`data-each` が行へ付けたリストキー）を、収集した
   * 配列そのものを鍵にして控えます。参照が失われた場合は出現順の対応へ退きます。
   */
  private static readonly COLLECTED_ROW_IDENTITY = new WeakMap<
    object,
    {
      keyArg: string | null;
      keys: Array<string | null>;
      identifiesItems: boolean;
    }
  >();

  /**
   * 「集合として完結した値」の印。
   *
   * 同名チェックボックス・ラジオの群の選択集合は、1 つのキーに対する完全な値です。
   * 応答データへ重ねるときに位置合わせで混ぜると壊れるため、丸ごと置き換える対象で
   * あることを配列そのものを鍵にして控えます（`markCompleteSet()`）。
   */
  private static readonly COMPLETE_SET_VALUES = new WeakSet<object>();

  /**
   * 収集値の各階層で、`data-if-false` により収集から除外されたキー。
   *
   * 収集値は素のオブジェクトなので、それ単体では「収集されなかったキー」と
   * 「そもそも宣言が無いキー」を区別できません。重ね合わせは前者を落とし後者を
   * 土台から引き継ぐ必要があるため、収集の時点でしか分からない除外を、階層ごとの
   * オブジェクトそのものを鍵にして控えます。
   */
  private static readonly COLLECTED_EXCLUDED_KEYS = new WeakMap<
    object,
    ReadonlySet<string>
  >();

  /** 出現順への退避を知らせた理由（同じ理由を繰り返さないため） */
  private static readonly warnedPositionalRowFallbacks = new Set<string>();

  /**
   * キーの無い派生一覧の収集を知らせた `data-each` の式。
   *
   * 収集は入力のたびに走るため、同じ宣言を繰り返し報告しないようにします。
   */
  private static readonly warnedDerivedRowsWithoutKey = new Set<string>();

  /**
   * 収集した行配列に、行の識別情報を結び付けます。
   *
   * @param rows 収集した行配列
   * @param keyArg `data-each-key` の指定（無ければ null）
   * @param keys 行ごとのリストキー（`rows` と同じ並び）
   * @param identifiesItems リストキーで収集先の配列要素を識別できるかどうか
   */
  private static registerCollectedRowIdentity(
    rows: object,
    keyArg: string | null,
    keys: Array<string | null>,
    identifiesItems: boolean,
  ): void {
    Form.COLLECTED_ROW_IDENTITY.set(rows, {keyArg, keys, identifiesItems});
  }

  /**
   * 収集値の階層に、除外されたキーの集合を結び付けます。
   *
   * @param values その階層の収集値
   * @param keys 除外されたキー
   */
  private static registerCollectedExcludedKeys(
    values: object,
    keys: ReadonlySet<string>,
  ): void {
    if (keys.size > 0) {
      Form.COLLECTED_EXCLUDED_KEYS.set(values, keys);
    }
  }

  /**
   * 収集値に控えた情報を、複製した値へ引き継ぎます。
   *
   * 収集値をたどって作り直す処理（`File` の正規化など）は配列やオブジェクトを
   * 複製するため、引き継がないと重ね合わせが出現順の対応へ退いたり、非表示分岐で
   * 除外したキーが土台から復活したりします。
   *
   * @param from 元の値
   * @param to 複製した値
   */
  public static carryCollectedRowIdentity(from: object, to: object): void {
    const identity = Form.COLLECTED_ROW_IDENTITY.get(from);
    if (identity) {
      Form.COLLECTED_ROW_IDENTITY.set(to, identity);
    }
    const excluded = Form.COLLECTED_EXCLUDED_KEYS.get(from);
    if (excluded) {
      Form.COLLECTED_EXCLUDED_KEYS.set(to, excluded);
    }
  }

  /**
   * 行の対応付けが出現順へ退いたことを、開発モードで一度だけ知らせます。
   *
   * 識別情報は収集した配列そのものを鍵に持つため、収集から重ね合わせまでの途中で
   * 配列を複製する処理が増えると、黙って出現順の対応へ退きます。退いたこと自体は
   * 動作を止めませんが、行の取り違えを招くため気付ける形にします。
   *
   * @param reason 退いた理由
   */
  private static warnPositionalRowFallback(reason: string): void {
    if (!Dev.isEnabled() || Form.warnedPositionalRowFallbacks.has(reason)) {
      return;
    }
    Form.warnedPositionalRowFallbacks.add(reason);
    Log.warn(
      '[Haori]',
      `${Env.prefix}form-list の行を出現順で対応付けます（${reason}）。` +
        '配列と画面の行数・並びが一致していない場合、行の値を取り違えます。',
    );
  }

  /**
   * 派生一覧を `data-each-key` なしで収集する宣言を、開発モードで知らせます。
   *
   * `data-each-key` が無いとリストキーはインデックス由来（`__index_N`）になるため、
   * 行と配列要素の対応は出現順と同じになります。絞り込んだ一覧
   * （`data-each="rules.filter(...)"`）を `data-form-list="rules"` で収集する構成では
   * 画面の並びが配列の並びと一致しないため、画面の 2 行目の値が配列の 2 番目の要素
   * （絞り込みで除かれた要素）へ書き込まれます。収集値は画面のとおりに見えるので
   * 気づけません（仕様「行の対応付けと `data-each-key`」の「`data-each-key` なし」）。
   *
   * 素の経路（`rules` / `dialog.rules`）は配列そのものを描くため対象外です。
   *
   * @param container `data-form-list` を持つコンテナのフラグメント
   */
  private static warnDerivedRowsWithoutKey(container: ElementFragment): void {
    if (
      !Dev.isEnabled() ||
      container.getRawAttribute(`${Env.prefix}each-key`) !== null
    ) {
      return;
    }
    const each = container.getRawAttribute(`${Env.prefix}each`);
    if (
      each === null ||
      Form.resolveLeadingPath(each) !== null ||
      Form.warnedDerivedRowsWithoutKey.has(each)
    ) {
      return;
    }
    Form.warnedDerivedRowsWithoutKey.add(each);
    Log.warn(
      '[Haori]',
      `${Env.prefix}each="${each}" の一覧を ${Env.prefix}form-list で` +
        `収集していますが、${Env.prefix}each-key がありません。` +
        '行と配列要素を出現順で対応付けるため、画面に出ていない要素があると' +
        `行の値を取り違えます。${Env.prefix}each-key を宣言してください。`,
    );
  }

  /**
   * 収集値を、直前のバインドデータへ重ねます。
   *
   * 収集値は**入力欄が表す部分だけ**なので、そのまま置き換えるとレコードの他の
   * フィールド（`id` や表示専用のラベル、`data-attr-value` へ渡す送信値など）が
   * 失われます。失うと、行の表示が空になったり、保存に必要なキーが送られなく
   * なったりします。土台を敷いて、収集したキーだけを上書きします。
   *
   * `data-form-list` の行（配列）は、`data-each` が行へ付けたリストキーで配列要素へ
   * 対応付けます（`overlayIdentifiedRows()`）。配列に無いキーの行は取り込みません。
   * リストキーが無い行（`data-each` で描いていない静的な行）や、識別情報をたどれ
   * ない場合は**出現順**の対応へ退きます。要素数はこの対応付けの結果に従うため、
   * 行の追加・削除はそのまま反映されます。
   *
   * **`data-if` が偽の分岐で収集から除外されたキーは、土台からも落とします。**
   * 除外は「表示中の分岐の入力値だけが直列化され、非表示分岐の値との競合は発生
   * しません」（仕様の `data-if-false` 分岐とフォーム送信）を保証するためのもので、
   * 土台の値が残るとこの保証が崩れ、表示条件から外れた項目が保存値・送信データに
   * 残ります。引き継ぐのは**宣言の無いキー**だけです（`id` や表示専用のラベル
   * など、そもそもどの入力欄も表さないキー）。この区別は条件式の評価スコープ
   * （`buildConditionScope()`）が使うものと同じです。
   *
   * プロトタイプ汚染につながるキー（`__proto__` など）は読み飛ばします。式評価は
   * これらをバインドキーとして受け付けないため、載せても参照できず、`__proto__` に
   * 至っては代入でオブジェクトのプロトタイプが差し替わってしまいます。
   *
   * **土台に無いキーは `resolveBase` で解決します。** フォーム自身が収集キーを
   * 持たず祖先が持っている構成では、土台がここに無いためです（仕様「双方向
   * バインディングの自動更新」の「土台はフォーム自身のバインドデータに限りません」）。
   * 呼び出し側で土台を組み立ててから渡す形にしないのは、上のプロトタイプ汚染の
   * ガードを迂回させないためです（解決した値の代入もこのループの中で行います）。
   * 入れ子のレコードへ再帰する際は渡しません（解決するのはトップレベルの収集キー
   * だけで、入れ子のキーはバインドキーではないため）。
   *
   * @param previous 直前のバインドデータ（無い場合は null）
   * @param collected 収集値
   * @param resolveBase 土台に無いキーの土台を返す関数。省略時は解決しない
   * @returns 収集値を重ねたバインドデータ
   */
  public static mergeCollectedValues(
    previous: Record<string, unknown> | null,
    collected: Record<string, unknown>,
    resolveBase: ((key: string) => unknown) | null = null,
  ): Record<string, unknown> {
    const merged: Record<string, unknown> = {...(previous ?? {})};
    for (const [key, value] of Object.entries(collected)) {
      if (Form.UNSAFE_MERGE_KEYS.has(key)) {
        continue;
      }
      const base =
        previous && Object.prototype.hasOwnProperty.call(previous, key)
          ? previous[key]
          : resolveBase?.(key);
      merged[key] = Form.overlayCollectedValue(base, value);
    }
    const excluded = Form.COLLECTED_EXCLUDED_KEYS.get(collected);
    if (excluded) {
      for (const key of excluded) {
        // 表示中の分岐にも同じキーがあれば収集値が載っている。落とすのは、
        // どの表示中の入力欄も表していないキーだけ。
        if (!(key in collected)) {
          delete merged[key];
        }
      }
    }
    return merged;
  }

  /**
   * 収集値の 1 項目を、直前の値へ重ねます。
   *
   * @param previous 直前の値
   * @param collected 収集値
   * @returns 重ね合わせた値
   */
  private static overlayCollectedValue(
    previous: unknown,
    collected: unknown,
  ): unknown {
    if (Array.isArray(collected)) {
      if (!Array.isArray(previous)) {
        return collected;
      }
      const identified = Form.overlayIdentifiedRows(previous, collected);
      if (identified !== null) {
        return identified;
      }
      return collected.map((item, index) =>
        Form.overlayCollectedValue(previous[index], item),
      );
    }
    const collectedRecord = Form.asPlainRecord(collected);
    const previousRecord = Form.asPlainRecord(previous);
    if (collectedRecord === null || previousRecord === null) {
      return collected;
    }
    return Form.mergeCollectedValues(previousRecord, collectedRecord);
  }

  /**
   * 式の先頭にある素の経路を切り出す正規表現。
   *
   * 1 つめの捕獲が経路、2 つめが残りです。`data-each` は式なので、経路として読める
   * ものだけを経路として扱います。
   */
  private static readonly LEADING_PATH_PATTERN =
    /^\s*([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*([\s\S]*)$/;

  /**
   * 式の先頭にある素の経路を返します。
   *
   * `rows` や `candidates.content` のような素の経路と、既定値を添えただけの
   * `rows || []` / `rows ?? []` を経路として扱います。それ以外（関数呼び出しや
   * 添字など）は経路として読めないものとして null を返します。
   *
   * `null` を返す 2 つの分岐は、呼び出し側から見て同じ結論（判定できないので従来
   * どおりリストキーを使う）になるため、**振る舞いとしては区別できません**。回帰
   * テストで押さえられるのは「`|| []` を経路として読む」側だけです
   * （`tests/each-source-differs-from-form-list.test.ts`）。
   *
   * @param expression 対象の式
   * @returns 先頭の経路。経路として読めない場合は null
   */
  private static resolveLeadingPath(expression: string): string | null {
    const matched = Form.LEADING_PATH_PATTERN.exec(expression);
    if (!matched) {
      return null;
    }
    const rest = matched[2].trim();
    if (rest !== '' && !rest.startsWith('||') && !rest.startsWith('??')) {
      return null;
    }
    return matched[1].replace(/\s+/g, '');
  }

  /**
   * `data-each` の取得元が `data-form-list` の収集先と同じ配列かを判定します。
   *
   * 行のリストキーは `data-each` の**取得元**の要素から作ります（`data-each-key` は
   * 取得元の項目名です）。そのキーで収集先の配列を引けるのは、取得元と収集先が同じ
   * 配列のときだけです。別の配列を指す構成（候補一覧を繰り返して、選択結果を別の
   * キーへ集める）では、どの行のキーも収集先には無いため、リストキーによる対応付け
   * は全滅します。収集では全行が「配列から消えた行」と判定されて収集値が空配列に
   * なり、書き戻しでは全行が「対応する要素なし」になります。同じ前提は要素データを
   * 行の入力欄へ反映する経路（`Core.applyRowFormValues()`）にもあり、取得元の要素
   * データで行の入力欄を上書きするため、取得元に無い `name` の欄が空になります。
   *
   * 判定は宣言だけで行います（実行時の値に依らせると、配列が一時的に空のときに
   * 判定が揺れます）。`data-each` の式の先頭の経路の**末尾の区間**を `data-form-list`
   * の名前と比べます。収集先の名前は収集構造の 1 区間なので、同じ配列であれば
   * 取得元の経路の末尾もその名前になります（`items` / `dialog.items` / `r.items`）。
   *
   * 経路として読めない式（関数呼び出しなど）は判定できないため true を返し、
   * 従来どおりリストキーで対応付けます。判定できないことを理由に対応付けを緩めると、
   * 行の挿入・削除で値がずれる問題（0.39.2 で修正）が戻ってしまいます。
   *
   * @param container `data-form-list` を持つコンテナのフラグメント
   * @returns 同じ配列を指す場合、または判定できない場合は true
   */
  public static isCollectedListFromEachSource(
    container: ElementFragment,
  ): boolean {
    const listName = container.getAttribute(`${Env.prefix}form-list`);
    if (listName === null || listName === undefined || listName === '') {
      // 収集先の宣言が無い（入力要素へ付けた省略形など）。対象外。
      return true;
    }
    const each = container.getRawAttribute(`${Env.prefix}each`);
    if (typeof each !== 'string' || each.trim() === '') {
      // `data-each` で描いていない行。リストキー自体を持たない。
      return true;
    }
    const path = Form.resolveLeadingPath(each);
    if (path === null) {
      return true;
    }
    const segments = path.split('.');
    return segments[segments.length - 1] === String(listName);
  }

  /**
   * 配列要素のリストキーと、その要素の位置の対応表を作ります。
   *
   * キーは `data-each` の差分更新と同じ規則（`Core.createListKey()`）で作ります。
   * 呼び出し側で作り直すと行の対応付けが差分更新とずれるためです。すべての要素に
   * 対してキーを作ります（`Core.createListKey()` は非オブジェクトも扱えます）。
   * 作らない要素を残すと、対応する行が「配列に無い行」と誤判定されます。
   *
   * 同じキーが重複する場合は位置を出現順に並べ、呼び出し側が順に消費します
   * （重複時は出現順の対応と同じ挙動になります）。
   *
   * @param items 対象の配列
   * @param keyArg `data-each-key` の指定（無ければ null）
   * @returns リストキーごとの位置の配列
   */
  private static createRowKeyIndexes(
    items: unknown[],
    keyArg: string | null,
  ): Map<string, number[]> {
    const indexes = new Map<string, number[]>();
    items.forEach((item, index) => {
      const key = Core.createListKey(
        item as Record<string, unknown> | string | number,
        keyArg,
        index,
      );
      const positions = indexes.get(key);
      if (positions) {
        positions.push(index);
      } else {
        indexes.set(key, [index]);
      }
    });
    return indexes;
  }

  /**
   * 入力欄へ書き戻す行と配列要素を対応付けます。
   *
   * 逆方向同期（`syncValues()`）は `Core.setBindingData()` の中で `data-each` の行生成
   * より**前**に走るため、行を挿入・削除した直後は「配列の要素数と画面の行数が
   * 食い違う」状態で書き戻しが走ります。位置で組み合わせると、挿入・削除位置より
   * 後の行がひとつずつずれた値を受け取ります（挿入なら後続の行が手前の行の値に
   * なります）。`data-each` が行へ付けたリストキーで対応付けて防ぎます。
   *
   * 配列に無いキーの行は、これから取り除かれる古い行なので `null` を返します
   * （呼び出し側が「値を触らない」扱いにします）。逆に、行がまだ無い配列要素は
   * 行の生成時に `syncRowValues()` が拾います。
   *
   * @param rows 画面にある行のフラグメント
   * @param items 対象の配列
   * @param keyArg `data-each-key` の指定（無ければ null）
   * @returns 行ごとに対応する配列要素（対応が無い行は null）。
   *     対応付けができない場合は null（位置での組み合わせへ退く）
   */
  private static pairRowsWithItems(
    rows: ElementFragment[],
    items: unknown[],
    keyArg: string | null,
  ): Array<unknown | null> | null {
    const keys = rows.map(row => row.getListKey());
    if (keys.some(key => key === null)) {
      // `data-each` で描いていない行（静的に書いた行など）は位置で組み合わせる。
      return null;
    }
    const remaining = Form.createRowKeyIndexes(items, keyArg);
    return keys.map(key => {
      const positions = remaining.get(key as string);
      if (!positions || positions.length === 0) {
        return null;
      }
      return items[positions.shift() as number];
    });
  }

  /**
   * 収集した行を、リストキーで配列要素へ対応付けて重ねます。
   *
   * 出現順の対応は「配列と画面の行数・並びが一致している」ことを前提にします。
   * 行の削除は配列を先に更新して画面を描き直すため、描き直しの前に収集が走ると
   * 前提が崩れ、残った行が消えた行の値を受け取ったり、`id` を持たない行が増えたり
   * します。`data-each` が行へ付けたリストキーで対応付ければ、この崩れを避けられます。
   *
   * 配列に無いリストキーの行は、配列から消えた行が画面に残っているものとして落とし
   * ます。行の増減は配列を先に更新するため、配列に無い行は常に古い画面です。
   *
   * 逆に、**収集した行に対応しない配列要素は元の位置に元の値のまま残します**（仕様
   * 「行の対応付けと `data-each-key`」の「収集した行に対応しない配列要素」）。収集は
   * 集められた行だけを集めるため、収集した行だけで組み立て直すと、絞り込んだ一覧
   * （`data-each="rules.filter(...)"`）を `data-form-list="rules"` で収集する構成で、
   * 絞り込みで除かれた要素が丸ごと失われます（行そのものを `data-if` で隠した場合も
   * 同様です）。並びも土台の配列に従うため、配列を先に入れ替えて画面を描き直す前に
   * 収集が走っても（`row-prev` の直後など）並びが巻き戻りません。
   *
   * @param previous 直前の配列（配列要素が権威）
   * @param collected 収集した行配列
   * @returns 重ね合わせた配列。対応付けができない場合は null（出現順へ退く）
   */
  private static overlayIdentifiedRows(
    previous: unknown[],
    collected: unknown[],
  ): unknown[] | null {
    const identity = Form.COLLECTED_ROW_IDENTITY.get(collected);
    if (identity && !identity.identifiesItems) {
      // `data-each` の取得元と収集先が別の配列。リストキーは取得元の要素から作られる
      // ため、収集先の要素は引けない（`isCollectedListFromEachSource()`）。出現順が
      // この構成での正しい対応なので警告しない。
      return null;
    }
    if (!identity) {
      // 収集を経ていない配列（識別情報の記録が無い）。収集値をたどって作り直す
      // 処理が配列を複製したまま引き継がなかった場合もここへ来る。
      //
      // 入力要素へ付けた `data-form-list`（`<input name="tags" data-form-list>`）が
      // 集めるスカラの配列も識別情報を持たない。こちらは出現順で対応させるのが
      // 正しい構成なので、行らしい配列（素のオブジェクトを含む）に限って知らせる。
      if (collected.some(item => Form.asPlainRecord(item) !== null)) {
        Form.warnPositionalRowFallback('識別情報が引き継がれていません');
      }
      return null;
    }
    if (identity.keys.length !== collected.length) {
      Form.warnPositionalRowFallback('収集後に行の数が変わっています');
      return null;
    }
    if (identity.keys.some(key => key === null)) {
      // `data-each` で描いていない行が混じっている（静的に書いた行など）。
      // これは想定した構成なので警告しない。
      return null;
    }
    const remaining = Form.createRowKeyIndexes(previous, identity.keyArg);
    // 土台は配列そのもの。収集した行に対応する位置だけを上書きする。
    const merged = previous.slice();
    for (let index = 0; index < collected.length; index += 1) {
      const key = identity.keys[index] as string;
      const candidates = remaining.get(key);
      if (!candidates || candidates.length === 0) {
        // 配列から消えた行。画面に残っているだけなので取り込まない。
        continue;
      }
      // 同じキーが重複する場合は出現順に消費する（重複時は出現順と同じ挙動）。
      const previousIndex = candidates.shift() as number;
      merged[previousIndex] = Form.overlayCollectedValue(
        previous[previousIndex],
        collected[index],
      );
    }
    return merged;
  }

  /**
   * 祖先のバインドデータ更新を、配下のフォームへ反映します。
   *
   * `data-form-arg` を宣言したフォームへは入力欄まで流し込みます。対象は「当該キーを
   * 所有するのが更新された祖先自身」であるフォームだけです。間に同名キーを持つ要素が
   * あればそちらが権威なので対象外とします。
   *
   * `data-form-arg` の無い収集単位（`<form>` と `data-form` コンテナ）には、双方向
   * コミットが作ったコピーの解除だけを行います（仕様「祖先が所有する値の反映
   * （`data-form-arg` なし）」の「祖先が当該キーを更新したときに解除するため、以降の
   * 更新が届かなくなることはありません」）。解除しないと、一度でも入力した収集単位は
   * 以降どの再取得も受け付けません。入力欄へ流し込まないのは、どのキーが対応するかを
   * 宣言していないためです（同節の「入力欄への流し込みは `data-form-arg` を宣言した
   * 場合だけです」）。行の入力欄は解除後の再評価で `data-each` の行単位の反映が
   * 拾います。
   *
   * 更新が始まった後に初期化されたフォームも対象外です。祖先の更新は初期化前の
   * 状態を運んでいるため、流し込むとクリアしたはずの値が復活します。
   *
   * @param fragment 更新された祖先のフラグメント
   * @param resetSequence 更新が始まった時点の初期化の通番
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @param previous 更新前の祖先の生バインドデータ。渡すと値が変わったキーだけ解除する
   * @param clearEdits コピーを解除するとき、解除したキーを参照する欄の編集の印も
   *     解除するか（`SetBindingDataOptions.clearReleasedCopyEdits`）
   * @returns 反映完了の Promise
   */
  public static syncAncestorArgForms(
    fragment: ElementFragment,
    resetSequence: number,
    origin: ValueChangeOrigin | null = null,
    previous: Record<string, unknown> | null = null,
    clearEdits = false,
  ): Promise<void> {
    const promises: Promise<void>[] = [];
    for (const {form, key} of Form.collectArgForms(fragment)) {
      if (form.wasResetAfter(resetSequence)) {
        continue;
      }
      const owner = Form.resolveAncestorArgOwner(form, key);
      if (!owner || owner.owner !== fragment) {
        continue;
      }
      promises.push(Form.pushAncestorArgValue(form, key, owner.value, origin));
    }
    const current = fragment.getRawBindingData();
    for (const {form, keys} of Form.collectShadowingContainers(fragment)) {
      if (form.wasResetAfter(resetSequence)) {
        continue;
      }
      // そのキーの値が実際に変わったときだけ解除する。変わっていない更新（同じ
      // 祖先の別キーだけを更新した場合など）で解除すると、利用者が確定した編集を
      // 巻き戻してしまう。参照の比較だけでは足りない（同じ内容の別オブジェクトを
      // 供給した更新で解除してはならない）ため、内容を比べる。
      //
      // キーごとの判定結果のメモ化と、参照が同じ場合に直列化を省く速い経路は、
      // どちらも入れて計測したが差が出なかったため置いていない（フォーム 10・
      // 配列 200 件・更新 20 回で、有無の差は実行ごとのばらつきの範囲内）。
      const changed = keys.filter(
        key =>
          Form.createArgValueSignature(previous?.[key]) !==
          Form.createArgValueSignature(current?.[key]),
      );
      if (changed.length === 0) {
        continue;
      }
      promises.push(Form.releaseOwnCopy(form, changed, origin, clearEdits));
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 配下の収集単位のうち、祖先のキーをコピーでシャドーしているものを列挙します。
   *
   * 収集単位は `<form>` と `data-form` コンテナの両方です（`Form.getFormFragment()`
   * が対象にする範囲と揃えます）。どちらも双方向コミットの書き込み先になるため、
   * どちらもコピーを作って祖先をシャドーしえます。仕様「祖先が所有するレコードの
   * 反映（`data-form-arg`）」が `data-form` を対象外とするのは**入力欄への流し込み**
   * についてで、シャドーの解除には当てはまりません。
   *
   * `data-form-arg` を宣言した `<form>` は除きます。そちらは `collectArgForms()` が
   * 扱い、`pushAncestorArgValue()` が入力欄への流し込みまで行います。
   *
   * 列挙するキーは、収集単位自身の生バインドデータが持ち、かつ**初期 `data-bind`
   * 宣言に無い**キーに限ります。宣言のあるキーは双方向コミットが作ったコピーでは
   * なく自身の宣言なので、祖先が同名のキーを更新しても落としてはなりません。
   *
   * @param root 走査の起点フラグメント（更新された祖先）
   * @returns 収集単位のフラグメントと、それが `root` のキーをシャドーしているキー名の
   *     一覧。シャドーしているキーが無い収集単位は含みません
   */
  private static collectShadowingContainers(
    root: ElementFragment,
  ): Array<{form: ElementFragment; keys: string[]}> {
    const argAttribute = `${Env.prefix}form-arg`;
    const result: Array<{form: ElementFragment; keys: string[]}> = [];
    root
      .getTarget()
      .querySelectorAll(`form:not([${argAttribute}]), [${Env.prefix}form]`)
      .forEach(element => {
        const form = Fragment.get(element as HTMLElement);
        if (!(form instanceof ElementFragment)) {
          return;
        }
        const raw = form.getRawBindingData();
        if (raw === null) {
          return;
        }
        const initial = Form.getInitialBindingData(form);
        const keys = Object.keys(raw).filter(key => {
          if (Object.prototype.hasOwnProperty.call(initial ?? {}, key)) {
            return false;
          }
          return Form.resolveAncestorKeyOwner(form, key)?.owner === root;
        });
        if (keys.length > 0) {
          result.push({form, keys});
        }
      });
    return result;
  }

  /**
   * 双方向コミットが作ったコピーを、フォーム自身のバインドデータから取り除きます。
   *
   * 取り除くと、フォーム内の式とフラグメントの継承は祖先の値を見るようになります。
   * 入力欄へは触りません（`data-each` の行は解除後の再評価で描き直され、行単位の
   * 反映が値を入れます）。
   *
   * @param form フォームのElementFragment
   * @param keys 取り除くキー名の一覧
   * @param origin 値の由来（通番と種別）。祖先の更新を起こした操作のものを引き継ぐ
   * @param clearEdits 取り除いたキーを参照する欄の編集の印を解除するか
   * @returns 反映完了の Promise
   */
  private static releaseOwnCopy(
    form: ElementFragment,
    keys: string[],
    origin: ValueChangeOrigin | null,
    clearEdits: boolean,
  ): Promise<void> {
    const raw = form.getRawBindingData();
    if (raw === null) {
      return Promise.resolve();
    }
    const rest = {...raw};
    for (const key of keys) {
      delete rest[key];
    }
    // 由来が分かっている場合は、その通番と種別を引き継ぐ（呼び出し時点で発番し直すと、
    // 祖先の更新を起こした操作より新しい番号を得てしまう）。
    const sequence = origin?.sequence ?? ElementFragment.nextSequence();
    // 複製を外すと、外したキーを参照する欄は祖先の値で決まる。印を解くのは、祖先の
    // 更新が編集の権威を譲る供給のときの、その欄だけにする。配下すべての印を解くと、
    // 関係のない欄の編集まで宣言バインドの評価結果へ戻る（仕様「ユーザー編集と宣言
    // バインドの権威」の「外れるキーと関係のない欄の印は、複製が外れても残ります」）。
    // 配下すべてを解く供給（`Core.setBindingData()` の直接呼び出しなど）は、祖先の
    // 側で解除済み。
    if (clearEdits) {
      Core.clearUserEditMarksSuppliedBy(form, keys, sequence);
    }
    return Core.setBindingData(form.getTarget(), rest, {
      kind: origin?.kind ?? 'supply',
      sequence,
      clearUserEdits: false,
    });
  }

  /**
   * 指定要素の配下にある `data-form-arg` 付きフォームを列挙します。
   *
   * @param root 走査の起点フラグメント
   * @returns フォームフラグメントと `data-form-arg` のキー名の組
   */
  public static collectArgForms(
    root: ElementFragment,
  ): Array<{form: ElementFragment; key: string}> {
    const attribute = `${Env.prefix}form-arg`;
    const elements = root.getTarget().querySelectorAll(`form[${attribute}]`);
    const result: Array<{form: ElementFragment; key: string}> = [];
    elements.forEach(element => {
      const form = Fragment.get(element as HTMLElement);
      if (!(form instanceof ElementFragment)) {
        return;
      }
      const arg = form.getAttribute(attribute);
      if (!arg) {
        return;
      }
      result.push({form, key: String(arg)});
    });
    return result;
  }

  /**
   * 祖先が所有するレコードを、フォームの入力欄へ流し込みます。
   *
   * 前回流し込んだ内容と同じであれば何もしません。同じ値でも書き戻すと、利用者が
   * 確定した編集を巻き戻してしまうためです。
   *
   * フォーム自身が同名のキーを持っている場合（双方向コミットが書き込んだコピー）は
   * それを取り除きます。残したままにすると以降の祖先の更新がシャドーされ、
   * フォーム内の式が参照する値と入力欄の内容が食い違います。
   *
   * @param form フォームのElementFragment
   * @param key `data-form-arg` で指定されたキー名
   * @param value 祖先が所有する値
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @returns 反映完了の Promise
   */
  private static pushAncestorArgValue(
    form: ElementFragment,
    key: string,
    value: Record<string, unknown>,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    const element = form.getTarget();
    const signature = Form.createArgValueSignature(value);
    if (signature !== null) {
      if (Form.LAST_ANCESTOR_ARG_VALUES.get(element) === signature) {
        return Promise.resolve();
      }
      Form.LAST_ANCESTOR_ARG_VALUES.set(element, signature);
    } else {
      Form.LAST_ANCESTOR_ARG_VALUES.delete(element);
    }
    const raw = form.getRawBindingData();
    if (raw && Object.prototype.hasOwnProperty.call(raw, key)) {
      // コピーを解除すれば、フォーム自身のバインドデータ更新に伴う逆方向同期で
      // 入力欄へ反映される（`resolveSyncValues()` が祖先へフォールバックする）。
      // 流し込む値は印ではなく通番で適用の可否が決まるため、印は解かない（仕様
      // 「ユーザー編集と宣言バインドの権威」の「`name` で入力欄へ流し込まれる値
      // （…`data-form-arg`…）は、印ではなく通し番号で適用の可否が決まります」）。
      return Form.releaseOwnCopy(form, [key], origin, false);
    }
    return Form.syncValues(form, value, false, origin);
  }

  /**
   * 流し込み済み判定に使う値の署名を作ります。
   *
   * @param value 対象の値
   * @returns JSON 文字列。直列化できない場合は null（毎回反映する扱いにする）
   */
  private static createArgValueSignature(value: unknown): string | null {
    try {
      return JSON.stringify(value) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * `data-import` で取り込んだ断片の入力欄へ、囲む `<form>` の今の値を入れます。
   *
   * `restoreInitialValues()` はフォームごとに 1 回だけなので、その後に届いた断片の
   * 入力欄には値が入りません。空のまま残すと、次の `change` で空の値を収集し、
   * バインドデータと `data-store` の保存値まで消えます（仕様「`data-import`」の
   * 「取り込んだ断片の入力欄には、フォームの今の値を入れます」）。
   *
   * 断片の外の入力欄には触りません。
   *
   * @param host 取り込み先のフラグメント
   * @param origin 値の由来。断片を置いた時点の通番を渡し、それより後の編集を守る
   * @returns 反映完了の Promise
   */
  public static syncImportedValues(
    host: ElementFragment,
    origin: ValueChangeOrigin,
  ): Promise<void> {
    const form = Fragment.get(host.getTarget().closest('form'));
    if (!(form instanceof ElementFragment)) {
      return Promise.resolve();
    }
    return Form.setPartValues(
      form,
      Form.resolveSyncValues(form, form.getRawBindingData() ?? {}),
      false,
      false,
      false,
      new Map(),
      origin,
      host,
    );
  }

  /**
   * 初期 `data-bind` の値を配下の入力欄へ反映します。
   *
   * `Core.setBindingData()` 経由の逆方向同期は `data-bind` 属性を**更新した**ときに
   * だけ走るため、初期スキャンで読み込んだ `data-bind` は入力欄へ反映されません。
   * その結果、`name` に対応する値を持つ `<select>` やチェックボックスが未選択のまま
   * 残り、最初の `change` で全項目を収集した際に空値として確定して他項目の値を失う
   * 問題がありました。本メソッドは初回スキャン時に一度だけ逆方向同期を適用します。
   *
   * 対象は `<form>` 要素のうち `data-bind` を持つもの、および `data-form-arg` の
   * キーを祖先の `data-bind` が所有するものです。`data-bind` に含まれないキーの
   * 入力欄は `setPartValues()` の規則により既存値が維持されるため、HTML の `value`
   * 属性で与えた初期値は保たれます。
   *
   * @param root 走査の起点要素
   * @returns 反映完了の Promise
   */
  public static restoreInitialValues(root: HTMLElement): Promise<void> {
    const forms: HTMLFormElement[] = [];
    if (root instanceof HTMLFormElement) {
      forms.push(root);
    }
    root.querySelectorAll('form').forEach(form => {
      forms.push(form);
    });
    const promises: Promise<void>[] = [];
    for (const form of forms) {
      if (Form.INITIAL_RESTORED_FORMS.has(form)) {
        continue;
      }
      const fragment = Fragment.get(form);
      if (!(fragment instanceof ElementFragment)) {
        continue;
      }
      const data = fragment.getRawBindingData();
      const arg = fragment.getAttribute(`${Env.prefix}form-arg`);
      const key = arg ? String(arg) : null;
      // フォーム自身が当該キーを持たない場合は祖先所有のレコードを探す。
      const ancestor =
        key !== null &&
        !(data && Object.prototype.hasOwnProperty.call(data, key))
          ? Form.resolveAncestorArgOwner(fragment, key)
          : null;
      if (!data && !ancestor) {
        // data-bind も祖先所有キーも無いフォームは反映対象が無い。
        continue;
      }
      Form.INITIAL_RESTORED_FORMS.add(form);
      if (ancestor) {
        promises.push(
          Form.pushAncestorArgValue(fragment, key as string, ancestor.value),
        );
        continue;
      }
      promises.push(
        Form.syncValues(
          fragment,
          Form.resolveSyncValues(fragment, data as Record<string, unknown>),
        ),
      );
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 同名チェックボックス・ラジオの群を、群単位で収集します。
   *
   * 仕様「反映待ちの間に起きた変化」の「**同名チェックボックス・ラジオの群は、欄ごと
   * ではなく群単位で保護します**」「群のいずれかの欄が要求より後に操作されていれば、
   * その群の現在の選択集合をそのまま保護します」に対応します。群の値は 1 つのキーに
   * 対する選択の集合なので、操作された欄だけを取り出すと集合が壊れます。
   *
   * 群の範囲は仕様「反映待ちの間に起きた変化」の「群の範囲は、収集値の同じ階層です」
   * に従い、`resolveCollectionScope()` が返す階層の中だけを数えます。収集の対象外の
   * 部分木（`data-form-detach`・非表示分岐）と、別の階層（入れ子の `data-form-object` /
   * `data-form-list` の行）は数えません。同じ群かどうかは「群の同一性は**収集キー**で
   * 判断します」のとおり `resolveFieldName()` の結果で判定します（DOM の `name` で
   * 判定すると、`data-form-name` だけを宣言した別のキーの群と混ざる）。
   *
   * 走査は DOM 検索ではなくフラグメントの木で行います。収集（`getPartValues()`）と
   * 同じ木をたどることで階層と除外の判定を一致させ、Haori が管理していない要素
   * （外部ウィジェットの内部の入力欄など）へフラグメントを生やさないためです。
   * チェック状態と送信値は仕様「収集は DOM を真とする」のとおり DOM から読みます。
   *
   * @param fragment 群のいずれかの入力欄のフラグメント
   * @param isValueList `data-form-list` を併記しているかどうか
   * @param minUserEditSequence 編集の基準となる通し番号
   * @returns 基準より後の操作があったかどうかと、現在の選択集合
   */
  private static collectGroupSelection(
    fragment: ElementFragment,
    isValueList: boolean,
    minUserEditSequence: number,
  ): {edited: boolean; value: unknown} {
    const members: ElementFragment[] = [];
    Form.collectGroupMembers(
      Form.resolveCollectionScope(fragment),
      String(Form.resolveFieldName(fragment)),
      members,
    );
    let edited = false;
    const selected: string[] = [];
    for (const member of members) {
      if (member.getUserEditSequence() > minUserEditSequence) {
        edited = true;
      }
      const element = member.getTarget();
      if (element instanceof HTMLInputElement && element.checked) {
        selected.push(element.value);
      }
    }
    if (isValueList) {
      // 仕様「同名チェックボックス・ラジオの収集値の形」: 併記時は常に配列。
      return {edited, value: Form.markCompleteSet(selected)};
    }
    if (selected.length === 0) {
      return {edited, value: null};
    }
    return {
      edited,
      value:
        selected.length === 1 ? selected[0] : Form.markCompleteSet(selected),
    };
  }

  /**
   * 収集値の新しい階層を始める要素かどうかを判定します。
   *
   * `getPartValues()` の分岐と同じ規則です。収集キー（`name` / `data-form-name`）を
   * 持つ要素は値そのものを表すため階層を作らず、`data-form-object` /
   * `data-form-list` に**属性値がある**ときだけ階層が変わります（属性値の無い
   * `data-form-list` は入力要素の値を配列として集める印で、階層は作りません）。
   *
   * @param fragment 判定するフラグメント
   * @returns 新しい階層を始める場合は true
   */
  private static startsCollectionLevel(fragment: ElementFragment): boolean {
    if (Form.resolveFieldName(fragment)) {
      return false;
    }
    return Boolean(
      fragment.getAttribute(`${Env.prefix}form-object`) ||
        fragment.getAttribute(`${Env.prefix}form-list`),
    );
  }

  /**
   * 収集値の階層（同じキーの集まる範囲）となるフラグメントを解決します。
   *
   * 仕様「反映待ちの間に起きた変化」の「群の範囲は、収集値の同じ階層です」
   * 「`data-form-list` の**行**、`data-form-object`、最近傍のフォーム（`<form>` または
   * `data-form`）のうち最も内側の範囲です」に対応します。`data-form-object` は自身が
   * 階層、`data-form-list` はその直下の要素（= 行）が階層です。フォームの外（どの
   * 階層にも囲まれていない構成）では、たどり着いた最上位の要素を範囲とします。
   *
   * ラジオの排他制御の範囲（`resolveGroupScope()`）とは別の概念です。あちらは HTML の
   * グループの範囲で `data-form-object` を境界としませんが、こちらは収集値のキーの
   * 範囲なので `data-form-object` も境界になります。
   *
   * @param fragment 起点のフラグメント
   * @returns 階層となるフラグメント
   */
  private static resolveCollectionScope(
    fragment: ElementFragment,
  ): ElementFragment {
    let current = fragment;
    let parent = current.getParent();
    while (parent !== null) {
      if (Form.startsCollectionLevel(parent)) {
        // `data-form-object` は自身が階層。`data-form-list` は行が階層になるため、
        // その直下の要素（たどってきた側）を返す。両方ある場合の優先順は
        // `getPartValues()` と同じく `data-form-object` が先。
        return parent.getAttribute(`${Env.prefix}form-object`)
          ? parent
          : current;
      }
      if (Form.isFormScopeRoot(parent)) {
        return parent;
      }
      current = parent;
      parent = parent.getParent();
    }
    return current;
  }

  /**
   * フォームの範囲の根（`<form>` または `data-form`）かどうかを判定します。
   *
   * @param fragment 判定するフラグメント
   * @returns フォームの範囲の根であれば true
   */
  private static isFormScopeRoot(fragment: ElementFragment): boolean {
    return (
      fragment.getTarget() instanceof HTMLFormElement ||
      fragment.hasAttribute(`${Env.prefix}form`)
    );
  }

  /**
   * 階層の中から、同じ収集キーを持つ群の欄を集めます。
   *
   * 収集（`getPartValues()`）と同じ判定で部分木を刈ります。別の階層（入れ子の
   * `data-form-object` / `data-form-list`）と、収集の対象外の部分木
   * （`data-form-detach`・非表示分岐の `data-if-false`）へは入りません。仕様
   * 「反映待ちの間に起きた変化」の「収集の対象外である部分木の欄も群に含めません」
   * に対応します。
   *
   * 入れ子のフォームはここでは刈りません。範囲の解決（`resolveCollectionScope()`）が
   * 最近傍のフォームで止まるため、内側の欄は内側のフォームを範囲として数え直され、
   * 同じキーへの書き込みはそちらが後に来ます（刈っても結果は変わらない）。
   *
   * @param fragment 走査するフラグメント（最初の呼び出しでは階層の根）
   * @param key 群の収集キー
   * @param members 集める先
   */
  private static collectGroupMembers(
    fragment: ElementFragment,
    key: string,
    members: ElementFragment[],
  ): void {
    if (
      Form.isGroupedCheckable(fragment) &&
      String(Form.resolveFieldName(fragment)) === key
    ) {
      members.push(fragment);
    }
    for (const child of fragment.getChildElementFragments()) {
      if (
        Form.startsCollectionLevel(child) ||
        child.hasAttribute(`${Env.prefix}form-detach`) ||
        // `data-if-false` は hide() が DOM へ直接付与するため実 DOM 属性を見る
        // （`getPartValues()` と同じ理由）。
        child.getTarget().hasAttribute(`${Env.prefix}if-false`)
      ) {
        continue;
      }
      Form.collectGroupMembers(child, key, members);
    }
  }

  /**
   * 「集合として完結した値」として印を付けます。
   *
   * 群の選択集合は 1 つのキーに対する完全な値なので、応答データへ重ねるときに
   * 位置合わせで要素ごとに混ぜてはいけません（`data-form-list` の行の配列とは
   * 意味が違います）。印は `Procedure` の `mergeUserEdits()` が見て、丸ごと
   * 置き換えます。
   *
   * @param value 印を付ける配列
   * @returns 同じ配列
   */
  private static markCompleteSet(value: unknown[]): unknown[] {
    Form.COMPLETE_SET_VALUES.add(value);
    return value;
  }

  /**
   * 「集合として完結した値」の印が付いているかを返します。
   *
   * `Procedure` の `mergeUserEdits()` から参照するためだけに公開しています。仕様書に
   * 載る API ではないため、利用者向けの機能として扱わないでください。
   *
   * @internal
   * @param value 判定する値
   * @returns 印が付いていれば true
   */
  public static isCompleteSetValue(value: unknown): boolean {
    return (
      value !== null &&
      typeof value === 'object' &&
      Form.COMPLETE_SET_VALUES.has(value)
    );
  }

  /**
   * 値による上書きをグループ単位で扱うべき入力要素（boolean 型でない
   * チェックボックス、またはラジオボタン）かどうかを判定します。
   *
   * @param fragment 対象フラグメント
   * @returns グループ扱いの場合 true
   */
  private static isGroupedCheckable(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    if (!(element instanceof HTMLInputElement)) {
      return false;
    }
    if (element.type === 'radio') {
      return true;
    }
    if (element.type !== 'checkbox') {
      return false;
    }
    // value="true" / value="false" は単一の boolean チェックボックスとして扱う
    return element.value !== 'true' && element.value !== 'false';
  }

  /**
   * 複数選択の select 要素かどうかを判定します。
   *
   * @param fragment 対象フラグメント
   * @returns `<select multiple>` の場合 true
   */
  private static isMultipleSelect(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    return element instanceof HTMLSelectElement && element.multiple;
  }

  /**
   * 単一フラグメントへ値を設定します。
   *
   * @param fragment 対象フラグメント
   * @param value 設定する値
   * @param emitEvents input/change イベントを発火するかどうか
   * @param origin 値の由来（通番と種別）。渡すと宛先の台帳で適用可否を判定します
   * @returns Promise（DOMの更新が完了したら解決される）
   */
  private static applyFragmentValue(
    fragment: ElementFragment,
    value:
      | string
      | number
      | boolean
      | null
      | Array<string | number | boolean | null>,
    emitEvents: boolean,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    return emitEvents
      ? fragment.setValue(value, origin)
      : fragment.syncBindingValue(value, origin);
  }

  /**
   * フラグメント内にある各入力エレメントに値を設定します。
   *
   * @param fragment 対象フラグメント
   * @param values フラグメントに設定する値のオブジェクト
   * @param force data-form-detach属性があるエレメントにも値を反映するかどうか
   * @param emitEvents input/change イベントを発火するかどうか
   * @param clearMissing values に無いキーの入力欄を空にするかどうか
   * @param listCursors 同名リストの出現位置。同じ `values` を共有する範囲で
   *     収集キーごとに何件目かを数え、配列の対応する要素を配るために使う
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @param within 渡すと、この要素の中の入力欄にだけ書く（出現位置は外の入力欄も数える）
   * @returns Promise（DOMの更新が完了したら解決される）
   */
  private static setPartValues(
    fragment: ElementFragment,
    values: Record<string, unknown>,
    force: boolean = false,
    emitEvents: boolean = true,
    clearMissing: boolean = false,
    listCursors: Map<string, number> = new Map(),
    origin: ValueChangeOrigin | null = null,
    within: ElementFragment | null = null,
  ): Promise<void> {
    const promises: Promise<void>[] = [];
    /** この入力欄へ値を書きます。`within` の外の入力欄には書きません。 */
    const apply = (
      value:
        | string
        | number
        | boolean
        | null
        | Array<string | number | boolean | null>,
    ): void => {
      if (
        within === null ||
        within.getTarget().contains(fragment.getTarget())
      ) {
        promises.push(
          Form.applyFragmentValue(fragment, value, emitEvents, origin),
        );
      }
    };
    // 仕様「`data-form-detach`」の「バインディングから除外します」は書き戻しにも
    // 及ぶ（値の供給を受けない）。コンテナへ付けた場合は「その配下すべてが収集と
    // 書き戻しの対象から外れます」ので、子への再帰も行わない。判定は
    // `hasAttribute` で行う（属性値を省略する印なので、値の有無で判定すると
    // `<input name="password" data-form-detach>` を見落とす）。
    //
    // `force`（`Form.setValues(form, values, true)`）は除外を越えて書き込む既存の
    // 抜け道なので、そのときだけ従来どおり続行する。
    if (fragment.hasAttribute(`${Env.prefix}form-detach`) && !force) {
      return Promise.resolve();
    }
    const name = Form.resolveFieldName(fragment);
    const objectName = fragment.getAttribute(`${Env.prefix}form-object`);
    const listName = fragment.getAttribute(`${Env.prefix}form-list`);
    // 入力要素に付けた `data-form-list` は属性値を省略できる（収集側と同じ規則）。
    const isValueList = fragment.hasAttribute(`${Env.prefix}form-list`);
    if (name) {
      const rawValue = values[String(name)];
      // clearMissing（data-each 行への反映）では、要素データに無いキーは「空」を
      // 意味する。要素データが行全体を規定するため、キーが無いことを「維持」と
      // 解釈すると、行の途中への挿入や並べ替えで担当要素が変わったときに前の行の
      // 入力値が残ってしまう。
      //
      // ただし宣言バインド（テンプレート式・`data-attr-*`）で値や状態が決まる入力は
      // 対象外とする。行データにキーが無くても、その値・状態はバインドの評価結果が
      // 権威であり、ここで空にすると宣言した値を消してしまう（URL パラメータ由来の
      // 値を hidden へ載せる構成など）。
      //
      // 宣言バインドの評価が解決している場合は、行データにキーが「ある」場合も
      // 上書きしない。行の反映は再評価（`Core.evaluateAll`）の直後に走るため、
      // 上書きすると評価したばかりの値を収集値（多くは空文字）で潰し、その空値が
      // 次の収集で行データへ焼き付いて以後ずっと空になる（行の中で候補から選択中の
      // 1 件を引いて hidden へ載せる構成）。評価が未解決のときは従来どおり行データを
      // 反映する（保存済みレコードからの復元で、候補が届くまでの間に値を失わない）。
      //
      // この判定の評価は描画ではないため、未解決参照の診断に記録しない（仕様
      // 「未解決参照の診断」）。まだ描かれていない入れ子の `data-each` の行テンプレート
      // にも届き、行スコープの名前を外側のスコープで評価するため、記録すると描かれれば
      // 供給される名前を「一度も供給されなかった」と報告してしまう。
      const declarativeAuthority =
        clearMissing &&
        Expression.withoutDiagnosis(() =>
          Form.hasResolvedDeclarativeState(fragment),
        );
      const clearAsMissing =
        clearMissing &&
        typeof rawValue === 'undefined' &&
        !Form.isDeclarativeStateBound(fragment);
      // undefined は「既存の入力値を維持する」の意味（後続の分岐を参照）。
      let value: unknown = rawValue;
      if (declarativeAuthority) {
        value = undefined;
      } else if (clearAsMissing) {
        value = null;
      }
      // input[type=file] へはブラウザの制約により任意の値を設定できない。
      // クリア（null / 空文字）のみ反映し、それ以外は静かにスキップする。
      // 双方向バインディングでファイル名が書き戻される正常系で警告が出るのを防ぐ。
      if (Form.isFileInput(fragment)) {
        if (value === null || value === '') {
          apply(null);
        }
        return Promise.all(promises).then(() => undefined);
      }
      if (
        isValueList &&
        Array.isArray(value) &&
        // チェックボックスグループと複数選択 select は配列そのものを状態として
        // 解釈する（後続の分岐）。位置で配ると選択状態を決められないため、
        // `data-form-list` を併記していても従来どおりそちらへ渡す。
        !Form.isGroupedCheckable(fragment) &&
        !Form.isMultipleSelect(fragment)
      ) {
        // 同名リストは、同じ `values` を共有する範囲での出現順に配列の要素を
        // 配る。まとめて 1 つの入力へ渡すとカンマ連結された文字列になり、同名の
        // 入力すべてに同じ連結文字列が入ってしまう。出現順は収集側の並びと同じ
        // なので、収集 → 書き戻しで値の対応が保たれる。
        const key = String(name);
        const cursor = listCursors.get(key) ?? 0;
        listCursors.set(key, cursor + 1);
        apply(value[cursor] ?? null);
      } else if (typeof value === 'undefined') {
        // 未指定のキーは既存の入力値を維持する。
      } else if (Array.isArray(value) && Form.isGroupedCheckable(fragment)) {
        // チェックボックスグループ: 配列に自身の値が含まれるかでチェック状態を決める
        apply(value as Array<string | number | boolean | null>);
      } else if (Array.isArray(value) && Form.isMultipleSelect(fragment)) {
        // 複数選択 select: 配列をそのまま選択状態へ反映する
        apply(value as Array<string | number | boolean | null>);
      } else if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        apply(value);
      } else if (Array.isArray(value) && fragment.collectsLines()) {
        // `data-value-type="lines"` の textarea: 配列を行として書く（仕様
        // 「`data-value-type`」）。文字列にするとカンマでつながる。
        apply(value as Array<string | number | boolean | null>);
      } else {
        apply(String(value));
      }
    } else if (objectName) {
      const rawChildValues = values[String(objectName)];
      // キーが無い（またはオブジェクトでない）場合も配下へ降りる。clearMissing
      // （data-each 行への反映）では配下の入力欄のキーも「無い」ので空にする必要が
      // あり、降りないと行の途中への挿入で使い回された DOM に前の行の選択が残る。
      // clearMissing でなければ配下の無いキーは維持になるため、降りても変わらない。
      const childValues =
        rawChildValues && typeof rawChildValues === 'object'
          ? rawChildValues
          : {};
      // values が切り替わるので出現位置も数え直す。
      const childCursors = new Map<string, number>();
      for (const child of fragment.getChildElementFragments()) {
        promises.push(
          Form.setPartValues(
            child,
            childValues as Record<string, unknown>,
            force,
            emitEvents,
            clearMissing,
            childCursors,
            origin,
            within,
          ),
        );
      }
    } else if (listName) {
      const rawChildList = values[String(listName)];
      // キーが無い場合は 0 件として配下へ降りる（`data-form-object` と同じ理由）。
      const childList = Array.isArray(rawChildList) ? rawChildList : [];
      const children = fragment.getChildElementFragments();
      // 行と配列要素はリストキーで対応付ける。位置で組み合わせると、行を挿入・削除
      // した直後（逆方向同期は `data-each` の行生成より前に走る）に、その位置より
      // 後の行がひとつずつずれた値を受け取る。
      const eachKey = fragment.getAttribute(`${Env.prefix}each-key`);
      // 取得元と収集先が別の配列のときは、リストキーで収集先の要素を引けない。
      // 引こうとすると全行が「対応する要素なし」になり、行の値が届かなくなる。
      const collectedFromEach = Form.isCollectedListFromEachSource(fragment);
      const rowsOwnedByEach =
        collectedFromEach && fragment.hasAttribute(`${Env.prefix}each`);
      const paired = collectedFromEach
        ? Form.pairRowsWithItems(
            children,
            childList,
            eachKey === null || eachKey === undefined ? null : String(eachKey),
          )
        : null;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        // 対応する配列要素が無い行（これから取り除かれる古い行、または配列より
        // 多い行）には空の値を渡す。clearMissing では入力欄が空になり、それ以外では
        // 無いキーとして値を保つ。
        const item = paired
          ? paired[i]
          : childList.length > i
            ? childList[i]
            : null;
        // 断片の入力欄だけへ入れるときは、後から行単位の反映が走らない。
        // ここで行単位の反映と同じ規則（要素データに無いキーは空にし、評価の
        // 解決した宣言バインドは上書きしない）を使う。
        const record = Form.asPlainRecord(item);
        const clearRow =
          clearMissing ||
          (within !== null && rowsOwnedByEach && record !== null);
        promises.push(
          // 行ごとに values が切り替わるので出現位置も行単位で数える。
          Form.setPartValues(
            child,
            record ?? {},
            force,
            emitEvents,
            clearRow,
            new Map(),
            origin,
            within,
          ),
        );
      }
    } else {
      for (const child of fragment.getChildElementFragments()) {
        promises.push(
          Form.setPartValues(
            child,
            values,
            force,
            emitEvents,
            clearMissing,
            listCursors,
            origin,
            within,
          ),
        );
      }
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 対象フラグメントとその子孫要素の値を初期化します。
   * 値の初期化とメッセージのクリアを行います。
   *
   * 初期化は「初期 `data-bind` 宣言の値を供給する 1 つの操作」です（仕様「`data-{event}-reset`」）。
   * したがって他の供給と同じ後勝ちの規則に従い、**この初期化より後に供給された値が
   * すでに載っている宛先へは書き込みません**（仕様「反映待ちの間に起きた変化」）。
   *
   * @param fragment 対象フラグメント
   * @param operationSequence 初期化を要求した操作の通番。**操作が起きた時点**
   *     （クリックのハンドラなど）で発番して渡すこと。既定は呼出時点で発番する。
   *     呼び出し時点で発番すると、クリックの後に届いた供給がこの初期化より小さい
   *     番号を持つことになり、後勝ちが逆転する
   * @returns すべての初期化処理が完了するPromise
   */
  public static async reset(
    fragment: ElementFragment,
    operationSequence: number = ElementFragment.nextSequence(),
  ): Promise<void> {
    // 初期化の開始を記録する。入力欄を離れた直後にクリアを押すと、その `change` に
    // よる双方向コミット（`Core.changeValue`）がまだ走っている。コミットの後段
    // （入力欄への書き戻しと、候補が揃った後の載せ直し）が初期化に割り込むと、
    // クリアしたはずの値が書き戻され、クリアが効かなくなる。通番を発番して部分木の
    // 各フラグメントへ記録し、これより前に始まったバインドデータ更新の書き戻しを
    // 無効化する（`Core.setBindingData()` を参照）。
    const bindingTargets = Form.collectBindingTargetForms(fragment);
    if (
      bindingTargets.length > 0 &&
      bindingTargets.every(form => form.isSupplyStale(operationSequence))
    ) {
      // この初期化より後に供給された値が、対象のすべてへすでに載っている。進めると
      // 後から供給された値を初期値で潰してしまう（仕様「反映待ちの間に起きた変化」）。
      return;
    }
    Form.markResetSubtree(fragment, operationSequence);

    // 初期化は明示的な値の供給なので、ユーザー編集の印を解除する。解除しないと
    // 宣言バインドの再適用が抑止されたままになり、編集した欄だけが初期化されない。
    // 解除するのは**初期化の操作の通番まで**の編集に限る。呼出時点の最新まで解除すると、
    // クリアを押した後に打った文字の印まで消え、末尾の再評価（`Core.evaluateAll()`）が
    // 宣言バインドの評価結果でその文字を上書きしてしまう（仕様「反映待ちの間に起きた
    // 変化」の「保護の対象は打鍵 1 文字ごとです」）。他の供給と同じ規則（`Core.setBindingData()`）。
    Core.clearUserEditMarks(fragment, operationSequence);

    // 値をクリア
    Form.clearValues(fragment);

    // メッセージをクリアし、data-eachの複製を削除
    await Promise.all([
      Form.clearMessages(fragment),
      Form.clearEachClones(fragment),
    ]);

    // フォーム要素をリセット
    await Queue.enqueue(() => {
      // `form.reset()` は DOM を直接書き戻すため、入力欄ごとの保護（要求より後の編集は
      // 上書きしない）を経由しない。初期化を要求した後に編集された欄の値を控え、
      // ネイティブのリセットの後に戻す。控えないと、クリアを押した直後に打った文字が
      // 画面からも収集値からも消える（仕様「反映待ちの間に起きた変化」の「反映を要求
      // した時点より後の編集は…保護します」。`change` を待たないのは同節の「保護の
      // 対象は打鍵 1 文字ごとです」）。
      const protectedEdits = Form.collectEditsAfter(
        fragment,
        operationSequence,
      );
      const element = fragment.getTarget();
      // ここで起こすネイティブのリセットは、監視側の再同期の対象外にする
      // （再同期はこの手続きの最後に 1 度だけ行う。仕様「`data-enhance`」の
      // 「再同期はどちらか一方だけが行います」）。
      Form.internalResetDepth += 1;
      try {
        if (element instanceof HTMLFormElement) {
          element.reset();
        } else {
          // 配下のフォームは個別にリセットする（`reset` イベントも従来どおり発火する）。
          element.querySelectorAll('form').forEach(form => form.reset());
          // フォームに属さない入力欄は、既定値へ戻す処理を自分で行う。**対象の要素を
          // DOM から外してはいけない**（以前は一時的な `<form>` へ移して `form.reset()`
          // を呼んでいた）。要素を外すとフラグメントが破棄され、実行時のバインドデータも
          // 失われる。同じ操作の後段の書き込み（`data-{event}-bind` など）は空のバインド
          // データを土台にするため、`data-fetch-bind` で寄せたキーが `data-bind` 属性から
          // 消え、URL が同じ `data-fetch` は再取得されないので復帰しない
          // （仕様「`data-{event}-reset`」）。
          Form.restoreDefaultValues(element);
        }
      } finally {
        Form.internalResetDepth -= 1;
      }
      // `form.reset()` は `value` / `checked` / `selected` 属性を既定値として復元する。
      // 宣言バインドは評価結果をこれらの属性へ書くため、そのままでは「前回の評価
      // 結果」が既定値として復元され、初期化したはずの欄に古い値が残る（続く値収集
      // と双方向コミットでバインドデータへ固定されてしまう）。宣言バインドで値・
      // 状態が決まる入力は DOM 側も空へ揃え、この後の再評価で現在の評価結果を
      // 入れ直す。
      Form.clearDeclarativeStateFromDom(fragment);
      // 空へ揃えた DOM は、この後の再評価で入れ直す。`data-derive` は公開するデータ
      // が同じなら配下の再評価を省くため、記録を破棄しないと空のまま残る。
      Core.invalidateDerivedSubtreeSignatures(fragment);
      // 保護対象の欄を戻す。内部値は戻さない（内部値はバインドデータへ載っている値を
      // 表すため、まだコミットされていない編集で先へ進めてはいけない。仕様「収集は
      // DOM を真とする」）。戻した値は、この後の「リセット後の値でバインドデータを
      // 更新する」段が収集して載せる。
      Form.restoreEdits(protectedEdits);
    });

    // フォーム自身のバインドデータを初期宣言（宣言が無ければ空）へ戻し、宣言キーを
    // 入力欄へ反映する。戻さないと、リセット前の双方向コミットで書き込まれた値が
    // 残り、そのキーを参照する式（`{{キー}}` や平坦キー優先のフォールバック）が
    // 直後の再評価で古い入力値を復元してしまう。
    const targetForms = bindingTargets;
    for (const formFragment of targetForms) {
      const initial = Form.getInitialBindingData(formFragment);
      if (initial === null && formFragment.getRawBindingData() === null) {
        // 自身のバインドデータを持たないフォームは祖先のデータを参照している。
        // 空のデータを作ると不要なシャドーイングを増やすため、ここでは何もしない
        // （入力欄は再評価の後に `restoreAncestorArgValues()` で戻す）。
        continue;
      }
      // 初期化が運ぶ値なので、初期化の操作の通番で供給する。呼出時点で発番すると、
      // クリックの後に届いた供給より新しい番号を得て、それを潰してしまう。
      await Core.setBindingData(formFragment.getTarget(), initial ?? {}, {
        sequence: operationSequence,
      });
    }

    // リセット後の DOM 値（HTML 属性の既定値と初期バインド値）を内部値へ再同期する。
    // 同期しないと、リセット前に変更イベントで双方向バインディングへ書き込まれた
    // 値が再評価時に復元され、画面上は既定値なのに古い値が送信される。
    Form.syncValuesFromDom(fragment);

    // 宣言バインドの評価結果を入力欄へ入れ直す。バインドデータの更新より前に行う。
    // 後にすると、宣言バインドで値が決まる入力について「収集した空の値」を
    // バインドデータへ書いてから DOM だけが評価結果へ変わるため、画面とバインド
    // データ（および `{{キー}}` の参照結果）が食い違ったまま残る。
    // 非表示の `data-if` の分岐の中は再評価しない（`Core.isInsideHiddenIfBranch()`）。
    if (!Core.isInsideHiddenIfBranch(fragment)) {
      await Core.evaluateAll(fragment);
    }

    // 祖先が所有するレコードを参照しているだけのフォームを、そのレコードの内容へ
    // 戻す。再評価の後に行うのは、`data-each` で流し込む候補がここで描き直される
    // ため（前に行うと、該当する `<option>` がまだ無く代入が無視される）。
    for (const formFragment of targetForms) {
      if (
        Form.getInitialBindingData(formFragment) !== null ||
        formFragment.getRawBindingData() !== null
      ) {
        // 自身のバインドデータを持つフォームは、上の復元で入力欄も戻っている。
        continue;
      }
      await Form.restoreAncestorArgValues(formFragment, {
        sequence: operationSequence,
        kind: 'supply',
      });
    }

    // 双方向バインディングのバインドデータをリセット後の値で更新する。
    // バインドデータを一度も持っていないフォームは対象外とする
    // （祖先のバインドデータを参照するフォームで不要なシャドーイングを起こさないため）。
    for (const formFragment of targetForms) {
      const initial = Form.getInitialBindingData(formFragment);
      if (formFragment.getRawBindingData() === null && initial === null) {
        continue;
      }
      const values = Form.getValues(formFragment);
      const arg = formFragment.getAttribute(`${Env.prefix}form-arg`);
      // 初期 data-bind 宣言を土台にリセット後のフォーム値を重ねる。リセットは
      // 「初期状態への復元」が目的のため、初期宣言のキー（入力欄に対応しない
      // フィールドを含む）を保持したうえでフォーム値を上書きする。
      let bindingData = {...(initial || {})};
      if (arg) {
        const key = String(arg);
        // 祖先が所有するキー（初期宣言に無いキー）は、リセット後もフォーム自身に
        // コピーを作らない。祖先を権威のままにするためで、作ると以降その祖先を
        // 更新してもフォーム自身の古いコピーにシャドーされて届かなくなる。
        // 入力欄の内容はこの前段の `Core.setBindingData()` で祖先の値へ戻っている。
        const ancestorOwned =
          !Object.prototype.hasOwnProperty.call(initial ?? {}, key) &&
          Form.resolveAncestorArgOwner(formFragment, key) !== null;
        if (!ancestorOwned) {
          bindingData[key] = Form.mergeCollectedValues(
            (bindingData[key] as Record<string, unknown> | undefined) ?? null,
            values,
          );
        }
      } else {
        bindingData = Form.mergeCollectedValues(bindingData, values);
        // arg なしでも、祖先が所有するキー（初期宣言に無いキー）はフォーム自身へ
        // 書き戻さない（仕様「祖先が所有する値の反映（`data-form-arg` なし）」の
        // 「リセット（`data-{event}-reset`）は、祖先が所有する値へ戻します。祖先が
        // 所有するキーはフォーム自身へ書き戻しません」）。理由は上の arg 側と同じで、
        // コピーを作ると以降その祖先を更新しても届かなくなる。
        //
        // 重ね合わせの後で落とすのは、収集値のオブジェクトに紐づく除外キーの台帳
        // （`COLLECTED_EXCLUDED_KEYS`）を切らないため。先に絞った複製を渡すと台帳が
        // 引けず、`data-if` が偽の分岐で除外したキーが土台から落ちなくなる。
        Form.deleteAncestorOwnedKeys(formFragment, initial, bindingData);
      }
      await Core.setBindingData(formFragment.getTarget(), bindingData, {
        sequence: operationSequence,
      });
    }

    // 外部ライブラリ連携を再同期する。値の復元だけでなく、バインドデータの更新と
    // 再評価（`data-each` の候補の描き直し）まで終わってから呼ぶ（仕様
    // 「`data-enhance`」の「リセットの再同期は、値の復元が終わってから 1 度だけ
    // 呼びます」）。
    Enhance.refreshSubtree(fragment.getTarget());
  }

  /**
   * 祖先が所有するキーを、リセットの書き込み対象から落とします。
   *
   * 落とすのは初期 `data-bind` 宣言に無いキーだけです。宣言のあるキーはフォーム
   * 自身が持つべき値で、祖先が同名のキーを持っていてもフォームの宣言が権威です。
   *
   * @param form フォームのElementFragment
   * @param initial 初期 `data-bind` 宣言（無い場合は null）
   * @param target リセットで書き込むバインドデータ（この場で書き換えます）
   */
  private static deleteAncestorOwnedKeys(
    form: ElementFragment,
    initial: Record<string, unknown> | null,
    target: Record<string, unknown>,
  ): void {
    for (const key of Object.keys(target)) {
      if (Object.prototype.hasOwnProperty.call(initial ?? {}, key)) {
        continue;
      }
      if (Form.resolveAncestorKeyOwner(form, key) !== null) {
        delete target[key];
      }
    }
  }

  /**
   * data-bind 属性で宣言された初期バインドデータを取得します。
   *
   * @param formFragment 対象のフォームフラグメント
   * @returns 初期バインドデータ。宣言がない場合は null。
   */
  private static getInitialBindingData(
    formFragment: ElementFragment,
  ): Record<string, unknown> | null {
    const raw = formFragment.getInitialBindAttribute();
    return raw === null ? null : Core.parseDataBind(raw);
  }

  /**
   * フラグメント配下の入力要素について、内部値を現在の DOM 値と再同期します。
   *
   * @param fragment 対象フラグメント
   */
  private static syncValuesFromDom(fragment: ElementFragment): void {
    const element = fragment.getTarget();
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      fragment.syncValue();
    }
    for (const child of fragment.getChildElementFragments()) {
      Form.syncValuesFromDom(child);
    }
  }

  /**
   * リセット後にバインドデータを更新すべきフォームフラグメントを収集します。
   * 対象がフォームの場合はそのフォーム、コンテナの場合は配下のすべての
   * フォームを対象とします。祖先フォームは対象外とします（行リセット等の
   * 部分リセットでフォーム全体のバインドデータを書き換えないため）。
   *
   * @param fragment 対象フラグメント
   * @returns フォームフラグメントのリスト
   */
  private static collectBindingTargetForms(
    fragment: ElementFragment,
  ): ElementFragment[] {
    const element = fragment.getTarget();
    const forms: HTMLFormElement[] = [];
    if (element instanceof HTMLFormElement) {
      forms.push(element);
    } else {
      forms.push(...Array.from(element.querySelectorAll('form')));
    }
    const fragments: ElementFragment[] = [];
    for (const form of forms) {
      const formFragment = Fragment.get(form);
      if (formFragment instanceof ElementFragment) {
        fragments.push(formFragment);
      }
    }
    return fragments;
  }

  /**
   * data-each によって生成された複製（テンプレート以外）を削除します。
   * 既存のテンプレートは保持し、その後の再評価で必要に応じて再生成されます。
   * 対象エレメント自体がdata-eachを持つ場合はその子の複製を削除しますが、
   * 対象エレメント自体は削除しません。
   */
  private static clearEachClones(fragment: ElementFragment): Promise<void> {
    const tasks: Promise<void>[] = [];

    const removeClones = (f: ElementFragment) => {
      if (f.hasAttribute(`${Env.prefix}each`)) {
        for (const child of f.getChildElementFragments()) {
          const isBefore = child.hasAttribute(`${Env.prefix}each-before`);
          const isAfter = child.hasAttribute(`${Env.prefix}each-after`);
          if (!isBefore && !isAfter) {
            tasks.push(child.remove());
          }
        }
        // 描画済み入力の記録（要素データの署名）を破棄する。破棄しないと、行を
        // 削除したのに「同じ要素データで描画済み」と判定され、続く再評価が差分
        // 更新を省略して行が復元されない（選択肢を data-each で描画している
        // 入力欄が空のまま残る）。
        f.setEachInputSignature(null);
      }
    };

    const processChildren = (f: ElementFragment) => {
      removeClones(f);
      for (const child of f.getChildElementFragments()) {
        processChildren(child);
      }
    };

    // 対象フラグメント自体のクローンを削除し、子エレメント以下を再帰処理
    removeClones(fragment);
    for (const child of fragment.getChildElementFragments()) {
      processChildren(child);
    }

    return Promise.all(tasks).then(() => undefined);
  }

  /**
   * 再帰的に値を初期化します。
   *
   * @param fragment 対象フラグメント
   */
  private static clearValues(fragment: ElementFragment): void {
    fragment.clearValue();
    for (const child of fragment.getChildElementFragments()) {
      Form.clearValues(child);
    }
  }

  /**
   * 指定した通番より後に編集された入力欄の DOM の状態を控えます。
   *
   * ネイティブの `form.reset()` は DOM を直接書き戻すため、入力欄ごとの保護判定
   * （`ElementFragment` の編集の通番）を経由しません。リセットを要求した後に行われた
   * 編集を残すために、リセットの直前に控えて直後に戻します
   * （仕様「反映待ちの間に起きた変化」）。
   *
   * @param fragment 対象フラグメント（配下も辿る）
   * @param operationSequence この通番より後の編集を控える
   * @param collected 控えの蓄積先（再帰用）
   * @returns 控えた状態の配列
   */
  private static collectEditsAfter(
    fragment: ElementFragment,
    operationSequence: number,
    collected: EditedValueSnapshot[] = [],
  ): EditedValueSnapshot[] {
    const element = fragment.getTarget();
    if (
      (element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement) &&
      fragment.getUserEditSequence() > operationSequence
    ) {
      if (
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio')
      ) {
        collected.push({element, checked: element.checked});
      } else if (element instanceof HTMLSelectElement && element.multiple) {
        collected.push({
          element,
          selected: Array.from(element.selectedOptions).map(
            option => option.value,
          ),
        });
      } else {
        collected.push({element, value: element.value});
      }
    }
    for (const child of fragment.getChildElementFragments()) {
      Form.collectEditsAfter(child, operationSequence, collected);
    }
    return collected;
  }

  /**
   * 控えた入力欄の状態を DOM へ戻します。
   *
   * 内部値は戻しません（`Form.reset()` の呼び出し箇所のコメントを参照）。
   *
   * @param snapshots `collectEditsAfter()` で控えた状態
   * @returns 戻り値はありません。
   */
  private static restoreEdits(snapshots: readonly EditedValueSnapshot[]): void {
    for (const snapshot of snapshots) {
      const {element} = snapshot;
      if (
        snapshot.checked !== undefined &&
        element instanceof HTMLInputElement
      ) {
        element.checked = snapshot.checked;
        continue;
      }
      if (
        snapshot.selected !== undefined &&
        element instanceof HTMLSelectElement
      ) {
        for (const option of Array.from(element.options)) {
          option.selected = snapshot.selected.includes(option.value);
        }
        continue;
      }
      if (snapshot.value !== undefined) {
        element.value = snapshot.value;
      }
    }
  }

  /**
   * `data-form-arg` のキーを祖先が所有するフォームを、そのレコードの内容へ戻します。
   *
   * 自身のバインドデータを持たないフォームは、リセットで戻すべき初期状態を自分では
   * 持たず、参照している祖先のレコードが初期状態になります。編集済みのフォームは
   * 双方向コミットが作ったコピーを消す過程で祖先の値が書き戻されますが、一度も
   * 編集していないフォームにはそのコピーが無いため、ここで明示的に戻します。
   *
   * @param form 対象のフォームフラグメント
   * @param origin 値の由来（通番と種別）。渡すと入力欄ごとに適用可否を判定します
   * @returns 反映完了の Promise
   */
  private static async restoreAncestorArgValues(
    form: ElementFragment,
    origin: ValueChangeOrigin | null = null,
  ): Promise<void> {
    const arg = form.getAttribute(`${Env.prefix}form-arg`);
    if (!arg) {
      return;
    }
    const key = String(arg);
    const owner = Form.resolveAncestorArgOwner(form, key);
    if (!owner) {
      return;
    }
    // 流し込み済みの記録を捨てる。祖先の値はリセットの前後で変わらないため、記録が
    // 残ったままだと「変化なし」と判定され、クリアした入力欄が空のまま残る。
    Form.LAST_ANCESTOR_ARG_VALUES.delete(form.getTarget());
    await Form.pushAncestorArgValue(form, key, owner.value, origin);
  }

  /**
   * 初期化の通番を部分木のすべてのフラグメントへ記録します。
   *
   * 書き戻しの宛先はフォームだけとは限らず、祖先の更新から流し込まれるフォーム
   * （`syncAncestorArgForms()`）や、載せ直しの対象になる入力欄も宛先になります。
   * どの宛先でも「この初期化より前に始まった更新か」を判定できるよう、部分木へ
   * 一律に記録します。
   *
   * @param fragment 対象フラグメント
   * @param sequence 記録する初期化の通番
   */
  private static markResetSubtree(
    fragment: ElementFragment,
    sequence: number,
  ): void {
    fragment.markResetAt(sequence);
    // 初期化は 1 つの供給でもあるため、供給の記録にも載せる。載せないと、初期化の
    // 後に届いた古い供給が「まだ何も供給されていない」と判断して上書きしてしまう。
    fragment.markSupplyApplied(sequence);
    for (const child of fragment.getChildElementFragments()) {
      Form.markResetSubtree(child, sequence);
    }
  }

  /**
   * フラグメントとその子要素のメッセージをクリアします。
   *
   * @param fragment 対象フラグメント
   * @returns Promise（メッセージのクリアが完了したら解決される）
   */
  public static clearMessages(fragment: ElementFragment): Promise<void> {
    return resolveFormHaoriApi().clearMessages(
      fragment.getTarget(),
    ) as Promise<void>;
  }

  /**
   * キーに一致するフラグメントにエラーメッセージを追加します。
   * キーに一致するフラグメントが見つからない場合は、指定されたフラグメントにメッセージを追加します。
   *
   * @param fragment 対象フラグメント
   * @param key キー（ドット区切りの文字列）
   * @param message 追加するエラーメッセージ
   * @param scopeRoots 起点の外で宣言を探す範囲の要素
   *     （`data-{event}-message-scope`）。省略時は起点の中だけを探す
   * @return Promise（メッセージの追加が完了したら解決される）
   */
  public static addErrorMessage(
    fragment: ElementFragment,
    key: string,
    message: string,
    scopeRoots: HTMLElement[] = [],
  ): Promise<void> {
    return Form.addMessage(fragment, key, message, 'error', scopeRoots);
  }

  /**
   * キーに一致するフラグメントにレベル付きメッセージを追加します。
   * キーに一致するフラグメントが見つからない場合は、指定されたフラグメントにメッセージを追加します。
   *
   * @param fragment 対象フラグメント
   * @param key キー（ドット区切りの文字列）
   * @param message 追加するメッセージ
   * @param level メッセージのレベル（省略可能）
   * @param scopeRoots 起点の外で宣言を探す範囲の要素
   *     （`data-{event}-message-scope`）。入力欄は起点の中だけを探す
   * @return Promise（メッセージの追加が完了したら解決される）
   */
  public static addMessage(
    fragment: ElementFragment,
    key: string,
    message: string,
    level?: 'info' | 'warning' | 'error' | 'success',
    scopeRoots: HTMLElement[] = [],
  ): Promise<void> {
    const promises: Promise<void>[] = [];
    const activeHaori = resolveFormHaoriApi();
    const addMsgFn = (activeHaori as {addMessage?: typeof Haori.addMessage})
      .addMessage;
    const doAdd = (target: HTMLElement): Promise<void> =>
      typeof addMsgFn === 'function'
        ? (addMsgFn.call(activeHaori, target, message, level) as Promise<void>)
        : (activeHaori.addErrorMessage(target, message) as Promise<void>);

    const roots = [fragment.getTarget() as HTMLElement, ...scopeRoots];
    const matched = Form.findFragmentsByKey(fragment, key);
    // `data-form-list` のチェックボックスだけに当たったら、1 か所に出す。完全に一致
    // する `data-message-key` の宣言があればそちらへ、無ければ最初のチェック
    // ボックスへ（仕様「`data-message-key` / `data-message-key-prefix`」の「振り分けの
    // 優先」）。行の数だけ同じ文が並ばないようにするため。何にも当たらない場合も
    // この判定は真になるが、完全一致の宣言を先に探す順は下の段と同じなので結果は
    // 変わらない。
    const listCheckboxes = matched.every(Form.isListCheckbox);
    const exact = listCheckboxes
      ? Form.findExactMessageKeyTargets(roots, key)
      : [];
    const fieldTargets =
      exact.length > 0
        ? exact
        : (listCheckboxes
            ? matched.slice(0, 1)
            : Form.keepFirstRadio(matched)
          ).map(targetFragment => targetFragment.getTarget() as HTMLElement);
    // 当たる入力欄が無ければ、入力欄でない要素の宣言で受け取る（仕様
    // 「`data-message-key` / `data-message-key-prefix`」の「振り分けの優先」）。
    // 宣言は、起点に加えて範囲の要素からも探す（仕様
    // 「`data-{event}-message-scope`」）。
    const targets =
      fieldTargets.length > 0
        ? fieldTargets
        : Form.findMessageKeyTargets(roots, key);
    targets.forEach(target => {
      promises.push(doAdd(target));
    });
    if (targets.length === 0) {
      promises.push(doAdd(fragment.getTarget() as HTMLElement));
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * `data-message-key` がキーと完全に一致する宣言をすべて返します。
   *
   * @param roots 探す範囲の根の要素（それぞれの子孫を探す）
   * @param key エラーのキー
   * @returns 宣言をした要素の配列。無ければ空の配列
   */
  private static findExactMessageKeyTargets(
    roots: HTMLElement[],
    key: string,
  ): HTMLElement[] {
    return Form.queryMessageKeyDeclarations(roots, '[data-message-key]').filter(
      element => element.getAttribute('data-message-key') === key,
    );
  }

  /**
   * `data-form-list` を付けたチェックボックス（同じ name で配列を集める群）かを
   * 判定します。
   *
   * エラーを 1 か所に出す対象です（仕様「`data-message-key` /
   * `data-message-key-prefix`」の「振り分けの優先」）。
   *
   * @param fragment 判定するフラグメント
   * @returns 対象の場合 true
   */
  private static isListCheckbox(fragment: ElementFragment): boolean {
    const target = fragment.getTarget();
    return (
      target instanceof HTMLInputElement &&
      target.type === 'checkbox' &&
      fragment.hasAttribute(`${Env.prefix}form-list`)
    );
  }

  /**
   * 入力欄でない要素のうち、キーのメッセージを受け取ると宣言した要素を探します。
   *
   * `data-message-key` が完全に一致する要素をすべて返します。無ければ、
   * `data-message-key-prefix` が前方一致する要素のうち、値が最も長いものを
   * （同じ長さならすべて）返します（仕様「`data-message-key` /
   * `data-message-key-prefix`」）。属性名は接頭辞に従いません。
   *
   * @param roots 探す範囲の根の要素（それぞれの子孫を探す）
   * @param key エラーのキー
   * @returns 受け取る要素の配列。無ければ空の配列
   */
  private static findMessageKeyTargets(
    roots: HTMLElement[],
    key: string,
  ): HTMLElement[] {
    const exact = Form.findExactMessageKeyTargets(roots, key);
    if (exact.length > 0) {
      return exact;
    }
    let longest = 0;
    let results: HTMLElement[] = [];
    Form.queryMessageKeyDeclarations(
      roots,
      '[data-message-key-prefix]',
    ).forEach(element => {
      const prefix = element.getAttribute('data-message-key-prefix') ?? '';
      if (!Form.matchesKeyPrefix(key, prefix)) {
        return;
      }
      if (prefix.length > longest) {
        longest = prefix.length;
        results = [element];
      } else if (prefix.length === longest) {
        results.push(element);
      }
    });
    return results;
  }

  /**
   * 範囲の要素の子孫にある、キーのメッセージを受け取る宣言をすべて返します。
   *
   * `data-{event}-message-scope` の範囲で、前回の表示を消す要素とスクロール先を
   * 探すために使います（仕様「`data-{event}-message-scope`」）。
   *
   * @param roots 探す範囲の根の要素（それぞれの子孫を探す）
   * @returns 宣言をした要素の配列（重複なし）
   */
  public static findMessageKeyDeclarations(
    roots: HTMLElement[],
  ): HTMLElement[] {
    return Form.queryMessageKeyDeclarations(
      roots,
      '[data-message-key],[data-message-key-prefix]',
    );
  }

  /**
   * 範囲の要素の子孫から、セレクタに一致する宣言を重複なく集めます。
   *
   * 範囲どうしが入れ子になる（範囲の中に起点のフォームがある）と、同じ要素が
   * 何度も見つかるため、1 回にまとめます。`data-no-eval` の配下の宣言は対象外
   * です（仕様「`data-no-eval`」）。
   *
   * @param roots 探す範囲の根の要素
   * @param selector 宣言のセレクタ
   * @returns 一致した要素の配列（重複なし）
   */
  private static queryMessageKeyDeclarations(
    roots: HTMLElement[],
    selector: string,
  ): HTMLElement[] {
    const found = new Set<HTMLElement>();
    for (const root of roots) {
      root.querySelectorAll<HTMLElement>(selector).forEach(element => {
        if (!ElementFragment.isWithinNoEval(element)) {
          found.add(element);
        }
      });
    }
    return Array.from(found);
  }

  /**
   * キーが前方一致の宣言の値に当たるかを判定します。
   *
   * 当たるのは、キーが値と同じ場合と、値の直後が `.` か `[` の場合だけです。
   * `rules[1]` が `rules[10].name` に当たらないようにするためです。値が空の
   * 宣言はどのキーにも当たりません（仕様「`data-message-key` /
   * `data-message-key-prefix`」）。
   *
   * @param key エラーのキー
   * @param prefix 宣言の値
   * @returns 当たれば true
   */
  private static matchesKeyPrefix(key: string, prefix: string): boolean {
    if (prefix === '') {
      return false;
    }
    return (
      key === prefix ||
      key.startsWith(`${prefix}.`) ||
      key.startsWith(`${prefix}[`)
    );
  }

  /**
   * キーに一致したフラグメントから、2 つめ以降のラジオボタンを除きます。
   *
   * 同じキーで収集するラジオボタンは 1 つの値を表すため、メッセージは最初の
   * 1 つにだけ渡します（仕様「エラーハンドリング」）。ラジオの数だけ渡すと、
   * 同じ文がラジオの数だけ並びます。
   *
   * @param fragments キーに一致したフラグメント
   * @returns メッセージを渡すフラグメント
   */
  private static keepFirstRadio(
    fragments: ElementFragment[],
  ): ElementFragment[] {
    let hasRadio = false;
    return fragments.filter(fragment => {
      const target = fragment.getTarget();
      if (!(target instanceof HTMLInputElement) || target.type !== 'radio') {
        return true;
      }
      if (hasRadio) {
        return false;
      }
      hasRadio = true;
      return true;
    });
  }

  /**
   * 指定されたキーに一致するフラグメントを検索します。
   *
   * @param fragment 対象フラグメント
   * @param key キー（ドット区切りの文字列）
   * @returns 一致するフラグメントの配列
   */
  public static findFragmentsByKey(
    fragment: ElementFragment,
    key: string,
  ): ElementFragment[] {
    return Form.findFragmentByKeyParts(fragment, key.split('.'));
  }

  /**
   * 指定されたキーに一致するフラグメントを検索します。
   * data-form-list属性で指定された場合はdata-row属性を持つ子要素の位置と添字が一致するものを対象とします。
   *
   * @param fragment 対象フラグメント
   * @param parts キーのパーツ
   * @returns 一致するフラグメントの配列
   */
  private static findFragmentByKeyParts(
    fragment: ElementFragment,
    parts: string[],
  ): ElementFragment[] {
    const results: ElementFragment[] = [];
    const key = parts[0];
    if (parts.length == 1) {
      const name = Form.resolveFieldName(fragment);
      if (name === key) {
        results.push(fragment);
      }
    }
    if (fragment.hasAttribute(`${Env.prefix}form-object`)) {
      if (parts.length > 1) {
        const objectName = fragment.getAttribute(`${Env.prefix}form-object`);
        if (objectName === key) {
          fragment.getChildElementFragments().forEach(child => {
            results.push(...Form.findFragmentByKeyParts(child, parts.slice(1)));
          });
        }
      }
    } else if (fragment.hasAttribute(`${Env.prefix}form-list`)) {
      if (parts.length > 1) {
        const listName = fragment.getAttribute(`${Env.prefix}form-list`);
        const firstPoint = key.lastIndexOf('[');
        const lastPoint = key.lastIndexOf(']');
        if (firstPoint !== -1 && lastPoint !== -1 && firstPoint < lastPoint) {
          const rawKey = key.substring(0, firstPoint);
          if (listName === rawKey) {
            const indexString = key.substring(firstPoint + 1, lastPoint);
            const index = Number(indexString);
            if (isNaN(index)) {
              Log.error('Haori', `Invalid index: ${key}`);
            } else {
              const rows = fragment
                .getChildElementFragments()
                .filter(child => child.hasAttribute(`${Env.prefix}row`));
              if (index < rows.length) {
                results.push(
                  ...Form.findFragmentByKeyParts(rows[index], parts.slice(1)),
                );
              }
            }
          }
        }
      }
    } else {
      fragment.getChildElementFragments().forEach(child => {
        results.push(...Form.findFragmentByKeyParts(child, parts));
      });
    }
    return results;
  }

  /**
   * 対象のフラグメントがフォームコンテナであればそれを返し、
   * そうでなければ先祖要素をたどってフォームコンテナを探します。
   *
   * フォームコンテナは `<form>` 要素、または `data-form` 属性を持つ任意の要素です。
   * 後者は `<table>` 内など `<form>` を直接置けない箇所で、`<tr>` などを値収集の
   * コンテナとして扱うために使用します（`data-click-form` 等が対象を探す際に利用）。
   *
   * @param fragment 探索の起点フラグメント
   * @returns フォームコンテナのフラグメント。見つからなければ null
   */
  public static getFormFragment(
    fragment: ElementFragment,
  ): ElementFragment | null {
    const element = fragment.getTarget();
    if (
      element instanceof HTMLFormElement ||
      (element instanceof HTMLElement &&
        element.hasAttribute(`${Env.prefix}form`))
    ) {
      return fragment;
    }
    const parent = fragment.getParent();
    if (parent) {
      return this.getFormFragment(parent);
    }
    return null;
  }
}
