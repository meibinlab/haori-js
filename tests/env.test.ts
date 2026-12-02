/**
 * @fileoverview 環境検出（接頭辞・開発モード）のテスト。
 *
 * 期待値の根拠は仕様「環境検出」。demo にするホストの指定は
 * 仕様「demo にするホストの指定」。
 */
import Dev from '../src/dev';
import Env from '../src/env';
import Haori from '../src/haori';

describe('環境から開発モードを検出します', () => {
  beforeEach(() => {
    Dev.set(false);
    Env.setRuntime('embedded');
    document.querySelectorAll('script').forEach(script => script.remove());
    Object.defineProperty(window, 'location', {
      value: new URL('http://test.com'),
      writable: true,
    });
  });

  it('runtime の既定値は embedded です', () => {
    expect(Env.runtime).toBe('embedded');
  });

  it('runtime を demo に設定できます', () => {
    Env.setRuntime('demo');
    expect(Env.runtime).toBe('demo');
  });

  it('Haori.runtime は Env.runtime を参照します', () => {
    Env.setRuntime('demo');
    expect(Haori.runtime).toBe('demo');
  });

  it('Haori.setRuntime で Env.runtime を更新できます', () => {
    Haori.setRuntime('demo');
    expect(Env.runtime).toBe('demo');
  });

  it('data-runtime="demo"属性がある場合', () => {
    mockScriptWithAttribute('data-runtime', 'haori.js', 'demo');
    Env.detect();
    expect(Env.runtime).toBe('demo');
  });

  it('無効な data-runtime 属性は embedded に正規化される', () => {
    Env.setRuntime('demo');
    mockScriptWithAttribute('data-runtime', 'haori.js', 'invalid');
    Env.detect();
    expect(Env.runtime).toBe('embedded');
  });

  /**
   * scriptタグを追加します。
   *
   * @param attr scriptタグに設定する属性名
   * @param src scriptタグのsrc属性
   * @param value 属性の値（省略可能）
   */
  function mockScriptWithAttribute(
    attr: string,
    src: string,
    value?: string,
  ): void {
    const script = document.createElement('script');
    if (value !== undefined) {
      script.setAttribute(attr, value);
    } else {
      script.setAttribute(attr, '');
    }
    script.src = src;
    document.body.appendChild(script);
  }

  /**
   * ホスト名をモックします。
   *
   * @param hostname モックするホスト名
   */
  function mockHostname(hostname: string): void {
    Object.defineProperty(window, 'location', {
      value: {hostname: hostname, href: `http://${hostname}`},
      writable: true,
    });
  }

  it('data-dev属性がある場合', () => {
    mockScriptWithAttribute('data-dev', 'haori.js');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('data-prefix="hor"属性がある場合', () => {
    const script = document.createElement('script');
    script.setAttribute('data-prefix', 'hor');
    script.setAttribute('hor-dev', '');
    script.src = 'haori.js';
    document.body.appendChild(script);
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('hor-dev属性がある場合', () => {
    mockScriptWithAttribute('hor-dev', 'haori.js');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('localhostの場合', () => {
    mockHostname('localhost');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('127.0.0.1の場合', () => {
    mockHostname('127.0.0.1');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('::1の場合', () => {
    mockHostname('::1');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('*.localの場合', () => {
    mockHostname('test.local');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('*.localhostの場合', () => {
    mockHostname('test.localhost');
    Env.detect();
    expect(Dev.isEnabled()).toBe(true);
  });

  it('ローカルでないホスト名の場合', () => {
    mockHostname('test.app');
    Env.detect();
    expect(Dev.isEnabled()).toBe(false);
  });

  it('無関係なスクリプトの場合', () => {
    mockScriptWithAttribute('data-dev', 'other.js');
    Env.detect();
    expect(Dev.isEnabled()).toBe(false);
  });
});

describe('接頭辞の規則', () => {
  /**
   * `data-prefix` を持つ script を置いて環境を検出します。
   *
   * @param prefix `data-prefix` の値
   */
  function detectWithPrefix(prefix: string): void {
    document.querySelectorAll('script').forEach(script => script.remove());
    const script = document.createElement('script');
    script.setAttribute('data-prefix', prefix);
    script.src = 'haori.js';
    document.body.appendChild(script);
    Env.detect();
  }

  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      value: new URL('http://test.com'),
      writable: true,
    });
  });

  afterEach(() => {
    detectWithPrefix('data');
    document.querySelectorAll('script').forEach(script => script.remove());
    vi.restoreAllMocks();
  });

  it('ハイフンを含まない値は、末尾にハイフンを補って使う', () => {
    // 仕様「接頭辞の規則」の「末尾のハイフンは省略でき、省略した場合は補います」
    detectWithPrefix('hx');
    expect(Env.prefix).toBe('hx-');
  });

  it('末尾だけにハイフンを含む値は、そのまま使う', () => {
    // 仕様「接頭辞の規則」の「`hx`・`haori-` は使えます」
    detectWithPrefix('haori-');
    expect(Env.prefix).toBe('haori-');
  });

  it('途中にハイフンを含む値は、開発モードでなくてもエラーを記録して data- で動く', () => {
    // 仕様「接頭辞の規則」の「使えない値を書いた場合は、開発モードに限らず
    // `error` ログを出し、既定の `data-` で動きます」
    detectWithPrefix('hor');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    detectWithPrefix('data-haori');
    expect(Dev.isEnabled()).toBe(false);
    expect(Env.prefix).toBe('data-');
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('途中と末尾にハイフンを含む値も使えない', () => {
    // 仕様「接頭辞の規則」の「末尾を除いてハイフンを含められません」
    detectWithPrefix('hor');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    detectWithPrefix('data-x-');
    expect(Env.prefix).toBe('data-');
  });
});

describe('demo にするホストの指定', () => {
  beforeEach(() => {
    Env.setRuntime('embedded');
    document.querySelectorAll('script').forEach(script => script.remove());
  });

  /**
   * 開いたページの URL をモックします。
   *
   * @param url モックする URL
   */
  function mockLocation(url: string): void {
    Object.defineProperty(window, 'location', {
      value: new URL(url),
      writable: true,
    });
  }

  /**
   * haori のスクリプトタグを追加します。
   *
   * @param attributes 付ける属性
   */
  function addScript(attributes: Record<string, string>): void {
    const script = document.createElement('script');
    for (const [name, value] of Object.entries(attributes)) {
      script.setAttribute(name, value);
    }
    script.src = 'haori.js';
    document.body.appendChild(script);
  }

  // 仕様「demo にするホストの指定」の「どちらかと一致する項目があれば `demo`、
  // 1 つも無ければ `embedded` になります」と、ポートを書いた項目の規則。
  it.each([
    ['http://localhost:3000/', 'localhost:3000', 'demo'],
    ['http://localhost:8080/', 'localhost:3000', 'embedded'],
    ['http://app.example.com/', 'localhost:3000', 'embedded'],
    ['http://demo.example.com/', 'localhost:3000 demo.example.com', 'demo'],
  ])('%s で値が「%s」なら %s', (url, hosts, expected) => {
    mockLocation(url);
    addScript({'data-runtime': 'demo', 'data-runtime-demo-hosts': hosts});
    Env.detect();
    expect(Env.runtime).toBe(expected);
  });

  // 同節の「ポートを書かない項目（`localhost`）は、どのポートにも一致します」。
  it.each(['http://localhost:3000/', 'http://localhost/'])(
    'ポートを書かない項目は %s に一致します',
    url => {
      mockLocation(url);
      addScript({
        'data-runtime': 'demo',
        'data-runtime-demo-hosts': 'localhost',
      });
      Env.detect();
      expect(Env.runtime).toBe('demo');
    },
  );

  // 同節の「IPv6 アドレスは角括弧で囲んで書きます」。
  it.each(['[::1]', '[::1]:3000'])('IPv6 の項目「%s」に一致します', hosts => {
    mockLocation('http://[::1]:3000/');
    addScript({'data-runtime': 'demo', 'data-runtime-demo-hosts': hosts});
    Env.detect();
    expect(Env.runtime).toBe('demo');
  });

  // 同節の「大文字・小文字は区別しません」。
  it('大文字で書いた項目にも一致します', () => {
    mockLocation('http://localhost:3000/');
    addScript({
      'data-runtime': 'demo',
      'data-runtime-demo-hosts': 'LocalHost:3000',
    });
    Env.detect();
    expect(Env.runtime).toBe('demo');
  });

  // 同節の「改行やタブも区切りになります」。
  it('改行で区切った項目にも一致します', () => {
    mockLocation('http://demo.example.com/');
    addScript({
      'data-runtime': 'demo',
      'data-runtime-demo-hosts': '\n  localhost:3000\n\tdemo.example.com\n',
    });
    Env.detect();
    expect(Env.runtime).toBe('demo');
  });

  // 同節の「値が空（空白だけ）の場合は、一致する項目が無いので `embedded` になります」。
  it.each(['', '   '])('値が「%s」なら embedded です', hosts => {
    mockLocation('http://localhost:3000/');
    addScript({'data-runtime': 'demo', 'data-runtime-demo-hosts': hosts});
    Env.detect();
    expect(Env.runtime).toBe('embedded');
  });

  // 同節の同じ記述。file: で開くとホストが空文字になりますが、空の値は一致しません。
  it.each(['', '   '])('file: で開いて値が「%s」なら embedded です', hosts => {
    mockLocation('file:///index.html');
    addScript({'data-runtime': 'demo', 'data-runtime-demo-hosts': hosts});
    Env.detect();
    expect(Env.runtime).toBe('embedded');
  });

  // 同節の「`data-runtime="demo"` が無い場合（`embedded`・無効な値・属性なし）は、
  // この属性を無視します」。
  it.each([
    [{'data-runtime': 'embedded'}, 'embedded'],
    [{'data-runtime': 'invalid'}, 'embedded'],
    [{}, 'embedded'],
  ])('data-runtime が %o なら一致しても %s です', (attributes, expected) => {
    mockLocation('http://localhost:3000/');
    addScript({...attributes, 'data-runtime-demo-hosts': 'localhost:3000'});
    Env.detect();
    expect(Env.runtime).toBe(expected);
  });

  // 同節の「`data-runtime` と同じく、属性名は…接頭辞…に従いません」。
  it('data-prefix を変えても data-runtime-demo-hosts で判定します', () => {
    mockLocation('http://app.example.com/');
    addScript({
      'data-prefix': 'hor',
      'data-runtime': 'demo',
      'data-runtime-demo-hosts': 'localhost:3000',
    });
    Env.detect();
    expect(Env.runtime).toBe('embedded');
  });

  // 仕様「demo ランタイムでの通信の正規化」の「対象は `data-runtime="demo"` の
  // ときだけです」。属性が無ければ、これまでどおり demo のままです。
  it('data-runtime-demo-hosts が無ければホストによらず demo です', () => {
    mockLocation('http://app.example.com/');
    addScript({'data-runtime': 'demo'});
    Env.detect();
    expect(Env.runtime).toBe('demo');
  });

  // 仕様「demo にするホストの指定」の「読み込み後に `Haori.setRuntime()` を
  // 呼べば、そちらが優先されます」。
  it('判定の後に Haori.setRuntime を呼べばそちらになります', () => {
    mockLocation('http://app.example.com/');
    addScript({'data-runtime': 'demo', 'data-runtime-demo-hosts': 'localhost'});
    Env.detect();
    Haori.setRuntime('demo');
    expect(Env.runtime).toBe('demo');
  });
});
