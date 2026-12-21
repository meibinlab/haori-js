/**
 * @fileoverview 手続き的処理管理機能
 *
 * イベントに基づく手続き的な処理を提供します。
 */

import Core from './core';
import Dev from './dev';
import Env from './env';
import Expression from './expression';
import Form from './form';
import Fragment, {ElementFragment} from './fragment';
import Haori from './haori';
import Log from './log';
import HaoriEvent from './event';
import {checkAuthRedirect} from './auth_guard';
import Selector from './selector';
import Store, {StoreKind} from './store';
import Url from './url';
import RunAttribute from './run_attribute';

type ProcedureHaoriApi = Pick<
  typeof Haori,
  | 'addErrorMessage'
  | 'clearMessages'
  | 'closeDialog'
  | 'confirm'
  | 'dialog'
  | 'openDialog'
  | 'toast'
>;

const PROCEDURE_HAORI_METHOD_NAMES = [
  'addErrorMessage',
  'clearMessages',
  'closeDialog',
  'confirm',
  'dialog',
  'openDialog',
  'toast',
] as const;

const PROCEDURE_HISTORY_STATE_KEY = '__haoriHistoryState__';

/** click ロック中であることを示す内部マーカー属性名 */
const PROCEDURE_CLICK_LOCK_MARKER = 'data-haori-click-lock';

/**
 * 保存に失敗したときに表示する全体エラーメッセージ。
 * 仕様「`data-fetch-download` / `data-{event}-fetch-download`」の
 * 「`ファイルを保存できませんでした` を全体エラーとして表示し」。
 */
const DOWNLOAD_FAILURE_MESSAGE = 'ファイルを保存できませんでした';

/**
 * 受信の進み具合を注入する最短の間隔（ミリ秒）。
 * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
 * 「更新は 100 ミリ秒を下限に間引きます」。
 */
const DOWNLOAD_PROGRESS_INTERVAL_MS = 100;

/**
 * このページで選ばれた保存先のフォルダ。選ばれていなければ null です。
 *
 * 仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
 * 「選んだフォルダは、そのページが開いている間だけ覚えます」。
 */
let rememberedDownloadFolder: FileSystemDirectoryHandle | null = null;

/**
 * 保存の結果。
 *
 * `cancelled` は利用者が上書きを取り消した場合で、失敗としては扱いません
 * （仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
 * 「取り消したときは保存せずに手続きを終えます」）。
 */
type DownloadOutcome = 'saved' | 'cancelled' | 'failed';

/** トーストのレベル（仕様「`data-{event}-toast`」） */
const TOAST_LEVELS = ['info', 'warning', 'error', 'success'] as const;

/** トーストのレベル */
type ToastLevel = (typeof TOAST_LEVELS)[number];

/**
 * 失敗時のアクションの組（仕様「失敗時のアクション」）。
 *
 * ステータスの付かない `data-{event}-error-*` と、ステータスごとの組
 * （`data-{event}-error-{ステータス}-*`）の両方をこの形で扱います。
 */
interface ErrorActionSet {
  /** 遅延評価のキーと警告に使う接頭（`error` / `error-404` など） */
  key: string;

  /** クリックするフラグメント（`-click`） */
  clickFragments: ElementFragment[] | null;

  /** クリックした対象の完了を待つかどうか（`-click-await`） */
  clickAwait: boolean;

  /** 閉じるダイアログ（`-close`） */
  closeFragments: ElementFragment[] | null;

  /** 開始時に評価したトーストメッセージ（`-toast`） */
  toastMessage: string | null;

  /** 開始時に評価したトーストのレベル（`-toast-level`） */
  toastLevel: ToastLevel | null;

  /** 応答本文の表示を止めるかどうか（`-no-message`） */
  noMessage: boolean;

  /** 応答本文を表示する代わりにバインドするかどうか（`-bind`） */
  bind: boolean;
}

/** ステータスごとの組の属性名のうち、ステータスより後ろの部分 */
const ERROR_STATUS_ATTRIBUTE_PATTERN =
  /^(\d{3})-(click|click-await|close|toast|toast-level|no-message|bind)$/;

/**
 * Procedure から利用する Haori API を解決します。
 * window.Haori が差し替えられている場合はそちらを優先します。
 *
 * @returns Procedure が使用する Haori API。
 */
function resolveProcedureHaoriApi(): ProcedureHaoriApi {
  const scope = globalThis as typeof globalThis & {
    window?: Window & {Haori?: unknown};
  };
  const candidate = scope.window?.Haori;
  const hasRequiredMethods = PROCEDURE_HAORI_METHOD_NAMES.every(
    methodName =>
      typeof (candidate as Record<string, unknown> | undefined)?.[
        methodName
      ] === 'function',
  );
  return hasRequiredMethods ? (candidate as ProcedureHaoriApi) : Haori;
}

const QUERY_TRANSPORT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * URL クエリ化の対象メソッドかどうかを判定します。
 *
 * @param method 判定対象の HTTP メソッド。
 * @return クエリ送信対象なら true。
 */
function isQueryTransportMethod(method: string): boolean {
  return QUERY_TRANSPORT_METHODS.has(method.toUpperCase());
}

/**
 * 送信データを URLSearchParams に追加します。
 *
 * @param params 追加先の URLSearchParams。
 * @param payload 追加対象の送信データ。
 * @return 戻り値はありません。
 */
function appendPayloadToSearchParams(
  params: URLSearchParams,
  payload: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      value.forEach(item => {
        params.append(key, serializePayloadValue(item));
      });
    } else {
      params.append(key, serializePayloadValue(value));
    }
  }
}

/**
 * 送信データの 1 つの値を、テキストで送る経路（クエリ / urlencoded / multipart）の
 * 値へ変換します。
 *
 * オブジェクトと配列は JSON 文字列にします。`String()` に任せると `[object Object]`
 * になり、サーバ側で元の構造を復元できません。単一のオブジェクト値は以前から JSON
 * 文字列にしていたため、配列の要素も同じ規則へ揃えます（`data-form-list` の行データを
 * GET で送る構成が該当します）。
 *
 * 入れ子の構造をそのまま送りたい場合は JSON body（既定の POST）を使ってください。
 * テキストで送る経路は 1 つの値が 1 つの文字列になるため、構造を保つには要素ごとの
 * JSON 文字列にするしかありません。
 *
 * @param value 変換対象の値。
 * @return テキスト表現。`null` / `undefined` は空文字。
 */
function serializePayloadValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object' || typeof value === 'function') {
    // 関数は JSON.stringify が undefined を返し、循環参照は例外を投げる。どちらも
    // 送れる表現が無いので空文字に落とす（送信そのものは止めない）。
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return '';
    }
  }
  return String(value);
}

/**
 * 送信データをクエリ文字列へ付加した URL を返します。
 *
 * @param fetchUrl 元のフェッチ URL。
 * @param payload 追加対象の送信データ。
 * @return クエリ文字列を付加した URL。
 */
function appendPayloadToUrl(
  fetchUrl: string,
  payload: Record<string, unknown>,
): string {
  const url = new URL(fetchUrl, window.location.href);
  const params = new URLSearchParams(url.search);
  appendPayloadToSearchParams(params, payload);
  url.search = params.toString();
  return url.toString();
}

/**
 * demo ランタイム向け正規化の結果です。
 */
interface DemoRuntimeNormalization {
  /** 正規化後の URL。 */
  url: string;

  /** 正規化後の送信オプション。 */
  options: RequestInit;

  /** 正規化前に要求されていた HTTP メソッド。 */
  requestedMethod: string;

  /** 実際に送信する HTTP メソッド。 */
  effectiveMethod: string;

  /** この呼び出しで正規化を適用したかどうか。 */
  normalized: boolean;

  /** 正規化を適用した場合のクエリ文字列。 */
  queryString?: string;
}

/**
 * 送信 body をクエリ化できる形へ変換します。
 *
 * @param body 変換対象の body。
 * @return 変換結果。`dropped` が true の場合はクエリ化できない内容を含む。
 */
function extractPayloadFromBody(body: BodyInit | null | undefined): {
  payload: Record<string, unknown>;
  dropped: boolean;
} {
  if (body === null || body === undefined) {
    return {payload: {}, dropped: false};
  }
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (trimmed === '') {
      return {payload: {}, dropped: false};
    }
    if (trimmed.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (
          parsed !== null &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed)
        ) {
          return {payload: parsed as Record<string, unknown>, dropped: false};
        }
      } catch {
        // JSON として読めない場合はクエリ化できない内容として扱う。
      }
      return {payload: {}, dropped: true};
    }
    if (trimmed.includes('=')) {
      return {
        payload: searchParamsToPayload(new URLSearchParams(trimmed)),
        dropped: false,
      };
    }
    return {payload: {}, dropped: true};
  }
  if (body instanceof URLSearchParams) {
    return {payload: searchParamsToPayload(body), dropped: false};
  }
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const payload: Record<string, unknown> = {};
    let dropped = false;
    for (const [key, value] of body.entries()) {
      if (typeof value !== 'string') {
        // File / Blob はクエリへ載せられない。
        dropped = true;
        continue;
      }
      appendPayloadEntry(payload, key, value);
    }
    return {payload, dropped};
  }
  // Blob / ArrayBuffer / ReadableStream などはクエリ化できない。
  return {payload: {}, dropped: true};
}

/**
 * URLSearchParams を送信データへ変換します。
 *
 * @param params 変換対象。
 * @return 送信データ。同一キーが複数ある場合は配列になる。
 */
function searchParamsToPayload(
  params: URLSearchParams,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of params.entries()) {
    appendPayloadEntry(payload, key, value);
  }
  return payload;
}

/**
 * 送信データへ 1 件追加します。同一キーが重なる場合は配列へまとめます。
 *
 * @param payload 追加先の送信データ。
 * @param key キー名。
 * @param value 値。
 * @return 戻り値はありません。
 */
function appendPayloadEntry(
  payload: Record<string, unknown>,
  key: string,
  value: string,
): void {
  const existing = payload[key];
  if (existing === undefined) {
    payload[key] = value;
  } else if (Array.isArray(existing)) {
    existing.push(value);
  } else {
    payload[key] = [existing, value];
  }
}

/**
 * 応答データへユーザー編集分を再上書きします。
 *
 * 編集分に現れるキーだけを上書きし、それ以外は応答の値を残します。応答が返した
 * 派生値や正規化結果（サーバが計算した合計や整形済みコードなど）を、編集していない
 * 項目については保つためです。配列は位置合わせで要素ごとに再帰し、`data-form-list`
 * の行に対応させます。編集分の配列に含まれる空オブジェクトは、行位置を保つための
 * 場所取りなので上書きしません。
 *
 * @param base 応答データ（基底）。
 * @param edits 上書きするユーザー編集分。
 * @return 上書き後のデータ。
 */
function mergeUserEdits(base: unknown, edits: unknown): unknown {
  if (Form.isCompleteSetValue(edits)) {
    // 同名チェックボックス・ラジオの群の選択集合は、1 つのキーに対する完全な値
    // （仕様「反映待ちの間に起きた変化」の「群の現在の選択集合をそのまま保護します」）。
    // 位置合わせで要素ごとに混ぜると、応答に残っていた選択が重複して現れる。
    return edits;
  }
  if (Array.isArray(edits)) {
    const merged = Array.isArray(base) ? base.slice() : [];
    let applied = false;
    edits.forEach((edit, index) => {
      if (edit === null || edit === undefined) {
        return;
      }
      if (
        typeof edit === 'object' &&
        !Array.isArray(edit) &&
        Object.keys(edit as Record<string, unknown>).length === 0
      ) {
        return;
      }
      merged[index] = mergeUserEdits(merged[index], edit);
      applied = true;
    });
    // 場所取りだけで実際の上書きが無ければ応答の値をそのまま残す。基底が配列で
    // ない場合に空配列で潰さないためでもある。
    return applied ? merged : base;
  }
  if (edits !== null && typeof edits === 'object') {
    const baseObject =
      base !== null && typeof base === 'object' && !Array.isArray(base)
        ? {...(base as Record<string, unknown>)}
        : {};
    for (const [key, value] of Object.entries(
      edits as Record<string, unknown>,
    )) {
      baseObject[key] = mergeUserEdits(baseObject[key], value);
    }
    return baseObject;
  }
  return edits;
}

/**
 * 送信オプションが送信データとしての body を持つかどうかを判定します。
 *
 * `data-{event}-before-run` の上書きが送信データの置き換えかどうかの判定に使います。
 * ヘッダーだけを差し替えるような上書きは body を持たないため対象外です。空文字の
 * body は送るデータが無いのと同じなので持たないものとして扱います。
 *
 * @param fetchOptions 判定対象の送信オプション。
 * @return 送信データとしての body を持つ場合は true。
 */
function hasRequestBody(fetchOptions: RequestInit | null): boolean {
  const body = fetchOptions?.body;
  if (body === undefined || body === null) {
    return false;
  }
  return typeof body === 'string' ? body !== '' : true;
}

/**
 * demo ランタイムでの送信内容をクエリ付き GET へ正規化します。
 *
 * `data-runtime="demo"` は静的ファイルサーバ上でデモを動かすための実行モードで、
 * body を伴うメソッドは送信できません（405 になります）。`data-{event}-before-run`
 * が `fetchOptions` を返して正規化を打ち消す場合にも成立させるため、送信直前へ
 * もう一度適用できる独立した関数にしています。すでに正規化済み（メソッドが
 * GET / HEAD / OPTIONS）なら何もしないため、二重適用でも副作用はありません。
 *
 * @param fetchUrl 送信先 URL。
 * @param fetchOptions 送信オプション。
 * @return 正規化結果。
 */
function normalizeRequestForDemoRuntime(
  fetchUrl: string,
  fetchOptions: RequestInit | null,
): DemoRuntimeNormalization {
  const options: RequestInit = {...(fetchOptions || {})};
  const requestedMethod = (options.method || 'GET').toUpperCase();
  if (Env.runtime !== 'demo' || isQueryTransportMethod(requestedMethod)) {
    return {
      url: fetchUrl,
      options,
      requestedMethod,
      effectiveMethod: requestedMethod,
      normalized: false,
    };
  }

  const {payload, dropped} = extractPayloadFromBody(
    options.body as BodyInit | null | undefined,
  );
  let url = fetchUrl;
  if (Object.keys(payload).length > 0) {
    url = appendPayloadToUrl(url, payload);
  }
  if (dropped) {
    Log.warn(
      'Haori',
      `The ${requestedMethod} body cannot be converted into a query string` +
        ' and is dropped by the demo runtime normalization. Send the values' +
        ` with ${Env.prefix}{event}-data / ${Env.prefix}{event}-form, or use` +
        ' the embedded runtime.',
    );
  }
  delete options.body;
  options.method = 'GET';
  const headers = new Headers(
    (options.headers as HeadersInit | undefined) || undefined,
  );
  headers.delete('Content-Type');
  options.headers = headers;

  return {
    url,
    options,
    requestedMethod,
    effectiveMethod: 'GET',
    normalized: true,
    queryString: new URL(url, window.location.href).search || undefined,
  };
}

/**
 * 自動再評価用に解決したフェッチシグネチャです。
 */
export interface ResolvedFetchSignature {
  /** 比較用シグネチャ。無効な場合は null */
  signature: string | null;

  /** 未解決参照が含まれていたかどうか */
  hasUnresolvedReference: boolean;
}

interface ResolvedDataAttribute {
  value: Record<string, unknown> | null;
  hasUnresolvedReference: boolean;
}

interface PreparedFetchRequest {
  url: string | null;
  /**
   * 送信データをクエリへ載せる前の URL。
   *
   * demo ランタイムでは送信データを URL のクエリへ移すため、`url` には正規化で
   * 付与したクエリが含まれます。`data-{event}-before-run` が body を伴う
   * `fetchOptions` を返した場合は、その body が送信データの置き換えになるため、
   * 再正規化はこの URL を基点にします（付与済みのクエリを引き継がない）。
   */
  baseUrl: string | null;
  options: RequestInit | null;
  /** 収集した送信データ（`-payload-transform` を適用する前。フォームへのコミット用） */
  payload: Record<string, unknown>;
  /** 送る送信データ（`-payload-transform` を適用した後） */
  sentPayload: Record<string, unknown>;
  /** `-payload-transform` が送信データを作れなかったかどうか */
  payloadTransformFailed?: boolean;
  hasUnresolvedReference: boolean;
  requestedMethod: string;
  effectiveMethod: string;
  queryString?: string;
  transportMode: 'http' | 'query-get';
  signature: string | null;
}

interface PayloadResolution {
  payload: Record<string, unknown>;
  hasUnresolvedReference: boolean;
}

function normalizeRequestBody(body: BodyInit | null | undefined): unknown {
  if (body === undefined || body === null) {
    return null;
  }
  if (typeof body === 'string') {
    return body;
  }
  if (body instanceof URLSearchParams) {
    return body.toString();
  }
  if (body instanceof FormData) {
    return Array.from(body.entries()).map(([key, value]) => {
      if (value instanceof File) {
        return [
          key,
          {
            type: 'file',
            name: value.name,
            size: value.size,
            mimeType: value.type,
          },
        ];
      }
      return [key, String(value)];
    });
  }
  return String(body);
}

/**
 * 値（配列・オブジェクトの内部を含む）に File / Blob が含まれるかどうかを判定します。
 * `data-form-object` / `data-form-list` によるネスト配下の File も検出します。
 *
 * @param value 判定対象の値。
 * @returns File / Blob が含まれる場合は true。
 */
function containsBinaryValue(value: unknown): boolean {
  if (value instanceof Blob) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some(containsBinaryValue);
  }
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(
      containsBinaryValue,
    );
  }
  return false;
}

/**
 * 送信データに、multipart の FormData 構築で実体のまま扱えない位置の File / Blob が
 * 含まれるかどうかを判定します。
 *
 * FormData へ実体のまま載せられるのは「直下の値」と「直下の配列の要素」だけです。
 * それより深い位置（`data-form-object` / `data-form-list` 配下）の File は
 * `JSON.stringify` されて `{}` になり送信できません。トップレベルの File と混在して
 * いても検出できるよう、深い位置の有無だけを独立に判定します。
 *
 * @param payload 判定対象の送信データ。
 * @returns 送信できない位置に File / Blob がある場合は true。
 */
function hasUnsendableNestedBinaryValue(
  payload: Record<string, unknown>,
): boolean {
  return Object.values(payload).some(value => {
    if (value instanceof Blob) {
      // 直下の File は FormData へ実体のまま載る。
      return false;
    }
    if (Array.isArray(value)) {
      // 直下の配列も要素単位で載るため、要素が Blob でない場合のみ内部を調べる。
      return value.some(
        item => !(item instanceof Blob) && containsBinaryValue(item),
      );
    }
    return containsBinaryValue(value);
  });
}

/**
 * バインドデータ・history クエリ向けにフォーム値を収集します。
 *
 * 送信用の収集（`Form.getValues`）と異なり、File / Blob を文字列へ正規化した値を
 * 返します。バインドや history へ渡す経路はすべてこの関数を通し、正規化の適用漏れ
 * （`data-bind` 属性や URL が `{}` になる）を防ぎます。
 *
 * @param fragment 値を収集するフォームコンテナのフラグメント。
 * @returns File / Blob を文字列へ置き換えたフォーム値。
 */
function collectFormValuesForBinding(
  fragment: ElementFragment,
): Record<string, unknown> {
  return sanitizeBinaryForBinding(Form.getValues(fragment));
}

/**
 * バインドデータ向けに File / Blob をファイル名（Blob は空文字）へ正規化します。
 *
 * File / Blob は列挙可能なプロパティを持たないため、そのままバインドデータへ入れると
 * `JSON.stringify` で `{}` に潰れ、`data-bind` 属性や history のクエリが壊れます。
 * 式からは選択有無やファイル名を参照できれば十分なため、文字列へ置き換えます。
 * 送信用の送信データは変換しないため、multipart 送信には影響しません。
 *
 * @param payload 変換対象の送信データ。
 * @returns File / Blob を文字列へ置き換えた新しいオブジェクト。
 */
function sanitizeBinaryForBinding(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const convert = (value: unknown): unknown => {
    if (value instanceof File) {
      return value.name;
    }
    if (value instanceof Blob) {
      return '';
    }
    if (Array.isArray(value)) {
      const copied = value.map(convert);
      // 収集した行の識別情報は配列そのものを鍵に控えているため、複製へ引き継ぐ。
      // 引き継がないと、重ね合わせが出現順の対応へ退く。
      Form.carryCollectedRowIdentity(value, copied);
      return copied;
    }
    if (value !== null && typeof value === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(
        value as Record<string, unknown>,
      )) {
        result[key] = convert(item);
      }
      // 除外したキーの記録もオブジェクトそのものを鍵に控えているため引き継ぐ。
      // 引き継がないと、非表示分岐で除外したキーが土台から復活する。
      Form.carryCollectedRowIdentity(value, result);
      return result;
    }
    return value;
  };
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    sanitized[key] = convert(value);
  }
  Form.carryCollectedRowIdentity(payload, sanitized);
  return sanitized;
}

function buildFetchSignature(url: string, options: RequestInit): string {
  const headers = new Headers(
    (options.headers as HeadersInit | undefined) || undefined,
  );
  const normalizedHeaders = Array.from(headers.entries()).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return JSON.stringify({
    url,
    method: String(options.method || 'GET').toUpperCase(),
    headers: normalizedHeaders,
    body: normalizeRequestBody((options.body as BodyInit | undefined) || null),
  });
}

/**
 * フェッチ前実行スクリプト戻り値型。
 */
export interface BeforeCallbackResult {
  /** 処理を停止する場合は true */
  stop?: boolean;

  /** 上書きするフェッチURL */
  fetchUrl?: string | null;

  /** 上書きするフェッチオプション */
  fetchOptions?: RequestInit | null;
}

/**
 * フェッチ後実行スクリプト戻り値型。
 */
export interface AfterCallbackResult {
  /** 処理を停止する場合は true */
  stop?: boolean;

  /** レスポンスとして使用するデータ */
  response?: Response;
}

/**
 * Procedureクラスのオプションインターフェース。
 */
/**
 * 手続きの実行結果。
 *
 * - `success`: 最後まで実行した
 * - `failure`: 検証エラー・確認のキャンセル・HTTP エラー・例外などで止まった
 * - `skipped`: `data-{event}-if` が偽、またはアクションの宣言が無く実行しなかった
 */
export type ProcedureOutcome = 'success' | 'failure' | 'skipped';

export interface ProcedureOptions {
  /** 処理対象のフラグメント */
  targetFragment?: ElementFragment;

  /** バリデーションを行うかどうか */
  valid?: boolean;

  /** 確認メッセージ */
  confirmMessage?: string | null;

  /** 送信もしくは受信データ */
  data?: Record<string, unknown> | null;

  /** data 属性の評価元となる属性名 */
  dataAttrName?: string | null;

  /**
   * クリック等のイベント時に実行する任意 JS（data-{event}-run）。
   * 本体が false を返した場合、呼び出し側が event.preventDefault() を行う。
   */
  runScript?: ((event: Event | null) => unknown) | null;

  /**
   * クリップボードへ書く値を宣言した属性名（data-{event}-clipboard）。
   * 値は手続きの同期段で評価し、書き込みの完了を待ってから後続へ進む。
   */
  clipboardAttrName?: string | null;

  /**
   * クリップボードへ書けずに止まったときのトーストメッセージ
   * （`data-{event}-clipboard-error-toast`）。
   */
  clipboardErrorToastMessage?: string | null;

  /**
   * クリップボードへ書けずに止まったときのトーストレベル
   * （`data-{event}-clipboard-error-toast-level`）。
   */
  clipboardErrorToastLevel?: ToastLevel | null;

  /** フェッチ前実行スクリプト */
  beforeCallback?: (
    fetchUrl: string | null,
    fetchOptions: RequestInit | null,
  ) => BeforeCallbackResult | boolean | void;

  /** 対象フォームフラグメント */
  formFragment?: ElementFragment | null;

  /**
   * 宣言の無い入力欄の change / input で、値の反映のためだけに対象フォームを
   * 自動で設定した場合に true
   */
  implicitFormFragment?: boolean;

  /**
   * フォームコンテナが無い change / input で、値収集の対象とする入力要素自身の
   * フラグメント。`<form>` や `data-form` の外に置いた単独の入力（同意チェック等）
   * でも、その要素の `name` と値を送信データへ含められるようにします。
   */
  selfValueFragment?: ElementFragment | null;

  /** フェッチURL */
  fetchUrl?: string | null;

  /** フェッチ関連属性に未解決参照が含まれていたかどうか */
  fetchHasUnresolvedReference?: boolean | null;

  /** フェッチオプション */
  fetchOptions?: RequestInit | null;

  /** バインド対象フラグメント */
  bindFragments?: ElementFragment[] | null;

  /**
   * `bindFragments` が明示指定ではなく、fetch 時の既定 self-bind（バインド先
   * 未指定時に自要素を補う処理）によって設定されたものかどうか。
   * 既定 self-bind の場合、ユーザーは bind を意図していない（fetch して
   * toast/close/reload だけしたい）ことが多いため、bind できないデータ
   * （bindArg 無しの文字列）が返っても reject せず警告スキップする判断に使う。
   */
  defaultSelfBind?: boolean;

  /** レスポンスデータから抽出するパラメータ名のリスト */
  bindParams?: string[] | null;

  /** レスポンスデータのうち既存配列へ追記するパラメータ名のリスト */
  bindAppendParams?: string[] | null;

  /**
   * バインド対象の既存 binding data へ浅くマージするかどうか。
   * true の場合、解決済みデータで全置換せず、未指定キーを保持したまま上書きする。
   */
  bindMerge?: boolean;

  /**
   * フェッチ状態（loading/success/error）を `_fetch` として注入する対象要素群。
   * `data-fetch-state` / `data-{event}-fetch-state` で指定する。値が空の場合は
   * 自要素を対象とし、CSS セレクタ指定時は該当要素群を対象とする。
   */
  fetchStateFragments?: ElementFragment[] | null;

  /**
   * 応答本文をファイルとして保存するかどうか。
   * `data-fetch-download` / `data-{event}-fetch-download` の宣言で立てる。
   */
  download?: boolean;

  /**
   * ダウンロード時のファイル名の既定値（属性値の評価結果）。
   * 応答の `Content-Disposition` が優先で、こちらはその次に使う。
   */
  downloadFileName?: string | null;

  /**
   * 保存先のフォルダを選ばせ、受け取りながら書き出すかどうか。
   *
   * `data-fetch-download-folder` / `data-{event}-fetch-download-folder` の宣言で
   * 立てる。
   */
  downloadFolder?: boolean;

  /** レスポンスデータをバインドする際のキー名 */
  bindArg?: string | null;

  /**
   * バインド前にレスポンスデータへ適用する変換式。
   * 式の中ではレスポンス全体を `response` として参照できる
   * （例 `response.map(item => ({...item, id: null}))`）。bind-arg / bind-params /
   * bind-append より前に適用される。
   */
  bindTransform?: string | null;

  /**
   * 送信する前に送信データへ適用する変換式。
   * 式の中では送信データ全体を `payload` として参照できる。本文・クエリへ直す
   * 前に適用し、フォームへのコミットには適用しない。
   */
  payloadTransform?: string | null;

  /** フェッチ後実行スクリプト */
  afterCallback?: (
    response: Response | Record<string, unknown>,
  ) => AfterCallbackResult | boolean | void;

  /** 値を変更するフラグメント */
  adjustFragments?: ElementFragment[] | null;

  /** 変更する値の増減値 */
  adjustValue?: number | null;

  /** 行追加の有無 */
  rowAdd?: boolean | null;

  /** 行削除の有無 */
  rowRemove?: boolean | null;

  /** 前の行へ移動するかどうか */
  rowMovePrev?: boolean | null;

  /** 次の行へ移動するかどうか */
  rowMoveNext?: boolean | null;

  /** 送信前にリセットするフラグメント */
  resetBeforeFragments?: ElementFragment[] | null;

  /** リセットするフラグメント */
  resetFragments?: ElementFragment[] | null;

  /** 再フェッチするフラグメント */
  refetchFragments?: ElementFragment[] | null;

  /** クリックするフラグメント */
  clickFragments?: ElementFragment[] | null;

  /**
   * `data-{event}-click` でクリックした対象の手続きの完了を待つかどうか。
   * `data-{event}-click-await` の宣言で立てる。
   */
  clickAwait?: boolean;

  /** 取得の失敗時にクリックするフラグメント（`data-{event}-error-click`） */
  errorClickFragments?: ElementFragment[] | null;

  /**
   * `data-{event}-error-click` でクリックした対象の手続きの完了を待つかどうか。
   * `data-{event}-error-click-await` の宣言で立てる。
   */
  errorClickAwait?: boolean;

  /** 取得の失敗時に閉じるダイアログ（`data-{event}-error-close`） */
  errorCloseFragments?: ElementFragment[] | null;

  /** 取得の失敗時のトーストメッセージ（`data-{event}-error-toast`） */
  errorToastMessage?: string | null;

  /** 取得の失敗時のトーストレベル（`data-{event}-error-toast-level`） */
  errorToastLevel?: ToastLevel | null;

  /**
   * 失敗時のアクションを実行するステータス（`data-{event}-error-status`）。
   * 宣言が無い場合は undefined で、通信の例外を含むすべての失敗で実行する。
   */
  errorStatuses?: number[];

  /**
   * 失敗時のアクションを実行する失敗で、応答本文を表示しないかどうか。
   * `data-{event}-error-no-message` の宣言で立てる。
   */
  errorNoMessage?: boolean;

  /**
   * 失敗時のアクションを実行する失敗で、応答本文をバインドするかどうか。
   * `data-{event}-error-bind` の宣言で立てる。
   */
  errorBind?: boolean;

  /**
   * ステータスごとの失敗時のアクション（`data-{event}-error-{ステータス}-*`）。
   * キーは HTTP ステータス。そのステータスの失敗では、ステータスの付かない
   * 組の代わりに使う。
   */
  errorStatusActions?: Map<number, ErrorActionSet>;

  /** ダイアログを開くフラグメント */
  openFragments?: ElementFragment[] | null;

  /** ダイアログを閉じるフラグメント */
  closeFragments?: ElementFragment[] | null;

  /** コピー先フラグメント */
  copyFragments?: ElementFragment[] | null;

  /** コピー元フラグメント（data-click-copy-source で指定） */
  copySourceFragment?: ElementFragment | null;

  /** コピー対象パラメータ名のリスト */
  copyParams?: string[] | null;

  /** ダイアログメッセージ */
  dialogMessage?: string | null;

  /** トーストメッセージ */
  toastMessage?: string | null;

  /** トーストレベル */
  toastLevel?: ToastLevel | null;

  /** history.pushState で追加する URL */
  historyUrl?: string | null;

  /** history.pushState の URL に追記するクエリパラメータ */
  historyData?: Record<string, unknown> | null;

  /** history.pushState の URL に追記するクエリパラメータの評価元属性名 */
  historyDataAttrName?: string | null;

  /** reset-before 後に確定した historyData のスナップショット */
  historyDataSnapshot?: Record<string, unknown> | null;

  /** history.pushState の URL に追記するフォームフラグメント */
  historyFormFragment?: ElementFragment | null;

  /** reset-before 後に確定した historyForm のスナップショット */
  historyFormSnapshot?: Record<string, unknown> | null;

  /** 破棄するストレージレコードのキー（data-{event}-store-clear） */
  storeClearKey?: string | null;

  /** 破棄するストレージレコードの種別 */
  storeClearKind?: StoreKind | null;

  /** リダイレクトURL */
  redirectUrl?: string | null;

  /**
   * 履歴を置き換えて遷移する URL（`data-{event}-redirect-replace`）。
   *
   * `redirectUrl` は履歴を 1 つ積むため、遷移後に「戻る」で元のページへ戻れます。
   * こちらは `location.replace()` を使うので、遷移前のページは履歴に残りません。
   * 両方が指定された場合はこちらを採用します。
   */
  redirectReplaceUrl?: string | null;

  /**
   * 戻り先リダイレクトに用いる URL クエリ名。
   *
   * `redirectUrl`（`data-{event}-redirect`）または `redirectReplaceUrl`
   * （`data-{event}-redirect-replace`）が指定されている場合のみ有効で、
   * 成功後の遷移直前に現在ページの当該クエリ値を読み取り、安全な同一オリジンの
   * ローカルパスであればその値へ遷移します（オープンリダイレクト対策）。安全で
   * ない／値が無い場合は、指定された遷移先（`redirectReplaceUrl` があればそちら、
   * なければ `redirectUrl`）へフォールバックします。
   */
  redirectReturnParam?: string | null;

  /** エラー時に最初のエラー要素へスクロールするかどうか */
  scrollOnError?: boolean | null;

  /**
   * 成功の応答で、失敗の表示と同じスコープの管理メッセージを消すかどうか
   * （`data-{event}-clear-messages`）。
   */
  clearMessagesOnSuccess?: boolean;

  /**
   * 起点の外で、エラーの `key` を受け取る宣言を探す範囲の CSS セレクタ
   * （`data-{event}-message-scope`）。
   */
  messageScopeSelector?: string | null;

  /** 成功時にスクロールする要素のCSSセレクター */
  scrollTarget?: string | null;

  /**
   * 手続きの実行条件（`data-{event}-if` / `data-fetch-if`）の式。
   *
   * 属性の再描画を待たずに実行時に同期評価するため、評価済みの値ではなく生の
   * テンプレートを保持します。
   */
  conditionExpression?: string | null;

  /** 実行条件の属性名（ログ出力用） */
  conditionAttributeName?: string | null;

