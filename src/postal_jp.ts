/**
 * @fileoverview 組み込みの連携 `postal-jp`（郵便番号から住所を補完する）
 *
 * `data-enhance="postal-jp"` を宣言した要素の配下で、`p-postal-code` の欄に
 * 利用者が入れた郵便番号から住所を引き、`p-region` などの欄へ入れます。
 * 欄の目印は YubinBango と同じクラス名です。
 *
 * YubinBango はキーを離すたびに住所を引き直し、住所の欄を空にしてから入れ直します。
 * そのため、値の変わらないキー操作（Tab での移動、Ctrl+C、矢印キー）でも番地が
 * 消えます。この連携は、前回引いた郵便番号から値が変わったときだけ引きます
 * （仕様「`postal-jp`（郵便番号から住所を補完）」）。
 */

import Enhance from './enhance';
import Log from './log';

/** 住所データの取得先（上 3 桁ごとのファイルを置く場所） */
const DATA_BASE_URL = 'https://yubinbango.github.io/yubinbango-data/data/';

/** 都道府県コード（1〜47）の順に並べた都道府県名 */
const REGIONS = [
  '北海道',
  '青森県',
  '岩手県',
  '宮城県',
  '秋田県',
  '山形県',
  '福島県',
  '茨城県',
  '栃木県',
  '群馬県',
  '埼玉県',
  '千葉県',
  '東京都',
  '神奈川県',
  '新潟県',
  '富山県',
  '石川県',
  '福井県',
  '山梨県',
  '長野県',
  '岐阜県',
  '静岡県',
  '愛知県',
  '三重県',
  '滋賀県',
  '京都府',
  '大阪府',
  '兵庫県',
  '奈良県',
  '和歌山県',
  '鳥取県',
  '島根県',
  '岡山県',
  '広島県',
  '山口県',
  '徳島県',
  '香川県',
  '愛媛県',
  '高知県',
  '福岡県',
  '佐賀県',
  '長崎県',
  '熊本県',
  '大分県',
  '宮崎県',
  '鹿児島県',
  '沖縄県',
];

/** 住所を入れる欄のクラス名と、入れる住所の部分（1 つの欄に複数あればこの順につなぐ） */
const ADDRESS_PARTS = [
  ['p-region', 'region'],
  ['p-locality', 'locality'],
  ['p-street-address', 'street'],
  ['p-extended-address', 'extended'],
] as const;

/** 住所を入れる欄（都道府県コードの欄を含む） */
const ADDRESS_FIELD_SELECTOR = [
  '.p-region-id',
  ...ADDRESS_PARTS.map(([className]) => `.${className}`),
].join(', ');

/** 郵便番号から引いた住所 */
interface Address {
  /** 都道府県コード（1〜47） */
  regionId: number;
  /** 都道府県名 */
  region: string;
  /** 市区町村 */
  locality: string;
  /** 町域 */
  street: string;
  /** 町域より後の部分（事業所の番地など。住所データに無ければ undefined） */
  extended?: string;
}

/** 住所データの 1 件（`[都道府県コード, 市区町村, 町域, 町域より後]`） */
type AddressRecord = [string | number, string, string, string?];

/** 上 3 桁ごとの住所データ（取得中を含む） */
const cache = new Map<string, Promise<Record<string, AddressRecord>>>();

/**
 * 入力値を 7 桁の郵便番号へそろえます。
 *
 * 全角数字を半角へ直し、数字以外（ハイフン・空白・〒など）を除きます。
 *
 * @param value 入力値
 * @returns 7 桁なら郵便番号、そうでなければ null
 */
export function normalizePostalCode(value: string): string | null {
  const digits = value
    .replace(/[０-９]/g, digit =>
      String.fromCharCode(digit.charCodeAt(0) - 0xfee0),
    )
    .replace(/[^0-9]/g, '');
  return digits.length === 7 ? digits : null;
}

/**
 * 上 3 桁の住所データを取得します。
 *
 * データは `$yubin({...})` で包んだ JSON です。スクリプトとして実行せず、包みを
 * 外して JSON として読みます（CSP モードでも `connect-src` の許可で動きます）。
 * 失敗した場合は覚えず、次の入力で取り直します。
 *
 * @param prefix 郵便番号の上 3 桁
 * @returns 郵便番号 → 住所データの Promise
 */
function loadRecords(prefix: string): Promise<Record<string, AddressRecord>> {
  const cached = cache.get(prefix);
  if (cached) {
    return cached;
  }
  const loading = fetch(`${DATA_BASE_URL}${prefix}.js`)
    .then(response => response.text())
    .then(text => {
      const start = text.indexOf('(');
      const end = text.lastIndexOf(')');
      return JSON.parse(text.slice(start + 1, end)) as Record<
        string,
        AddressRecord
      >;
    });
  cache.set(prefix, loading);
  loading.catch(() => {
    cache.delete(prefix);
  });
  return loading;
}

/**
 * 郵便番号から住所を引きます。
 *
 * @param code 7 桁の郵便番号
 * @returns 住所の Promise（見つからなければ null）
 */
function lookup(code: string): Promise<Address | null> {
  return loadRecords(code.slice(0, 3)).then(records => {
    const record = records[code];
    if (!record) {
      return null;
    }
    const regionId = Number(record[0]);
    return {
      regionId,
      region: REGIONS[regionId - 1],
      locality: record[1],
      street: record[2],
      extended: record[3],
    };
  });
}