  /**
   * バインド先・コピー先のうち編集可能な行にあたるものと、その `data-each`
   * コンテナの対応。
   *
   * 値が `null` の要素は `data-each-before` / `data-each-after` の固定要素で、行
   * として扱えないことを表します。属性を読んだ時点で記録します
   * （`recordRowWriteTargets()` を参照）。
   */
  rowWriteTargets?: Map<ElementFragment, ElementFragment | null> | null;

  /**
   * bind より後で実行するアクションの属性について、手続き開始時に読み取った
   * 情報。キーはアクション名（`dialog` / `redirect` など）です。
   *
   * これらのアクションは応答のバインド（処理順 9）より後に実行されるため、
   * 使用直前に属性を評価し直します（`resolveLateAttribute()` を参照）。
   */
  lateAttributes?: Map<string, LateAttributeRecord> | null;
}

/**
 * bind より後で使うアクション属性の、手続き開始時の読み取り結果。
 *
 * 使用直前の再評価で参照が解決できなくなった場合に開始時の値へ戻せるよう、
 * 属性名と開始時の未解決参照の有無を控えます。
 */
interface LateAttributeRecord {
  /** 評価元の属性名（例 `data-click-redirect`） */
  attributeName: string;

  /** 手続き開始時の評価で未解決参照があったかどうか */
  hasUnresolvedReference: boolean;
}

interface LockedElement {
  /** 実行中として扱う要素 */
  target: HTMLElement;

  /** 要素のフラグメント（解除時に宣言を読むために保持する） */
  fragment: ElementFragment;

  /** 今回の処理で disabled 属性を付与したかどうか */
  appliedDisabledAttribute: boolean;
}

/**
 * click 手続きの実行ロック。
 *
 * 起点要素に加えて、`data-click-lock` で同じ名前を持つ要素も実行中として扱います
 * （仕様「`data-click-lock`」）。
 */
interface ExecutionLockState extends LockedElement {
  /** 共有するロックの名前。名前が無ければ null */
  lockName: string | null;

  /** 同じ名前を持つ要素の記録（起点要素が重なることがある） */
  members: LockedElement[];
}

/**
 * 要素データが変わらなかったときに、行の入力欄へ値を反映する方法。
 *
 * - `supply`: ユーザー編集の印を解除してから反映します（`data-{event}-copy`）。
 *   明示的な値の供給なので、利用者が操作した入力にも優先して届けます。
 * - `reflect`: 印はそのままに反映します（`data-{event}-bind`）。送信時点を基準
 *   にした印の解除は `reconcileRowUserEdits()` が済ませているため、ここで重ねて
 *   解除すると送信後の編集の保護（ポーリングではこれまでの編集すべて）が壊れます。
 */
type UnchangedRowSync = 'supply' | 'reflect';

/**
 * 編集可能な行への書き込み要求。
 *
 * `data-each` と `data-form-list` を併用したコンテナの行では、入力欄の値は配列の
 * 要素データが権威です（行フラグメントのバインドデータは描画のたびに作り直される
 * 一時スコープ）。そのため行を指した copy / bind は、行へ直接書くのではなく対応
 * する配列要素を書き換え、所有者へ書き戻します。
 */
interface RowWrite {
  /** `data-each` かつ `data-form-list` のコンテナ */
  container: ElementFragment;

  /** 書き込み先の行フラグメント */
  row: ElementFragment;

  /** ログ出力に用いる属性名 */
  attributeName: string;

  /**
   * 要素データの書き換え内容。
   *
   * 書き戻す直前に呼び出されるため、参照する配列・編集状態は常に最新です。
   *
   * @param item 現在の要素データ
   * @returns 書き換え後の要素データ
   */
  apply: (item: Record<string, unknown>) => Record<string, unknown>;

  /**
   * 要素データが変わらなかったときに、行の入力欄へ値を反映する方法。
   *
   * 行の入力欄の状態が要素データへ確定していない構成（所有者に収集の宣言が
   * 無い、`change` の起点がまだコミットされていないなど）では、要素データが
   * 変わらないために差分更新が走らず、書き戻した内容が画面へ届きません。
   * 指定しない場合は何もしません。
   *
   * `'supply'` は「この書き戻しが明示的な値の供給である」ことも表します。要素
   * データが**変わった**場合も対象行のユーザー編集の印を解除します（差分更新は
   * 供給かどうかを判定できないため解除しません）。
   */
  syncWhenUnchanged?: UnchangedRowSync;
}

/**
 * 書き込み先の解決結果。
 *
 * `row` は編集可能な行として配列要素へ書き戻すもの、`skip` は行だったものが失われ
 * ている等で書き込まないもの、`plain` は行ではなくその要素自身のバインドデータを
 * 更新するものです。
 */
type RowWriteResolution =
  | {kind: 'row'; container: ElementFragment}
  | {kind: 'skip'}
  | {kind: 'plain'};

/**
 * 手続き的処理管理クラスです。
 */
export default class Procedure {
  /** data 属性内のテンプレート式検出用正規表現 */
  private static readonly DATA_PLACEHOLDER_REGEX =
    /\{\{\{([\s\S]+?)\}\}\}|\{\{([\s\S]+?)\}\}/g;

  /** 属性全体が単一テンプレート式かを判定する正規表現 */
  private static readonly SINGLE_PLACEHOLDER_REGEX =
    /^(\{\{\{[\s\S]+?\}\}\}|\{\{[\s\S]+?\}\})$/;

  /** click 手続きの再入を防ぐ対象要素の集合 */
  private static readonly RUNNING_CLICK_TARGETS = new WeakSet<HTMLElement>();

  /** 実行中の `data-click-lock` の名前（仕様「`data-click-lock`」） */
  private static readonly RUNNING_LOCK_NAMES = new Set<string>();

  /**
   * クリックで起動した手続きの結果（要素 → 結果の Promise）。
   *
   * `data-{event}-click-await` の待ち合わせに使います。起動のたびに置き換わる
   * ため、取り出す側は `click()` の直後に読みます。
   */
  private static readonly CLICK_OUTCOMES = new WeakMap<
    HTMLElement,
    Promise<ProcedureOutcome>
  >();

  /**
   * クリックで起動した手続きの結果を控えます。
   *
   * @param element クリックされた要素
   * @param outcome 手続きの結果
   * @returns 戻り値はありません。
   */
  public static recordClickOutcome(
    element: HTMLElement,
    outcome: Promise<ProcedureOutcome>,
  ): void {
    Procedure.CLICK_OUTCOMES.set(element, outcome);
  }

  /**
   * 直前のクリックで起動した手続きの結果を取り出します。
   *
   * 取り出した記録は消します。続けてクリックしたときに前の結果を二度取らない
   * ようにするためです。
   *
   * @param element クリックした要素
   * @returns 手続きの結果。起動していない場合は null
   */
  private static takeClickOutcome(
    element: HTMLElement,
  ): Promise<ProcedureOutcome> | null {
    const outcome = Procedure.CLICK_OUTCOMES.get(element);
    if (!outcome) {
      return null;
    }
    Procedure.CLICK_OUTCOMES.delete(element);
    return outcome;
  }

  /**
   * 検証 UI の表示待ちを最後の 1 件に絞るための世代番号。
   * 待機中に別の検証が始まったら、古い待機は表示せずに終わります。
   */
  private static validationReportGeneration = 0;

  /** 検証 UI を出す前にスクロールの静止を待つ上限（ミリ秒） */
  private static readonly VALIDATION_SCROLL_TIMEOUT_MS = 1000;

  /** スクロールが静止したと判定するのに必要な、位置が変わらないフレーム数 */
  private static readonly VALIDATION_SCROLL_STABLE_FRAMES = 2;

  /** この Procedure が扱うイベント種別 */
  private readonly eventType: string | null;

  /**
   * 起点となった DOM イベント（data-{event}-run の preventDefault 用）。
   * イベント駆動でない実行や、イベントを渡さない経路では null。
   */
  private readonly domEvent: Event | null;

  /**
   * イベント属性名を正しく生成します。
   * 例: ("click", "fetch") => "data-click-fetch"
   *    (null, "fetch") => "data-fetch"
   *    ("change", "bind-arg") => "data-change-bind-arg"
   * 非イベント変種が "data-fetch-xxx" として存在するものについては、event が null の場合にそちらを返します。
   */
  private static attrName(
    event: string | null,
    key: string,
    hasFetchFallback: boolean = false,
  ): string {
    if (event) {
      return `${Env.prefix}${event}-${key}`;
    }
    return hasFetchFallback
      ? `${Env.prefix}fetch-${key}`
      : `${Env.prefix}${key}`;
  }

  /**
   * 取得を伴わない要素に書いた認証ガードの宣言を警告します（開発モード）。
   *
   * `data-{event}-forbidden-redirect` などは、その要素の取得の応答でだけ読みます
   * （仕様「取得ごとの切り替え」）。`data-{event}-fetch` が無い要素に
   * 書いても効かないため、書き間違いとして知らせます。
   *
   * @param fragment 宣言を書いた要素
   * @param event イベント名
   * @returns 戻り値はありません。
   */
  private static warnAuthRedirectWithoutFetch(
    fragment: ElementFragment,
    event: string,
  ): void {
    if (fragment.hasAttribute(Procedure.attrName(event, 'fetch'))) {
      return;
    }
    for (const suffix of ['unauthorized-redirect', 'forbidden-redirect']) {
      const name = Procedure.attrName(event, suffix);
      if (fragment.hasAttribute(name)) {
        const fetchName = Procedure.attrName(event, 'fetch');
        Log.warn(
          'Haori',
          `${name} has no effect without ${fetchName}.`,
          fragment.getTarget(),
        );
      }
    }
  }

  /**
   * セレクタを値に取る属性（`data-{event}-click` / `-close` / `-error-click` など）
   * の対象を解決します。
   *
   * 値を省略した場合の扱いは属性によって異なります。`-error-click` はエラーを
   * 記録し、`-open` / `-close` / `-error-close` は祖先方向で最も近い `<dialog>`、
   * それ以外は自要素を対象にします。
   *
   * @param fragment 属性を宣言したフラグメント
   * @param attrName 属性名
   * @param attrKey 属性名から `data-{event}-` を除いた部分。ステータスごとの組
   *     （`-error-404-close` など）では、ステータスを除いた `error-close` などを渡す
   * @returns 対象のフラグメント（見つからない場合は空）
   */
  private static resolveSelectorTargets(
    fragment: ElementFragment,
    attrName: string,
    attrKey: string,
  ): ElementFragment[] {
    const selector = Selector.read(fragment, attrName);
    const list: ElementFragment[] = [];
    if (selector) {
      // 押す順序を定めるのは `-click` と `-error-click` だけ（仕様
      // 「`data-{event}-click`」）。ほかの属性は従来どおり文書順。
      const elements =
        attrKey === 'click' || attrKey === 'error-click'
          ? Selector.queryAllInListOrder(selector, attrName)
          : Selector.queryAll(selector, attrName);
      elements.forEach(el => {
        const frag = Fragment.get(el);
        if (frag) {
          list.push(frag as ElementFragment);
        }
      });
      if (list.length === 0) {
        Log.error('Haori', `Element not found: ${selector} (${attrName})`);
      }
    } else if (attrKey === 'error-click') {
      // 自要素を押すと失敗した手続きを再び起動し、失敗を繰り返すため、
      // 値の省略を認めない（仕様「失敗時のアクション」の「`-error-click` の
      // 値は必須です」）。
      Log.error(
        'Haori',
        `${attrName} にはクリックする要素のセレクタが必要です。`,
      );
    } else if (
      attrKey === 'open' ||
      attrKey === 'close' ||
      attrKey === 'error-close'
    ) {
      // open/close で値が省略されている場合は、自要素ではなく自要素の
      // 祖先方向で最も近い <dialog> を対象にする。ダイアログ内の閉じる
      // ボタンに data-click-close を値なしで付与しても、ボタン自身では
      // なくダイアログ本体が閉じられるようにするため。
      const dialog = fragment.getTarget().closest('dialog');
      if (dialog) {
        list.push(Fragment.get(dialog));
      } else {
        Log.error('Haori', `Ancestor <dialog> not found (${attrName})`);
      }
    } else {
      // 値が省略されている場合は自要素を対象
      list.push(fragment);
    }
    return list;
  }

  /**
   * トーストのレベル（`data-{event}-toast-level` など）を読み取ります。
   *
   * メッセージと同じく表示直前に評価し直すため、開始時の評価情報を記録します
   * （仕様「`data-{event}-toast`」の「メッセージと同じく**表示直前**に評価する
   * ため、式を書けます」）。
   *
   * @param fragment 対象フラグメント
   * @param options 記録先のオプション
   * @param key アクション名（`toast-level` / `error-toast-level` など）
   * @param attributeName 属性名
   * @returns 開始時のレベル。属性が無いか値が不正な場合は null（`info` で表示する）
   */
  private static readToastLevel(
    fragment: ElementFragment,
    options: ProcedureOptions,
    key: string,
    attributeName: string,
  ): ToastLevel | null {
    return Procedure.toToastLevel(
      Procedure.readLateAttribute(fragment, options, key, attributeName),
    );
  }

  /**
   * 非イベントの `data-fetch` と `data-poll-*` で、応答本文の表示を止める宣言
   * （`-error-status` / `-error-no-message` / `-error-{ステータス}-no-message`）を
   * 読み取ります。
   *
   * 仕様「失敗時のアクション」の「対象の手続き」。ほかの失敗時のアクションは
   * 読みません。
   *
   * @param fragment 対象フラグメント
   * @param options 読み取った宣言の記録先のオプション
   * @param event 属性名の接頭辞にするイベント名（非イベントは `fetch`）
   * @returns 戻り値はありません。
   */
  private static readNoMessageDeclarations(
    fragment: ElementFragment,
    options: ProcedureOptions,
    event: string,
  ): void {
    const errorStatusAttr = Procedure.attrName(event, 'error-status');
    if (fragment.hasAttribute(errorStatusAttr)) {
      options.errorStatuses = Procedure.parseErrorStatuses(
        fragment.getRawAttribute(errorStatusAttr),
        errorStatusAttr,
      );
    }
    options.errorNoMessage = fragment.hasAttribute(
      Procedure.attrName(event, 'error-no-message'),
    );
    // ステータスごとの組は `-no-message` だけで作る。ほかの属性は読まないため、
    // `-error-404-toast` だけを宣言したステータスに組はできない。
    const head = Procedure.attrName(event, 'error-');
    const groups = new Map<number, ErrorActionSet>();
    for (const name of fragment.getAttributeNames()) {
      const match = name.startsWith(head)
        ? ERROR_STATUS_ATTRIBUTE_PATTERN.exec(name.slice(head.length))
        : null;
      if (match && match[2] === 'no-message') {
        groups.set(Number(match[1]), {
          key: `error-${match[1]}`,
          clickFragments: null,
          clickAwait: false,
          closeFragments: null,
          toastMessage: null,
          toastLevel: null,
          noMessage: true,
          bind: false,
        });
      }
    }
    options.errorStatusActions = groups;
  }

  /**
   * ステータスごとの失敗時のアクション（`data-{event}-error-{ステータス}-*`）を
   * 読み取ります。
   *
   * 属性名からステータスを集め、ステータスごとに組を作ります。各属性の意味は
   * ステータスの付かない属性と同じです（仕様「失敗時のアクション」の「意味は
   * ステータスの付かない属性と同じです」）。
   *
   * @param fragment 対象フラグメント
   * @param options 遅延評価の記録先のオプション
   * @param event イベント名
   * @returns ステータスと組の対応（宣言が無い場合は空）
   */
  private static readErrorStatusActions(
    fragment: ElementFragment,
    options: ProcedureOptions,
    event: string,
  ): Map<number, ErrorActionSet> {
    const head = Procedure.attrName(event, 'error-');
    const statuses = new Set<string>();
    for (const name of fragment.getAttributeNames()) {
      if (!name.startsWith(head)) {
        continue;
      }
      const match = ERROR_STATUS_ATTRIBUTE_PATTERN.exec(
        name.slice(head.length),
      );
      if (match) {
        statuses.add(match[1]);
      }
    }
    const groups = new Map<number, ErrorActionSet>();
    statuses.forEach(status => {
      const key = `error-${status}`;
      const attr = (suffix: string): string =>
        Procedure.attrName(event, `${key}-${suffix}`);
      groups.set(Number(status), {
        key,
        clickFragments: fragment.hasAttribute(attr('click'))
          ? Procedure.resolveSelectorTargets(
              fragment,
              attr('click'),
              'error-click',
            )
          : null,
        clickAwait: fragment.hasAttribute(attr('click-await')),
        closeFragments: fragment.hasAttribute(attr('close'))
          ? Procedure.resolveSelectorTargets(
              fragment,
              attr('close'),
              'error-close',
            )
          : null,
        // `-toast` / `-toast-level` が無い場合は、どちらも null になる。
        toastMessage: Procedure.readLateAttribute(
          fragment,
          options,
          `${key}-toast`,
          attr('toast'),
        ),
        toastLevel: Procedure.readToastLevel(
          fragment,
          options,
          `${key}-toast-level`,
          attr('toast-level'),
        ),
        noMessage: fragment.hasAttribute(attr('no-message')),
        bind: fragment.hasAttribute(attr('bind')),
      });
    });
    return groups;
  }

  /**
   * 評価値を、トーストのレベルへ変換します。
   *
   * @param value 評価値
   * @returns レベル。4 つの値のどれとも一致しない場合は null（`info` で表示する）
   */
  private static toToastLevel(value: unknown): ToastLevel | null {
    return TOAST_LEVELS.includes(value as ToastLevel)
      ? (value as ToastLevel)
      : null;
  }

  /**
   * `data-{event}-error-status` の値を、ステータスの一覧へ変換します。
   *
   * `&` で区切った 3 桁の数字を受け付けます。それ以外の項目は無視し、警告を
   * 記録します（仕様「失敗時のアクション」の「3 桁の数字でない項目は無視し、
   * 警告を記録します」）。
   *
   * @param raw 属性の生値
   * @param attributeName 属性名（警告に使う）
   * @returns 有効なステータスの一覧（空のときはどの失敗でも実行しない）
   */
  private static parseErrorStatuses(
    raw: string | null,
    attributeName: string,
  ): number[] {
    const statuses: number[] = [];
    for (const item of (raw ?? '').split('&')) {
      const token = item.trim();
      if (/^\d{3}$/.test(token)) {
        statuses.push(Number(token));
      } else {
        Log.warn(
          'Haori',
          `${attributeName} の "${token}" は 3 桁のステータスではないため無視します。`,
        );
      }
    }
    return statuses;
  }

  /**
   * bind より後で使うアクション属性を読み取り、開始時の評価情報を記録します。
   *
   * 評価値は型変換せずそのまま返します。`String()` を挟むと、評価結果が `false`
   * の属性が `"false"` になり「指定なし」（falsy）の扱いが変わってしまいます。
   *
   * @param fragment 対象フラグメント
   * @param options 記録先のオプション
   * @param key アクション名（`dialog` / `redirect` など）
   * @param attributeName 属性名
   * @returns 手続き開始時の評価値
   */
  private static readLateAttribute(
    fragment: ElementFragment,
    options: ProcedureOptions,
    key: string,
    attributeName: string,
  ): string | null {
    // 手続きの開始時はまだ応答をバインドしていないため、未解決参照の診断に記録
    // しない（仕様「未解決参照の診断」）。診断するのは使用する直前の評価
    // （`resolveLateAttribute()`）だけにする。
    const evaluation = Expression.withoutDiagnosis(() =>
      fragment.getAttributeEvaluation(attributeName),
    );
    if (!options.lateAttributes) {
      options.lateAttributes = new Map();
    }
    options.lateAttributes.set(key, {
      attributeName,
      hasUnresolvedReference: evaluation?.hasUnresolvedReference ?? false,
    });
    return (evaluation?.value ?? null) as string | null;
  }

  /**
   * 文字列を受け取る属性の評価値を、文字列へ正規化します。
   *
   * `data-{event}-confirm` / `-dialog` / `-toast` / `-fetch-method` /
   * `-fetch-content-type` の属性値には `{{式}}` を書けるため、評価結果は文字列に
   * 限りません（`null` / `false` / 数値になり、未解決参照は `null` になります）。
   * 仕様「`data-{event}-confirm`」の「単体プレースホルダの評価結果が `null` /
   * `undefined` / `false` / 空文字 / `0`、または未解決参照になった場合は、確認を
   * 出さずに手続きを続けます」に従い、falsy は `null`（属性が無いものとして扱う）
   * へ寄せます。
   *
   * falsy 以外を文字列へ寄せるのは、同じ節の「それ以外の評価結果は**文字列にして
   * メッセージにします**」と、仕様「`data-{event}-dialog`」の「それ以外は文字列に
   * して表示します」のとおりです。数値などを falsy 側へ落とすと、確認したい場面で
   * 確認が黙って飛び、`POST` を要求したつもりの送信が `GET` になります。
   * 文字列へ寄せるのは、受け取る側が文字列として扱うためです（`haori.dialog()` の
   * 差し替え実装は改行の復元で `String.prototype.replace` を呼び、`RequestInit` の
   * メソッドは正規化で `String.prototype.toUpperCase` を呼ぶため、数値を渡すと
   * 例外になります）。
   *
   * @param value 属性の評価値
   * @returns 正規化した文字列。属性が無いものとして扱う場合は null
   */
  private static normalizeAttributeText(value: unknown): string | null {
    if (!value) {
      return null;
    }
    return String(value);
  }

  /**
   * `data-{event}-fetch-headers` の宣言を読み取ります。
   *
   * 宣言はヘッダー名と値のオブジェクトです。解析できない場合と、解析できても
   * オブジェクトでない場合（配列・文字列・数値）は、ヘッダーを設定せずに記録します。
   * 設定すると、配列なら添字がヘッダー名になった `{0: ...}` のような宣言になり、
   * 送信内容が黙って壊れます。
   *
   * @param fragment 宣言を持つフラグメント
   * @param attributeName 読み取る属性名
   * @returns ヘッダーの宣言。宣言が無い場合と不正な場合は null
   */
  private static readFetchHeaders(
    fragment: ElementFragment,
    attributeName: string,
  ): Record<string, string> | null {
    if (!fragment.hasAttribute(attributeName)) {
      return null;
    }
    const raw = fragment.getRawAttribute(attributeName) as string;
    let parsed: unknown;
    try {
      parsed = Core.parseDataBind(raw);
    } catch (e) {
      Log.error('Haori', `Invalid fetch headers: ${e}`);
      return null;
    }
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed)
    ) {
      // 解析の失敗と同じく、宣言の誤りなので常に記録する（開発モードに限らない）。
      Log.warn(
        'Haori',
        `${attributeName} はヘッダー名と値のオブジェクトで指定してください` +
          `（${Array.isArray(parsed) ? '配列' : `${typeof parsed} 型の値`}が` +
          '指定されたため、ヘッダーは設定しません）。',
      );
      return null;
    }
    return parsed as Record<string, string>;
  }

  /**
   * ヘッダーの宣言が `Content-Type` を含むかどうかを返します。
   *
   * HTTP のヘッダー名は大小を区別しないため（RFC 9110）、綴りを問わず判定します。
   * 区別すると、`content-type` と書いた宣言に既定値の `Content-Type` が加わり、
   * `Headers` が両方を結合した `text/plain, application/json` のような値を送ります。
   *
   * `data-{event}-fetch-headers` は JSON として解釈するため、ここへ来る宣言は
   * 素のオブジェクトです。
   *
   * @param headers ヘッダーの宣言
   * @returns `Content-Type` を宣言していれば true
   */
  private static hasDeclaredContentType(
    headers: HeadersInit | undefined,
  ): boolean {
    if (!headers || typeof headers !== 'object') {
      return false;
    }
    return Object.keys(headers as Record<string, unknown>).some(
      name => name.toLowerCase() === 'content-type',
    );
  }

  /**
   * ヘッダーの宣言へ `Content-Type` を設定した、新しい宣言を返します。
   *
   * 綴りの違う既存のキー（`content-type` など）は取り除きます。残すと `Headers` が
   * 両方を結合し、`text/plain, application/xml` のような値を送ります。
   *
   * @param headers ヘッダーの宣言
   * @param value 設定する `Content-Type`
   * @returns `Content-Type` を設定した新しい宣言
   */
  private static withContentType(
    headers: HeadersInit | undefined,
    value: string,
  ): Record<string, string> {
    const merged: Record<string, string> = {};
    if (headers && typeof headers === 'object') {
      Object.entries(headers as Record<string, string>).forEach(
        ([name, headerValue]) => {
          if (name.toLowerCase() === 'content-type') {
            return;
          }
          merged[name] = headerValue;
        },
      );
    }
    merged['Content-Type'] = value;
    return merged;
  }

  /**
   * `fetch()` を呼び、同期的な例外もリジェクトへ寄せて返します。
   *
   * 標準の `fetch()` は不正な引数でもリジェクトを返しますが、差し替えた実装
   * （テストのモック、ポリフィル、計測用のラッパー）は同期的に投げることがあります。
   * 同期の throw では呼び出し側の `.then` / `.catch` の連鎖が組まれないため、失敗の
   * 処理（`_fetch` の error 注入と `data-fetch-error` の発火）が丸ごと飛び、注入先は
   * 「まだ何も起きていない」状態のまま残ります（仕様「`data-fetch-state` /
   * `data-{event}-fetch-state`」の「ネットワーク断・タイムアウト等の例外で
   * `status="error"`」に反する）。
   *
   * 標準の経路では返る Promise をそのまま返すため、待ち時間は変わりません。
   *
   * @param url 取得先
   * @param options fetch のオプション
   * @returns 応答の Promise。同期例外はリジェクトになります
   */
  private static invokeFetch(
    url: string,
    options: RequestInit,
  ): Promise<Response> {
    try {
      return fetch(url, options);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /**
   * 属性値の `\n` 表記を改行へ復元します。
   *
   * @param value 属性の評価値
   * @returns 改行を復元した値。文字列以外はそのまま返します
   */
  private static unescapeNewlines(value: string | null): string | null {
    return typeof value === 'string' ? value.replace(/\\n/g, '\n') : value;
  }

  /**
   * data 属性のテンプレート式評価結果を URLSearchParams 向けに組み立てます。
   *
   * @param rawAttribute 生の属性値
   * @param bindingValues バインディング値
   * @returns パラメータ形式として扱える文字列と未解決参照の有無
   */
  private static resolveDataParamStringDetailed(
    rawAttribute: string,
    bindingValues: Record<string, unknown>,
  ): {value: string; hasUnresolvedReference: boolean} {
    let hasUnresolvedReference = false;
    const value = rawAttribute.replace(
      Procedure.DATA_PLACEHOLDER_REGEX,
      (
        _matched: string,
        rawExpression: string | undefined,
        expression: string | undefined,
      ): string => {
        const result = Expression.evaluateDetailed(
          rawExpression ?? expression ?? '',
          bindingValues,
        );
        hasUnresolvedReference =
          hasUnresolvedReference || result.unresolvedReference;
        if (
          result.value === null ||
          result.value === undefined ||
          Number.isNaN(result.value)
        ) {
          return '';
        }
        if (typeof result.value === 'object') {
          return encodeURIComponent(JSON.stringify(result.value));
        }
        return encodeURIComponent(String(result.value));
      },
    );
    return {value, hasUnresolvedReference};
  }

  /**
   * JSON 文字列中のテンプレート式かどうかを判定します。
   *
   * @param source 生の属性値
   * @param offset プレースホルダ開始位置
   * @returns JSON 文字列中なら true
   */
  private static isJsonStringContext(source: string, offset: number): boolean {
    let inString = false;
    let escaped = false;
    for (let index = 0; index < offset; index += 1) {
      const char = source[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (char === '"') {
        inString = !inString;
      }
    }
    return inString;
  }

  /**
   * JSON 値コンテキスト向けにテンプレート式の評価結果を直列化します。
   *
   * @param result テンプレート式の評価結果
   * @returns JSON 値として埋め込める文字列
   */
  private static stringifyJsonTemplateValue(result: unknown): string {
    if (result === undefined || Number.isNaN(result)) {
      return 'null';
    }
    try {
      const serialized = JSON.stringify(result);
      return serialized ?? JSON.stringify(String(result));
    } catch {
      return JSON.stringify(String(result));
    }
  }

  /**
   * JSON 文字列コンテキスト向けにテンプレート式の評価結果を直列化します。
   *
   * @param result テンプレート式の評価結果
   * @returns JSON 文字列へ安全に埋め込める文字列
   */
  private static stringifyJsonTemplateStringContent(result: unknown): string {
    if (result === null || result === undefined || Number.isNaN(result)) {
      return '';
    }
    const value =
      typeof result === 'object'
        ? Procedure.stringifyJsonTemplateValue(result)
        : String(result);
    return JSON.stringify(value).slice(1, -1);
  }

  /**
   * JSON 形式 data 属性内のテンプレート式を安全に解決します。
   *
   * @param rawAttribute 生の属性値
   * @param bindingValues バインディング値
   * @returns JSON として解釈可能な文字列と未解決参照の有無
   */
  private static resolveDataJsonStringDetailed(
    rawAttribute: string,
    bindingValues: Record<string, unknown>,
  ): {value: string; hasUnresolvedReference: boolean} {
    let hasUnresolvedReference = false;
    const value = rawAttribute.replace(
      Procedure.DATA_PLACEHOLDER_REGEX,
      (
        _matched: string,
        rawExpression: string | undefined,
        expression: string | undefined,
        offset: number,
      ): string => {
        const result = Expression.evaluateDetailed(
          rawExpression ?? expression ?? '',
          bindingValues,
        );
        hasUnresolvedReference =
          hasUnresolvedReference || result.unresolvedReference;
        return Procedure.isJsonStringContext(rawAttribute, offset)
          ? Procedure.stringifyJsonTemplateStringContent(result.value)
          : Procedure.stringifyJsonTemplateValue(result.value);
      },
    );
    return {value, hasUnresolvedReference};
  }

  /**
   * data 属性を評価済みの値として取得します。
   *
   * @param fragment フラグメント
   * @param attrName 属性名
   * @returns 送信データ
   */
  private static resolveDataAttribute(
    fragment: ElementFragment,
    attrName: string,
  ): Record<string, unknown> | null {
    return Procedure.resolveDataAttributeDetailed(fragment, attrName).value;
  }

  /**
   * data 属性を評価済みの値として取得し、未解決参照の有無を返します。
   *
   * @param fragment フラグメント
   * @param attrName 属性名
   * @returns 送信データと未解決参照の有無
   */
  private static resolveDataAttributeDetailed(
    fragment: ElementFragment,
    attrName: string,
  ): ResolvedDataAttribute {
    const rawAttribute = fragment.getRawAttribute(attrName);
    const attributeEvaluation = fragment.getAttributeEvaluation(attrName);
    const dataAttribute = attributeEvaluation?.value ?? null;
    const hasUnresolvedReference =
      attributeEvaluation?.hasUnresolvedReference ?? false;
    if (
      dataAttribute &&
      typeof dataAttribute === 'object' &&
      !Array.isArray(dataAttribute)
    ) {
      return {
        value: dataAttribute as Record<string, unknown>,
        hasUnresolvedReference,
      };
    }
    if (typeof dataAttribute !== 'string' || rawAttribute === null) {
      return {value: null, hasUnresolvedReference};
    }
    const trimmed = rawAttribute.trim();
    if (Procedure.SINGLE_PLACEHOLDER_REGEX.test(trimmed)) {
      return {
        value: Core.parseDataBind(dataAttribute),
        hasUnresolvedReference,
      };
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const resolved = Procedure.resolveDataJsonStringDetailed(
        rawAttribute,
        fragment.getBindingData(),
      );
      return {
        value: Core.parseDataBind(resolved.value),
        hasUnresolvedReference:
          hasUnresolvedReference || resolved.hasUnresolvedReference,
      };
    }
    const resolved = Procedure.resolveDataParamStringDetailed(
      rawAttribute,
      fragment.getBindingData(),
    );
    return {
      value: Core.parseDataBind(resolved.value),
      hasUnresolvedReference:
        hasUnresolvedReference || resolved.hasUnresolvedReference,
    };
  }

  /**
   * オプションをフラグメントの属性から構築します。
   *
   * @param fragment フラグメント
   * @param event イベント名
   * @return 構築されたオプション
   */
  private static buildOptions(
    fragment: ElementFragment,
    event: string | null,
  ): ProcedureOptions {
    const options: ProcedureOptions = {
      targetFragment: fragment,
    };
    // 実行条件（data-{event}-if / 非イベントは data-fetch-if）。属性の再描画を
    // 待たずに実行時へ同期評価するため、生のテンプレートを控える。
    const conditionAttrName = event
      ? Procedure.attrName(event, 'if')
      : Procedure.attrName(null, 'if', true);
    if (fragment.hasAttribute(conditionAttrName)) {
      const raw = fragment.getRawAttribute(conditionAttrName);
      if (typeof raw === 'string' && raw.trim() !== '') {
        options.conditionExpression = Form.unwrapConditionExpression(raw);
        options.conditionAttributeName = conditionAttrName;
      } else {
        Log.warn(
          'Haori',
          `${conditionAttrName} に条件式が指定されていません。`,
        );
      }
    }
    if (event) {
      // validate（spec: data-???-validate）
      if (fragment.hasAttribute(Procedure.attrName(event, 'validate'))) {
        options.valid = true;
      }
      // confirm
      if (fragment.hasAttribute(Procedure.attrName(event, 'confirm'))) {
        options.confirmMessage = Procedure.unescapeNewlines(
          Procedure.normalizeAttributeText(
            fragment.getAttribute(Procedure.attrName(event, 'confirm')),
          ),
        );
      }
      // data（イベント）
      if (fragment.hasAttribute(Procedure.attrName(event, 'data'))) {
        options.dataAttrName = Procedure.attrName(event, 'data');
      }
      // form（イベント）
      if (fragment.hasAttribute(Procedure.attrName(event, 'form'))) {
        const formSelector = Selector.read(
          fragment,
          Procedure.attrName(event, 'form'),
        );
        if (formSelector) {
          const formElement = Selector.query(
            formSelector,
            Procedure.attrName(event, 'form'),
          );
          if (formElement !== null) {
            options.formFragment = Form.getFormFragment(
              Fragment.get(formElement) as ElementFragment,
            );
          } else {
            Log.error(
              'Haori',
              `Form element not found: ${formSelector}` +
                ` (${Procedure.attrName(event, 'form')})`,
            );
          }
        } else {
          // 属性はあるが値が省略された場合は自要素もしくは先祖の form を対象
          options.formFragment = Form.getFormFragment(fragment);
        }
      } else if (event === 'change' || event === 'input') {
        // change / input イベントの場合、data-{event}-form 属性がなくても自動的に
        // フォームを検索し、入力値を双方向バインディングへ反映する。
        options.formFragment = Form.getFormFragment(fragment);
        // 利用者が宣言した手続きではないため、検証の書き忘れの警告から外す
        // （仕様「`data-validity` / `data-validity-message`」）。
        const declarationPrefix = `${Env.prefix}${event}-`;
        options.implicitFormFragment = !fragment
          .getAttributeNames()
          .some(name => name.startsWith(declarationPrefix));
        if (
          options.formFragment === null &&
          Procedure.isNamedInputFragment(fragment)
        ) {
          // フォームコンテナが無い場合は、対象要素自身を値収集の対象とする。
          // これがないと送信データが空になり、data-{event}-bind でバインド先を
          // 空オブジェクトで全置換してしまう（単独の同意チェックボックス等）。
          //
          // 対象は name を持つ入力要素自身に限定する。コンテナ要素を対象にすると
          // Form.getValues が子孫を再帰収集するため、data-form を宣言していない
          // 要素（data-each-rendered-change を付けた data-each コンテナ等）で
          // 配下の全入力が意図せず収集されてしまう。
          options.selfValueFragment = fragment;
        }
      }
      if (Dev.isEnabled()) {
        Procedure.warnAuthRedirectWithoutFetch(fragment, event);
      }
      const beforeRunAttrName = `${Env.prefix}${event}-before-run`;
      if (
        RunAttribute.declared(fragment, beforeRunAttrName) &&
        RunAttribute.applies(fragment, beforeRunAttrName)
      ) {
        const callable = RunAttribute.compile(fragment, beforeRunAttrName, [
          'fetchUrl',
          'fetchOptions',
        ]);
        if (callable) {
          options.beforeCallback = (fetchUrl, fetchOptions) =>
            callable([fetchUrl, fetchOptions]) as BeforeCallbackResult;
        }
      } else if (fragment.hasAttribute(beforeRunAttrName)) {
        const body = fragment.getRawAttribute(beforeRunAttrName) as string;
        try {
          options.beforeCallback = new Function(
            'fetchUrl',
            'fetchOptions',
            `
"use strict";
${body}
`,
          ) as (
            fetchUrl: string | null,
            fetchOptions: RequestInit | null,
          ) => BeforeCallbackResult | boolean | void;
        } catch (e) {
          Log.error('Haori', `Invalid before script: ${e}`);
        }
      }
      // data-{event}-run: フェッチを伴わない任意 JS をクリック等で実行する。
      // before-run と異なり {{...}} を展開した値（getAttribute）を本体にする。
      const runAttrName = Procedure.attrName(event, 'run');
      if (
        RunAttribute.declared(fragment, runAttrName) &&
        RunAttribute.applies(fragment, runAttrName)
      ) {
        const callable = RunAttribute.compile(fragment, runAttrName, ['event']);
        if (callable) {
          options.runScript = domEvent => callable([domEvent]);
        }
      } else if (fragment.hasAttribute(runAttrName)) {
        const body = String(fragment.getAttribute(runAttrName) ?? '');
        // まず本体を「単一式」として評価できるか試す。式化できる場合は
        // `return (body)` で戻り値を捕捉し、`return` を明示しない素の関数呼び出し
        // （例: data-click-run="save()"）でも、戻り値の Promise を await（多重実行
        // 防止）し、同期的な false で preventDefault できるようにする。複数文・明示
        // return・if 文などは式化に失敗するため、従来どおりの文ブロックとして生成し、
        // その場合の戻り値は本体内の明示的な return に従う。末尾の `\n` は本体末尾の
        // 行コメントが閉じ括弧を巻き込まないようにするため。
        let runScript: ((event: Event | null) => unknown) | null = null;
        try {
          runScript = new Function(
            'event',
            `"use strict"; return (\n${body}\n);`,
          ) as (event: Event | null) => unknown;
        } catch {
          try {
            runScript = new Function('event', `"use strict";\n${body}\n`) as (
              event: Event | null,
            ) => unknown;
          } catch (e) {
            Log.error('Haori', `Invalid run script: ${e}`);
          }
        }
        if (runScript) {
          options.runScript = runScript;
        }
      }
      // data-{event}-clipboard: 値は押した時点で評価するため、属性名だけを控える。
      const clipboardAttrName = Procedure.attrName(event, 'clipboard');
      if (fragment.hasAttribute(clipboardAttrName)) {
        options.clipboardAttrName = clipboardAttrName;
        options.clipboardErrorToastMessage = Procedure.readLateAttribute(
          fragment,
          options,
          'clipboard-error-toast',
          Procedure.attrName(event, 'clipboard-error-toast'),
        );
        options.clipboardErrorToastLevel = Procedure.readToastLevel(
          fragment,
          options,
          'clipboard-error-toast-level',
          Procedure.attrName(event, 'clipboard-error-toast-level'),
        );
      }
    }
    // fetch URL（イベントあり/なし）
    const fetchAttrName = Procedure.attrName(event, 'fetch');
    const hasFetchAttr = fragment.hasAttribute(fetchAttrName);
    if (hasFetchAttr) {
      const fetchEvaluation = fragment.getAttributeEvaluation(fetchAttrName);
      if (fetchEvaluation) {
        options.fetchHasUnresolvedReference =
          fetchEvaluation.hasUnresolvedReference;
        options.fetchUrl = fetchEvaluation.hasUnresolvedReference
          ? null
          : (fetchEvaluation.value as string | null);
      }
    }
    const fetchOptions: RequestInit = {};
    // fetch-method（イベントあり/なし）
    // event: data-{event}-fetch-method, non-event: data-fetch-method
    const fetchMethodAttr = event
      ? Procedure.attrName(event, 'fetch-method')
      : Procedure.attrName(null, 'method', true);
    if (fragment.hasAttribute(fetchMethodAttr)) {
      const fetchMethodEvaluation =
        fragment.getAttributeEvaluation(fetchMethodAttr);
      if (fetchMethodEvaluation?.hasUnresolvedReference) {
        options.fetchHasUnresolvedReference = true;
      } else {
        // 評価値は文字列に限らない。falsy は宣言が無いものとして既定（GET）へ、
        // それ以外は文字列へ寄せる（仕様「`data-{event}-fetch-method`」の
        // 「評価結果の扱い」）。素の評価値を入れると、送信直前の正規化
        // （`String.prototype.toUpperCase`）が数値で例外になり、手続き全体が
        // 止まる。
        fetchOptions.method =
          Procedure.normalizeAttributeText(fetchMethodEvaluation?.value) ??
          undefined;
      }
    }
    // fetch-headers（イベントあり/なし）
    // event: data-{event}-fetch-headers, non-event: data-fetch-headers
    const fetchHeadersAttr = event
      ? Procedure.attrName(event, 'fetch-headers')
      : Procedure.attrName(null, 'headers', true);
    const declaredHeaders = Procedure.readFetchHeaders(
      fragment,
      fetchHeadersAttr,
    );
    if (declaredHeaders !== null) {
      fetchOptions.headers = declaredHeaders;
    }
    // fetch-content-type（イベントあり/なし）
    // event: data-{event}-fetch-content-type
    // non-event: data-fetch-content-type
    const fetchCTAttr = event
      ? Procedure.attrName(event, 'fetch-content-type')
      : Procedure.attrName(null, 'content-type', true);
    let contentType: string | null = null;
    if (fragment.hasAttribute(fetchCTAttr)) {
      const fetchContentTypeEvaluation =
        fragment.getAttributeEvaluation(fetchCTAttr);
      if (fetchContentTypeEvaluation?.hasUnresolvedReference) {
        options.fetchHasUnresolvedReference = true;
      }
      // 評価値は文字列に限らない。falsy は宣言が無いものとして既定値へ落とし、それ
      // 以外は文字列へ寄せる（仕様「`data-{event}-fetch-content-type`」の「評価結果
      // の扱い」）。素の評価値を入れると `Content-Type: null` のような不正なヘッダを
      // 送ってしまい、既定値も失われる。
      contentType = Procedure.normalizeAttributeText(
        fetchContentTypeEvaluation?.value,
      );
    }
    if (contentType !== null) {
      // 明示は最優先（仕様「`data-{event}-fetch-content-type`」の「優先順位」）。
      // 綴りの違う指定が残ると結合されて明示が効かないため、まとめて置き換える。
      fetchOptions.headers = Procedure.withContentType(
        fetchOptions.headers,
        contentType,
      );
    } else if (
      fetchOptions.method &&
      !Procedure.hasDeclaredContentType(fetchOptions.headers)
    ) {
      // 既定値（仕様「`data-{event}-fetch-content-type`」の「デフォルト値」）。
      // 既定値は宣言を補うものなので、`data-{event}-fetch-headers` で Content-Type を
      // 指定している場合は入れない（同節の「優先順位」）。メソッドで判定を分けると、
      // 同じ宣言がメソッドによって残ったり消えたりする。
      // メソッドの綴りは宣言のままなので、大文字へ揃えてから判定する。
      const method = fetchOptions.method.toUpperCase();
      fetchOptions.headers = Procedure.withContentType(
        fetchOptions.headers,
        method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
          ? 'application/x-www-form-urlencoded'
          : 'application/json',
      );
    }
    if (Object.keys(fetchOptions).length > 0) {
      options.fetchOptions = fetchOptions;
    }
    // fetch-download（イベントあり/なし）
    // event: data-{event}-fetch-download, non-event: data-fetch-download
    const fetchDownloadAttr = event
      ? Procedure.attrName(event, 'fetch-download')
      : Procedure.attrName(null, 'download', true);
    if (fragment.hasAttribute(fetchDownloadAttr) && !hasFetchAttr) {
      // 保存する応答が無い。収集値をそのままファイルにするのは宣言の意図と違う
      // ため無視する（仕様「`data-fetch-download` /
      // `data-{event}-fetch-download`」の「`data-{event}-fetch` と併せて宣言して
      // ください」）。宣言の誤りなので常に記録する。
      Log.warn(
        'Haori',
        `${fetchDownloadAttr} は ${fetchAttrName} と併せて指定してください` +
          '（保存する応答が無いため、この宣言は無視します）。',
      );
    } else if (fragment.hasAttribute(fetchDownloadAttr)) {
      options.download = true;
      const downloadEvaluation =
        fragment.getAttributeEvaluation(fetchDownloadAttr);
      // 未解決参照でもダウンロードは行う。ファイル名の指定が無いものとして扱い、
      // 応答のヘッダーと URL の末尾で決める（仕様「`data-fetch-download` /
      // `data-{event}-fetch-download`」の「ファイル名の決定」）。名前が決まらない
      // ことは保存できない理由にならない。
      options.downloadFileName = downloadEvaluation?.hasUnresolvedReference
        ? null
        : Procedure.normalizeAttributeText(downloadEvaluation?.value);
    }
    // fetch-download-folder（イベントあり/なし）
    // event: data-{event}-fetch-download-folder,
    // non-event: data-fetch-download-folder
    const fetchDownloadFolderAttr = event
      ? Procedure.attrName(event, 'fetch-download-folder')
      : Procedure.attrName(null, 'download-folder', true);
    if (fragment.hasAttribute(fetchDownloadFolderAttr)) {
      if (options.download) {
        // 属性値は取らない（仕様「`data-fetch-download-folder` /
        // `data-{event}-fetch-download-folder`」の「属性値は取りません」）。
        options.downloadFolder = true;
      } else {
        // 書き出す応答が無い（仕様「`data-fetch-download-folder` /
        // `data-{event}-fetch-download-folder`」の「保存の宣言が無い場合、この
        // 宣言は無視して警告を記録します」）。宣言の誤りなので常に記録する。
        Log.warn(
          'Haori',
          `${fetchDownloadFolderAttr} は ${fetchDownloadAttr} と併せて指定して` +
            'ください（書き出す応答が無いため、この宣言は無視します）。',
        );
      }
    }
    // bind（イベントあり/なし: 非イベントは data-fetch-bind）
    const bindAttr = event
      ? Procedure.attrName(event, 'bind')
      : Procedure.attrName(null, 'bind', true);
    if (fragment.hasAttribute(bindAttr)) {
      const bindSelector = Selector.read(fragment, bindAttr);
      if (bindSelector) {
        const bindElements = Selector.queryAll(bindSelector, bindAttr);
        if (bindElements.length > 0) {
          options.bindFragments = [];
          bindElements.forEach(element => {
            const fragment = Fragment.get(element);
            if (fragment) {
              options.bindFragments!.push(fragment as ElementFragment);
            }
          });
        } else {
          Log.error(
            'Haori',
            `Bind element not found: ${bindSelector} (${bindAttr})`,
          );
        }
      }
    }
    const bindArgAttrEvent = Procedure.attrName(event, 'bind-arg');
    // data-fetch-arg（旧称）
    const bindArgAttrNonEventLegacy = Procedure.attrName(null, 'arg', true);
    // data-fetch-bind-arg（こちらの綴りは使用例が少ない）
    const bindArgAttrNonEventNew = Procedure.attrName(null, 'bind-arg', true);
    if (event) {
      if (fragment.hasAttribute(bindArgAttrEvent)) {
        options.bindArg = fragment.getRawAttribute(bindArgAttrEvent) as
          | string
          | null;
      }
    } else {
      // Prefer legacy `data-fetch-arg` for non-event usage.
      // Fallback to `data-fetch-bind-arg` if legacy is not present.
      if (fragment.hasAttribute(bindArgAttrNonEventLegacy)) {
        options.bindArg = fragment.getRawAttribute(
          bindArgAttrNonEventLegacy,
        ) as string | null;
      } else if (fragment.hasAttribute(bindArgAttrNonEventNew)) {
        options.bindArg = fragment.getRawAttribute(bindArgAttrNonEventNew) as
          | string
          | null;
      }
    }
    const bindParamsAttr = event
      ? Procedure.attrName(event, 'bind-params')
      : Procedure.attrName(null, 'bind-params', true);
    if (fragment.hasAttribute(bindParamsAttr)) {
      const paramsString = fragment.getRawAttribute(bindParamsAttr) as string;
      options.bindParams = paramsString.split('&').map(p => p.trim());
    }
    const bindAppendAttr = event
      ? Procedure.attrName(event, 'bind-append')
      : Procedure.attrName(null, 'bind-append', true);
    if (fragment.hasAttribute(bindAppendAttr)) {
      const paramsString = fragment.getRawAttribute(bindAppendAttr) as string;
      options.bindAppendParams = paramsString
        .split('&')
        .map(p => p.trim())
        .filter(Boolean);
    }
    const bindMergeAttr = event
      ? Procedure.attrName(event, 'bind-merge')
      : Procedure.attrName(null, 'bind-merge', true);
    if (fragment.hasAttribute(bindMergeAttr)) {
      options.bindMerge = true;
    }
    const bindTransformAttr = event
      ? Procedure.attrName(event, 'bind-transform')
      : Procedure.attrName(null, 'bind-transform', true);
    if (fragment.hasAttribute(bindTransformAttr)) {
      options.bindTransform = fragment.getRawAttribute(bindTransformAttr) as
        | string
        | null;
    }
    const payloadTransformAttr = event
      ? Procedure.attrName(event, 'payload-transform')
      : Procedure.attrName(null, 'payload-transform', true);
    if (fragment.hasAttribute(payloadTransformAttr)) {
      options.payloadTransform = fragment.getRawAttribute(payloadTransformAttr);
    }
    const copyParamsAttr = event
      ? Procedure.attrName(event, 'copy-params')
      : null;
    if (copyParamsAttr && fragment.hasAttribute(copyParamsAttr)) {
      const paramsString = fragment.getRawAttribute(copyParamsAttr) as string;
      options.copyParams = paramsString
        .split('&')
        .map(param => param.trim())
        .filter(Boolean);
    }
    if (event) {
      if (fragment.hasAttribute(Procedure.attrName(event, 'adjust'))) {
        const adjustSelector = Selector.read(
          fragment,
          Procedure.attrName(event, 'adjust'),
        );
        if (adjustSelector) {
          const adjustElements = Selector.queryAll(
            adjustSelector,
            Procedure.attrName(event, 'adjust'),
          );
          if (adjustElements.length > 0) {
            options.adjustFragments = [];
            adjustElements.forEach(element => {
              const fragment = Fragment.get(element);
              if (fragment) {
                options.adjustFragments!.push(fragment as ElementFragment);
              }
            });
          } else {
            Log.error(
              'Haori',
              `Adjust element not found: ${adjustSelector}` +
                ` (${Procedure.attrName(event, 'adjust')})`,
            );
          }
        }
        if (fragment.hasAttribute(Procedure.attrName(event, 'adjust-value'))) {
          const valueString = fragment.getRawAttribute(
            Procedure.attrName(event, 'adjust-value'),
          ) as string;
          const value = Number(valueString);
          if (!isNaN(value)) {
            options.adjustValue = value;
          }
        }
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'row-add'))) {
        options.rowAdd = true;
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'row-remove'))) {
        options.rowRemove = true;
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'row-prev'))) {
        options.rowMovePrev = true;
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'row-next'))) {
        options.rowMoveNext = true;
      }
      const afterRunAttrName = `${Env.prefix}${event}-after-run`;
      if (
        RunAttribute.declared(fragment, afterRunAttrName) &&
        RunAttribute.applies(fragment, afterRunAttrName)
      ) {
        const callable = RunAttribute.compile(fragment, afterRunAttrName, [
          'response',
        ]);
        if (callable) {
          options.afterCallback = response =>
            callable([response]) as AfterCallbackResult;
        }
      } else if (fragment.hasAttribute(afterRunAttrName)) {
        const body = fragment.getRawAttribute(afterRunAttrName) as string;
        try {
          options.afterCallback = new Function(
            'response',
            `
"use strict";
${body}
`,
          ) as (
            response: Response | Record<string, unknown>,
          ) => AfterCallbackResult | boolean | void;
        } catch (e) {
          Log.error('Haori', `Invalid after script: ${e}`);
        }
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'dialog'))) {
        options.dialogMessage = Procedure.unescapeNewlines(
          Procedure.readLateAttribute(
            fragment,
            options,
            'dialog',
            Procedure.attrName(event, 'dialog'),
          ),
        );
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'toast'))) {
        options.toastMessage = Procedure.readLateAttribute(
          fragment,
          options,
          'toast',
          Procedure.attrName(event, 'toast'),
        );
        options.toastLevel = Procedure.readToastLevel(
          fragment,
          options,
          'toast-level',
          Procedure.attrName(event, 'toast-level'),
        );
      }
      // 仕様「失敗時のアクション」。`data-poll-*` では失敗のたびに繰り返される
      // ため読まない。
      if (event !== 'poll') {
        const errorToastAttr = Procedure.attrName(event, 'error-toast');
        if (fragment.hasAttribute(errorToastAttr)) {
          options.errorToastMessage = Procedure.readLateAttribute(
            fragment,
            options,
            'error-toast',
            errorToastAttr,
          );
          options.errorToastLevel = Procedure.readToastLevel(
            fragment,
            options,
            'error-toast-level',
            Procedure.attrName(event, 'error-toast-level'),
          );
        }
        const errorStatusAttr = Procedure.attrName(event, 'error-status');
        if (fragment.hasAttribute(errorStatusAttr)) {
          options.errorStatuses = Procedure.parseErrorStatuses(
            fragment.getRawAttribute(errorStatusAttr),
            errorStatusAttr,
          );
        }
        options.errorNoMessage = fragment.hasAttribute(
          Procedure.attrName(event, 'error-no-message'),
        );
        options.errorBind = fragment.hasAttribute(
          Procedure.attrName(event, 'error-bind'),
        );
      }
      const redirectAttr = Procedure.attrName(event, 'redirect');
      const redirectReplaceAttr = Procedure.attrName(event, 'redirect-replace');
      const hasRedirect = fragment.hasAttribute(redirectAttr);
      const hasRedirectReplace = fragment.hasAttribute(redirectReplaceAttr);
      if (hasRedirect) {
        options.redirectUrl = Procedure.readLateAttribute(
          fragment,
          options,
          'redirect',
          redirectAttr,
        );
      }
      if (hasRedirectReplace) {
        options.redirectReplaceUrl = Procedure.readLateAttribute(
          fragment,
          options,
          'redirect-replace',
          redirectReplaceAttr,
        );
      }
      if (hasRedirect || hasRedirectReplace) {
        // 戻り先クエリ名は遷移の指定がある場合のみ有効とする。
        const returnParamAttr = Procedure.attrName(
          event,
          'redirect-return-param',
        );
        if (fragment.hasAttribute(returnParamAttr)) {
          options.redirectReturnParam = Procedure.readLateAttribute(
            fragment,
            options,
            'redirect-return-param',
            returnParamAttr,
          );
        }
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'scroll-error'))) {
        options.scrollOnError = true;
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'clear-messages'))) {
        options.clearMessagesOnSuccess = true;
      }
      options.messageScopeSelector = Selector.read(
        fragment,
        Procedure.attrName(event, 'message-scope'),
      );
      if (fragment.hasAttribute(Procedure.attrName(event, 'scroll'))) {
        options.scrollTarget = Procedure.readLateAttribute(
          fragment,
          options,
          'scroll',
          Procedure.attrName(event, 'scroll'),
        );
      }
      // history（data-{event}-history / history-data / history-form）
      if (fragment.hasAttribute(Procedure.attrName(event, 'history'))) {
        options.historyUrl = Procedure.readLateAttribute(
          fragment,
          options,
          'history',
          Procedure.attrName(event, 'history'),
        );
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'history-data'))) {
        options.historyDataAttrName = Procedure.attrName(event, 'history-data');
      }
      if (fragment.hasAttribute(Procedure.attrName(event, 'history-form'))) {
        const historyFormSelector = Selector.read(
          fragment,
          Procedure.attrName(event, 'history-form'),
        );
        if (historyFormSelector) {
          const historyFormElement = Selector.query(
            historyFormSelector,
            Procedure.attrName(event, 'history-form'),
          );
          if (historyFormElement !== null) {
            options.historyFormFragment = Form.getFormFragment(
              Fragment.get(historyFormElement) as ElementFragment,
            );
          } else {
            Log.error(
              'Haori',
              `Form element not found: ${historyFormSelector}` +
                ` (${Procedure.attrName(event, 'history-form')})`,
            );
          }
        } else {
          options.historyFormFragment = Form.getFormFragment(fragment);
        }
      }

      // reset/refetch/click/open/close/error-click/error-close（イベント、CSSセレクタ）
      const selectorAttrs = [
        'reset-before',
        'reset',
        'refetch',
        'click',
        'copy',
        'open',
        'close',
        'error-click',
        'error-close',
      ] as const;
      selectorAttrs.forEach(attrKey => {
        if (attrKey.startsWith('error-') && event === 'poll') {
          // 失敗時のアクションは `data-poll-*` では読まない（上の error-toast と同じ）。
          return;
        }
        const attrName = Procedure.attrName(event, attrKey);
        if (!fragment.hasAttribute(attrName)) {
          return;
        }
        const list = Procedure.resolveSelectorTargets(
          fragment,
          attrName,
          attrKey,
        );
        if (list.length > 0) {
          switch (attrKey) {
            case 'reset-before':
              options.resetBeforeFragments = list;
              break;
            case 'reset':
              options.resetFragments = list;
              break;
            case 'refetch':
              options.refetchFragments = list;
              break;
            case 'click':
              options.clickFragments = list;
              // 完了待ちの宣言（値は取らない印）。
              options.clickAwait = fragment.hasAttribute(`${attrName}-await`);
              break;
            case 'copy':
              options.copyFragments = list;
              break;
            case 'open':
              options.openFragments = list;
              break;
            case 'close':
              options.closeFragments = list;
              break;
            case 'error-click':
              options.errorClickFragments = list;
              options.errorClickAwait = fragment.hasAttribute(
                `${attrName}-await`,
              );
              break;
            case 'error-close':
              options.errorCloseFragments = list;
              break;
          }
        }
      });
      // ステータスごとの組も、ステータスの付かない組と同じく `data-poll-*` では
      // 読まない（仕様「定期実行と相性の悪い修飾子」）。
      if (event !== 'poll') {
        options.errorStatusActions = Procedure.readErrorStatusActions(
          fragment,
          options,
          event,
        );
      }

      // copy-source（単一セレクタ）
      const copySourceAttrName = Procedure.attrName(event, 'copy-source');
      if (fragment.hasAttribute(copySourceAttrName)) {
        const selector = Selector.read(fragment, copySourceAttrName);
        if (selector) {
          const el = Selector.query(selector, copySourceAttrName);
          if (el !== null) {
            const frag = Fragment.get(el);
            if (frag) {
              options.copySourceFragment = frag as ElementFragment;
            } else {
              Log.error(
                'Haori',
                `Element is not managed by Haori: ${selector}` +
                  ` (${copySourceAttrName})`,
              );
            }
          } else {
            Log.error(
              'Haori',
              `Element not found: ${selector} (${copySourceAttrName})`,
            );
          }
        } else {
          // 値が省略されている場合は自要素を対象
          options.copySourceFragment = fragment;
        }
      }
    }

    // 非イベントの data / form（data-fetch-data / data-fetch-form）も取り込む
    if (!event) {
      if (fragment.hasAttribute(Procedure.attrName(null, 'data', true))) {
        options.dataAttrName = Procedure.attrName(null, 'data', true);
      }
      if (fragment.hasAttribute(Procedure.attrName(null, 'form', true))) {
        const formSelector = Selector.read(
          fragment,
          Procedure.attrName(null, 'form', true),
        );
        if (formSelector) {
          const formElement = Selector.query(
            formSelector,
            Procedure.attrName(null, 'form', true),
          );
          if (formElement !== null) {
            options.formFragment = Form.getFormFragment(
              Fragment.get(formElement) as ElementFragment,
            );
          } else {
            Log.error(
              'Haori',
              `Form element not found: ${formSelector} (` +
                `${Procedure.attrName(null, 'fetch-form', true)})`,
            );
          }
        } else {
          // 属性はあるが値が省略された場合は自要素もしくは先祖の form を対象
          options.formFragment = Form.getFormFragment(fragment);
        }
      }
    }

    // 仕様「失敗時のアクション」の「対象の手続き」。非イベントの `data-fetch` と
    // `data-poll-*` では、応答本文の表示を止める宣言だけを読む。
    if (!event || event === 'poll') {
      Procedure.readNoMessageDeclarations(fragment, options, event ?? 'fetch');
    }

    // fetch-state（フェッチ状態 _fetch の注入先。イベント・非イベント双方で
    // 解釈する。値省略時は自要素、CSS セレクタ指定時は該当要素群を対象とする）
    const fetchStateAttrName = event
      ? Procedure.attrName(event, 'fetch-state')
      : Procedure.attrName(null, 'state', true);
    if (fragment.hasAttribute(fetchStateAttrName)) {
      const selector = Selector.read(fragment, fetchStateAttrName);
      const list: ElementFragment[] = [];
      if (selector) {
        const elements = Selector.queryAll(selector, fetchStateAttrName);
        elements.forEach(el => {
          const frag = Fragment.get(el);
          if (frag) {
            list.push(frag as ElementFragment);
          }
        });
        if (list.length === 0) {
          Log.error(
            'Haori',
            `Element not found: ${selector} (${fetchStateAttrName})`,
          );
        }
      } else {
        // 値が省略されている場合は自要素を対象
        list.push(fragment);
      }
      if (list.length > 0) {
        options.fetchStateFragments = list;
      }
    }

    // store-clear（ストレージレコードの破棄。イベント・非イベント双方で解釈する。
    // 属性値はストレージキーで、式は使用できない）
    const storeClearAttrName = event
      ? Procedure.attrName(event, 'store-clear')
      : Procedure.attrName(null, 'store-clear', true);
    if (fragment.hasAttribute(storeClearAttrName)) {
      const rawKey = fragment.getRawAttribute(storeClearAttrName) as
        | string
        | null;
      const key = rawKey === null ? '' : rawKey.trim();
      if (key === '') {
        Log.error(
          'Haori',
          `ストレージキーが指定されていません (${storeClearAttrName})`,
        );
      } else {
        options.storeClearKey = key;
        const rawKind = fragment.getRawAttribute(
          `${storeClearAttrName}-type`,
        ) as string | null;
        const kind = rawKind === null ? 'session' : rawKind.trim();
        if (kind === 'local' || kind === 'session') {
          options.storeClearKind = kind;
        } else {
          Log.warn(
            'Haori',
            `${storeClearAttrName}-type は session または local を指定して` +
              `ください（session として扱います）: ${kind}`,
          );
          options.storeClearKind = 'session';
        }
      }
    }

    // fetch が指定されているのにバインド先が無い場合、デフォルトで自要素にバインド
    // （ダウンロードを宣言した場合は補わない。本文は 1 度しか読めないため、保存と
    // バインドは両立しない。仕様「`data-fetch-download` /
    // `data-{event}-fetch-download`」の「応答をバインドしません」）
    if (
      hasFetchAttr &&
      !options.download &&
      (!options.bindFragments || options.bindFragments.length === 0)
    ) {
      options.bindFragments = [fragment];
      // 明示指定ではなく既定で補った self-bind であることを記録する。
      options.defaultSelfBind = true;
    }
    if (
      options.download &&
      options.bindFragments &&
      options.bindFragments.length > 0
    ) {
      // 明示したバインド先は保存と両立しない。宣言の誤りなので常に記録する
      // （仕様「`data-fetch-download` / `data-{event}-fetch-download`」の
      // 「バインド先を明示している場合は警告を記録し、保存を優先します」）。
      Log.warn(
        'Haori',
        `${fetchDownloadAttr} と同時にバインド先が指定されています` +
          '（応答はファイルとして保存し、バインドは行いません）。',
      );
      options.bindFragments = null;
    }
    Procedure.recordRowWriteTargets(options);
    return options;
  }

  /**
   * バインド先・コピー先のうち、編集可能な行にあたるものを記録します。
   *
   * 記録は属性を読んだこの時点で行います。応答が届くまでに行が削除されると親子
   * 関係が失われ、後から「行だったか」を判定できなくなるためです（判定できないと、
   * 消えた行への書き込みを黙って別の場所へ書いてしまいます）。
   *
   * 値が `null` の要素は `data-each-before` / `data-each-after` の固定要素です。
   * 行として扱えないため、書き込み時に警告してスキップします。
   *
   * @param options 記録先の手続きオプション
   * @returns 戻り値はありません。
   */
  private static recordRowWriteTargets(options: ProcedureOptions): void {
    const targets = new Map<ElementFragment, ElementFragment | null>();
    const candidates = [
      ...(options.bindFragments ?? []),
      ...(options.copyFragments ?? []),
    ];
    for (const candidate of candidates) {
      const container = candidate.getParent();
      if (
        !container ||
        !container.hasAttribute(`${Env.prefix}each`) ||
        !container.hasAttribute(`${Env.prefix}form-list`)
      ) {
        // 編集可能な行のコンテナ配下ではない。従来どおり自身へ書き込む。
        continue;
      }
      targets.set(
        candidate,
        Procedure.getRowFragments(container).includes(candidate)
          ? container
          : null,
      );
    }
    if (targets.size > 0) {
      options.rowWriteTargets = targets;
    }
  }

  /**
   * `name` を持つ入力要素（input / select / textarea）のフラグメントかどうかを
   * 判定します。フォームコンテナが無い change / input で、対象要素自身を値収集の
   * 対象としてよいかの判定に使います。
   *
   * @param fragment 判定対象のフラグメント
   * @returns `name` を持つ入力要素の場合は true
   */
  private static isNamedInputFragment(fragment: ElementFragment): boolean {
    const element = fragment.getTarget();
    if (
      !(
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
      )
    ) {
      return false;
    }
    // `data-form-name` は収集キーを宣言する属性で、DOM の `name` を持たない入力も
    // 値収集の対象になる（ラジオボタンのグループ名と収集キーを分ける構成）。
    return (
      element.getAttribute('name') !== null ||
      fragment.hasAttribute(`${Env.prefix}form-name`)
    );
  }

  /**
   * ElementFragment の構造的タイプガード。
   *
   * @param value チェックする値
   * @returns ElementFragment である場合は true、それ以外は false
   */
  private static isElementFragment(value: unknown): value is ElementFragment {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const obj = value as Record<string, unknown>;
    return (
      typeof obj.getTarget === 'function' &&
      typeof obj.getChildElementFragments === 'function'
    );
  }

  /** オプション */
  private readonly options: ProcedureOptions;

  /**
   * bind 結果の反映（`Core.setBindingData`）を reentrant（即時実行）の候補とするか。
   * マネージド `data-fetch` の自動再評価（`Core.executeManagedFetch`）から生成
   * された Procedure に対して立てる。マネージド fetch はバインドワークの内部
   * （`reevaluateReactiveSpecialAttributes`）から起動・await されるため、その
   * bind が同一フラグメントを指す（`data-fetch-bind` が自身を指す等）場合に
   * FIFO キューへ積むと、実行中のバインドワークと相互に待ち合って自己
   * デッドロックする（0.17.1〜0.17.2 の `data-click-open` 不発の退行）。
   *
   * 実際に reentrant 実行するのは、このフラグに加えて bind 先フラグメントが
   * 実行中のバインドワークを持つ（`isExecutingBindingWork()`）場合に限る。これで
   * 自己デッドロックのみを解消し、idle なフラグメントへの bind は従来どおり FIFO で
   * 適用順を保証する。
   */
  private reentrantBind = false;

  /**
   * フォームコンテナを持たない change / input で、収集値が空だったかどうか。
   * bind による全置換でバインド先を破壊しないための抑止判定に使います。
   * `data-click-bind` などで意図的に空へクリアする使い方は抑止しません。
   */
  private suppressEmptyReplaceBind = false;

  /** reset-before 後に確定した historyData スナップショット */
  private historyDataSnapshot: Record<string, unknown> | null | undefined;

  /**
   * 送信データを確定した時点のユーザー編集の通し番号。
   *
   * 応答をフォームへバインドするとき、この番号より後に編集された入力欄の値は
   * 応答より新しいため、応答データへ上書きし直します。これがないと、送信後に
   * 行った編集が「送信時点の内容を反映した応答」で静かに巻き戻ります。
   */
  private requestUserEditSequence: number | null = null;

  /**
   * 応答本文から受け取ったバイト数。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「`receivedBytes` はフェッチを始めた時点で `0` です」。
   */
  private downloadReceivedBytes = 0;

  /**
   * 応答全体のバイト数。決められない場合は null です。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「`totalBytes` は応答の `Content-Length` から決めます」。
   */
  private downloadTotalBytes: number | null = null;

  /**
   * この手続きで使う保存先のフォルダ。使わない場合は null です。
   *
   * 仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
   * 「保存先のフォルダを、手続きの始めに利用者へ選ばせます」。
   */
  private downloadFolder: FileSystemDirectoryHandle | null = null;

  /**
   * この手続きを起こした操作の通番。
   *
   * コンストラクタはイベントのハンドラ内で同期的に走るため、ここでの発番が
   * 「操作が起きた時点」になります。実際の処理（初期化など）は `await` を挟んだ後に
   * 走るので、その時点で発番すると、操作の後に届いた供給より新しい番号を得てしまい、
   * 後勝ち（仕様「反映待ちの間に起きた変化」）が逆転します。
   *
   * 発番はコンストラクタの本体の先頭で行います（`domEvent` の有無で発番の方法を
   * 分けるため）。フィールドの初期化は本体より前に走るので、ここで初期値を与えると
   * `domEvent` を見られません。
   */
  private readonly operationSequence: number;

  /**
   * 双方向コミット由来のバインドかどうか。
   *
   * `change` / `input` でフェッチを伴わない場合、バインドするデータは入力欄から
   * 収集した値そのものです。これは「外部から新しい値が供給された」のではなく
   * 「編集値をバインドデータへ写した」だけなので、ユーザー編集の印を解除しません
   * （バインド先を指定しない暗黙のコミットと同じ扱い）。解除すると、続く再評価で
   * 宣言バインドが確定済みの編集値を評価結果へ巻き戻します。
   */
  private twoWayCommitBind = false;

  /** reset-before 後に確定した historyForm スナップショット */
  private historyFormSnapshot: Record<string, unknown> | null | undefined;

  /**
   * オプションを指定してProcedureクラスのインスタンスを生成します。
   *
   * @param options オプション
   */
  constructor(options: ProcedureOptions);

  /**
   * フラグメントの属性からオプションを生成してProcedureクラスのインスタンスを生成します。
   *
   * @param fragment フラグメント
   * @param event イベント名
   * @param domEvent 起点となった DOM イベント（data-{event}-run の preventDefault 用）
   */
  constructor(
    fragment: ElementFragment,
    event: string | null,
    domEvent?: Event | null,
  );

  /**
   * コンストラクタ。
   *
   * @param arg1 オプションもしくはフラグメント
   * @param arg2 イベント名
   * @param domEvent 起点となった DOM イベント
   */
  constructor(
    arg1: ProcedureOptions | ElementFragment,
    arg2: string | null = null,
    domEvent: Event | null = null,
  ) {
    // 操作の通番を最初に発番する。`buildOptions()` は初期化対象などを DOM から
    // 集めるため、外部の書き換えを引き取るならその前に済ませておく必要がある。
    //
    // 保留中の外部 DOM 変更の同期引き取りは、**DOM イベントを起点とする手続きだけ**
    // で行う。順序の逆転が問題になるのは「外部が書き換えた直後に利用者が操作した」
    // 場合だけなので、対象をそこへ絞る。起点が DOM イベントでない手続き
    // （`data-load-*`、`data-poll-*`、`data-intersect-*`、シグネチャ算出）は発番だけ
    // を行う。
    //
    // なお「バインドワークの内部で引き取ると実行中のワークへ再入する」ことへの備えは
    // `nextOperationSequence()` の側にある（実行中なら引き取らない）。ここでの絞り込み
    // は意味づけの問題で、再入の防止に依存しているわけではない。
    this.operationSequence =
      domEvent != null
        ? ElementFragment.nextOperationSequence()
        : ElementFragment.nextSequence();
    if (Procedure.isElementFragment(arg1)) {
      this.options = Procedure.buildOptions(arg1, arg2);
      this.eventType = arg2;
    } else {
      this.options = arg1;
      this.eventType = null;
    }
    this.domEvent = domEvent;
  }

  /**
   * 非イベント data-fetch の自動再評価用シグネチャを解決します。
   *
   * @param fragment 対象フラグメント
   * @returns フェッチシグネチャと未解決参照の有無
   */
  public static resolveAutoFetchSignature(
    fragment: ElementFragment,
  ): ResolvedFetchSignature {
    return new Procedure(fragment, null).resolveFetchSignature();
  }

  /**
   * `data-{event}-refetch` の対象の `data-fetch` を取り直します。
   *
   * 仕様「`data-{event}-refetch`」の「手続きがバインド（処理順序の 9）へ進んだ後に、
   * 対象の要素で、今の実行シグネチャの自動の取得が始まった場合は、取り直しません」。
   * 待つ必要が無い場合は、呼んだ時点で取り直しを始めます（後続の
   * `data-{event}-click` より先に始める順序を保つ）。
   *
   * @param fragment 取り直す対象の要素
   * @returns 取り直し（または省いた判断）の完了
   */
  private refetch(fragment: ElementFragment): Promise<void> {
    const covered = Core.coveredByManagedFetch(
      fragment,
      this.bindStartSequence,
    );
    if (covered === true) {
      return Promise.resolve();
    }
    if (covered === false) {
      return Procedure.startRefetch(fragment);
    }
    return covered.then(skip =>
      skip ? undefined : Procedure.startRefetch(fragment),
    );
  }

  /**
   * 対象の `data-fetch` を取り直します。取り直す実行シグネチャは、自動の取得の
   * 比較用に記録します（`Core.recordRefetchSignature()`）。
   *
   * @param fragment 取り直す対象の要素
   * @returns 取り直しの完了
   */
  private static startRefetch(fragment: ElementFragment): Promise<void> {
    Core.recordRefetchSignature(fragment);
    return new Procedure(fragment, null).run();
  }

  /**
   * 一連の処理を実行します。オプションが空の場合は即座にresolveされます。
   *
   * @returns 実行結果のPromise
   */
  run(): Promise<void> {
    return this.runWithResult().then(() => undefined);
  }

  /**
   * 実行しなかった（失敗ではない）で終わったかどうか。
   * `runWithOutcome()` が失敗とスキップを見分けるために使います。
   */
  private skipped = false;

  /**
   * バインド（処理順序の 9）へ進んだ時点の自動の取得の番号
   * （`Core.getManagedFetchSequence()`）。`data-{event}-refetch` の判定に使います。
   */
  private bindStartSequence = 0;

  /**
   * bind 結果の反映を reentrant（即時実行）で行うよう指定します。マネージド
   * `data-fetch` の自動再評価から生成した Procedure に対して使います。
   */
  public markReentrantBind(): void {
    this.reentrantBind = true;
  }

  /**
   * 一連の処理を実行し、成功したかどうかを返します。
   *
   * @returns 成功した場合は true、途中停止や失敗時は false
   */
  runWithResult(): Promise<boolean> {
    return this.execute();
  }

  /**
   * 一連の処理を実行し、結果を 3 通りで返します。
   *
   * `data-{event}-click-await` は「失敗したら後続を止める」ため、失敗と
   * 「実行しなかった（スキップ）」を区別する必要があります。
   *
   * @returns 成功・失敗・スキップのいずれか
   */
  public async runWithOutcome(): Promise<ProcedureOutcome> {
    const succeeded = await this.execute();
    if (succeeded) {
      return 'success';
    }
    return this.skipped ? 'skipped' : 'failure';
  }

  /**
   * `data-{event}-clipboard` の値をクリップボードへ書き始めます。
   *
   * 値は呼んだ時点で評価します。評価結果が空（`null` / `undefined` / `false` /
   * `NaN` / 空文字）の場合と未解決参照を含む場合は書きません。書き込みは同期に始め、
   * 結果は Promise で返します（仕様「`data-{event}-clipboard`」）。
   *
   * @param attributeName 値を宣言した属性名
   * @returns 書き込みが完了したら true、書かなかった・失敗した場合は false
   *     で解決する Promise
   */
  private startClipboardWrite(attributeName: string): Promise<boolean> {
    const evaluation =
      this.options.targetFragment?.getAttributeEvaluation(attributeName);
    if (evaluation?.hasUnresolvedReference) {
      return Promise.resolve(false);
    }
    // 属性の値と同じく文字列にする（`0` は "0" として写す）。
    const value = evaluation?.value;
    const text =
      value == null || value === false || Number.isNaN(value)
        ? ''
        : String(value);
    if (text === '') {
      return Promise.resolve(false);
    }
    const clipboard =
      typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      Log.warn(
        'Haori',
        `${attributeName}: navigator.clipboard is not available` +
          ' (it requires a secure context such as HTTPS).',
      );
      return Promise.resolve(false);
    }
    try {
      return clipboard.writeText(text).then(
        () => true,
        error => {
          Log.warn('Haori', `${attributeName}: failed to write: ${error}`);
          return false;
        },
      );
    } catch (error) {
      Log.warn('Haori', `${attributeName}: failed to write: ${error}`);
      return Promise.resolve(false);
    }
  }

  /**
   * クリップボードへ書けずに止まったことをトーストで知らせます。
   *
   * 仕様「`data-{event}-clipboard`」の「書けなかったことを知らせる」です。文言と
   * レベルは表示直前に評価し直します。
   *
   * @returns 表示を終えたら解決する Promise
   */
  private async showClipboardErrorToast(): Promise<void> {
    const message = Procedure.normalizeAttributeText(
      this.resolveLateAttribute(
        'clipboard-error-toast',
        this.options.clipboardErrorToastMessage,
      ),
    );
    if (!message) {
      return;
    }
    const level = Procedure.toToastLevel(
      this.resolveLateAttribute(
        'clipboard-error-toast-level',
        this.options.clipboardErrorToastLevel,
      ),
    );
    await resolveProcedureHaoriApi().toast(message, level ?? 'info');
  }

  /**
   * 一連の処理を実行します。成功結果を内部で扱うための実体です。
   *
   * @returns 実行成功時は true、停止や失敗時は false
   */
  private async execute(): Promise<boolean> {
    const executionLock = this.acquireExecutionLock();
    if (executionLock === false) {
      return false;
    }

    try {
      if (Object.keys(this.options).length === 0) {
        // アクションの宣言が 1 つも無い。何も起きないだけで失敗ではない
        // （仕様「`data-{event}-click-await`」の「対象に `data-{event}-*` が
        // 1 つも無い場合も同じです」）。
        this.skipped = true;
        return false;
      }
      if (
        this.options.formFragment &&
        this.validate(this.options.formFragment) === false
      ) {
        await this.commitEditOnStop();
        return false;
      }
      if (!this.options.formFragment && this.options.targetFragment) {
        // 検証が走らない構成で data-validity が宣言されていれば開発モードで知らせる。
        // 宣言は対象要素の配下ではなく祖先のフォーム内にあるため、そこを調べる。
        Form.warnUnvalidatedCustomValidity(
          Form.getFormFragment(this.options.targetFragment),
          `${Env.prefix}${this.eventType ?? 'fetch'}-form が解決できません`,
        );
      }
      // data-{event}-if: 手続きの実行条件。ネイティブ検証の後（入力欄単位のエラーを
      // 先に見せる）、data-{event}-run の前（条件が偽なら run の副作用も起こさない）
      // に、属性の再描画を待たず同期評価する。
      if (!this.evaluateExecutionCondition()) {
        // 条件が偽で実行しなかった。意図したスキップなので失敗ではない
        // （仕様「`data-{event}-click-await`」の「`data-{event}-if` が偽で
        // 実行されなかった場合は失敗として扱いません」）。
        this.skipped = true;
        await this.commitEditOnStop();
        return false;
      }
      // data-{event}-run: 任意 JS を同期実行する。await を挟む前に実行することで、
      // クリックイベント中の event.preventDefault() が間に合う。本体が同期的に
      // false を返した場合はデフォルト動作（リンク遷移・フォーム送信）を抑止する。
      // 戻り値が Promise（thenable）の場合は完了まで await し、その間ロック
      // （disabled / RUNNING_CLICK_TARGETS）を保持することで、async ハンドラでも
      // 多重実行（2 度押しによる重複送信等）を防ぐ。await 後に後続処理（fetch 等）へ
      // 進むため、run と fetch を併用した場合は run 完了後に fetch が直列実行される。
      let runResult: unknown = undefined;
      if (this.options.runScript) {
        const sourceElement = this.options.targetFragment?.getTarget() ?? null;
        try {
          runResult = this.options.runScript.call(sourceElement, this.domEvent);
          if (runResult === false && this.domEvent) {
            this.domEvent.preventDefault();
          }
        } catch (e) {
          Log.error('Haori', `Run script execution error: ${e}`);
        }
      }
      // data-{event}-clipboard: 書き込みは run の後、await を挟む前に始める。
      // ブラウザは利用者の操作の直後でないと書き込みを拒むことがある（仕様
      // 「`data-{event}-clipboard`」）。
      const clipboardWrite = this.options.clipboardAttrName
        ? this.startClipboardWrite(this.options.clipboardAttrName)
        : null;
      // 戻り値が thenable の場合のみ完了を待つ。preventDefault は同期段で確定
      // 済みのため、ここでの await は多重実行防止（ロック保持）のためだけに行う。
      if (
        runResult != null &&
        typeof (runResult as {then?: unknown}).then === 'function'
      ) {
        try {
          await runResult;
        } catch (e) {
          Log.error('Haori', `Run script execution error: ${e}`);
        }
      }
      if (clipboardWrite && !(await clipboardWrite)) {
        await this.commitEditOnStop();
        await this.showClipboardErrorToast();
        return false;
      }
      const confirmed = await this.confirm();
      if (!confirmed) {
        await this.commitEditOnStop();
        return false;
      }
      if (this.options.downloadFolder) {
        // 保存先はブラウザが「利用者の操作の直後」にしか選ばせてくれない（仕様
        // 「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」
        // の「選ばせる位置は `data-{event}-confirm` の後、フェッチを始める前
        // です」）。
        const prepared = await this.prepareDownloadFolder();
        if (prepared === 'cancelled') {
          return false;
        }
      }
      if (
        this.options.resetBeforeFragments &&
        this.options.resetBeforeFragments.length > 0
      ) {
        await Promise.all(
          this.options.resetBeforeFragments.map(fragment =>
            Form.reset(fragment, this.operationSequence),
          ),
        );
        this.captureHistorySnapshots();
      }
      const preparedRequest = this.prepareFetchRequest();
      if (preparedRequest.payloadTransformFailed) {
        await this.commitEditOnStop();
        return false;
      }
      // 送信データを確定した時点を記録する。ここから後の編集は応答より新しいので、
      // 応答をフォームへバインドするときに上書きし直す。シグネチャ比較のための
      // 事前組み立て（resolveFetchSignature）では記録せず、実際に送る経路でだけ
      // 記録する。
      this.requestUserEditSequence = ElementFragment.currentSequence();
      const payload = preparedRequest.payload;
      const sentPayload =
        Object.keys(preparedRequest.sentPayload).length > 0
          ? preparedRequest.sentPayload
          : undefined;
      let fetchUrl = preparedRequest.url;
      let fetchOptions = preparedRequest.options;
      let urlOverridden = false;
      let optionsOverridden = false;
      if (this.options.beforeCallback) {
        const result = this.options.beforeCallback(
          fetchUrl || null,
          fetchOptions || null,
        );
        if (result !== undefined && result !== null) {
          if (result === false || (typeof result === 'object' && result.stop)) {
            return false;
          }
          if (typeof result === 'object') {
            urlOverridden = 'fetchUrl' in result;
            optionsOverridden = 'fetchOptions' in result;
            fetchUrl = (urlOverridden ? result.fetchUrl : fetchUrl) as
              | string
              | null;
            fetchOptions = (
              optionsOverridden ? result.fetchOptions : fetchOptions
            ) as RequestInit | null;
          }
        }
      }

      const hasPayload = Object.keys(payload).length > 0;
      if (fetchUrl) {
        // 入力欄の `change` / `input` では、取得を伴っても入力した値をフォームへ写す
        // （仕様「双方向バインディングの自動更新」の「取得を伴う手続きでも、フォームへの
        // コミットは行います」）。応答のバインド先は自要素か `-bind` の先なので、
        // 写さないとフォームのバインドデータが古いまま残る。
        if (this.isInputEditProcedure()) {
          await this.commitFormValues(
            this.options.formFragment!,
            payload,
            executionLock,
          );
        }
        // demo ランタイムの正規化は送信直前にもう一度適用する。
        // `data-{event}-before-run` の `fetchOptions` 上書きは prepareFetchRequest
        // の後に適用されるため、ここで再適用しないと上書きが正規化を打ち消し、
        // 静的ファイルサーバへ実 POST が飛んで 405 になる。すでに正規化済み
        // （メソッドが GET）なら何もしないため、通常経路への影響はない。
        //
        // 上書きが body を持つ場合は、その body が送信データの置き換えになる
        // （embedded ランタイムでは body ごと差し替わる）。demo ランタイムでは
        // 送信データを URL のクエリへ移してあるため、そのまま再正規化すると
        // 置き換えではなく追記になり、同じキーが二重に載る。基点を正規化前の
        // URL へ戻して embedded と同じ「置き換え」に揃える。`fetchUrl` も
        // 上書きされた場合は、その URL をそのまま尊重する。
        //
        // 基点を戻すのは、上書きの body が実際にクエリへ移る場合だけに限る。
        // 上書きがメソッドを GET のままにして body を付けた場合、再正規化は
        // 何もしないため body はクエリにならず、収集済みの送信データだけが
        // 消えてしまう（この組み合わせは fetch 自体が TypeError になる）。
        const overrideMethod = (fetchOptions?.method || 'GET').toUpperCase();
        const overrideReplacesPayload =
          !urlOverridden &&
          optionsOverridden &&
          preparedRequest.transportMode === 'query-get' &&
          hasRequestBody(fetchOptions) &&
          !isQueryTransportMethod(overrideMethod);
        const normalizeBase = overrideReplacesPayload
          ? (preparedRequest.baseUrl ?? fetchUrl)
          : fetchUrl;
        const renormalized = normalizeRequestForDemoRuntime(
          normalizeBase,
          fetchOptions,
        );
        fetchUrl = renormalized.url;
        const finalOptions: RequestInit = {...renormalized.options};
        // 正規化前に要求されていたメソッドは、上書きが無ければ
        // prepareFetchRequest 段階の値が本来の要求値になる。
        const requestedMethod = renormalized.normalized
          ? renormalized.requestedMethod
          : preparedRequest.requestedMethod;
        const method = renormalized.effectiveMethod;
        const isDemoQueryNormalization =
          preparedRequest.transportMode === 'query-get' ||
          renormalized.normalized;
        const queryString =
          renormalized.queryString ?? preparedRequest.queryString;

        if (isDemoQueryNormalization) {
          Log.info('Haori demo fetch normalization', {
            runtime: Env.runtime,
            requestedMethod,
            effectiveMethod: method,
            transportMode: 'query-get',
            url: fetchUrl,
            payload: sentPayload,
            queryString,
          });
        }

        // fetchstartイベントを発火
        if (this.options.targetFragment && fetchUrl) {
          const startedAt = performance.now();
          const fetchStartMetadata = {
            runtime: Env.runtime,
            requestedMethod,
            effectiveMethod: method,
            transportMode: isDemoQueryNormalization ? 'query-get' : 'http',
            ...(isDemoQueryNormalization ? {queryString} : {}),
          };

          HaoriEvent.fetchStart(
            this.options.targetFragment.getTarget(),
            fetchUrl,
            finalOptions,
            sentPayload,
            fetchStartMetadata,
          );

          // フェッチ開始: loading 状態を注入する。
          await this.injectFetchState('loading');

          // `await` を外して `return fetch(...)` にしてはならない。async 関数の
          // try 内で Promise を return すると、その Promise が解決する前に finally
          // （`releaseExecutionLock()`）が走る。応答待ちの間にロックが解けるため、
          // 保存ボタンの 2 度押しで重複送信が起きる（仕様「`data-click-no-disabled`」
          // の「`click` 手続きの実行中は起点要素に `disabled` 属性が付与され、
          // 二重実行を防ぎます」に反する）。`return promise` でも execute() は
          // その解決を待ってから解決するため、呼出側から見た順序は変わらない
          // （`return await` になることでマイクロタスク 2 つ分早まるだけ）。
          // 同期例外もリジェクトへ寄せて下の `.catch()` へ流す
          // （`invokeFetch()` のコメントを参照）。
          return await Procedure.invokeFetch(fetchUrl, finalOptions)
            .then(response => {
              return this.handleFetchResult(
                response,
                fetchUrl || undefined,
                startedAt,
              );
            })
            .catch(async error => {
              if (fetchUrl) {
                HaoriEvent.fetchError(
                  this.options.targetFragment!.getTarget(),
                  fetchUrl,
                  error,
                );
              }
              // ネットワーク断・タイムアウト等: error 状態を注入する。
              await this.injectFetchState(
                'error',
                null,
                error instanceof Error ? error.message : String(error),
              );
              await this.runErrorActions(null);
              throw error;
            });
        }
        // ロックを応答まで保持するため `await` する（上のコメントを参照）。
        // こちらは注入先を持たないため失敗の処理が無く、同期例外でもリジェクトでも
        // 呼出側から見た結果が同じなので `invokeFetch()` を通していない。失敗の
        // 処理をここへ足すときは、同期例外が飛ばさないよう `invokeFetch()` へ替える。
        return await fetch(fetchUrl, finalOptions).then(response => {
          return this.handleFetchResult(response, fetchUrl || undefined);
        });
      }

      // fetchUrlが無い場合(changeイベント等)、bindFragmentsが無ければformFragmentにバインド
      if (
        (!this.options.bindFragments ||
          this.options.bindFragments.length === 0) &&
        this.options.formFragment &&
        hasPayload
      ) {
        // 双方向バインディング: フォーム値を自動的にバインディングデータに反映
        await this.commitFormValues(
          this.options.formFragment,
          payload,
          executionLock,
        );
      }

      // フォームコンテナを持たない change / input で収集値が空のまま bind すると、
      // 全置換でバインド先を破壊するため bindResult 側で抑止できるよう記録する。
      this.suppressEmptyReplaceBind =
        !hasPayload &&
        !this.options.formFragment &&
        (this.eventType === 'change' || this.eventType === 'input');
      // ここはフェッチ URL が無い経路なので、`change` / `input` のバインドは
      // 収集した編集値をそのまま写す双方向コミットである。値の供給ではないため、
      // 後続の bindResult でユーザー編集の印を解除しない（上の暗黙コミットと同じ）。
      this.twoWayCommitBind =
        this.eventType === 'change' || this.eventType === 'input';
      // File / Blob はバインドデータへ入れると JSON 化で `{}` に潰れるため、
      // ファイル名へ正規化してから bind する（送信用の payload には影響しない）。
      const merged = hasPayload ? sanitizeBinaryForBinding(payload) : {};
      const response = new Response(JSON.stringify(merged), {
        headers: {'Content-Type': 'application/json'},
      });
      // ロックを反映の完了まで保持するため `await` する（上のコメントを参照）。
      // フェッチを伴わない `click`（`data-click-reset` / `data-click-copy` など）でも
      // 反映は複数のタスクにまたがるため、await しないと反映中にロックが解ける。
      return await this.handleFetchResult(response);
    } finally {
      this.releaseExecutionLock(executionLock);
    }
  }

  /**
   * 途中で止まった `change` / `input` の手続きで、入力欄の値のコミットだけを行います。
   *
   * 検証の失敗・実行条件が偽・確認のキャンセルで止まるのは手続きのアクションだけで、
   * 入力欄の値のコミットは止めません（仕様「双方向バインディングの自動更新」の
   * 「手続きが途中で止まっても、入力欄の値のコミットは行います」）。止めると、
   * 画面には入力した値が出ているのにバインドデータは古いまま残ります。
   *
   * 行うのは、止まらずに進んだ場合にフォームへ行うコミットと同じものだけです。
   * `data-{event}-fetch` を伴わずに `data-{event}-bind` を宣言した手続きは、収集値を
   * フォームではなくバインド先へ写す（その書き込みはアクション）ため、ここでも
   * 写しません。
   *
   * @returns 反映の完了を待つ Promise
   */
  private async commitEditOnStop(): Promise<void> {
    if (
      !this.isInputEditProcedure() ||
      (!this.options.fetchUrl &&
        this.options.bindFragments &&
        this.options.bindFragments.length > 0)
    ) {
      return;
    }
    await this.commitFormValues(
      this.options.formFragment!,
      this.buildPayloadResolution().payload,
      null,
    );
  }

  /**
   * 入力欄の編集をフォームへ写す手続き（フォームを解決できた `change` / `input`）かを
   * 返します。
   *
   * ボタンなど入力欄以外の手続きは、収集値を送るだけでフォームへは写しません。
   *
   * @returns 入力欄の編集をフォームへ写す手続きなら true
   */
  private isInputEditProcedure(): boolean {
    return (
      (this.eventType === 'change' || this.eventType === 'input') &&
      Boolean(this.options.formFragment)
    );
  }

  /**
   * 収集した入力欄の値を、フォームのバインドデータへ写します（双方向コミット）。
   *
   * @param formFragment 書き込み先のフォーム
   * @param payload 収集した値
   * @param executionLock 実行ロック。ロックが起点要素へ付けた `disabled` は
   *     書き戻しの対象から外す
   * @returns 反映の完了を待つ Promise
   */
  private async commitFormValues(
    formFragment: ElementFragment,
    payload: Record<string, unknown>,
    executionLock: ExecutionLockState | null,
  ): Promise<void> {
    const formElement = formFragment.getTarget();
    const skipFragments = new Set<ElementFragment>();
    if (
      executionLock &&
      executionLock.appliedDisabledAttribute &&
      this.options.targetFragment
    ) {
      skipFragments.add(this.options.targetFragment);
    }

    // 土台はフォーム自身のバインドデータに限る。`getBindingData()` は祖先との
    // マージ結果（かつキャッシュそのもの）なので、それを書き込むと祖先のキーが
    // フォームへ焼き付き、以降その祖先の更新がフォーム自身の古いコピーに
    // シャドーされて届かなくなる。
    const previous = formFragment.getRawBindingData();
    // File / Blob はバインドデータへ入れると JSON 化で `{}` に潰れ
    // `data-bind` 属性を壊すため、ファイル名へ正規化して反映する。
    const formValues = sanitizeBinaryForBinding(payload);
    // data-form-arg 指定時は、そのキー配下が入力欄と対応する（Core.changeValue
    // と Form.reset の書き込み先に合わせる）。平坦に書くと参照キーと書込キーが
    // 食い違い、宣言バインドの参照元が更新されない。
    const formArg = formFragment.getAttribute(`${Env.prefix}form-arg`);
    let bindingData: Record<string, unknown>;
    if (formArg) {
      bindingData = {...(previous ?? {})};
      const key = String(formArg);
      // 祖先が当該キーを所有する場合はその値を土台に収集値を重ねる。収集値だけで
      // 置き換えると入力欄に無いフィールド（`id` など）が抜け落ち、このコピーが
      // 祖先をシャドーするためフォーム内の式から参照できなくなる。祖先が当該キーを
      // 更新したときはコピーを解除して入れ直すため（`Form.syncAncestorArgForms()`）、
      // 古い値が残り続けることはない。
      const ancestor = Form.resolveAncestorArgOwner(formFragment, key);
      bindingData[key] = Form.mergeCollectedValues(
        (ancestor
          ? ancestor.value
          : (bindingData[key] as Record<string, unknown> | undefined)) ?? null,
        formValues,
      );
    } else {
      // arg なしでも、収集キーを祖先が所有する場合は同じく祖先の値を土台にする
      // （仕様「祖先が所有する値の反映（`data-form-arg` なし）」）。
      bindingData = Form.mergeCollectedValues(
        previous,
        formValues,
        Form.ancestorBaseResolver(formFragment),
      );
    }
    // 双方向コミットは値の供給ではないため、ユーザー編集の印は解除しない。
    // 解除すると、この再評価で宣言バインドが編集値を評価結果へ巻き戻す。
    //
    // 種別は「非供給更新」。運んでいるのはフォーム全体の収集値で、**編集して
    // いない欄も含む**ため、全体を「編集」として扱うと未編集の欄まで編集の権威を
    // 得て、後から届く応答を弾いてしまう。**実際に編集された経路だけ**を
    // `editedPaths` で示し、その経路は「編集」として判定される。
    //
    // 通番はこの `change` / `input` を起こした操作のもの。呼び出し時点で発番すると、
    // 操作の後に届いた供給より新しい番号を得て後勝ちが逆転する。
    //
    // ただし**編集された経路の判定にはその編集の通番を使う**。`change` はフォーカスを
    // 外した時点で発火するため編集よりずっと後になり、コミットの通番で主張すると、
    // 編集の後・コミットの前に要求された供給（クリアなど）が棄却される。
    await Core.setBindingData(formElement, bindingData, {
      skipFragments,
      kind: 'nonSupply',
      sequence: this.operationSequence,
      editedPaths: Form.collectEditedPaths(
        formFragment,
        this.operationSequence,
        formArg ? String(formArg) : '',
        formValues,
      ),
    });
  }

  /**
   * click 手続きの重複実行を防ぐためのロックを取得します。
   *
   * @returns ロック情報。取得不要なら null、取得失敗なら false。
   */
  private acquireExecutionLock(): ExecutionLockState | null | false {
    if (this.eventType !== 'click' || !this.options.targetFragment) {
      return null;
    }

    const targetFragment = this.options.targetFragment;
    const target = targetFragment.getTarget();
    const lockName = Procedure.readLockName(target);
    if (
      Procedure.RUNNING_CLICK_TARGETS.has(target) ||
      target.matches(':disabled') ||
      target.hasAttribute('disabled') ||
      target.hasAttribute(PROCEDURE_CLICK_LOCK_MARKER) ||
      (lockName !== null && Procedure.RUNNING_LOCK_NAMES.has(lockName))
    ) {
      return false;
    }

    Procedure.RUNNING_CLICK_TARGETS.add(target);
    target.setAttribute(PROCEDURE_CLICK_LOCK_MARKER, '');
    const locked = Procedure.lockElement(target, targetFragment);
    const members: LockedElement[] = [];
    if (lockName !== null) {
      // 同じ名前の要素へも `disabled` を付ける（仕様「`data-click-lock`」）。実行を
      // 止めるのは名前の判定なので、ロックの間に増えた要素も止まる。
      // 起点要素は除かない。`disabled` を付けた起点要素はここで外れ、付けない
      // 起点要素（`data-click-no-disabled`）は記録が重なるだけで結果は変わらない。
      Procedure.RUNNING_LOCK_NAMES.add(lockName);
      target.ownerDocument
        .querySelectorAll<HTMLElement>(`[${Env.prefix}click-lock]`)
        .forEach(member => {
          // `data-no-eval` の配下の宣言は働かない（仕様「`data-no-eval`」）。
          if (
            Procedure.readLockName(member) === lockName &&
            !member.hasAttribute('disabled') &&
            !ElementFragment.isWithinNoEval(member)
          ) {
            members.push(Procedure.lockElement(member, Fragment.get(member)));
          }
        });
    }
    return {...locked, lockName, members};
  }

  /**
   * 要素の `data-click-lock` の名前を読みます。
   *
   * @param element 対象要素
   * @returns 名前。属性が無いか値が空なら null
   */
  private static readLockName(element: HTMLElement): string | null {
    return element.getAttribute(`${Env.prefix}click-lock`) || null;
  }

  /**
   * 要素へ `disabled` を付けます。
   *
   * @param target 対象要素
   * @param fragment 対象要素のフラグメント
   * @returns 付けたものの記録
   */
  private static lockElement(
    target: HTMLElement,
    fragment: ElementFragment,
  ): LockedElement {
    // data-click-no-disabled が指定されている場合は native disabled を付与しない。
    // Bootstrap など他ライブラリの click ハンドラや CSS が disabled 要素を無視する
    // 問題を避けつつ、内部マーカーと RUNNING_CLICK_TARGETS で多重実行は防止する。
    const skipDisabled = target.hasAttribute(`${Env.prefix}click-no-disabled`);
    if (!skipDisabled) {
      target.setAttribute('disabled', '');
    }
    return {target, fragment, appliedDisabledAttribute: !skipDisabled};
  }

  /**
   * 起点要素が持つ `disabled` の宣言を探します。
   *
   * `data-attr-disabled` は値によらず宣言です。素の `disabled` は、生値に式を含む
   * ときだけ宣言として扱います（静的な `disabled` を持つ要素は、そもそもロックを
   * 取得しません）。
   *
   * 宣言はロックを取得した時点のフラグメントから読みます。要素から引き直すと、
   * 走査対象から外れていた場合にロックが付けた `disabled` を宣言として取り込んだ
   * 新しいフラグメントができてしまいます。
   *
   * @param fragment 起点要素のフラグメント
   * @returns 宣言の属性名と生値。宣言が無ければ null
   */
  private static findDisabledDeclaration(
    fragment: ElementFragment,
  ): {name: string; value: string} | null {
    const aliasName = `${Env.prefix}attr-disabled`;
    const aliasValue = fragment.getRawAttribute(aliasName);
    if (aliasValue !== null) {
      return {name: aliasName, value: aliasValue};
    }
    const rawValue = fragment.getRawAttribute('disabled');
    if (rawValue !== null && rawValue.includes('{{')) {
      return {name: 'disabled', value: rawValue};
    }
    return null;
  }

  /**
   * 取得済みの実行ロックを解放します。
   *
   * ロックが付けた `disabled` は、その時点の宣言の評価結果へ揃えます（仕様
   * 「`data-{event}-fetch`」）。無条件に外すと、押下の手続きが書いた
   * `data-attr-disabled` の評価結果まで消え、押したボタンだけが「条件は真なのに
   * 活性」という状態で残ります。
   *
   * @param executionLock 解放対象のロック情報。
   * @returns 戻り値はありません。
   */
  private releaseExecutionLock(
    executionLock: ExecutionLockState | null | false,
  ): void {
    if (!executionLock) {
      return;
    }

    Procedure.RUNNING_CLICK_TARGETS.delete(executionLock.target);
    // マーカーは常に解除する（解除し損ねると再クリックできなくなるため）。
    executionLock.target.removeAttribute(PROCEDURE_CLICK_LOCK_MARKER);
    if (executionLock.lockName !== null) {
      Procedure.RUNNING_LOCK_NAMES.delete(executionLock.lockName);
    }
    Procedure.unlockElement(executionLock);
    executionLock.members.forEach(member => Procedure.unlockElement(member));
  }

  /**
   * 付けた `disabled` を宣言の評価結果へ揃えます。
   *
   * @param locked 付けたものの記録
   * @returns 戻り値はありません。
   */
  private static unlockElement(locked: LockedElement): void {
    const target = locked.target;
    if (!locked.appliedDisabledAttribute) {
      return;
    }
    const declaration = Procedure.findDisabledDeclaration(locked.fragment);
    if (declaration === null) {
      target.removeAttribute('disabled');
      return;
    }
    // 宣言の評価結果が真なら `disabled` は残り、偽・null・未解決参照なら属性評価の
    // 経路が外す。再適用の失敗で解除そのものを止めないよう、結果は待たない。
    void Core.setAttribute(target, declaration.name, declaration.value).catch(
      error => {
        Log.error(
          'Haori',
          `ロックの解除で ${declaration.name} を適用し直せませんでした: ${error}`,
        );
      },
    );
  }

  /**
   * 覚えている保存先のフォルダを忘れます。
   *
   * 次のダウンロードでは、利用者へ保存先をあらためて選ばせます（仕様
   * 「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
   * 「選んだフォルダは、そのページが開いている間だけ覚えます」）。
   */
  public static forgetDownloadFolder(): void {
    rememberedDownloadFolder = null;
  }

  /**
   * 保存先のフォルダを用意します。
   *
   * 仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
   * 「保存先のフォルダを、手続きの始めに利用者へ選ばせます」。
   *
   * @returns 用意できた場合は `ready`、利用者が取り消した場合は `cancelled`、
   *     今までどおりの保存へ落とす場合は `fallback`
   */
  private async prepareDownloadFolder(): Promise<
    'ready' | 'cancelled' | 'fallback'
  > {
    if (rememberedDownloadFolder) {
      // 2 回目以降は選択を求めない（仕様「`data-fetch-download-folder` /
      // `data-{event}-fetch-download-folder`」の「選んだフォルダは、そのページが
      // 開いている間だけ覚えます」）。
      this.downloadFolder = rememberedDownloadFolder;
      return 'ready';
    }
    const picker = (
      globalThis as {
        showDirectoryPicker?: (options?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    if (typeof picker !== 'function') {
      Log.info(
        'Haori',
        'この環境では保存先のフォルダを選ばせられないため、今までどおり保存します。',
      );
      return 'fallback';
    }
    try {
      const folder = await picker.call(globalThis, {mode: 'readwrite'});
      rememberedDownloadFolder = folder;
      this.downloadFolder = folder;
      return 'ready';
    } catch (error) {
      if ((error as {name?: string} | null)?.name === 'AbortError') {
        // 利用者が選択を取り消した（仕様「`data-fetch-download-folder` /
        // `data-{event}-fetch-download-folder`」の「保存先の選択を取り消した
        // ときは、取得を始めずに手続きを終えます」）。
        return 'cancelled';
      }
      // 操作の直後ではないと断られた場合など。保存そのものは今までどおり行う。
      Log.info(
        'Haori',
        `保存先のフォルダを選ばせられなかったため、今までどおり保存します: ${error}`,
      );
      return 'fallback';
    }
  }

  /**
   * 応答本文を読み取り、受け取った量を `_fetch` へ入れながら `Blob` にします。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「`receivedBytes` はフェッチを始めた時点で `0` です」。
   *
   * @param response 成功応答
   * @returns 読み取った本文。読み取れなかった場合は null
   */
  private async readResponseBody(response: Response): Promise<Blob | null> {
    const type = response.headers.get('Content-Type') ?? '';
    const body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      // ストリームとして読めない環境（仕様「`data-fetch-state` /
      // `data-{event}-fetch-state`」の「応答本文をストリームとして読めない環境
      // では、受け取り終えた時点で `receivedBytes` に全体のバイト数が一度だけ
      // 入ります」）。
      try {
        const whole = await response.blob();
        this.downloadReceivedBytes = whole.size;
        this.dropTotalBytesIfExceeded();
        await this.injectFetchState('loading');
        return whole;
      } catch (error) {
        Log.error(
          'Haori',
          `応答をファイルとして読み取れませんでした: ${error}`,
        );
        return null;
      }
    }
    const parts: BlobPart[] = [];
    const read = await this.pumpResponseBody(body, chunk => {
      // 受け取ったそばから `Blob` へ移す。JavaScript 側へ積み上げると巨大な
      // 出力で利用者のメモリを圧迫する（`Blob` どうしの結合は中身を写さない）。
      // 仕様「`data-fetch-download` / `data-{event}-fetch-download`」の
      // 「受け取ったそばから `Blob` へ移すため」。
      parts.push(new Blob([chunk]));
    });
    if (!read) {
      return null;
    }
    // 最終値は、この後に走る `success`（保存に失敗したときは `error`）の注入が
    // 運ぶ（仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
    // 「受け取りの完了時には必ず最終値を入れます」）。
    return new Blob(parts, type !== '' ? {type} : undefined);
  }

  /**
   * 応答本文を読み進め、受け取った量を `_fetch` へ入れながら受け皿へ渡します。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「更新は 100 ミリ秒を下限に間引きます」。
   *
   * @param body 応答本文
   * @param write 受け取ったチャンクの受け皿
   * @returns 最後まで読めた場合は true、読めなかった場合は false
   */
  private async pumpResponseBody(
    body: ReadableStream<Uint8Array>,
    write: (chunk: Uint8Array) => Promise<void> | void,
  ): Promise<boolean> {
    // 全体の量が決まった時点で一度入れる。受け取りに数分かかる出力でも、
    // 始めから「何バイト中」を出せる。
    await this.injectFetchState('loading');
    let lastInjectedAt = Date.now();
    const reader = body.getReader();
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) {
          break;
        }
        await write(value);
        this.downloadReceivedBytes += value.byteLength;
        this.dropTotalBytesIfExceeded();
        const now = Date.now();
        if (now - lastInjectedAt >= DOWNLOAD_PROGRESS_INTERVAL_MS) {
          lastInjectedAt = now;
          await this.injectFetchState('loading');
        }
      }
    } catch (error) {
      Log.error('Haori', `応答をファイルとして読み取れませんでした: ${error}`);
      return false;
    }
    return true;
  }

  /**
   * 受け取った量が全体の量を超えた場合に、全体の量を捨てます。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「`receivedBytes` が `totalBytes` を追い越した時点で `totalBytes` を
   * `null` へ落とします」。
   */
  private dropTotalBytesIfExceeded(): void {
    if (
      this.downloadTotalBytes !== null &&
      this.downloadReceivedBytes > this.downloadTotalBytes
    ) {
      this.downloadTotalBytes = null;
    }
  }

  /**
   * 応答全体のバイト数を決めます。
   *
   * 仕様「`data-fetch-state` / `data-{event}-fetch-state`」の
   * 「`totalBytes` は応答の `Content-Length` から決めます」。
   *
   * @param response 成功応答
   * @returns 全体のバイト数。決められない場合は null
   */
  private static resolveDownloadTotalBytes(response: Response): number | null {
    const encoding = response.headers.get('Content-Encoding');
    if (encoding !== null) {
      const normalized = encoding.trim().toLowerCase();
      if (normalized !== '' && normalized !== 'identity') {
        // 圧縮された転送では突き合わせられない（仕様「`data-fetch-state` /
        // `data-{event}-fetch-state`」の「圧縮された転送では `totalBytes` を
        // 入れません」）。
        return null;
      }
    }
    const raw = response.headers.get('Content-Length');
    if (raw === null) {
      return null;
    }
    const text = raw.trim();
    if (text === '') {
      return null;
    }
    const value = Number(text);
    if (!Number.isSafeInteger(value) || value < 0) {
      return null;
    }
    return value;
  }

  /**
   * 応答本文を、選んだフォルダのファイルへ受け取りながら書き出します。
   *
   * 仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
   * 「応答本文をメモリへ載せずに、受け取りながらファイルへ書き出します」。
   *
   * @param folder 保存先のフォルダ
   * @param response 成功応答
   * @param url フェッチ URL（ファイル名の最後の手掛かりに使う）
   * @returns 保存の結果。今までどおりの保存へ落とす場合は `fallback`
   */
  private async saveResponseToFolder(
    folder: FileSystemDirectoryHandle,
    response: Response,
    url?: string,
  ): Promise<DownloadOutcome | 'fallback'> {
    const body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      // ストリームとして読めないなら書き出す意味が無い。
      return 'fallback';
    }
    // 名前は応答を受け取ってから決める。フォルダだけを先に選ばせるのはこのため
    // （仕様「`data-fetch-download-folder` /
    // `data-{event}-fetch-download-folder`」の「ファイル名は今までどおりに
    // 決めます」）。
    const fileName = Procedure.resolveDownloadFileName(
      response,
      this.options.downloadFileName ?? null,
      url ?? this.options.fetchUrl ?? null,
    );
    let existed = true;
    try {
      await folder.getFileHandle(fileName);
    } catch (error) {
      if ((error as {name?: string} | null)?.name === 'NotFoundError') {
        existed = false;
      } else {
        // 許可が取り消されたなど。まだ本文を読んでいないので落とせる。
        Log.info(
          'Haori',
          `保存先のフォルダを確かめられなかったため、今までどおり保存します: ${error}`,
        );
        return 'fallback';
      }
    }
    if (existed) {
      // 仕様「`data-fetch-download-folder` /
      // `data-{event}-fetch-download-folder`」の「同じ名前のファイルが既にある
      // 場合は、上書きしてよいかを確認します」。
      const overwrite = await resolveProcedureHaoriApi().confirm(
        `${fileName} は既にあります。上書きしますか?`,
      );
      if (!overwrite) {
        return 'cancelled';
      }
    }
    let writable: FileSystemWritableFileStream;
    try {
      const file = await folder.getFileHandle(fileName, {create: true});
      writable = await file.createWritable();
    } catch (error) {
      Log.info(
        'Haori',
        `保存先のファイルを作れなかったため、今までどおり保存します: ${error}`,
      );
      return 'fallback';
    }
    const read = await this.pumpResponseBody(body, chunk =>
      writable.write(chunk),
    );
    if (read) {
      try {
        // ここまで書けた内容が、この時点で保存先のファイルになる。
        await writable.close();
        return 'saved';
      } catch (error) {
        Log.error('Haori', `ファイルを書き終えられませんでした: ${error}`);
      }
    }
    // 仕様「`data-fetch-download-folder` / `data-{event}-fetch-download-folder`」の
    // 「保存に失敗したときは、書きかけを残しません」。既にあったファイルへ
    // 上書きしていた場合、書き込みは別の場所で行われるため元の内容が残る。
    try {
      await writable.abort();
    } catch (error) {
      Log.error('Haori', `書きかけを取り消せませんでした: ${error}`);
    }
    if (!existed) {
      try {
        await folder.removeEntry(fileName);
      } catch (error) {
        Log.error(
          'Haori',
          `作りかけのファイルを取り除けませんでした: ${error}`,
        );
      }
    }
    return 'failed';
  }

  /**
   * 応答本文をファイルとして保存します。
   *
   * 保存は `<a download>` の生成で行います。ダウンロードはブラウザの機能なので、
   * 失敗しても手続きは続けます（後続のアクションを止めない）。
   *
   * @param response 成功応答
   * @param url フェッチ URL（ファイル名の最後の手掛かりに使う）
   * @returns 保存の結果
   */
  private async saveResponseAsFile(
    response: Response,
    url?: string,
  ): Promise<DownloadOutcome> {
    this.downloadTotalBytes = Procedure.resolveDownloadTotalBytes(response);
    if (this.downloadFolder) {
      const outcome = await this.saveResponseToFolder(
        this.downloadFolder,
        response,
        url,
      );
      if (outcome !== 'fallback') {
        return outcome;
      }
      // 覚えていたフォルダへ書けなくなっていた。応答本文はまだ読んでいないので
      // 今までどおりの保存へ落とせる（仕様「`data-fetch-download-folder` /
      // `data-{event}-fetch-download-folder`」の「覚えていたフォルダへ書き込め
      // なくなっていた」）。
      this.downloadFolder = null;
      rememberedDownloadFolder = null;
    }
    const blob = await this.readResponseBody(response);
    if (blob === null) {
      return 'failed';
    }
    const fileName = Procedure.resolveDownloadFileName(
      response,
      this.options.downloadFileName ?? null,
      url ?? this.options.fetchUrl ?? null,
    );
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      // 仕様「`data-fetch-download` / `data-{event}-fetch-download`」の
      // 「`Blob` の URL を生成できない環境では実行できません」。
      Log.error(
        'Haori',
        'この環境では Blob の URL を生成できないため、ファイルを保存できません。',
      );
      return 'failed';
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    // 文書へ入れてから押す。文書の外の `<a>` はクリックがどこへも伝わらず、
    // 保存が始まらないブラウザがある（`rel` と `display` は押した直後に取り除く
    // ため観測できる差が無く、置いていない）。
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // 解放は次のタスクで行う（仕様「`data-fetch-download` /
    // `data-{event}-fetch-download`」の「生成した URL は次のタスクで解放します」）。
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    return 'saved';
  }

  /**
   * 保存に失敗したことを画面へ表示します。
   *
   * 表示先は失敗した応答の振り分けと同じ（フォーム、無ければ対象要素、
   * それも無ければ `document.body`）です。
   *
   * @param display 表示するか。`-error-no-message` で止めた場合は false で、
   *     前回の表示を消すだけにする
   * @returns 表示の完了 Promise
   */
  private async showDownloadFailure(display: boolean): Promise<void> {
    const target = this.resolveMessageScope();
    const activeHaori = resolveProcedureHaoriApi();
    // 失敗の表示は 1 応答分へ置き換える（`handleFetchError()` と同じ規則）。
    await this.clearScopedMessages(target, this.resolveMessageScopeRoots());
    if (display) {
      await activeHaori.addErrorMessage(target, DOWNLOAD_FAILURE_MESSAGE);
    }
  }

  /**
   * 保存するファイル名を決めます。
   *
   * 仕様「`data-fetch-download` / `data-{event}-fetch-download`」の
   * 「ファイル名の決定」の順（`Content-Disposition` > 属性値 > URL の末尾）です。
   *
   * @param response 成功応答
   * @param declared 属性値で指定された既定のファイル名（無ければ null）
   * @param url フェッチ URL（無ければ null）
   * @returns 保存に使うファイル名
   */
  private static resolveDownloadFileName(
    response: Response,
    declared: string | null,
    url: string | null,
  ): string {
    const fromHeader = Procedure.readContentDispositionFileName(
      response.headers.get('Content-Disposition'),
    );
    const candidates = [fromHeader, declared, Procedure.readUrlFileName(url)];
    for (const candidate of candidates) {
      const sanitized = Procedure.sanitizeFileName(candidate);
      if (sanitized !== null) {
        return sanitized;
      }
    }
    return 'download';
  }

  /**
   * `Content-Disposition` からファイル名を読み取ります。
   *
   * RFC 5987 形式（`filename*=UTF-8''...`）を `filename` より優先します。
   * 文字集合を宣言できるのはこちらだけで、非 ASCII のファイル名はこちらにしか
   * 入らないためです。
   *
   * @param header ヘッダーの値（無ければ null）
   * @returns 読み取ったファイル名。読み取れない場合は null
   */
  private static readContentDispositionFileName(
    header: string | null,
  ): string | null {
    if (!header) {
      return null;
    }
    const extended = /filename\*\s*=\s*([^;]+)/i.exec(header);
    if (extended) {
      const value = extended[1].trim();
      const parts = value.split("'");
      const encoded = parts.length >= 3 ? parts.slice(2).join("'") : value;
      try {
        return decodeURIComponent(encoded);
      } catch (error) {
        // 壊れたパーセント符号化。`filename` の方へ落とす。
        Log.warn('Haori', `Content-Disposition を解釈できません: ${error}`);
      }
    }
    const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
    if (quoted) {
      return quoted[1].replace(/\\(.)/g, '$1');
    }
    const bare = /filename\s*=\s*([^;]+)/i.exec(header);
    return bare ? bare[1].trim() : null;
  }

  /**
   * URL の末尾のセグメントをファイル名として読み取ります。
   *
   * @param url フェッチ URL（無ければ null）
   * @returns 末尾のセグメント。取り出せない場合は null
   */
  private static readUrlFileName(url: string | null): string | null {
    if (!url) {
      return null;
    }
    const path = url.split('#')[0].split('?')[0];
    const segments = path.split('/');
    const last = segments[segments.length - 1];
    return last === '' ? null : last;
  }

  /**
   * ファイル名から、保存先を移動させうる文字を取り除きます。
   *
   * 仕様「`data-fetch-download` / `data-{event}-fetch-download`」の「パス区切り
   * （`/` `\`）と制御文字は、保存先を移動させないため取り除きます」。
   *
   * @param name 元のファイル名（無ければ null）
   * @returns 使えるファイル名。残らない場合は null
   */
  private static sanitizeFileName(name: string | null): string | null {
    if (name === null) {
      return null;
    }
    // eslint-disable-next-line no-control-regex
    const stripped = name.replace(/[\u0000-\u001f\u007f/\\]/g, '').trim();
    return stripped === '' ? null : stripped;
  }

  /**
   * フェッチ後の処理を実行します。
   */
  private async handleFetchResult(
    response: Response,
    url?: string,
    startedAt?: number,
  ): Promise<boolean> {
    const activeHaori = resolveProcedureHaoriApi();
    // エラー応答時は以後の処理を停止し、メッセージを伝播
    if (!response.ok) {
      // 認証エラー（401/403）はグローバル属性に従いログイン等へ遷移する。
      // 遷移する場合は以後の処理（エラー表示等）を行わず停止する。
      // 取得の要素の宣言を先に読む（仕様「取得ごとの切り替え」）。
      if (
        checkAuthRedirect(response.status, {
          element: this.options.targetFragment!.getTarget(),
          attrPrefix: Procedure.attrName(this.eventType, '', true),
        })
      ) {
        return false;
      }
      if (this.options.targetFragment && url) {
        HaoriEvent.fetchError(
          this.options.targetFragment.getTarget(),
          url,
          new Error(`${response.status} ${response.statusText}`),
          response.status,
          startedAt,
        );
      }
      // 仕様「失敗時のアクション」の `data-{event}-error-no-message` と
      // `-error-bind`。失敗時のアクションを実行しない失敗では、宣言があっても
      // 表示する。ステータスごとの組を使う失敗では、その組の宣言に従う。
      const actions = this.selectErrorActions(response.status);
      const bindsBody = actions?.bind === true;
      // 表示すると決めた失敗では、文言が無くてもステータスを表示するため、
      // この値がそのまま `_fetch.messageShown` になる（仕様「`data-fetch-state` /
      // `data-{event}-fetch-state`」の「自動表示したか」）。
      const showMessages = actions?.noMessage !== true && !bindsBody;
      const responseMessage = await this.handleFetchError(
        bindsBody ? response.clone() : response,
        showMessages,
      );
      if (bindsBody) {
        // 本文を表示する代わりにバインドする。バインドに失敗しても、手続きは
        // 失敗として後続へ進める。
        await this.bindResult(response).catch(error => {
          Log.error('Haori', 'Failed to bind the error response:', error);
        });
      }
      // HTTP エラー応答（4xx/5xx）: error 状態を注入する。
      await this.injectFetchState(
        'error',
        response.status,
        response.statusText || null,
        responseMessage,
        showMessages,
      );
      await this.runErrorActions(response.status);
      return false;
    }

    // fetchendイベントを発火
    if (this.options.targetFragment && url && startedAt) {
      HaoriEvent.fetchEnd(
        this.options.targetFragment.getTarget(),
        url,
        response.status,
        startedAt,
      );
    }

    if (this.options.afterCallback) {
      const result = this.options.afterCallback(response);
      if (result !== undefined && result !== null) {
        if (result === false || (typeof result === 'object' && result.stop)) {
          return false;
        }
        if (typeof result === 'object' && 'response' in result) {
          response = (
            'response' in result ? result.response : response
          ) as Response;
        }
      }
    }
    if (this.options.download) {
      // 保存はバインドの位置で行う（仕様「処理順序」の 9）。バインド先は宣言の
      // 読み取りで空にしてあるため、この後の `bindResult()` は何もしない。
      const outcome = await this.saveResponseAsFile(response, url);
      if (outcome === 'cancelled') {
        // 上書きを取り消した（仕様「`data-fetch-download-folder` /
        // `data-{event}-fetch-download-folder`」の「取り消したときは保存せずに
        // 手続きを終えます」）。失敗ではないので画面へは出さず、通信そのものは
        // 成功しているため `success` を入れる。
        await this.injectFetchState('success', response.status, null);
        return false;
      }
      if (outcome === 'failed') {
        // 保存の失敗を画面へ出す（仕様「`data-fetch-download` /
        // `data-{event}-fetch-download`」の「保存そのものに失敗した場合は、画面へ
        // 失敗として出します」）。ダウンロードの失敗が画面に出ないことが、この
        // 属性を設けた理由である。通信は成功しているため `haori:fetcherror` は
        // 発火せず、`statusCode` も応答のステータスのままにする。
        // 失敗時のアクションでは、通信の例外と同じくステータスの無い失敗として
        // 扱う（同節の「保存の失敗は、失敗時のアクションではステータスの無い
        // 失敗として扱います」）。`-error-bind` は本文を読めないため使わない。
        const actions = this.selectErrorActions(null);
        const display = actions?.noMessage !== true;
        await this.showDownloadFailure(display);
        await this.injectFetchState(
          'error',
          response.status,
          DOWNLOAD_FAILURE_MESSAGE,
          null,
          display,
        );
        await this.runErrorActions(null);
        return false;
      }
    }
    if (this.options.clearMessagesOnSuccess) {
      // 仕様「`data-{event}-clear-messages`」。前回の失敗の表示を、成功の応答で
      // 消す。範囲は失敗の表示と同じで、入力欄の値には触れない。
      await this.clearScopedMessages(
        this.resolveMessageScope(),
        this.resolveMessageScopeRoots(),
      );
    }
    // バインドより後に始まった自動の取得を `data-{event}-refetch` で見分けるため、
    // ここで番号を控える（仕様「`data-{event}-refetch`」の「バインドより前に始まった
    // 取得は数えません」）。
    this.bindStartSequence = Core.getManagedFetchSequence();
    const promises: Promise<unknown>[] = [];
    promises.push(this.bindResult(response));
    promises.push(this.adjust());
    promises.push(this.addRow());
    promises.push(this.removeRow());
    promises.push(this.movePrevRow());
    promises.push(this.moveNextRow());
    await Promise.all(promises);

    // フェッチ成功: success 状態を注入する（bind 反映後に行い、注入先が
    // bind 対象自身でも _fetch が最新データへ載るようにする）。
    await this.injectFetchState('success', response.status, null);

    if (this.options.resetFragments && this.options.resetFragments.length > 0) {
      await Promise.all(
        this.options.resetFragments.map(fragment =>
          Form.reset(fragment, this.operationSequence),
        ),
      );
    }

    await this.copy();

    const deferredPromises: Promise<unknown>[] = [];
    if (
      this.options.refetchFragments &&
      this.options.refetchFragments.length > 0
    ) {
      this.options.refetchFragments.forEach(fragment => {
        deferredPromises.push(this.refetch(fragment));
      });
    }
    // `data-{event}-click-await` の待ち合わせで失敗を受け取ったかどうか。
    const stoppedByClickAwait = await this.clickTargets(
      this.options.clickFragments,
      this.options.clickAwait === true,
      'click-await',
    );
    if (
      !stoppedByClickAwait &&
      this.options.openFragments &&
      this.options.openFragments.length > 0
    ) {
      this.options.openFragments.forEach(fragment => {
        const target = fragment.getTarget();
        if (target instanceof HTMLElement) {
          deferredPromises.push(activeHaori.openDialog(target));
        } else {
          Log.error('Haori', 'Element is not an HTML element: ', target);
        }
      });
    }
    if (
      !stoppedByClickAwait &&
      this.options.closeFragments &&
      this.options.closeFragments.length > 0
    ) {
      this.options.closeFragments.forEach(fragment => {
        const target = fragment.getTarget();
        if (target instanceof HTMLElement) {
          deferredPromises.push(activeHaori.closeDialog(target));
        } else {
          Log.error('Haori', 'Element is not an HTML element: ', target);
        }
      });
    }
    // 仕様順序: 先に各種操作（bind/adjust/row/reset/refetch/click/open/close）を完了
    await Promise.all(deferredPromises);
    if (stoppedByClickAwait) {
      // ここまでに始めた処理（再フェッチなど）は落ち着かせたうえで止める。
      // 待たずに戻ると、その失敗が手続きの外へこぼれる。
      return false;
    }
    // その後にダイアログ/トーストを表示（いずれも使用直前に属性を評価し直す）
    const dialogMessage = Procedure.unescapeNewlines(
      Procedure.normalizeAttributeText(
        this.resolveLateAttribute('dialog', this.options.dialogMessage),
      ),
    );
    if (dialogMessage) {
      await activeHaori.dialog(dialogMessage);
    }
    const toastMessage = Procedure.normalizeAttributeText(
      this.resolveLateAttribute('toast', this.options.toastMessage),
    );
    if (toastMessage) {
      const toastLevel = Procedure.toToastLevel(
        this.resolveLateAttribute('toast-level', this.options.toastLevel),
      );
      await activeHaori.toast(toastMessage, toastLevel ?? 'info');
    }
    this.clearStore();
    this.pushHistory();
    const scrollTarget = this.resolveLateAttribute(
      'scroll',
      this.options.scrollTarget,
    );
    if (scrollTarget) {
      const el = Selector.query<HTMLElement>(
        scrollTarget,
        Procedure.attrName(this.eventType, 'scroll'),
        document,
      );
      el?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
    const redirectUrl = this.resolveLateAttribute(
      'redirect',
      this.options.redirectUrl,
    );
    const redirectReplaceUrl = this.resolveLateAttribute(
      'redirect-replace',
      this.options.redirectReplaceUrl,
    );
    if (redirectUrl && redirectReplaceUrl) {
      // どちらを優先するかを利用者が選べる仕様にはしていない。宣言の誤りとして
      // 報告し、履歴を残さない方（意図がより限定的な方）を採用する。
      Log.warn(
        'Haori',
        `${Procedure.attrName(this.eventType, 'redirect')} と ` +
          `${Procedure.attrName(this.eventType, 'redirect-replace')} の` +
          '両方が指定されています。履歴を置き換える方を採用します。',
      );
    }
    // 履歴を置き換える指定があればそちらを使う。
    const destinationUrl = redirectReplaceUrl || redirectUrl;
    if (destinationUrl) {
      let destination = destinationUrl;
      // 戻り先クエリ名が指定されていれば、安全なローカルパスのみ遷移先に採用する。
      const returnParam = this.resolveLateAttribute(
        'redirect-return-param',
        this.options.redirectReturnParam,
      );
      if (returnParam) {
        // クエリ値は URLSearchParams で1回だけデコードして読み取る（二重デコード回避）。
        const params = new URLSearchParams(window.location.search);
        const raw = params.get(returnParam);
        if (raw !== null) {
          const trimmed = raw.trim();
          if (Url.isSafeLocalPath(trimmed)) {
            destination = trimmed;
          } else {
            Log.warn(
              'Haori',
              '戻り先パスが安全なローカルパスではないため、既定の遷移先へ' +
                `フォールバックします: ${raw}`,
            );
          }
        }
      }
      if (!Url.isNavigableUrl(destination)) {
        Log.error(
          'Haori',
          '遷移先が http: / https: / 現在ページと同じスキームの URL ではないため' +
            `遷移しません: ${destination}`,
        );
      } else if (redirectReplaceUrl) {
        // 現在の履歴項目を置き換える。遷移前のページへは「戻る」で到達できない。
        window.location.replace(destination);
      } else {
        window.location.href = destination;
      }
    }
    return true;
  }

  /**
   * `data-{event}-store-clear` で指定されたストレージレコードを破棄します。
   *
   * 破棄後もミラーは停止せず、宣言要素の書き出し基準を現在値へ更新します
   * （以後は値が変わったときだけ再保存されます）。未指定の場合は何もしません。
   */
  private clearStore(): void {
    const key = this.options.storeClearKey;
    if (!key) {
      return;
    }
    Store.clear(key, this.options.storeClearKind ?? 'session');
  }

  /**
   * 対象を宣言した順にクリックします（`data-{event}-click` /
   * `data-{event}-error-click`）。
   *
   * 完了待ちを宣言した場合は、起動した手続きの完了を 1 件ずつ待ち、失敗したら
   * 後続の対象をクリックせずに止めます（仕様「`data-{event}-click-await`」）。
   *
   * @param fragments クリックする対象
   * @param awaitOutcome 起動した手続きの完了を待つかどうか
   * @param awaitKey 完了待ちの属性名から `data-{event}-` を除いた部分（警告に使う）
   * @returns 待った対象が失敗して止めた場合は true
   */
  private async clickTargets(
    fragments: ElementFragment[] | null | undefined,
    awaitOutcome: boolean,
    awaitKey: string,
  ): Promise<boolean> {
    if (!fragments || fragments.length === 0) {
      return false;
    }
    // bind 後の最新 DOM を参照させるため click 前に再評価する。
    // 複数フラグメントは直列実行：各 click が前の evaluateAll 完了後に発火する。
    for (const fragment of fragments) {
      // 非表示の `data-if` の分岐の中は再評価しない（`Core.isInsideHiddenIfBranch()`）。
      // 再評価すると `data-if` が付けた `disabled` が外れ、見えない対象が押される。
      if (!Core.isInsideHiddenIfBranch(fragment)) {
        await Core.evaluateAll(fragment);
      }
      const target = fragment.getTarget();
      if (awaitOutcome) {
        // 前のクリックの結果が残っていると、今回のクリックが手続きを起こさな
        // かったとき（`disabled` などで発火しない）に古い結果を拾ってしまう。
        // 押す前に捨てる。
        Procedure.takeClickOutcome(target);
      }
      if (typeof target.click === 'function') {
        target.click();
      } else {
        target.dispatchEvent(
          new MouseEvent('click', {bubbles: true, cancelable: true}),
        );
      }
      if (!awaitOutcome) {
        continue;
      }
      // 完了待ち（仕様「`data-{event}-click-await`」）。`click()` は同期に
      // 委譲されるため、起動された手続きの結果はこの時点で控えられている。
      const outcome = Procedure.takeClickOutcome(target);
      if (outcome === null) {
        // 起動が次フレームへ回された（`data-click-defer`）、または `disabled`
        // でクリックが発火しない。待たずに次の対象へ進む。宣言どおりに直列化
        // できていないため、開発モードに限らず記録する（仕様
        // 「`data-{event}-click-await`」の「警告を記録し」）。
        Log.warn(
          'Haori',
          `${Env.prefix}${this.eventType ?? 'fetch'}-${awaitKey} は` +
            'この対象の完了を待てません（手続きが同期に起動していません）。',
        );
        continue;
      }
      if ((await outcome) === 'failure') {
        // 失敗したら後続の対象をクリックせず、呼び出し元の手続きも止める
        // （同節「失敗で止めた場合、呼び出し元の手続きも以降のアクションを
        // 実行しません」）。エラーの表示は失敗した手続き自身が行う。
        return true;
      }
    }
    return false;
  }

  /**
   * 取得が失敗したときのアクション（`data-{event}-error-*`）を実行します。
   *
   * 仕様「失敗時のアクション」の「実行の順序」の 4〜6（クリック → 閉じる →
   * トースト）です。手続きは呼び出し側で失敗として終えます。
   *
   * @param status HTTP ステータス。通信の例外では null
   * @returns 実行完了の Promise
   */
  private async runErrorActions(status: number | null): Promise<void> {
    const actions = this.selectErrorActions(status);
    if (!actions) {
      return;
    }
    const stopped = await this.clickTargets(
      actions.clickFragments,
      actions.clickAwait,
      `${actions.key}-click-await`,
    );
    if (stopped) {
      return;
    }
    const activeHaori = resolveProcedureHaoriApi();
    const closing: Promise<void>[] = [];
    actions.closeFragments?.forEach(fragment => {
      const target = fragment.getTarget();
      if (target instanceof HTMLElement) {
        closing.push(activeHaori.closeDialog(target));
      } else {
        Log.error('Haori', 'Element is not an HTML element: ', target);
      }
    });
    await Promise.all(closing);
    // 使用直前に評価し直す（`_fetch` の注入を反映するため）。
    const toastMessage = Procedure.normalizeAttributeText(
      this.resolveLateAttribute(`${actions.key}-toast`, actions.toastMessage),
    );
    if (toastMessage) {
      const toastLevel = Procedure.toToastLevel(
        this.resolveLateAttribute(
          `${actions.key}-toast-level`,
          actions.toastLevel,
        ),
      );
      await activeHaori.toast(toastMessage, toastLevel ?? 'info');
    }
  }

  /**
   * 失敗に使う失敗時のアクションの組を選びます。
   *
   * 失敗したステータスの組があればその組を、無ければ `data-{event}-error-status`
   * の絞り込みに当たる場合に限りステータスの付かない組を返します（仕様「失敗時の
   * アクション」の「ステータスごとの組には、`-error-status` が効きません」）。
   *
   * @param status HTTP ステータス。通信の例外では null
   * @returns 使う組。実行しない場合は null
   */
  private selectErrorActions(status: number | null): ErrorActionSet | null {
    const group =
      status === null
        ? undefined
        : this.options.errorStatusActions?.get(status);
    if (group) {
      return group;
    }
    if (!this.appliesErrorActions(status)) {
      return null;
    }
    return {
      key: 'error',
      clickFragments: this.options.errorClickFragments ?? null,
      clickAwait: this.options.errorClickAwait === true,
      closeFragments: this.options.errorCloseFragments ?? null,
      toastMessage: this.options.errorToastMessage ?? null,
      toastLevel: this.options.errorToastLevel ?? null,
      noMessage: this.options.errorNoMessage === true,
      bind: this.options.errorBind === true,
    };
  }

  /**
   * 失敗時のアクションを実行する失敗かどうかを判定します。
   *
   * @param status HTTP ステータス。通信の例外では null
   * @returns `data-{event}-error-status` の宣言に当たる場合（宣言が無い場合を含む）は true
   */
  private appliesErrorActions(status: number | null): boolean {
    const statuses = this.options.errorStatuses;
    // 通信の例外にはステータスが無いため、宣言がある限り対象外になる。
    return (
      statuses === undefined || (status !== null && statuses.includes(status))
    );
  }

  /**
   * bind より後で使うアクション属性を、使用直前に評価し直します。
   *
   * `data-{event}-redirect` などは応答のバインド（処理順 9）より後に実行される
   * ため、手続き開始時の評価値では応答を参照できません。使用する各アクションの
   * 直前にその時点のバインディングデータで評価し直します。属性を伴わない経路
   * （`ProcedureOptions` の直接指定）では開始時の値をそのまま使います。
   *
   * @param key アクション名（`dialog` / `redirect` など）
   * @param earlyValue 手続き開始時の評価値
   * @returns 使用する値
   */
  private resolveLateAttribute(
    key: string,
    earlyValue: string | null | undefined,
  ): string | null {
    const early = earlyValue ?? null;
    const record = this.options.lateAttributes?.get(key) ?? null;
    const fragment = this.options.targetFragment ?? null;
    if (!record || !fragment || !fragment.hasAttribute(record.attributeName)) {
      return early;
    }
    const evaluation = fragment.getAttributeEvaluation(record.attributeName);
    if (evaluation === null) {
      return early;
    }
    if (evaluation.hasUnresolvedReference && !record.hasUnresolvedReference) {
      // 手続きの途中で参照が消えた場合（`data-{event}-bind` の全置換でキーが
      // 無くなるなど）は開始時の値を使う。再評価結果（空）を採ると、遷移や表示
      // そのものが静かに止まる。
      if (Dev.isEnabled()) {
        Log.warn(
          'Haori',
          `${record.attributeName} の参照が手続きの途中で解決できなくなった` +
            'ため、手続き開始時の値を使います',
        );
      }
      return early;
    }
    return (evaluation.value ?? null) as string | null;
  }

  /**
   * history.pushState を実行します。
   *
   * `historyUrl` / `historyData` / `historyFormFragment` の内容を基に URL を組み立て、
   * `history.pushState()` を呼び出します。いずれも未指定の場合は何もしません。
   * 不正 URL・オリジン違反・例外は `Log.error` でログ出力してスキップし、後続処理は継続します。
   */
  private pushHistory(): void {
    // URL は使用直前に評価し直す（応答のバインドを反映するため）。
    const historyUrl = this.resolveLateAttribute(
      'history',
      this.options.historyUrl,
    );
    const hasHistoryUrl = historyUrl !== undefined && historyUrl !== null;
    const historyDataValues = this.resolveHistoryDataValues();
    const historyFormValues = this.resolveHistoryFormValues();
    const hasHistoryData =
      historyDataValues !== undefined && historyDataValues !== null;
    const hasHistoryForm =
      historyFormValues !== undefined && historyFormValues !== null;

    if (!hasHistoryUrl && !hasHistoryData && !hasHistoryForm) {
      return;
    }

    try {
      const baseUrlString = hasHistoryUrl
        ? (historyUrl as string)
        : window.location.pathname;
      const url = new URL(baseUrlString, window.location.href);

      if (url.origin !== window.location.origin) {
        const errorMessage =
          'history.pushState: cross-origin URL is not allowed: ' +
          url.toString();
        Log.error('Haori', errorMessage);
        return;
      }

      const appendParams = (values: Record<string, unknown>): void => {
        for (const [k, v] of Object.entries(values)) {
          if (v === undefined || v === null) {
            continue;
          }
          if (Array.isArray(v)) {
            // 同じ名前の既存のパラメータ（ベース URL や history-data の値）を置き換える。
            // 残すと、読み直したときに書いた配列へ戻らない（課題 53）。
            url.searchParams.delete(k);
            v.forEach(item => url.searchParams.append(k, String(item)));
          } else if (typeof v === 'object') {
            url.searchParams.set(k, JSON.stringify(v));
          } else {
            url.searchParams.set(k, String(v));
          }
        }
      };

      if (hasHistoryData) {
        appendParams(historyDataValues as Record<string, unknown>);
      }
      if (hasHistoryForm) {
        appendParams(historyFormValues as Record<string, unknown>);
      }

      history.pushState(
        {[PROCEDURE_HISTORY_STATE_KEY]: true},
        '',
        url.toString(),
      );
      // URL が変わったので、取り込み済みのクエリパラメータを読み直す
      // （仕様「`data-{event}-history`」の「`data-url-param` との関係」）。
      void Core.refreshUrlParams();
    } catch (e) {
      Log.error('Haori', `history.pushState failed: ${e}`);
    }
  }

  /**
   * 失敗の表示先（メッセージのスコープ）を解決します。
   *
   * フォーム、無ければ対象要素（その祖先のフォームがあればフォーム）、それも
   * 無ければ `document.body` です（仕様「エラーハンドリング」）。
   *
   * @returns 失敗の表示先の要素
   */
  private resolveMessageScope(): HTMLElement {
    const baseFragment =
      this.options.formFragment ??
      (this.options.targetFragment
        ? Form.getFormFragment(this.options.targetFragment) ||
          this.options.targetFragment
        : null);
    return baseFragment
      ? (baseFragment.getTarget() as HTMLElement)
      : document.body;
  }

  /**
   * 起点の外で宣言を探す範囲の要素を解決します。
   *
   * `data-{event}-message-scope` のセレクタに一致するすべての要素です。一致する
   * 要素が無ければ警告し、起点だけで振り分けます（仕様
   * 「`data-{event}-message-scope`」）。
   *
   * @returns 範囲の要素の配列。宣言が無い場合は空の配列
   */
  private resolveMessageScopeRoots(): HTMLElement[] {
    const selector = this.options.messageScopeSelector;
    if (!selector) {
      return [];
    }
    const attributeName = `${Env.prefix}${this.eventType}-message-scope`;
    const roots = Selector.queryAll<HTMLElement>(selector, attributeName);
    if (roots.length === 0) {
      Log.warn(
        'Haori',
        `Message scope element not found: ${selector} (${attributeName})`,
      );
    }
    return roots;
  }

  /**
   * 前回の失敗の表示を消します。
   *
   * 消すのは表示先と、範囲の中で `data-message-key` /
   * `data-message-key-prefix` を宣言した要素だけです。範囲の中にあるほかの
   * フォームの表示には触れません（仕様「`data-{event}-message-scope`」）。
   *
   * @param target 表示先の要素
   * @param scopeRoots 範囲の要素
   * @returns 消し終えたら解決する Promise
   */
  private async clearScopedMessages(
    target: HTMLElement,
    scopeRoots: HTMLElement[],
  ): Promise<void> {
    const activeHaori = resolveProcedureHaoriApi();
    await activeHaori.clearMessages(target);
    for (const element of Form.findMessageKeyDeclarations(scopeRoots)) {
      await activeHaori.clearMessages(element);
    }
  }

  /**
   * 要素の付近にある、エラーの表示を探します。
   *
   * addErrorMessage はフォーム以外の要素では親要素へエラーを付けるため、要素
   * 自身・親要素・子孫の順に探します。表示を差し替えたライブラリ
   * （haori-bootstrap など）は、ボタンなど中へ入れられない要素では表示を直後に
   * 置くため、最後に直後の兄弟も探します（仕様「エラーハンドリング」）。
   *
   * @param root 探す要素
   * @returns `data-message-level="error"` を持つ要素。無ければ null
   */
  private static findErrorNear(root: HTMLElement): HTMLElement | null {
    const next = root.nextElementSibling as HTMLElement | null;
    return root.getAttribute('data-message-level') === 'error'
      ? root
      : root.parentElement?.getAttribute('data-message-level') === 'error'
        ? root.parentElement
        : (root.querySelector<HTMLElement>('[data-message-level="error"]') ??
          (next?.getAttribute('data-message-level') === 'error' ? next : null));
  }

  /**
   * フェッチエラー応答のメッセージを適切な要素へ伝播します。
   *
   * 表示しない場合も、既存メッセージのクリアと本文の解析は行います。
   *
   * @param response エラー応答
   * @param showMessages 本文のメッセージを表示するかどうか
   * @returns 本文から取り出した文言を、表示する順に改行で連結した文字列
   *     （`_fetch.responseMessage`）。取り出せない場合は null
   */
  private async handleFetchError(
    response: Response,
    showMessages: boolean,
  ): Promise<string | null> {
    // ベースとなるフォーム/フラグメントを決定
    let baseFragment: ElementFragment | null = null;
    if (this.options.formFragment) {
      baseFragment = this.options.formFragment;
    } else if (this.options.targetFragment) {
      baseFragment =
        Form.getFormFragment(this.options.targetFragment) ||
        this.options.targetFragment;
    }

    // フェッチ単位で既存メッセージを1度だけクリアする。
    // 再試行のたびにエラー表示が積み増される（累積する）のを防ぐため、
    // メッセージ描画を始める前に対象スコープを初期化する。
    // 同一応答内の複数メッセージはクリア後に追加されるため従来どおり並ぶ。
    // baseFragment が無い場合は document.body を対象とし、ページ全体の
    // 管理メッセージをクリアする（広く許容する方針）。
    // `data-{event}-message-scope` の範囲の宣言も、同じ時点で消す。
    const scopeRoots = this.resolveMessageScopeRoots();
    const clearTarget = baseFragment ? baseFragment.getTarget() : document.body;
    await this.clearScopedMessages(clearTarget, scopeRoots);

    const addGeneralMessage = async (message: string) => {
      const targetEl = baseFragment ? baseFragment.getTarget() : document.body;
      await resolveProcedureHaoriApi().addErrorMessage(targetEl, message);
    };

    const scrollToFirstError = () => {
      if (!this.options.scrollOnError) {
        return;
      }
      const root = baseFragment ? baseFragment.getTarget() : document.body;
      // 表示先と、範囲の中の宣言のうち、文書の中で最初にあるエラーへ
      // スクロールする（仕様「`data-{event}-message-scope`」）。
      let errorTarget: HTMLElement | null = null;
      for (const element of [
        root,
        ...Form.findMessageKeyDeclarations(scopeRoots),
      ]) {
        const found = Procedure.findErrorNear(element);
        if (
          found !== null &&
          (errorTarget === null ||
            errorTarget.compareDocumentPosition(found) &
              Node.DOCUMENT_POSITION_PRECEDING)
        ) {
          errorTarget = found;
        }
      }
      errorTarget?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    };

    // 取り出した文言を表示し、`_fetch.responseMessage` の値を返す。文言が無い
    // 場合はステータスを全体エラーとして表示するが、値には入れない（仕様
    // 「`data-fetch-state` / `data-{event}-fetch-state`」の「`??` で代わりの
    // 文言を書けるようにするため」）。
    const finish = async (
      entries: Array<{key?: string; message: string}>,
    ): Promise<string | null> => {
      if (showMessages) {
        if (entries.length === 0) {
          await addGeneralMessage(`${response.status} ${response.statusText}`);
        }
        for (const e of entries) {
          if (e.key && baseFragment) {
            await Form.addErrorMessage(
              baseFragment,
              e.key,
              e.message,
              scopeRoots,
            );
          } else {
            await addGeneralMessage(e.message);
          }
        }
        scrollToFirstError();
      }
      return entries.length === 0
        ? null
        : entries.map(e => e.message).join('\n');
    };

    // コンテンツタイプに応じて解析
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      try {
        const data = await response.json();
        // 代表的な形式に対応
        const entries: Array<{key?: string; message: string}> = [];
        if (Array.isArray(data)) {
          // トップレベル JSON 配列 [{ "key": "field", "message": "..." }] 形式
          // （一部のサーバ実装が返す例外ハンドラ／バリデーションメッセージ等）。
          // 各要素を errors と同等に扱い、key へ振り分ける。
          // 同一 key は改行連結し、key 省略要素はフォーム全体エラーとする。
          // ステータスコードには依存しない（400 だけでなく 409 等でも振り分く）。
          const byKey = new Map<string, string[]>();
          const general: string[] = [];
          for (const item of data) {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              const rawKey = (item as Record<string, unknown>).key;
              const rawMessage = (item as Record<string, unknown>).message;
              const key =
                typeof rawKey === 'string' && rawKey.length > 0 ? rawKey : null;
              const message =
                typeof rawMessage === 'string'
                  ? rawMessage
                  : rawMessage != null
                    ? String(rawMessage)
                    : '';
              if (message.length === 0) {
                continue;
              }
              if (key !== null) {
                const list = byKey.get(key) ?? [];
                list.push(message);
                byKey.set(key, list);
              } else {
                general.push(message);
              }
            } else if (typeof item === 'string' && item.length > 0) {
              general.push(item);
            }
          }
          for (const [k, msgs] of byKey) {
            entries.push({key: k, message: msgs.join('\n')});
          }
          for (const m of general) {
            entries.push({message: m});
          }
        } else if (data && typeof data === 'object') {
          if (typeof data.message === 'string') {
            entries.push({message: data.message});
          }
          if (Array.isArray(data.messages)) {
            for (const m of data.messages) {
              if (typeof m === 'string') {
                entries.push({message: m});
              }
            }
          }
          if (data.errors && typeof data.errors === 'object') {
            for (const [k, v] of Object.entries(data.errors)) {
              if (Array.isArray(v)) {
                entries.push({key: k, message: v.join('\n')});
              } else if (typeof v === 'string') {
                entries.push({key: k, message: v});
              } else if (v != null) {
                entries.push({key: k, message: String(v)});
              }
            }
          }
          // キー: 値（文字列/配列）形式にフォールバック
          if (entries.length === 0) {
            for (const [k, v] of Object.entries(data)) {
              if (k === 'message' || k === 'messages' || k === 'errors') {
                continue;
              }
              if (Array.isArray(v)) {
                entries.push({key: k, message: v.join('\n')});
              } else if (typeof v === 'string') {
                entries.push({key: k, message: v});
              }
            }
          }
        }
        return await finish(entries);
      } catch {
        // JSON 解析失敗時はテキストにフォールバック
      }
    }
    // テキストとして処理
    let text = '';
    try {
      text = (await response.text()).trim();
    } catch {
      // 本文を読めない場合は、文言が無いものとして扱う
    }
    return await finish(text.length > 0 ? [{message: text}] : []);
  }

  /**
   * 対象のフラグメント以下の入力要素に対してバリデーションを実行します。
   * バリデーションエラーがある場合は、最初のエラー要素にフォーカスを移動します。
   *
   * @param fragment 対象のフラグメント
   * @returns バリデーション結果（true: 成功, false: 失敗）
   */
  validate(fragment: ElementFragment): boolean {
    if (this.options.valid !== true) {
      if (!this.options.implicitFormFragment) {
        Form.warnUnvalidatedCustomValidity(
          fragment,
          `${Env.prefix}${this.eventType ?? 'fetch'}-validate の指定がありません`,
        );
      }
      return true;
    }
    // data-validity の条件を検証の直前に同期評価して setCustomValidity へ反映する。
    // 属性の再描画（requestAnimationFrame）に任せると、直前に直した入力が
    // クリック時点では反映されておらず、判定を誤る。
    Form.applyCustomValidity(fragment);
    const firstInvalid = this.findFirstInvalid(fragment);
    if (firstInvalid === null) {
      return true;
    }
    // 検出フェーズ（findFirstInvalid）は checkValidity で副作用なく走査済み。
    // reportValidity と focus は確定した 1 要素にだけ呼び出す。
    const invalidInput = firstInvalid as
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLTextAreaElement;
    if (Procedure.isRectFullyVisible(firstInvalid.getBoundingClientRect())) {
      // 画面内にある場合はスクロールが起きないため、その場で検証 UI を出す。
      invalidInput.reportValidity();
      firstInvalid.focus();
      if (this.options.scrollOnError) {
        firstInvalid.scrollIntoView({behavior: 'smooth', block: 'nearest'});
      }
      return false;
    }
    // 画面外にある場合は、先にスクロールしてから検証 UI を出す。逆順にすると、
    // バブルが画面外の位置に固定された状態で要求され、ブラウザが「アンカーが
    // 画面外」と判断して表示を取り消すため、スムーズスクロールではメッセージが
    // 見えない。`data-{event}-scroll-error` の指定が無くてもスクロールするのは、
    // reportValidity 自身が同じスクロールを行うためで、移動そのものは増えない。
    firstInvalid.focus({preventScroll: true});
    firstInvalid.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    Procedure.reportValidityAfterScroll(invalidInput);
    return false;
  }

  /**
   * スクロールが止まってから、対象の入力要素の検証 UI（バブル）を表示します。
   *
   * `requestAnimationFrame` ごとに対象要素の位置を測り、位置が変わらないフレームが
   * 続き、かつ画面内に入ったら表示します。スムーズスクロールの所要時間はブラウザに
   * よって変わるため、上限（`VALIDATION_SCROLL_TIMEOUT_MS`）を過ぎたら静止を待たずに
   * 表示します。待機中に別の検証が始まった場合と、対象が DOM から外れた場合は
   * 表示しません。
   *
   * @param target 検証エラーの入力要素
   */
  private static reportValidityAfterScroll(
    target: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  ): void {
    const generation = ++Procedure.validationReportGeneration;
    const startedAt = performance.now();
    let previousPosition: string | null = null;
    let stableFrames = 0;
    const step = (): void => {
      // 新しい検証が始まっていたら、そちらの表示に譲る。
      if (generation !== Procedure.validationReportGeneration) {
        return;
      }
      if (!target.isConnected) {
        return;
      }
      const rect = target.getBoundingClientRect();
      const position = `${Math.round(rect.top)}:${Math.round(rect.left)}`;
      stableFrames = position === previousPosition ? stableFrames + 1 : 0;
      previousPosition = position;
      const settled =
        stableFrames >= Procedure.VALIDATION_SCROLL_STABLE_FRAMES &&
        Procedure.isRectPartlyVisible(rect);
      if (
        settled ||
        performance.now() - startedAt >= Procedure.VALIDATION_SCROLL_TIMEOUT_MS
      ) {
        target.reportValidity();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * ビューポートの大きさを返します。
   *
   * @returns ビューポートの幅と高さ
   */
  private static getViewportSize(): {width: number; height: number} {
    return {
      width: window.innerWidth || document.documentElement.clientWidth,
      height: window.innerHeight || document.documentElement.clientHeight,
    };
  }

  /**
   * 矩形がビューポートに収まっているかを判定します。
   *
   * 検証 UI を今すぐ出してよいかの判定に使います。一部でも外に出ていれば、
   * `reportValidity()` がバブルを見せるためにスクロールする余地が残っているため、
   * 「収まっている」とは扱いません。
   *
   * @param rect 判定する矩形
   * @returns 全体が画面内にあれば true
   */
  private static isRectFullyVisible(rect: DOMRect): boolean {
    const {width, height} = Procedure.getViewportSize();
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <= height &&
      rect.right <= width
    );
  }

  /**
   * 矩形がビューポートと重なっているかを判定します。
   *
   * スクロールの静止判定に使います。位置が変わらないだけでは、スクロールが始まる
   * 前の 1 フレームを「静止」と誤認するため、画面内に入ったことも条件にします。
   *
   * @param rect 判定する矩形
   * @returns 一部でも画面内にあれば true
   */
  private static isRectPartlyVisible(rect: DOMRect): boolean {
    const {width, height} = Procedure.getViewportSize();
    return (
      rect.top < height &&
      rect.bottom > 0 &&
      rect.left < width &&
      rect.right > 0
    );
  }

  /**
   * `data-{event}-if` の実行条件を評価します。
   *
   * 評価スコープはバインディングデータ（継承込み）にフォームの収集値を重ねた値です
   * （`Form.buildConditionScope()`）。クリック時点で最新なのは収集値だけなので、
   * 直前に変更した入力を必ず条件へ含められます。
   *
   * 参照が解決できない場合は「条件を満たしていない」と扱い実行しません。ブロック
   * 目的の宣言なので、解決できないときは安全側へ倒します。
   *
   * @param quiet ログを出さずに判定だけ行う（シグネチャ算出からの呼び出し用）
   * @returns 実行してよい場合は true
   */
  private evaluateExecutionCondition(quiet = false): boolean {
    const expression = this.options.conditionExpression;
    if (!expression) {
      return true;
    }
    const fragment = this.options.targetFragment;
    if (!fragment) {
      return true;
    }
    const attributeName =
      this.options.conditionAttributeName ?? `${Env.prefix}if`;
    // 収集値を重ねたスコープで評価する。クリック時点で最新なのは収集値だけなので、
    // 直前に変更した入力を必ず条件へ含められる。
    const scope = Form.buildConditionScope(
      fragment,
      this.options.formFragment ?? null,
    );
    const result = Expression.evaluateDetailed(expression, scope);
    if (result.unresolvedReference) {
      if (!quiet) {
        Log.warn(
          'Haori',
          `${attributeName} の参照が解決できないため実行しません: ${expression}`,
        );
      }
      return false;
    }
    if (!result.value) {
      // 条件が偽で止めるのは宣言どおりの動きなので、警告ではなく情報として出す
      // （参照が解決できない場合は宣言の誤りの可能性があるため上で警告する）。
      if (!quiet) {
        Log.info(
          'Haori',
          `${attributeName} の条件が偽のため手続きを中断しました: ${expression}`,
        );
      }
      return false;
    }
    return true;
  }

  /**
   * 対象フラグメント以下で DOM 順の最上部にある invalid 要素を返します。
   * 副作用のない checkValidity のみを使用し、検出のみを行います。
   *
   * @param fragment 対象のフラグメント
   * @returns 最初の invalid 要素、なければ null
   */
  private findFirstInvalid(fragment: ElementFragment): HTMLElement | null {
    // data-if が偽の分岐（data-if-false 属性付き）配下は検証対象外とする。値収集
    // （Form.getValues）と基準を揃える。非表示のあいだは配下の入力へ disabled を
    // 付けて制約検証から外しているため通常はここへ到達しないが、非表示になった後に
    // 差し込まれた要素まで取りこぼさないよう、走査でも除外する。
    if (fragment.getTarget().hasAttribute(`${Env.prefix}if-false`)) {
      return null;
    }
    // 子要素を逆順に処理することで、DOM 順の先頭要素が最後に found を上書きし、
    // 最終的に最上部の invalid 要素が返る
    let found: HTMLElement | null = null;
    for (const child of fragment.getChildElementFragments().reverse()) {
      const result = this.findFirstInvalid(child);
      if (result !== null) {
        found = result;
      }
    }
    // 自身は子より DOM 上位にあるため、invalid なら子の結果を上書きする
    if (!this.checkOne(fragment)) {
      return fragment.getTarget();
    }
    return found;
  }

  /**
   * 対象のフラグメントに対して、副作用なく有効性を検査します。
   * reportValidity は使わず checkValidity のみ呼び出します。
   *
   * @param fragment 対象のフラグメント
   * @returns 有効なら true、無効なら false
   */
  private checkOne(fragment: ElementFragment): boolean {
    const target = fragment.getTarget();
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    ) {
      return target.checkValidity();
    }
    return true;
  }

  /**
   * 確認メッセージを表示し、ユーザーの確認を求めます。
   * メッセージが設定されていない場合は、即座に成功とみなします。
   *
   * @returns ユーザーの確認結果を含むPromise（true: 確認, false: キャンセル）
   */
  private confirm(): Promise<boolean> {
    const message = this.options.confirmMessage;
    if (message === null || message === undefined) {
      return Promise.resolve(true);
    }
    return resolveProcedureHaoriApi().confirm(message);
  }

  /**
   * 結果データを対象のフラグメントにバインドします。
   *
   * @param response フェッチのレスポンスオブジェクト
   */
  private bindResult(response: Response): Promise<void> {
    if (
      !this.options.bindFragments ||
      this.options.bindFragments.length === 0
    ) {
      return Promise.resolve();
    }
    const isJson = response.headers
      .get('Content-Type')
      ?.includes('application/json');
    return response.text().then(text => {
      // 2xx 空ボディ（204 No Content / 本文なし 200 / Spring の void 戻り値等）は
      // バインド対象が無いものとして正常スキップする。fetch 時の既定 self-bind
      // により bindFragments が自要素へ設定されていても、ここで reject すると
      // handleFetchResult の後続処理（toast / close / click / refetch）まで
      // Promise.all 経由で巻き込んで止めてしまうため、空ボディは resolve で抜ける。
      if (text === '') {
        return undefined;
      }
      // 非空ボディのみパースする。非 JSON はそのまま文字列として扱い、
      // 不正 JSON は JSON.parse の throw により従来どおり reject させる。
      let data = isJson ? JSON.parse(text) : text;
      // bind-transform: バインド前にレスポンス全体を式変換する（`response` で参照）。
      // bind-params / bind-arg / bind-append より前に適用する。
      if (this.options.bindTransform) {
        try {
          data = Expression.evaluate(this.options.bindTransform, {
            response: data,
          });
        } catch (e) {
          Log.error('Haori', `Invalid bind-transform: ${e}`);
        }
      }
      if (this.options.bindParams) {
        const newData = {} as Record<string, unknown>;
        this.options.bindParams.forEach(param => {
          if (data && typeof data === 'object' && param in data) {
            newData[param] = data[param];
          }
        });
        data = newData;
      }
      // フォームコンテナを持たない change / input で収集値が空だった場合、そのまま
      // bind するとバインド先を空オブジェクトで全置換し、既存の表示データを破壊して
      // しまう（`name` の付け忘れが典型）。キー指定（bind-arg）やマージ（bind-merge）が
      // ある場合は「空で置く」意図が明確なので従来どおり反映し、全置換のみ抑止する。
      //
      // 抑止はこの経路に限定する。`data-click-bind` で意図的にバインド先を空へ
      // クリアする使い方は従来どおり有効に保つ。
      if (
        this.suppressEmptyReplaceBind &&
        !this.options.bindArg &&
        !this.options.bindMerge &&
        data !== null &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        Object.keys(data as Record<string, unknown>).length === 0
      ) {
        Log.warn(
          'Haori',
          'Skipped binding because the input has no value to collect;' +
            ' the bind target would be replaced with an empty object.' +
            ' Add a name attribute to the input, or specify' +
            ` ${Env.prefix}${this.eventType}-form.`,
        );
        return undefined;
      }
      const promises: Promise<unknown>[] = [];
      // 行を指したバインドは配列の要素データへ書き戻す（`applyRowWrites()`）。
      const bindAttributeName = this.eventType
        ? Procedure.attrName(this.eventType, 'bind')
        : Procedure.attrName(null, 'bind', true);
      const rowWrites: RowWrite[] = [];
      if (this.options.bindArg) {
        this.options.bindFragments!.forEach(fragment => {
          const resolution = this.resolveRowWrite(fragment, bindAttributeName);
          if (resolution.kind === 'skip') {
            return;
          }
          if (resolution.kind === 'row') {
            const bindArg = this.options.bindArg as string;
            rowWrites.push({
              container: resolution.container,
              row: fragment,
              attributeName: bindAttributeName,
              syncWhenUnchanged: 'reflect',
              apply: item => {
                // 書き込まない他のキーを巻き戻さないよう、土台を行の入力欄の
                // 現在の状態まで進めてから応答を載せる。
                const base = this.resolveCurrentRowItem(fragment, item);
                const next = {...base};
                if (data && typeof data === 'object' && !Array.isArray(data)) {
                  const currentValue = base[bindArg];
                  const currentObject =
                    currentValue !== null &&
                    typeof currentValue === 'object' &&
                    !Array.isArray(currentValue)
                      ? (currentValue as Record<string, unknown>)
                      : {};
                  next[bindArg] = this.mergeAppendBindingData(
                    fragment,
                    data as Record<string, unknown>,
                    currentObject,
                  );
                } else {
                  next[bindArg] = data;
                }
                return this.reconcileRowUserEdits(fragment, next);
              },
            });
            return;
          }
          // バインド先の「自身の」最新 binding（getRawBindingData）を基底にして
          // bindArg キーだけを更新する。getBindingData()（継承込み）を基底にすると
          // 継承キーが own の data-bind に混入してしまうため、own のみを対象にする。
          // 読み取り〜書き込み（fragment.setBindingData）は await を挟まず同期で行われ、
          // 並行・リアクティブな複数 bind-arg が重なっても呼び出し単位で原子的に
          // 反映される（各呼び出しは直前の更新後の最新 own を読む）。
          const bindingData = {...(fragment.getRawBindingData() ?? {})};
          const bindArg = this.options.bindArg as string;
          if (data && typeof data === 'object' && !Array.isArray(data)) {
            const currentValue = bindingData[bindArg];
            const currentObject =
              currentValue &&
              typeof currentValue === 'object' &&
              !Array.isArray(currentValue)
                ? (currentValue as Record<string, unknown>)
                : {};
            bindingData[bindArg] = this.mergeAppendBindingData(
              fragment,
              data as Record<string, unknown>,
              currentObject,
            );
          } else {
            bindingData[bindArg] = data;
          }
          promises.push(
            Core.setBindingData(
              fragment.getTarget(),
              this.reconcileUserEditsForBind(fragment, bindingData, [bindArg]),
              {
                // マネージド fetch の bind かつ、bind 先が実行中のバインドワークを
                // 持つ（= 自分自身を await している）ときだけ reentrant（即時実行）に
                // する。これで自己デッドロックのみを解消し、idle なフラグメントへの
                // bind は従来どおり FIFO で適用順を保証する。
                reentrant:
                  this.reentrantBind && fragment.isExecutingBindingWork(),
                // 応答の反映は明示的な値の供給で、通番は**リクエストを送出した操作**
                // のもの。応答が届いた時点で発番すると、飛行中に行われた編集より
                // 新しい番号を得て、その編集を宛先で潰してしまう（仕様「ユーザー編集と宣言バインドの権威」）。
                sequence: this.operationSequence,
                // ユーザー編集の印は reconcileUserEditsForBind が解除済み。ポーリング
                // と通常の再取得を区別するため、ここで重ねて解除してはいけない。
                clearUserEdits: false,
                // 配下のフォームの複製が外れて祖先の値で決まるようになる欄は、
                // reconcileUserEditsForBind の解除が届かない（複製に遮られる）ため、
                // 外す側で解除する。
                clearReleasedCopyEdits: this.yieldsUserEditsToBind(),
              },
            ),
          );
        });
      } else if (typeof data === 'string') {
        // 既定 self-bind（バインド先未指定で自要素を補ったケース）では、ユーザーは
        // bind を意図していない（fetch して toast/close/reload だけしたい）ことが
        // 多い。bind できない文字列応答が返っても reject すると handleFetchResult
        // の後続（toast / close / click / refetch）を巻き込んで止めてしまうため、
        // 警告にとどめてスキップする。一方、明示的に bind 先を指定した場合は
        // bindArg 無しの文字列 bind は誤用なので従来どおり reject して気付けるようにする。
        if (this.options.defaultSelfBind) {
          Log.warn(
            'Haori',
            'string data is not bound because no bind target was specified.',
          );
          return undefined;
        }
        Log.error('Haori', 'string data cannot be bound without a bindArg.');
        return Promise.reject(
          new Error('string data cannot be bound without a bindArg.'),
        );
      } else {
        this.options.bindFragments!.forEach(fragment => {
          const resolution = this.resolveRowWrite(fragment, bindAttributeName);
          if (resolution.kind === 'skip') {
            return;
          }
          if (resolution.kind === 'row') {
            rowWrites.push({
              container: resolution.container,
              row: fragment,
              attributeName: bindAttributeName,
              syncWhenUnchanged: 'reflect',
              apply: item => {
                // 既定は全置換（要素データに無いキーの入力欄は空になる）。
                // `bind-merge` 指定時だけ要素データへ浅くマージする。
                //
                // マージでは、応答が持たないキーを行の入力欄の現在の状態から
                // 引き継ぐ。読み直した要素データをそのまま土台にすると、起点に
                // なった入力の編集（郵便番号を入れて住所を引く、など）が旧値へ
                // 巻き戻る。全置換では要素データに無いキーを空にするのが仕様
                // なので、土台は使わない。
                const base = this.options.bindMerge
                  ? this.resolveCurrentRowItem(fragment, item)
                  : item;
                const resolvedData = this.mergeAppendBindingData(
                  fragment,
                  data as Record<string, unknown>,
                  base,
                );
                const next = this.options.bindMerge
                  ? {...base, ...resolvedData}
                  : resolvedData;
                return this.reconcileRowUserEdits(fragment, next);
              },
            });
            return;
          }
          const resolvedData = this.mergeAppendBindingData(
            fragment,
            data as Record<string, unknown>,
          );
          // bind-merge 指定時は全置換せず、対象要素自身の既存 binding data へ
          // 浅くマージして未指定キー（例: 一覧の items）を保持する。
          const finalData = this.options.bindMerge
            ? {...(fragment.getRawBindingData() ?? {}), ...resolvedData}
            : resolvedData;
          promises.push(
            Core.setBindingData(
              fragment.getTarget(),
              this.reconcileUserEditsForBind(
                fragment,
                finalData,
                Object.keys(resolvedData),
              ),
              {
                // いずれも上の bindArg 分岐と同じ扱い。
                reentrant:
                  this.reentrantBind && fragment.isExecutingBindingWork(),
                sequence: this.operationSequence,
                clearUserEdits: false,
                clearReleasedCopyEdits: this.yieldsUserEditsToBind(),
              },
            ),
          );
        });
      }
      promises.push(this.applyRowWrites(rowWrites));
      return Promise.all(promises).then(() => {
        // バインドと対象配下の再評価（data-if / data-each 等）の完了後に
        // bindcomplete を発火し、外部スクリプトが同期処理を行えるようにする。
        const bindArg = this.options.bindArg ?? null;
        this.options.bindFragments!.forEach(fragment => {
          HaoriEvent.bindComplete(fragment.getTarget(), bindArg);
        });
        return undefined;
      });
    });
  }

  /**
   * このバインドが、送信時点までのユーザー編集の権威を反映するデータへ譲るかを
   * 返します。
   *
   * 譲らないのは、ポーリング（利用者が要求していない自動取得）と、フェッチを
   * 伴わない `change` / `input` の双方向コミット（反映するデータが編集値そのもの）
   * です（仕様「ユーザー編集と宣言バインドの権威」）。
   *
   * @returns 譲る場合 true
   */
  private yieldsUserEditsToBind(): boolean {
    return this.eventType !== 'poll' && !this.twoWayCommitBind;
  }

  /**
   * バインドの反映内容とユーザー編集の権威関係を調整します。
   *
   * 行うことは 2 つです。
   *
   * 1. **送信より前の編集の印を解除する**。バインドは明示的な値の供給なので、
   *    リクエストを組み立てた時点までの編集は応答（またはバインド指定）に権威を
   *    譲ります。解除しないと、宣言バインドの再適用が抑止されたままになり
   *    「再取得したのに古い入力が残る」状態になります。譲るのは応答で値が決まる欄
   *    （宣言バインドが応答のキーを参照する欄）だけです
   *    （`Core.clearUserEditMarksSuppliedBy()`）。
   *    ただしフェッチを伴わない `change` / `input` のバインドは例外で、解除しません
   *    （`twoWayCommitBind`）。供給されるデータが入力欄から収集した編集値そのもの
   *    であり、権威を譲る相手がいないためです。解除すると、参照キーと書込キーが
   *    別の構成（`data-attr-value="{{record.a}}"` の欄を `bind-arg="draft"` へ
   *    書き込む等）で、確定済みの編集が未更新の参照キーの評価結果で消えます。
   * 2. **送信より後の編集を応答データへ上書きし直す**。応答はリクエストを
   *    組み立てた時点の内容を反映したものなので、その後の編集より古い情報です。
   *    そのままバインドすると利用者の入力が画面からも収集値からも静かに消えます。
   *    バインドデータの段階で上書きするため、入力欄への書き戻し
   *    （`Form.syncValues`）と宣言バインドの再評価（`data-attr-*` など）の双方が
   *    この 1 か所で整合します。
   *
   * 上書き（2）の対象は、`<form>` へのバインドと、配下に `data-form-arg` フォームを
   * 持つ要素へのバインドです。後者は祖先が所有するレコードをフォームが編集する構成で、
   * 祖先の更新がそのフォームの入力欄へ流し込まれます
   * （`Form.syncAncestorArgForms()`）。それ以外のバインドでは入力欄への書き戻しが
   * 起きないため、上書きは不要です。
   *
   * @param fragment バインド先のフラグメント
   * @param data バインドする応答データ
   * @param responseKeys 応答が持つキー。`-bind-merge` で既存データへ混ぜる前の
   *     キーで、`-bind-arg` では指定したキーだけ
   * @return ユーザー編集分を上書きしたデータ
   */
  private reconcileUserEditsForBind(
    fragment: ElementFragment,
    data: Record<string, unknown>,
    responseKeys: readonly string[],
  ): Record<string, unknown> {
    const baseline = this.requestUserEditSequence;
    if (baseline === null) {
      return data;
    }
    // ポーリングは利用者が要求した再取得ではなく、数秒ごとに自動で繰り返される。
    // 他のフェッチと同じ扱いにすると、入力してからしばらく置いた値が次の取得で
    // 静かに消える。そのため印は解除せず、これまでの編集すべてを応答へ上書きし直す。
    const isAutomaticPoll = this.eventType === 'poll';
    if (this.yieldsUserEditsToBind()) {
      // 送信時点までの編集は応答に権威を譲る。それより後の編集の印は残るため、
      // 飛行中の通信の応答で新しい編集が消えることはない。譲るのは応答で値が
      // 決まる欄だけで、応答と関係のない欄の入力は残す。
      Core.clearUserEditMarksSuppliedBy(fragment, responseKeys, baseline);
    }
    if (!(fragment.getTarget() instanceof HTMLFormElement)) {
      return this.reconcileAncestorArgFormEdits(
        fragment,
        data,
        responseKeys,
        isAutomaticPoll ? 0 : baseline,
      );
    }
    const edited = Form.getValuesEditedAfter(
      fragment,
      isAutomaticPoll ? 0 : baseline,
    );
    if (Object.keys(edited).length === 0) {
      return data;
    }
    // data-form-arg 指定時は、そのキー配下だけが入力欄と対応する。
    const formArg = fragment.getAttribute(`${Env.prefix}form-arg`);
    if (formArg) {
      const key = String(formArg);
      const scoped = data[key];
      const base =
        scoped && typeof scoped === 'object' && !Array.isArray(scoped)
          ? (scoped as Record<string, unknown>)
          : {};
      return {...data, [key]: mergeUserEdits(base, edited)};
    }
    return mergeUserEdits(data, edited) as Record<string, unknown>;
  }

  /**
   * 編集可能な行へのバインドについて、送信後の編集を要素データへ上書きし直します。
   *
   * `reconcileUserEditsForBind()` はバインド先が `<form>` でない場合、配下の
   * `data-form-arg` フォーム向けの経路へ進むため、行の入力欄の編集は保護されません。
   * 行では入力欄の `name` が要素データのキーと直接対応するので、行から収集した編集
   * 分をそのまま要素データへ重ねます。
   *
   * 呼び出しは書き戻す直前（`applyRowWrites()` の中）なので、収集する編集は常に
   * 最新です。
   *
   * @param row 行のフラグメント
   * @param item バインド後の要素データ
   * @returns ユーザー編集分を上書きした要素データ
   */
  private reconcileRowUserEdits(
    row: ElementFragment,
    item: Record<string, unknown>,
  ): Record<string, unknown> {
    const baseline = this.requestUserEditSequence;
    if (baseline === null) {
      return item;
    }
    // ポーリングは利用者が要求した再取得ではないため、印は解除せずこれまでの編集
    // すべてを応答へ上書きし直す（`reconcileUserEditsForBind()` と同じ規則）。
    const isAutomaticPoll = this.eventType === 'poll';
    if (this.yieldsUserEditsToBind()) {
      Core.clearUserEditMarks(row, baseline);
    }
    const edited = Form.getValuesEditedAfter(
      row,
      isAutomaticPoll ? 0 : baseline,
    );
    if (Object.keys(edited).length === 0) {
      return item;
    }
    return mergeUserEdits(item, edited) as Record<string, unknown>;
  }

  /**
   * 祖先へのバインドについて、配下の `data-form-arg` フォームで送信後に行われた
   * 編集を応答データへ上書きし直します。
   *
   * 祖先が所有するレコードは、更新時にそのキーを指定したフォームの入力欄へ
   * 流し込まれます（`Form.syncAncestorArgForms()`）。応答は送信時点の内容を
   * 反映したものなので、そのまま流し込むと送信後の編集が画面からも収集値からも
   * 静かに消えます。フォーム自身へのバインドと同じ扱いに揃えます。
   *
   * @param fragment バインド先のフラグメント
   * @param data バインドする応答データ
   * @param responseKeys 応答が持つキー（既存データへ混ぜる前）
   * @param baseline この通し番号より後の編集を保護する
   * @return ユーザー編集分を上書きしたデータ
   */
  private reconcileAncestorArgFormEdits(
    fragment: ElementFragment,
    data: Record<string, unknown>,
    responseKeys: readonly string[],
    baseline: number,
  ): Record<string, unknown> {
    let result = data;
    for (const {form, key} of Form.collectArgForms(fragment)) {
      if (!responseKeys.includes(key)) {
        // 応答が当該キーを含まない場合は対象外。`data` は `-bind-merge` などで
        // 既存データを混ぜた後のもので、応答に無いキーも持つため、混ぜる前の
        // キーで判定する。編集を重ねると値が変わって流し込みが起き、通信より
        // 前に確定した未保存の入力（フォームのコピー）が祖先の値で入れ直される。
        continue;
      }
      const edited = Form.getValuesEditedAfter(form, baseline);
      if (Object.keys(edited).length === 0) {
        continue;
      }
      const scoped = result[key];
      const base =
        scoped && typeof scoped === 'object' && !Array.isArray(scoped)
          ? (scoped as Record<string, unknown>)
          : {};
      result = {...result, [key]: mergeUserEdits(base, edited)};
    }
    return result;
  }

  /**
   * bind-append 指定があるキーについて、既存配列と結合したデータを返します。
   */
  private mergeAppendBindingData(
    fragment: ElementFragment,
    data: Record<string, unknown>,
    currentData: Record<string, unknown> = fragment.getBindingData(),
  ): Record<string, unknown> {
    if (
      !this.options.bindAppendParams ||
      this.options.bindAppendParams.length === 0
    ) {
      return data;
    }

    const merged = {...data};
    const current = currentData;
    for (const key of this.options.bindAppendParams) {
      const incoming = merged[key];
      const existing = current[key];
      if (Array.isArray(existing) && Array.isArray(incoming)) {
        merged[key] = existing.concat(incoming);
      }
    }
    return merged;
  }

  /**
   * 指定されたフラグメントへバインディングデータをコピーします。
   */
  private copy(): Promise<void> {
    if (
      !this.options.copyFragments ||
      this.options.copyFragments.length === 0
    ) {
      return Promise.resolve();
    }

    const sourceData = this.resolveCopySourceData();
    const copyData = this.pickCopyData(sourceData);
    const attributeName = Procedure.attrName(this.eventType, 'copy');
    const rowWrites: RowWrite[] = [];
    const promises: Promise<void>[] = [];
    this.options.copyFragments.forEach(fragment => {
      const resolution = this.resolveRowWrite(fragment, attributeName);
      if (resolution.kind === 'skip') {
        return;
      }
      if (resolution.kind === 'row') {
        // 編集可能な行では配列の要素データが権威なので、そこへマージする。行へ
        // 直接書いても入力欄には届かず、次の再描画で消える。
        rowWrites.push({
          container: resolution.container,
          row: fragment,
          attributeName,
          syncWhenUnchanged: 'supply',
          apply: item => this.applyCopyToRowItem(fragment, item, copyData),
        });
        return;
      }
      // コピーは明示的な値の供給なので、setBindingData の既定どおり
      // コピー先のユーザー編集の印を解除する。
      //
      // 基底はコピー先「自身の」バインドデータに限る。`getBindingData()` は祖先と
      // のマージ結果なので、それを書き込むと祖先のキーがコピー先へ焼き付き、以降
      // その祖先の更新が古いコピーにシャドーされて届かなくなる（双方向コミットや
      // bind-arg が生データを基底にしているのと同じ理由）。
      const bindingData = {
        ...(fragment.getRawBindingData() ?? {}),
        ...copyData,
      };
      promises.push(
        Core.setBindingData(fragment.getTarget(), bindingData, {
          // 通番はコピーを起こした操作のもの（フェッチ応答の反映と同じ理由）。
          sequence: this.operationSequence,
        }),
      );
    });
    promises.push(this.applyRowWrites(rowWrites));
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 読み直した行の要素データを、行の入力欄の現在の状態まで進めます。
   *
   * 行への書き戻しは配列を読み直してから行いますが、読み直した要素データが行の
   * 入力欄の状態と一致しているとは限りません。`change` を起点にした手続きでは、
   * 起点になった入力の編集がまだ要素データへ確定していないためです（`data-fetch`
   * を伴う手続きでは所有者への暗黙のコミットが走らず、収集の宣言を持つ `<form>`
   * が外側に無い構成では確定の機会そのものがありません）。
   *
   * これを土台にしないと、書き込まないキーの編集値が旧値へ巻き戻ります。巻き戻り
   * は画面表示だけでなく収集値・保存値にも及ぶため、入力の消失にあたります。
   *
   * 重ね方は `mergeUserEdits()` に委ねます。浅いスプレッドでは、値リスト
   * （`data-form-list` を付けた同名入力）の未編集の位置を表す `null` の場所取りが
   * そのまま入り、未編集の要素を潰してしまいます。
   *
   * 収集の基準は 0（これまでの編集すべて）です。手続きの起点になった編集は手続きの
   * 開始より前に記録されるため、送信時点を基準にすると拾えません。送信より後の
   * 編集を応答へ優先させる扱いは `reconcileRowUserEdits()` が別に行います。
   *
   * @param row 行のフラグメント
   * @param item 書き戻す直前に読み直した要素データ
   * @returns 行の入力欄の状態を反映した要素データ
   */
  private resolveCurrentRowItem(
    row: ElementFragment,
    item: Record<string, unknown>,
  ): Record<string, unknown> {
    const edited = Form.getValuesEditedAfter(row, 0);
    if (Object.keys(edited).length === 0) {
      return item;
    }
    return mergeUserEdits(item, edited) as Record<string, unknown>;
  }

  /**
   * 行の要素データへコピーの値を反映します。
   *
   * コピーする値は最後に載せます。コピーは明示的な値の供給なので、同じキーの
   * 編集値には優先します（利用者が操作したチェックボックスを宣言で外す、など）。
   *
   * @param row 行のフラグメント
   * @param item 書き戻す直前に読み直した要素データ
   * @param copyData コピーする値
   * @returns 反映後の要素データ
   */
  private applyCopyToRowItem(
    row: ElementFragment,
    item: Record<string, unknown>,
    copyData: Record<string, unknown>,
  ): Record<string, unknown> {
    return {...this.resolveCurrentRowItem(row, item), ...copyData};
  }

  /**
   * copy のコピー元データを取得します。
   *
   * 入力欄を持つフォームからは収集値を、それ以外の要素からはその要素「自身の」
   * バインドデータを取ります。`getBindingData()`（祖先とのマージ結果）を使うと、
   * 祖先が持つ無関係なキー（一覧の配列など）までコピーされ、コピー先へ焼き付いて
   * 以降の祖先の更新をシャドーします。フォームからの収集がその要素の入力欄だけを
   * 対象にしているのと扱いを揃えます。
   *
   * @returns コピー元のデータ
   */
  private resolveCopySourceData(): Record<string, unknown> {
    // コピー先はバインドデータになるため、File はファイル名へ正規化する
    // （そのまま入れると JSON 化で `{}` に潰れ data-bind 属性が壊れる）。
    // 要素のバインドデータを直接読む経路では、予約キー（`_fetch` / `_poll`）を
    // 落とす。宣言データとして外へ出さないため（仕様「`data-bind`」）。フォームの
    // 収集は DOM の入力欄から行うので予約キーを含まない。
    if (this.options.copySourceFragment) {
      const sourceTarget = this.options.copySourceFragment.getTarget();
      if (sourceTarget.tagName === 'FORM') {
        return collectFormValuesForBinding(this.options.copySourceFragment);
      }
      return Core.withoutReservedBindingKeys(
        this.options.copySourceFragment.getRawBindingData() ?? {},
      );
    }
    if (this.options.formFragment) {
      return collectFormValuesForBinding(this.options.formFragment);
    }
    if (this.options.targetFragment) {
      return Core.withoutReservedBindingKeys(
        this.options.targetFragment.getRawBindingData() ?? {},
      );
    }
    return {};
  }

  /**
   * data 属性とフォーム値を統合した送信データを作成し、未解決参照の有無を返します。
   *
   * @returns 送信データと未解決参照の有無。
   */
  private buildPayloadResolution(): PayloadResolution {
    const payload: Record<string, unknown> = {};
    let hasUnresolvedReference = false;
    // フォームコンテナが無い change / input では、対象要素自身の値のみを収集する。
    const valueSource =
      this.options.formFragment ?? this.options.selfValueFragment;
    if (valueSource) {
      const collected = Form.getValues(valueSource);
      Object.assign(payload, collected);
      // 収集で除外したキーの記録はオブジェクトそのものを鍵に控えているため、
      // 組み立てた送信データへ引き継ぐ。引き継がないと、双方向コミットの重ね合わせで
      // 非表示分岐のキーが土台から復活する。
      Form.carryCollectedRowIdentity(collected, payload);
    }
    if (this.options.data && typeof this.options.data === 'object') {
      Object.assign(payload, this.options.data);
    }
    if (this.options.targetFragment && this.options.dataAttrName) {
      const resolvedData = Procedure.resolveDataAttributeDetailed(
        this.options.targetFragment,
        this.options.dataAttrName,
      );
      hasUnresolvedReference =
        hasUnresolvedReference || resolvedData.hasUnresolvedReference;
      if (resolvedData.value) {
        Object.assign(payload, resolvedData.value);
      }
    }
    return {payload, hasUnresolvedReference};
  }

  /**
   * 現在の data-fetch 実行内容を比較用シグネチャへ正規化します。
   *
   * @returns フェッチシグネチャと未解決参照の有無。
   */
  private resolveFetchSignature(): ResolvedFetchSignature {
    const preparedRequest = this.prepareFetchRequest();
    if (
      preparedRequest.signature === null ||
      !this.options.conditionExpression
    ) {
      return {
        signature: preparedRequest.signature,
        hasUnresolvedReference: preparedRequest.hasUnresolvedReference,
      };
    }
    // `data-fetch-if` の判定結果もシグネチャに含める。含めないと、条件が偽で見送った
    // 後に条件だけが真へ変わっても「同じ内容」と判定されて再取得が起きない。
    return {
      signature: `${preparedRequest.signature}|if=${String(
        this.evaluateExecutionCondition(true),
      )}`,
      hasUnresolvedReference: preparedRequest.hasUnresolvedReference,
    };
  }

  /**
   * `data-{event}-payload-transform` の式で送信データを変換します。
   *
   * 式の中では送信データを `payload` として参照します。評価できない場合、未解決
   * 参照を含む場合、結果が配列ではないオブジェクトにならない場合は、送信データを
   * 作れなかったものとして null を返します（仕様
   * 「`data-{event}-payload-transform`（非イベント:
   * `data-fetch-payload-transform`）」）。
   *
   * @param expression 変換式
   * @param payload 収集した送信データ
   * @returns 変換した送信データ。作れなかった場合は null
   */
  private transformPayload(
    expression: string,
    payload: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const detail = Expression.evaluateDetailed(expression, {payload});
    if (detail.unresolvedReference) {
      return null;
    }
    const value = detail.value;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      Log.error(
        'Haori',
        'payload-transform must return an object: ' + expression,
      );
      return null;
    }
    return value as Record<string, unknown>;
  }

  /**
   * 現在のオプションから送信前の fetch リクエストを組み立てます。
   *
   * @returns リクエスト情報。
   */
  private prepareFetchRequest(): PreparedFetchRequest {
    const payloadResolution = this.buildPayloadResolution();
    const payload = payloadResolution.payload;
    const hasUnresolvedReference =
      Boolean(this.options.fetchHasUnresolvedReference) ||
      payloadResolution.hasUnresolvedReference;

    if (!this.options.fetchUrl || hasUnresolvedReference) {
      return {
        url: null,
        baseUrl: null,
        options: null,
        payload,
        sentPayload: payload,
        hasUnresolvedReference,
        requestedMethod: 'GET',
        effectiveMethod: 'GET',
        transportMode: 'http',
        signature: null,
      };
    }

    // 送信データの変換は送る経路にだけ適用する（仕様
    // 「`data-{event}-payload-transform`（非イベント:
    // `data-fetch-payload-transform`）」）。収集した値はフォームへのコミットに
    // 使うため、`payload` は変換前のまま返す。
    let sentPayload = payload;
    if (this.options.payloadTransform) {
      const transformed = this.transformPayload(
        this.options.payloadTransform,
        payload,
      );
      if (transformed === null) {
        return {
          url: null,
          baseUrl: null,
          options: null,
          payload,
          sentPayload: payload,
          payloadTransformFailed: true,
          hasUnresolvedReference: false,
          requestedMethod: 'GET',
          effectiveMethod: 'GET',
          transportMode: 'http',
          signature: null,
        };
      }
      sentPayload = transformed;
    }

    let fetchUrl = this.options.fetchUrl;
    const finalOptions: RequestInit = {...(this.options.fetchOptions || {})};
    const headers = new Headers(
      (finalOptions.headers as HeadersInit | undefined) || undefined,
    );
    const requestedMethod = (finalOptions.method || 'GET').toUpperCase();
    const isDemoQueryNormalization =
      Env.runtime === 'demo' && !isQueryTransportMethod(requestedMethod);
    const method = isDemoQueryNormalization ? 'GET' : requestedMethod;

    finalOptions.method = method;

    // File / Blob は multipart/form-data 以外では送信できない（JSON では `{}`、
    // クエリや urlencoded では `[object File]` になる）。原因が分かりにくいため、
    // multipart 以外で File を含む送信を検出したら明示的に警告する。
    if (
      Object.keys(sentPayload).length > 0 &&
      containsBinaryValue(sentPayload)
    ) {
      const declaredContentType = headers.get('Content-Type') || '';
      // 宣言した方法で判定する。demo ランタイムの正規化（GET への置き換え）は
      // 本番の宣言の誤りではないため（仕様「`input[type=file]` の値収集」）。
      const isMultipart =
        !isQueryTransportMethod(requestedMethod) &&
        /multipart\/form-data/i.test(declaredContentType);
      if (!isMultipart) {
        Log.warn(
          'Haori',
          'A File value cannot be sent without' +
            ` ${Env.prefix}fetch-content-type="multipart/form-data"` +
            ' and a body method such as POST.',
        );
      } else if (hasUnsendableNestedBinaryValue(sentPayload)) {
        // data-form-object / data-form-list 配下の File は FormData で
        // JSON 文字列化され `{}` になるため送信できない。トップレベルの File と
        // 混在していても取りこぼさないよう、位置ごとに独立して判定する。
        Log.warn(
          'Haori',
          'A File value nested under' +
            ` ${Env.prefix}form-object / ${Env.prefix}form-list` +
            ' cannot be sent. Place file inputs at the top level of the' +
            ' collected form values.',
        );
      }
    }

    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      if (Object.keys(sentPayload).length > 0) {
        fetchUrl = appendPayloadToUrl(fetchUrl, sentPayload);
      }
    } else if (Object.keys(sentPayload).length > 0) {
      const contentType = headers.get('Content-Type') || '';
      if (/multipart\/form-data/i.test(contentType)) {
        headers.delete('Content-Type');
        const formData = new FormData();
        for (const [k, v] of Object.entries(sentPayload)) {
          if (v === undefined || v === null) {
            formData.append(k, '');
          } else if (v instanceof Blob) {
            formData.append(k, v);
          } else if (Array.isArray(v)) {
            // 複数選択の input[type=file] は File の配列で収集されるため、
            // 配列要素も Blob なら実体のまま追加する（文字列化しない）。
            v.forEach(item => {
              if (item instanceof Blob) {
                formData.append(k, item);
              } else {
                formData.append(k, serializePayloadValue(item));
              }
            });
          } else {
            formData.append(k, serializePayloadValue(v));
          }
        }
        finalOptions.body = formData;
      } else if (/application\/x-www-form-urlencoded/i.test(contentType)) {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(sentPayload)) {
          if (v === undefined) {
            continue;
          }
          if (Array.isArray(v)) {
            v.forEach(item => params.append(k, serializePayloadValue(item)));
          } else {
            params.append(k, serializePayloadValue(v));
          }
        }
        finalOptions.body = params;
      } else {
        headers.set('Content-Type', 'application/json');
        finalOptions.body = JSON.stringify(sentPayload);
      }
    }

    finalOptions.headers = headers;
    let queryString: string | undefined;

    if (isDemoQueryNormalization) {
      queryString = new URL(fetchUrl, window.location.href).search || undefined;
      headers.delete('Content-Type');
    }

    return {
      url: fetchUrl,
      baseUrl: this.options.fetchUrl,
      options: finalOptions,
      payload,
      sentPayload,
      hasUnresolvedReference: false,
      requestedMethod,
      effectiveMethod: method,
      queryString,
      transportMode: isDemoQueryNormalization ? 'query-get' : 'http',
      signature: buildFetchSignature(fetchUrl, finalOptions),
    };
  }

  /**
   * reset-before 後の history 用スナップショットを保存します。
   */
  private captureHistorySnapshots(): void {
    if (this.options.targetFragment && this.options.historyDataAttrName) {
      this.historyDataSnapshot = Procedure.resolveDataAttribute(
        this.options.targetFragment,
        this.options.historyDataAttrName,
      );
    } else {
      this.historyDataSnapshot = undefined;
    }

    this.historyFormSnapshot = this.options.historyFormFragment
      ? collectFormValuesForBinding(this.options.historyFormFragment)
      : undefined;
  }

  /**
   * history-data の評価値を取得します。
   *
   * @returns history-data の評価値。
   */
  private resolveHistoryDataValues():
    | Record<string, unknown>
    | null
    | undefined {
    if (this.historyDataSnapshot !== undefined) {
      return this.historyDataSnapshot;
    }
    if (this.options.targetFragment && this.options.historyDataAttrName) {
      return Procedure.resolveDataAttribute(
        this.options.targetFragment,
        this.options.historyDataAttrName,
      );
    }
    return this.options.historyData;
  }

  /**
   * history-form の評価値を取得します。
   *
   * @returns history-form の評価値。
   */
  private resolveHistoryFormValues():
    | Record<string, unknown>
    | null
    | undefined {
    if (this.historyFormSnapshot !== undefined) {
      return this.historyFormSnapshot;
    }
    if (this.options.historyFormFragment) {
      // File は履歴 URL のクエリでは `[object File]` / `{}` になり復元もできない
      // ため、ファイル名へ正規化する。
      return collectFormValuesForBinding(this.options.historyFormFragment);
    }
    return undefined;
  }

  /**
   * copy-params が指定されている場合は include / exclude を考慮して抽出します。
   */
  private pickCopyData(
    sourceData: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!this.options.copyParams || this.options.copyParams.length === 0) {
      return sourceData;
    }

    const includeParams = new Set<string>();
    const excludeParams = new Set<string>();

    this.options.copyParams.forEach(param => {
      const trimmedParam = param.trim();
      if (!trimmedParam) {
        return;
      }
      if (trimmedParam.startsWith('!')) {
        const excludedParam = trimmedParam.slice(1).trim();
        if (excludedParam) {
          excludeParams.add(excludedParam);
        }
        return;
      }
      includeParams.add(trimmedParam);
    });

    const filtered: Record<string, unknown> = {};
    const sourceKeys =
      includeParams.size > 0
        ? Array.from(includeParams)
        : Object.keys(sourceData);

    sourceKeys.forEach(param => {
      if (!(param in sourceData)) {
        return;
      }
      if (excludeParams.has(param)) {
        return;
      }
      filtered[param] = sourceData[param];
    });

    return filtered;
  }

  /**
   * 値の増減を行います。
   */
  private adjust(): Promise<void> {
    if (
      !this.options.adjustFragments ||
      this.options.adjustFragments.length === 0
    ) {
      return Promise.resolve();
    }
    const adjustValue = this.options.adjustValue ?? 0;
    const promises: Promise<void>[] = [];
    for (const fragment of this.options.adjustFragments) {
      let valueString = fragment.getValue();
      if (
        valueString === null ||
        valueString === undefined ||
        valueString === ''
      ) {
        valueString = '0';
      }
      let value = Number(valueString);
      if (isNaN(value)) {
        value = 0;
      }
      value += adjustValue;
      promises.push(fragment.setValue(String(value)));
    }
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 行フラグメントを取得します。
   *
   * @returns 行フラグメントまたはnull
   */
  private getRowFragment(): ElementFragment | null {
    if (!this.options.targetFragment) {
      Log.error('Haori', 'Target fragment is not specified for row operation.');
      return null;
    }
    const rowFragment = this.options.targetFragment.closestByAttribute(
      `${Env.prefix}row`,
    );
    if (!rowFragment) {
      Log.error('Haori', 'Row fragment not found.');
      return null;
    }
    return rowFragment;
  }

  /**
   * 行操作の対象となる `data-each` コンテナを解決します。
   *
   * `data-{event}-row-*` に CSS セレクタを指定した場合はその要素を、値を省略した
   * 場合は対象要素が属する行（`data-row`）の親コンテナを返します。セレクタ指定は、
   * 行の外に置いた「追加」ボタンや、行が 0 件で複製元が存在しない状態からの追加に
   * 対応するためのものです。
   *
   * @param attributeKey 属性のキー（`row-add` など）
   * @returns `data-each` コンテナのフラグメント。解決できない場合は null
   */
  private resolveRowContainer(attributeKey: string): ElementFragment | null {
    const target = this.options.targetFragment;
    if (!target) {
      Log.error('Haori', 'Target fragment is not specified for row operation.');
      return null;
    }
    const attrName = Procedure.attrName(this.eventType, attributeKey);
    const selector = Selector.read(target, attrName);
    if (selector !== null && selector.trim() !== '') {
      const element = Selector.query(selector, attrName, document);
      if (element === null) {
        Log.error(
          'Haori',
          `Row container not found: ${selector} (${attrName})`,
        );
        return null;
      }
      const fragment = Fragment.get(element as HTMLElement);
      if (!(fragment instanceof ElementFragment)) {
        Log.error(
          'Haori',
          `Row container is not initialized: ${selector} (${attrName})`,
        );
        return null;
      }
      if (!fragment.hasAttribute(`${Env.prefix}each`)) {
        Log.error(
          'Haori',
          `Row container must have ${Env.prefix}each:` +
            ` ${selector} (${attrName})`,
        );
        return null;
      }
      return fragment;
    }
    const rowFragment = this.getRowFragment();
    return rowFragment ? rowFragment.getParent() : null;
  }

  /**
   * 行操作の書き戻し先となる配列と、その所有者を解決します。
   *
   * `data-each` の式を単純な識別子パス（`contracts` / `form.contracts` など）と
   * みなし、根の識別子を持つ最も近い祖先（自身を含む）のバインディングデータを
   * 所有者として扱います。関数呼び出しや演算を含む式は書き戻し先を一意に決められ
   * ないため、エラーログを出して null を返します。ただし `data-each-array` で
   * 書き戻し先を宣言している場合は、`data-each` の式ではなくその宣言を解決します。
   *
   * @param container `data-each` コンテナのフラグメント
   * @param quiet 解決に失敗した理由をログへ出さないかどうか。入れ子の解決から
   *     呼ぶときに指定します（呼び出し元が構成全体を指す 1 本のログを出すため、
   *     ここで出すと祖先の事情だけを述べた紛らわしいログが重なります）
   * @returns 所有者・所有者データ・配列・経路と、表示位置と配列の位置が一致しない
   *     （`data-each-array` による宣言）かどうか。解決できない場合は null
   */
  private static resolveEachArray(
    container: ElementFragment,
    quiet = false,
  ): {
    owner: ElementFragment;
    ownerData: Record<string, unknown>;
    array: unknown[];
    path: string[];
    mapped: boolean;
  } | null {
    const eachExpression = container.getRawAttribute(`${Env.prefix}each`);
    if (eachExpression === null) {
      if (!quiet) {
        Log.error(
          'Haori',
          `Row container has no ${Env.prefix}each expression.`,
        );
      }
      return null;
    }
    // `data-each-array` があれば、その宣言を書き戻し先とする。派生配列
    // （`rules.filter(...)`）は結果の位置と元の配列の位置の対応が式によって決まり、
    // 宣言が無ければ書き戻し先を決められない
    // （仕様「派生配列の書き戻し先（`data-each-array`）」）。
    const declared = container.getRawAttribute(`${Env.prefix}each-array`);
    const mapped = declared !== null;
    const attributeName = mapped
      ? `${Env.prefix}each-array`
      : `${Env.prefix}each`;
    const expression = mapped ? declared : eachExpression;
    const path = expression.trim().split('.');
    const isIdentifierPath =
      path.length > 0 && path.every(part => /^[A-Za-z_$][\w$]*$/.test(part));
    if (!isIdentifierPath) {
      if (!quiet) {
        Log.error(
          'Haori',
          'Row operations require a plain identifier path for ' +
            `${attributeName} (got: ${expression}).` +
            (mapped
              ? ''
              : ` Declare ${Env.prefix}each-array to specify the array to` +
                ' write back to.'),
        );
      }
      return null;
    }
    if (mapped && container.getRawAttribute(`${Env.prefix}each-key`) === null) {
      // 表示の並びと配列の並びが一致しないため、行と要素は位置では対応付けられない。
      if (!quiet) {
        Log.error(
          'Haori',
          `${Env.prefix}each-array requires ${Env.prefix}each-key` +
            ` (${Env.prefix}each-array="${expression}").`,
        );
      }
      return null;
    }
    // 根の識別子が祖先の `data-each` の行スコープ名なら、その行が属する配列の
    // 所有者まで遡り、経路へ行の位置を挟む。行データは描画のたびに親配列から
    // 作り直す仮想スコープなので、行自身を所有者にすると書き戻しが次の描画で
    // 消える（仕様「行操作の共通仕様（`data-{event}-row-*`）」）。
    const rowScope = Procedure.resolveRowScopeBase(container, path[0]);
    if (rowScope === 'unresolvable') {
      // 理由と回避策は `resolveRowScopeBase()` が報告済み。
      return null;
    }
    let owner: ElementFragment | null;
    let ownerData: Record<string, unknown> | null;
    let fullPath: string[];
    if (rowScope) {
      owner = rowScope.owner;
      ownerData = rowScope.ownerData;
      fullPath = [...rowScope.path, ...path.slice(1)];
    } else {
      // 根の識別子を持つ最も近い祖先（自身を含む）を所有者とする。行データは
      // 所有者にしない。行データは描画のたびに親配列から作り直す仮想スコープなので、
      // 書き戻しても次の描画で消えるうえ、DOM だけが入れ替わって画面とバインド
      // データが食い違う。上の `resolveRowScopeBase()` が解決できなかった場合
      // （外側が派生配列など）はここへ落ちるため、行を除外しないと無言で
      // 画面だけが動く。
      owner = container;
      ownerData = null;
      while (owner) {
        const data = owner.getRawBindingData();
        if (
          data &&
          path[0] in data &&
          !Procedure.isRowScopeKey(owner, path[0])
        ) {
          ownerData = data;
          break;
        }
        owner = owner.getParent();
      }
      fullPath = path;
    }
    if (!owner || !ownerData) {
      if (!quiet) {
        Log.error(
          'Haori',
          `Binding data owner not found for ${attributeName}="${expression}".`,
        );
      }
      return null;
    }
    const current = Procedure.readPathValue(ownerData, fullPath);
    if (!Array.isArray(current)) {
      if (!quiet) {
        Log.error(
          'Haori',
          `${attributeName}="${expression}" does not resolve to an array.`,
        );
      }
      return null;
    }
    return {owner, ownerData, array: current, path: fullPath, mapped};
  }

  /**
   * 行スコープ名を根に持つ経路の土台（所有者と行までの経路）を解決します。
   *
   * `data-each="g.rules"` のように、外側の `data-each` が公開する行スコープ名を
   * 根に持つ式のための解決です。行スコープ名を宣言している最も近い祖先の
   * `data-each` コンテナを見つけ、そのコンテナ自身を再帰的に解決して
   * 「所有者・所有者データ・配列までの経路」を得たうえで、経路の末尾へ行の位置を
   * 足して返します。再帰するため、入れ子が何段でも解けます。
   *
   * @param container `data-each` コンテナのフラグメント
   * @param rootName 経路の根の識別子
   * @returns 所有者・所有者データ・行までの経路。行スコープ名でない場合は null。
   *     行スコープ名だが外側を書き戻し先として解決できない場合は `'unresolvable'`
   *     （呼び出し元は祖先の探索へ進まずに打ち切ります。祖先には行スコープ名と
   *     同名のキーが無いため、進めても実態と違う理由のログになります）
   */
  private static resolveRowScopeBase(
    container: ElementFragment,
    rootName: string,
  ):
    | {
        owner: ElementFragment;
        ownerData: Record<string, unknown>;
        path: string[];
      }
    | 'unresolvable'
    | null {
    let cursor: ElementFragment | null = container;
    while (cursor) {
      const row = cursor.closestByAttribute(`${Env.prefix}row`);
      if (!row) {
        return null;
      }
      const outer = row.getParent();
      if (!outer) {
        return null;
      }
      if (outer.getAttribute(`${Env.prefix}each-arg`) === rootName) {
        const outerResolved = Procedure.resolveEachArray(outer, true);
        if (!outerResolved) {
          // 外側が派生配列などで書き戻せない場合。行スコープ名の出どころは
          // 特定できているので、原因と回避策を 1 本にまとめて報告する。
          // 再帰先のログを抑えているのは、祖先の式だけを述べたログが重なると
          // 「どちらの `data-each` の話なのか」が読み取れなくなるため。
          Log.error(
            'Haori',
            'Row operations cannot resolve the write-back array for ' +
              `${Env.prefix}each="${container.getRawAttribute(
                `${Env.prefix}each`,
              )}": the ancestor container that supplies "${rootName}" ` +
              `(${Env.prefix}each="${outer.getRawAttribute(
                `${Env.prefix}each`,
              )}") does not resolve to a writable array. Build the outer list` +
              ` with ${Env.prefix}derive and declare ${Env.prefix}each-array` +
              ` on this ${Env.prefix}each.`,
          );
          return 'unresolvable';
        }
        const index = Procedure.resolveRowIndex(
          outer,
          row,
          outerResolved.array,
          `${Env.prefix}each="${outer.getRawAttribute(`${Env.prefix}each`)}"`,
        );
        if (index === null) {
          return null;
        }
        return {
          owner: outerResolved.owner,
          ownerData: outerResolved.ownerData,
          path: [...outerResolved.path, String(index)],
        };
      }
      // 次に調べるのは `outer` 自身（`outer` が行を兼ねる場合、その行が属する
      // コンテナの行スコープ名が候補になる）。`outer.getParent()` から始めると
      // その候補を飛ばすため、「コンテナがそのまま行になっている入れ子」
      // （`data-each` の直下の唯一の子が `data-each`）で解決できない。
      cursor = outer;
    }
    return null;
  }

  /**
   * 指定した名前が、そのフラグメントの行データ由来のキーかどうかを判定します。
   *
   * 行データ（`data-each-arg` / `data-each-index` で公開する値）は描画のたびに
   * 親配列から作り直す仮想スコープです。行操作の書き戻し先にすると次の描画で
   * 消えるため、所有者の候補から外すために使います。
   *
   * @param fragment 判定するフラグメント
   * @param name キーの名前
   * @returns 行データ由来なら true
   */
  private static isRowScopeKey(
    fragment: ElementFragment,
    name: string,
  ): boolean {
    if (!fragment.hasAttribute(`${Env.prefix}row`)) {
      return false;
    }
    const container = fragment.getParent();
    if (!container) {
      return false;
    }
    return (
      container.getAttribute(`${Env.prefix}each-arg`) === name ||
      container.getAttribute(`${Env.prefix}each-index`) === name
    );
  }

  /**
   * 経路をたどって値を読み出します。
   *
   * 配列の要素を指す数値の経路要素も辿ります（行スコープ名を根に持つ経路は
   * 途中に行の位置が入るため）。
   *
   * @param data 起点のデータ
   * @param path キーの並び
   * @returns 経路の値。辿れない場合は undefined
   */
  private static readPathValue(
    data: Record<string, unknown>,
    path: string[],
  ): unknown {
    let current: unknown = data;
    for (const part of path) {
      if (current === null || typeof current !== 'object') {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  /**
   * 指定パスの値を差し替えた新しいオブジェクトを返します。
   *
   * パス上のオブジェクトを浅くコピーして組み立て、元のオブジェクトは変更しません。
   * バインディングデータを直接書き換えると `haori:bindchange` の変更前後が同一
   * オブジェクトになり、外部から変化を検知できなくなるためです。
   *
   * @param data 元のバインディングデータ
   * @param path 差し替える値までのキーの並び
   * @param value 差し替える値
   * @returns 差し替え後のバインディングデータ
   */
  private static withPathValue(
    data: Record<string, unknown>,
    path: string[],
    value: unknown,
  ): Record<string, unknown> {
    const next: Record<string, unknown> = {...data};
    let cursor: Record<string, unknown> = next;
    for (let index = 0; index < path.length - 1; index += 1) {
      const key = path[index];
      const child = cursor[key];
      // 配列はスプレッドでオブジェクトへ潰れるため、配列のまま複製する。行スコープ名を
      // 根に持つ経路（`g.rules`）は途中に行の位置が入り、配列を跨ぐ。
      const cloned = Array.isArray(child)
        ? (child.slice() as unknown as Record<string, unknown>)
        : {...(child as Record<string, unknown>)};
      cursor[key] = cloned;
      cursor = cloned;
    }
    cursor[path[path.length - 1]] = value;
    return next;
  }

  /**
   * `data-each` コンテナ配下の行フラグメント一覧を返します。
   *
   * `data-each-before` / `data-each-after` の固定要素は除外します。
   *
   * @param container `data-each` コンテナのフラグメント
   * @returns 行フラグメントの配列（描画順）
   */
  private static getRowFragments(
    container: ElementFragment,
  ): ElementFragment[] {
    return container
      .getChildElementFragments()
      .filter(
        child =>
          !child.hasAttribute(`${Env.prefix}each-before`) &&
          !child.hasAttribute(`${Env.prefix}each-after`),
      );
  }

  /**
   * 書き込み先が編集可能な行かどうかを判定し、書き込み方法を決めます。
   *
   * 判定には属性を読んだ時点の記録（`recordRowWriteTargets()`）を使います。応答が
   * 届くまでに行が削除された場合は親子関係が失われるため、その場では判定できま
   * せん。
   *
   * @param fragment 書き込み先のフラグメント
   * @param attributeName ログ出力に用いる属性名
   * @returns `row` は配列要素へ書き戻す、`skip` は書き込まない、`plain` は従来
   *     どおりその要素自身のバインドデータを更新する
   */
  private resolveRowWrite(
    fragment: ElementFragment,
    attributeName: string,
  ): RowWriteResolution {
    const targets = this.options.rowWriteTargets;
    if (!targets || !targets.has(fragment)) {
      return {kind: 'plain'};
    }
    const container = targets.get(fragment) ?? null;
    if (container === null) {
      // `data-each-before` / `data-each-after` の固定要素。行ではないため、行デー
      // タへの書き込みとしては扱えない。
      Log.warn(
        'Haori',
        'Target is not a row of the' +
          ` ${Env.prefix}each container (${attributeName}).`,
      );
      return {kind: 'skip'};
    }
    if (!Procedure.getRowFragments(container).includes(fragment)) {
      // 応答を待つ間に行が削除された場合。無関係な行やデタッチ済みの行へ書かない。
      Log.warn(
        'Haori',
        'The target row is no longer in the' +
          ` ${Env.prefix}each container; the write was skipped` +
          ` (${attributeName}).`,
      );
      return {kind: 'skip'};
    }
    return {kind: 'row', container};
  }

  /**
   * 行への書き込みを、`data-each` が参照する配列へ反映します。
   *
   * コンテナごとにまとめて 1 回だけ書き戻します。行単位に書き戻すと、各呼び出しが
   * それぞれ配列のコピーを作るため、後の書き込みが前の書き込みを消します。
   *
   * @param writes 行への書き込み要求
   * @returns 反映完了の Promise
   */
  private applyRowWrites(writes: RowWrite[]): Promise<void> {
    if (writes.length === 0) {
      return Promise.resolve();
    }
    const groups = new Map<ElementFragment, RowWrite[]>();
    for (const write of writes) {
      const group = groups.get(write.container);
      if (group) {
        group.push(write);
      } else {
        groups.set(write.container, [write]);
      }
    }
    const promises: Promise<void>[] = [];
    groups.forEach((group, container) => {
      // 配列は書き戻す直前に読み直す。手続きの開始時点で読んだコピーを使うと、
      // 送信から応答までの間に他の行で確定した編集を巻き戻してしまう。
      const resolved = Procedure.resolveEachArray(container);
      if (!resolved) {
        // resolveEachArray がエラーログを出す。手続きは止めない。
        return;
      }
      const nextArray = resolved.array.slice();
      let changed = false;
      for (const write of group) {
        const index = Procedure.resolveRowArrayIndex(write, nextArray);
        if (index === null) {
          continue;
        }
        const item = nextArray[index];
        if (item === null || typeof item !== 'object' || Array.isArray(item)) {
          // プリミティブ配列の行は入力欄の name と対応付けられない
          // （`Core.applyRowFormValues` と同じ条件）。
          Log.warn(
            'Haori',
            'Row data is not an object; the write was skipped' +
              ` (${write.attributeName}).`,
          );
          continue;
        }
        const nextItem = write.apply(item as Record<string, unknown>);
        if (Procedure.isSameRowItem(item, nextItem)) {
          // 内容が変わらないなら書き戻さない。書き戻すと所有者の再評価が走り、
          // 行内の `data-fetch` が再発火して往復が止まらなくなる（同じ値を書く
          // 二度目のコピーで無用な再描画を起こさないためでもある）。
          //
          // ただし書き戻す内容が決まっている copy / bind では、行の入力欄へ直接
          // 反映する。要素データが変わらないと差分更新が走らないため、利用者が
          // 操作した入力の状態が要素データへ確定していない構成では、書き戻した
          // 内容が画面へ届かない（チェックを宣言で外しても外れない、応答が返した
          // 値に画面が戻らない）。要素データが変わった場合は差分更新が同じ内容を
          // 反映するので、変わらない場合だけここで揃える。
          if (write.syncWhenUnchanged) {
            promises.push(
              Procedure.syncUnchangedRowValues(
                write.row,
                nextItem,
                write.syncWhenUnchanged,
              ),
            );
          }
          continue;
        }
        nextArray[index] = nextItem;
        changed = true;
        if (write.syncWhenUnchanged === 'supply') {
          // コピーは明示的な値の供給なので、対象行のユーザー編集の印を解除する。
          // 宣言バインドで値が決まる入力欄は行データ由来の書き戻しの対象外なので、
          // 印を解除して差分更新の再評価に載せる以外に反映の経路が無い（仕様
          // 「編集可能な行への書き込み」）。差分更新（`Core.updateDiff()`）は
          // 供給かどうかを判定できないため解除しない。
          //
          // 解除するのはコピーしたキーに属する欄だけである（行を丸ごと解除すると、
          // コピーしていないキーの編集まで評価結果へ明け渡す）。
          Form.clearRowUserEditMarksForChangedKeys(write.row, nextItem);
        }
      }
      if (!changed) {
        return;
      }
      const write = Core.setBindingData(
        resolved.owner.getTarget(),
        Procedure.withPathValue(resolved.ownerData, resolved.path, nextArray),
        {
          // マネージド `data-fetch` はバインドワークの内部から起動・await される。
          // 所有者が実行中のバインドワークを持つときに FIFO キューへ積むと、相互に
          // 待ち合って自己デッドロックするため、その場合だけ reentrant（即時実行）に
          // する（`bindResult()` の各分岐と同じ扱い）。
          reentrant:
            this.reentrantBind && resolved.owner.isExecutingBindingWork(),
          // 対象は配列の一部の要素だけなので、所有者の部分木を丸ごと供給の宛先には
          // しない。他の行の編集の印も解除しない（コピー先の行の印は上のループで
          // 解除済み。差分更新は解除しない）。
          kind: 'nonSupply',
          sequence: this.operationSequence,
        },
      );
      if (Core.isEachUpdateRunning(container)) {
        // 行の描画中に起動された処理（行の中の `data-fetch` など）からの書き戻し。
        // 完了を待つと、描画ループ側はこの処理を含む行の初期化の完了を待っている
        // ため相互に待ち合って止まる。バインドデータは `Core.setBindingData()` が
        // 同期で確定しており、描画は進行中のループが再実行で拾うため待たない。
        write.catch(error => {
          Log.error('Haori', 'Failed to write row data.', error);
        });
        return;
      }
      promises.push(write);
    });
    return Promise.all(promises).then(() => undefined);
  }

  /**
   * 書き戻した要素データを、行の入力欄へ反映します。
   *
   * 要素データが変わらなかった場合（差分更新が走らない場合）の反映経路です。
   * 反映する内容は書き戻す予定だったものそのものなので、要素データが変わった
   * 場合に差分更新が行う反映と結果は同じになります。
   *
   * ユーザー編集の印の扱いだけが経路で異なります。コピーは明示的な値の供給
   * なので、利用者が操作した入力にも届くよう印を先に解除します
   * （`Core.setBindingData()` の既定や、差分更新が変化した行に対して行う処理と
   * 同じ扱い）。バインドでは解除しません。送信時点を基準にした解除は
   * `reconcileRowUserEdits()` が済ませており、ここで重ねて解除すると送信後の
   * 編集の保護が壊れるためです。
   *
   * @param row 行のフラグメント
   * @param item 書き戻す予定だった要素データ
   * @param mode 反映方法
   * @returns 反映完了の Promise
   */
  private static syncUnchangedRowValues(
    row: ElementFragment,
    item: Record<string, unknown>,
    mode: UnchangedRowSync,
  ): Promise<void> {
    if (mode === 'supply') {
      // 解除するのは、画面の状態が書き戻す内容と食い違うキーに属する欄だけである
      // （`Form.clearRowUserEditMarksForChangedKeys()`）。
      Form.clearRowUserEditMarksForChangedKeys(row, item);
    }
    return Form.syncRowValues(row, item);
  }

  /**
   * 行の要素データが同じ内容かどうかを判定します。
   *
   * 直列化できない値（循環参照など）は「変わった」と扱います。キーの並びが違えば
   * 別物と判定しますが、書き戻した後は同じ並びになるため往復は 1 回で収束します。
   *
   * @param before 書き込み前の要素データ
   * @param after 書き込み後の要素データ
   * @returns 同じ内容なら true
   */
  private static isSameRowItem(before: unknown, after: unknown): boolean {
    if (before === after) {
      return true;
    }
    try {
      return JSON.stringify(before) === JSON.stringify(after);
    } catch {
      return false;
    }
  }

  /**
   * 行に対応する配列要素のインデックスを解決します。
   *
   * `data-each-key` 指定時はキーで対応付けます。位置で決めると、応答を待つ間に
   * 並べ替えや行の増減があったとき別のレコードへ書いてしまいます。
   *
   * キーは一意である前提ですが（仕様「`data-each`」）、重複していた場合は同じキーの
   * 中で**出現順**に対応させます。先に一致した要素へ寄せると、2 行目以降の書き込みが
   * すべて 1 行目のレコードへ入ります。
   *
   * @param write 行への書き込み要求
   * @param array 現在の配列
   * @returns 配列のインデックス。解決できない場合は null
   */
  private static resolveRowArrayIndex(
    write: RowWrite,
    array: unknown[],
  ): number | null {
    return Procedure.resolveRowIndex(
      write.container,
      write.row,
      array,
      write.attributeName,
    );
  }

  /**
   * 行に対応する配列要素のインデックスを解決します。
   *
   * `resolveRowArrayIndex()` の本体です。行への書き込み以外（行スコープ名を根に
   * 持つ `data-each` の解決）からも使うため、コンテナと行を直接受け取ります。
   *
   * @param container `data-each` コンテナのフラグメント
   * @param row 対象の行フラグメント
   * @param array 現在の配列
   * @param label 警告に添える宣言の名前
   * @returns 配列のインデックス。解決できない場合は null
   */
  private static resolveRowIndex(
    container: ElementFragment,
    row: ElementFragment,
    array: unknown[],
    label: string,
  ): number | null {
    const rows = Procedure.getRowFragments(container);
    const position = rows.indexOf(row);
    if (position === -1) {
      // 応答を待つ間に行が削除された場合。無関係な行へ書かないよう捨てる。
      Log.warn(
        'Haori',
        'The target row is no longer in the' +
          ` ${Env.prefix}each container; the write was skipped` +
          ` (${label}).`,
      );
      return null;
    }
    const keyArg = container.getAttribute(`${Env.prefix}each-key`);
    const listKey = row.getListKey();
    if (keyArg && listKey !== null) {
      const matched: number[] = [];
      array.forEach((item, index) => {
        if (
          Core.createListKey(
            item as Record<string, unknown> | string | number,
            String(keyArg),
            index,
          ) === listKey
        ) {
          matched.push(index);
        }
      });
      // 同じキーを持つ行の中で自分が何番目かを数え、その番目の要素へ対応させる。
      const occurrence = rows
        .slice(0, position)
        .filter(other => other.getListKey() === listKey).length;
      const found = matched[occurrence] ?? -1;
      if (found === -1) {
        // キーに一致する要素が無い場合と、キーが重複していて自分の出現順に対応する
        // 要素が無い場合（行の数が要素の数より多い）の両方がここへ来る。どちらも
        // 「対応する要素が無い」ので、先に一致した要素へ寄せずに捨てる。
        Log.warn(
          'Haori',
          'No array element corresponds to the target row' +
            ` (key "${listKey}"); the write was skipped` +
            ` (${label}).`,
        );
        return null;
      }
      return found;
    }
    if (position >= array.length) {
      Log.warn(
        'Haori',
        'The target row index is out of range; the write was skipped' +
          ` (${label}).`,
      );
      return null;
    }
    return position;
  }

  /**
   * 行を追加します。
   *
   * @returns 処理結果のPromise
   */
  private addRow(): Promise<void> {
    if (this.options.rowAdd !== true) {
      return Promise.resolve();
    }
    // 行の DOM を複製するのではなく、`data-each` が参照している配列へ空の要素を
    // 挿入し、再描画に行の生成を任せる。DOM だけを複製すると配列が追従せず、
    // 次のバインド更新（fetch 結果の反映など）で差分更新が古い配列から再描画して
    // 追加が黙って取り消される。`data-row` キーの重複も起きる。
    return this.spliceRows('row-add', (array, index) => {
      array.splice(index + 1, 0, {});
      return true;
    });
  }

  /**
   * 行を削除します。
   *
   * @returns 処理結果のPromise
   */
  private removeRow(): Promise<void> {
    if (this.options.rowRemove !== true) {
      return Promise.resolve();
    }
    // `data-{event}-row-remove-empty` を指定した場合のみ 0 件まで削除できる。
    // 既定で最後の 1 行を残すのは従来仕様であり、変更すると「最低 1 行は消えない」
    // 前提で作られた既存画面の挙動が変わるため、オプトインとする。
    const allowEmpty = this.options.targetFragment?.hasAttribute(
      Procedure.attrName(this.eventType, 'row-remove-empty'),
    );
    return this.spliceRows('row-remove', (array, index) => {
      if (index < 0 || index >= array.length) {
        return false;
      }
      if (!allowEmpty && array.length <= 1) {
        return false;
      }
      array.splice(index, 1);
      return true;
    });
  }

  /**
   * 前の行へ移動します。
   *
   * @returns 処理結果のPromise
   */
  private movePrevRow(): Promise<void> {
    if (this.options.rowMovePrev !== true) {
      return Promise.resolve();
    }
    return this.spliceRows('row-prev', (array, index, prevIndex) => {
      // 移動先は「表示上の前の行が居る位置」。`data-each-array` で派生配列を描画
      // している場合、前の行は配列上で隣り合っていない
      // （仕様「派生配列の書き戻し先（`data-each-array`）」）。
      const target = prevIndex();
      if (target === null || index <= 0 || index >= array.length) {
        return false;
      }
      const [moved] = array.splice(index, 1);
      array.splice(target, 0, moved);
      return true;
    });
  }

  /**
   * 次の行へ移動します。
   *
   * @returns 処理結果のPromise
   */
  private moveNextRow(): Promise<void> {
    if (this.options.rowMoveNext !== true) {
      return Promise.resolve();
    }
    return this.spliceRows(
      'row-next',
      (array, index, _prevIndex, nextIndex) => {
        // 移動先は「表示上の次の行が居る位置」。対象を抜いた後は次の行がその位置の
        // 手前へ詰まるため、抜く前の位置へ挿し込むと次の行の直後へ入る。
        const target = nextIndex();
        if (target === null || index < 0 || index >= array.length - 1) {
          return false;
        }
        const [moved] = array.splice(index, 1);
        array.splice(target, 0, moved);
        return true;
      },
    );
  }

  /**
   * `data-each` が参照する配列を書き換えて行を増減・並べ替えします。
   *
   * 対象コンテナと配列の所有者を解決し、`mutate` で配列を書き換えたうえで所有者へ
   * `Core.setBindingData()` を適用します。DOM の行は差分更新で再描画されるため、
   * DOM とバインディングデータが常に一致します。
   *
   * `mutate` の第 2 引数は操作対象の行に対応する配列のインデックス、第 3・第 4 引数は
   * 表示上の前後の行に対応するインデックスを返す関数（無ければ null を返す）です。
   * 属性値でコンテナを指定した場合（行の外に置いたボタン）は末尾の行を指し、
   * `row-add` では末尾へ追加されます。`data-each-array` を指定した場合、表示の並びと
   * 配列の並びは一致しないため、これらは `data-each-key` で対応付けた配列上の位置に
   * なります。前後の行の解決は関数越しにします。増減の操作では使わないため、
   * 対応する要素が無い隣の行について無関係な警告を出さないためです。
   *
   * @param attributeKey 属性のキー（`row-add` など）
   * @param mutate 配列を書き換える関数。書き換えた場合は true を返す
   * @returns 処理結果の Promise
   */
  private spliceRows(
    attributeKey: string,
    mutate: (
      array: unknown[],
      index: number,
      prevIndex: () => number | null,
      nextIndex: () => number | null,
    ) => boolean,
  ): Promise<void> {
    const container = this.resolveRowContainer(attributeKey);
    if (!container) {
      return Promise.reject(new Error('Row container not found.'));
    }
    const resolved = Procedure.resolveEachArray(container);
    if (!resolved) {
      return Promise.reject(new Error('Row array not resolved.'));
    }
    const target = this.options.targetFragment;
    const ownRow = target
      ? target.closestByAttribute(`${Env.prefix}row`)
      : null;
    const rows = Procedure.getRowFragments(container);
    // 自身が行の内側にあればその行を、外側（属性値でコンテナ指定）なら末尾を対象とする。
    const position = ownRow ? rows.indexOf(ownRow) : rows.length - 1;
    /**
     * 表示位置を書き戻し先の配列の位置へ写します。
     *
     * @param at 表示位置
     * @returns 配列の位置。対応する要素が無い場合は null
     */
    const arrayIndex = (at: number): number | null => {
      if (at < 0 || at >= rows.length) {
        return null;
      }
      if (!resolved.mapped) {
        return at;
      }
      return Procedure.resolveRowIndex(
        container,
        rows[at],
        resolved.array,
        Procedure.attrName(this.eventType, attributeKey),
      );
    };
    // 行が 1 つも無い場合（属性値でコンテナを指定し、絞り込みの結果が 0 件）は表示から
    // 位置を決められないため、宣言した配列の末尾を対象とする（仕様「行操作の共通仕様
    // （`data-{event}-row-*`）」の「セレクタを指定した場合は、そのセレクタが指す
    // `data-each` コンテナの末尾の行を対象とします」）。宣言が無い場合は配列と表示の
    // 位置が一致するため、従来どおり -1 のまま渡す（空の配列の先頭へ追加する）。
    const index =
      position >= 0
        ? arrayIndex(position)
        : resolved.mapped
          ? resolved.array.length - 1
          : position;
    if (index === null) {
      // `resolveRowIndex()` が警告を出している。
      return Promise.resolve();
    }
    // 元の配列は変更せず、コピーを書き換えて差し替える。
    const nextArray = resolved.array.slice();
    if (
      !mutate(
        nextArray,
        index,
        () => arrayIndex(position - 1),
        () => arrayIndex(position + 1),
      )
    ) {
      return Promise.resolve();
    }
    // 行と要素データの対応がインデックスで決まる場合（`data-each-key` を指定して
    // いない場合）、行の増減・並べ替えでは別のレコードを受け取る行が出る。その行の
    // ユーザー編集の印を解除する。解除しないと、宣言バインドで値が決まる入力欄が前
    // のレコードの値を表示したまま残る（行データ由来の書き戻しは宣言バインドの欄を
    // 対象外にするため、この経路以外では更新されない）。差分更新
    // （`Core.updateDiff()`）は更新が供給かどうかを判定できないため解除しない。
    //
    // 行の特定には、DOM の並び順ではなく行が保持しているリストキーを使う（差分更新
    // が行の再利用に使うものと同じ識別子）。並び順で数えると、描画が追いついて
    // いない状態で別の行の印を解除してしまう。`data-each-key` を指定している場合は
    // キーがその値になり、ここで組み立てるインデックスのキーには一致しないため、
    // どの行も対象にならない（キーと一緒にレコードが移動するので解除は不要。消えた
    // 行は差分更新が印ごと取り除く）。
    const rowsByListKey = new Map<string, ElementFragment>();
    rows.forEach(row => {
      const listKey = row.getListKey();
      if (listKey !== null && !rowsByListKey.has(String(listKey))) {
        rowsByListKey.set(String(listKey), row);
      }
    });
    nextArray.forEach((item, arrayPosition) => {
      if (Procedure.isSameRowItem(resolved.array[arrayPosition], item)) {
        return;
      }
      const row = rowsByListKey.get(
        Core.createListKey(
          item as Record<string, unknown> | string | number,
          null,
          arrayPosition,
        ),
      );
      if (row) {
        Core.clearUserEditMarks(row);
      }
    });
    return Core.setBindingData(
      resolved.owner.getTarget(),
      Procedure.withPathValue(resolved.ownerData, resolved.path, nextArray),
      {
        // 対象は配列の 1 要素だけなので、所有者の部分木を丸ごと供給の宛先にはしない
        // （行の書き戻し `applyRowWrites()` と同じ扱い）。
        kind: 'nonSupply',
        sequence: this.operationSequence,
      },
    );
  }

  /**
   * フェッチ状態を `_fetch` として対象要素群のバインディングデータへ注入します。
   *
   * `data-fetch-state` / `data-{event}-fetch-state` で指定された要素に対し、
   * `loading` / `success` / `error` の各状態を `_fetch` キーで設定します。
   * `reflectToAttribute=false` で呼ぶため data-bind 属性は汚さず、bindchange
   * イベントも発火しませんが、対象要素の再評価（data-if 等）は実行されます。
   * 指定要素が無い場合は何もしません。
   *
   * @param status フェッチ状態（'loading' | 'success' | 'error'）
   * @param statusCode HTTP ステータスコード（無い場合は null）
   * @param message エラーメッセージ等（無い場合は null）
   * @param responseMessage エラー応答の本文から取り出した文言（無い場合は null）
   * @param messageShown 失敗の文言を画面へ自動表示したかどうか
   * @returns 注入完了の Promise
   */
  private async injectFetchState(
    status: 'loading' | 'success' | 'error',
    statusCode: number | null = null,
    message: string | null = null,
    responseMessage: string | null = null,
    messageShown = false,
  ): Promise<void> {
    const targets = this.options.fetchStateFragments;
    if (!targets || targets.length === 0) {
      return;
    }
    const state: {
      status: 'loading' | 'success' | 'error';
      loading: boolean;
      success: boolean;
      error: boolean;
      statusCode: number | null;
      message: string | null;
      responseMessage: string | null;
      messageShown: boolean;
      receivedBytes?: number;
      totalBytes?: number | null;
    } = {
      status,
      loading: status === 'loading',
      success: status === 'success',
      error: status === 'error',
      statusCode,
      message,
      responseMessage,
      messageShown,
    };
    if (this.options.download) {
      // 進み具合はダウンロードのときだけ入れる（仕様「`data-fetch-state` /
      // `data-{event}-fetch-state`」の「ダウンロード以外のフェッチには
      // 入りません」）。
      state.receivedBytes = this.downloadReceivedBytes;
      state.totalBytes = this.downloadTotalBytes;
    }
    await Promise.all(
      targets.map(fragment => {
        const element = fragment.getTarget();
        const data = {
          ...(fragment.getRawBindingData() ?? {}),
          _fetch: state,
        };
        return Core.setBindingData(element, data, {
          reflectToAttribute: false,
          // 状態変数の注入は値の供給ではない（権威を持たず、ユーザー編集の印も
          // 解除しない）。
          kind: 'nonSupply',
          sequence: this.operationSequence,
        });
      }),
    );
  }
}