/**
 * 連携を適用した要素ごとの状態。
 */
class PostalJp {
  /** 前回引いた（または引いたものとみなす）郵便番号 */
  private lastCode: string | null = null;

  /** 利用者の入力を受ける処理（後始末で外す） */
  private readonly onInput: (event: Event) => void;

  /** 郵便番号の欄へ入ったときの処理（後始末で外す） */
  private readonly onFocusIn: (event: Event) => void;

  /**
   * 連携を適用します。
   *
   * @param root `data-enhance="postal-jp"` を宣言した要素
   */
  constructor(private readonly root: HTMLElement) {
    this.onInput = event => {
      if (this.isPostalField(event.target)) {
        this.handleInput();
      }
    };
    this.onFocusIn = event => {
      if (this.isPostalField(event.target)) {
        this.resetBaseline();
      }
    };
    root.addEventListener('input', this.onInput);
    root.addEventListener('change', this.onInput);
    root.addEventListener('focusin', this.onFocusIn);
    this.resetBaseline();
  }

  /**
   * 今の郵便番号を「前回引いた値」とみなします。
   *
   * 画面が欄へ入れた値（保存済みの値の復元、初期化）は利用者の入力ではないため、
   * 引き直しません。値の書き込みでは入力のイベントが起きないため、適用・再同期・
   * 欄へ入った時点で、その値を控えます。
   *
   * @returns 戻り値はありません。
   */
  public resetBaseline(): void {
    this.lastCode = normalizePostalCode(this.readPostalCode());
  }

  /**
   * 後始末します。
   *
   * @returns 戻り値はありません。
   */
  public destroy(): void {
    this.root.removeEventListener('input', this.onInput);
    this.root.removeEventListener('change', this.onInput);
    this.root.removeEventListener('focusin', this.onFocusIn);
  }

  /**
   * 郵便番号の欄かどうかを返します。
   *
   * @param target イベントの対象
   * @returns 郵便番号の欄なら true
   */
  private isPostalField(target: EventTarget | null): boolean {
    return (target as Element).classList.contains('p-postal-code');
  }

  /**
   * 郵便番号の欄の値を読みます。欄が複数あれば文書順につなぎます（3 桁と 4 桁に
   * 分けた形）。
   *
   * @returns 郵便番号の欄の値
   */
  private readPostalCode(): string {
    return Array.from(
      this.root.querySelectorAll<HTMLInputElement>('.p-postal-code'),
    )
      .map(field => field.value)
      .join('');
  }

  /**
   * 利用者の入力で郵便番号が変わったら、住所を引いて欄へ入れます。
   *
   * @returns 戻り値はありません。
   */
  private handleInput(): void {
    const code = normalizePostalCode(this.readPostalCode());
    if (code === null || code === this.lastCode) {
      return;
    }
    this.lastCode = code;
    const fields = this.addressFields();
    const before = fields.map(field => field.value);
    lookup(code)
      .then(address => {
        if (address === null) {
          return;
        }
        // 応答を待つあいだに郵便番号が変わっていれば、この応答は使わない。
        if (normalizePostalCode(this.readPostalCode()) !== code) {
          return;
        }
        fields.forEach((field, index) => {
          // 応答を待つあいだに利用者が直した欄は上書きしない。
          if (field.value !== before[index]) {
            return;
          }
          this.fill(field, address);
        });
      })
      .catch(error => {
        // 引けなかった郵便番号は、引いたものとみなさない（次の入力で取り直す）。
        if (this.lastCode === code) {
          this.lastCode = null;
        }
        Log.warn('[Haori]', `postal-jp: failed to look up ${code}.`, error);
      });
  }

  /**
   * 住所を入れる欄を文書順に返します。
   *
   * @returns 住所を入れる欄
   */
  private addressFields(): Array<HTMLInputElement | HTMLSelectElement> {
    return Array.from(
      this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        ADDRESS_FIELD_SELECTOR,
      ),
    );
  }

  /**
   * 1 つの欄へ住所を入れ、`change` を起こします（双方向バインディングへ載せる
   * ため）。
   *
   * @param field 欄
   * @param address 住所
   * @returns 戻り値はありません。
   */
  private fill(
    field: HTMLInputElement | HTMLSelectElement,
    address: Address,
  ): void {
    if (field.classList.contains('p-region-id')) {
      field.value = String(address.regionId);
    } else if (field instanceof HTMLSelectElement) {
      const option = Array.from(field.options).find(
        candidate =>
          candidate.value === address.region ||
          candidate.text === address.region ||
          Number(candidate.value) === address.regionId,
      );
      if (!option) {
        return;
      }
      field.value = option.value;
    } else {
      field.value = ADDRESS_PARTS.filter(([className]) =>
        field.classList.contains(className),
      )
        .map(([, part]) => address[part])
        .join('');
    }
    field.dispatchEvent(new Event('change', {bubbles: true}));
  }
}

Enhance.register('postal-jp', {
  init: element => new PostalJp(element),
  refresh: (_element, instance) => {
    (instance as PostalJp).resetBaseline();
  },
  destroy: (_element, instance) => {
    (instance as PostalJp).destroy();
  },
});
