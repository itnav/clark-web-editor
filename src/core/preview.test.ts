// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PREVIEW_RUNTIME } from './preview-runtime.ts';
import {
  buildPreviewDocument,
  EXTERNAL_BLOCKED_MESSAGE,
  MISSING_URL,
  PREVIEW_CSP,
} from './preview.ts';
import { type Project } from './project.ts';

/**
 * テスト用のプロジェクトを作る。
 *
 * @param files - パス → 中身
 */
function project(files: Record<string, string | Uint8Array>): Project {
  return { files: new Map(Object.entries(files)), folders: new Set() };
}

/**
 * data: URL の中身を文字に戻す。
 *
 * @param url - data: URL
 */
function decodeDataUrl(url: string | null | undefined): string {
  const match = /^data:[^;,]+(?:;charset=utf-8)?;base64,([^#]*)/u.exec(
    url ?? '',
  );
  if (!match?.[1]) {
    throw new Error(`data URL ではありません: ${url}`);
  }
  return new TextDecoder().decode(
    Uint8Array.from(atob(match[1]), (c) => c.codePointAt(0) ?? 0),
  );
}

/**
 * HTML を DOM にする。
 *
 * @param html - HTML
 */
function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/**
 * テスト。
 */
describe('buildPreviewDocument', () => {
  it('./css/style.css と script.js を中身に置き換える', () => {
    const result = buildPreviewDocument(
      project({
        'css/style.css': 'h1 { color: red; }',
        'index.html':
          '<!DOCTYPE html><html><head><link rel="stylesheet" href="./css/style.css"></head><body><script src="script.js"></script></body></html>',
        'script.js': 'console.log(1 + 1);',
      }),
      'index.html',
      '/* runtime */',
    );
    expect(result.warnings).toEqual([]);
    expect(result.html.startsWith('<!DOCTYPE html>')).toBe(true);
    const document_ = parse(result.html);
    expect(
      decodeDataUrl(document_.querySelector('link')?.getAttribute('href')),
    ).toContain('h1 { color: red; }');
    const script = document_.querySelector<HTMLScriptElement>(
      'script[data-preview-src]',
    );
    expect(script?.dataset.previewSrc).toBe('script.js');
    expect(decodeDataUrl(script?.getAttribute('src'))).toContain(
      'console.log(1 + 1);',
    );
    expect(document_.head.querySelector('script')?.textContent).toBe(
      '/* runtime */',
    );
  });

  it('パスを間違えると読み込まれず、ヒントつきの警告が出る', () => {
    const result = buildPreviewDocument(
      project({
        'css/style.css': 'h1 { color: red; }',
        'index.html': '<link rel="stylesheet" href="style.css"><h1>a</h1>',
      }),
      'index.html',
      '',
    );
    expect(parse(result.html).querySelector('link')?.getAttribute('href')).toBe(
      MISSING_URL,
    );
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.path).toBe('style.css');
    expect(result.warnings[0]?.message).toContain('"./css/style.css"');
  });

  it('大文字・小文字の違いは別のファイル（ヒントで教える）', () => {
    const result = buildPreviewDocument(
      project({
        'Style.css': '',
        'index.html': '<link rel="stylesheet" href="style.css">',
      }),
      'index.html',
      '',
    );
    expect(result.warnings[0]?.message).toContain('大文字と小文字');
  });

  it('サブフォルダの HTML からは ../ でさかのぼる', () => {
    const files = {
      'css/style.css': 'p{}',
      'pages/about.html':
        '<link rel="stylesheet" href="../css/style.css"><link rel="stylesheet" href="css/style.css">',
    };
    const result = buildPreviewDocument(project(files), 'pages/about.html', '');
    const links = parse(result.html).querySelectorAll('link');
    expect(links[0]?.getAttribute('href')).toMatch(/^data:text\/css/u);
    expect(links[1]?.getAttribute('href')).toBe(MISSING_URL);
    expect(result.warnings[0]?.path).toBe('pages/css/style.css');
  });

  it('CSS の中の url() は CSS ファイルの場所から解決する', () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    const result = buildPreviewDocument(
      project({
        'css/style.css':
          'body { background: url("../images/bg.png"); } h1 { background: url(bg.png); }',
        'images/bg.png': png,
        'index.html': '<link rel="stylesheet" href="css/style.css">',
      }),
      'index.html',
      '',
    );
    const css = decodeDataUrl(
      parse(result.html).querySelector('link')?.getAttribute('href'),
    );
    expect(css).toContain('url("data:image/png;base64,iVBORw==")');
    expect(css).toContain(`url("${MISSING_URL}")`);
    expect(result.warnings[0]?.message).toContain('css/style.css の "bg.png"');
  });

  it('@import をたどる（輪になっていても止まる）', () => {
    const result = buildPreviewDocument(
      project({
        'a.css': '@import "b.css"; .a{}',
        'b.css': '@import "a.css"; .b{}',
        'index.html': '<link rel="stylesheet" href="a.css">',
      }),
      'index.html',
      '',
    );
    const a = decodeDataUrl(
      parse(result.html).querySelector('link')?.getAttribute('href'),
    );
    expect(a).toContain('.a{}');
    const b = decodeDataUrl(/@import "([^"]+)"/u.exec(a)?.[1]);
    expect(b).toContain('.b{}');
  });

  it('img・style 属性・<style> も置き換え、外部の URL はそのまま', () => {
    const result = buildPreviewDocument(
      project({
        'images/cat.png': new Uint8Array([1, 2, 3]),
        'index.html':
          '<style>h1{background:url(images/cat.png)}</style><img src="images/cat.png"><div style="background-image:url(\'images/cat.png\')"></div><img src="https://example.com/a.png"><a href="about.html">a</a>',
      }),
      'index.html',
      '',
    );
    const document_ = parse(result.html);
    const images = document_.querySelectorAll('img');
    expect(images[0]?.getAttribute('src')).toBe('data:image/png;base64,AQID');
    expect(images[1]?.getAttribute('src')).toBe('https://example.com/a.png');
    expect(document_.querySelector('style')?.textContent).toContain(
      'data:image/png;base64,AQID',
    );
    expect(document_.querySelector('div')?.getAttribute('style')).toContain(
      'data:image/png;base64,AQID',
    );
    expect(document_.querySelector('a')?.getAttribute('href')).toBe(
      'about.html',
    );
    expect(result.warnings).toEqual([]);
  });

  it('ない HTML を開くと 404 のページ', () => {
    const result = buildPreviewDocument(project({}), 'about.html', '');
    expect(result.html).toContain('404');
    expect(result.warnings).toHaveLength(1);
  });

  it('日本語の中身も文字化けしない', () => {
    const result = buildPreviewDocument(
      project({
        'index.html': '<script src="s.js"></script>',
        's.js': 'alert("こんにちは")',
      }),
      'index.html',
      '',
    );
    expect(
      decodeDataUrl(
        parse(result.html).querySelector('script[src]')?.getAttribute('src'),
      ),
    ).toContain('こんにちは');
  });
});

describe('外部のサイトからの読み込み（CSP）', () => {
  it('いちばん最初に CSP を付け、外部を許さず data: だけ許す', () => {
    const result = buildPreviewDocument(
      project({
        'index.html':
          '<head><meta charset="UTF-8"><link rel="stylesheet" href="https://example.com/a.css"></head><body><img src="https://example.com/cat.png"></body>',
      }),
      'index.html',
      'RUNTIME',
    );
    const head = parse(result.html).head;
    const meta = head.firstElementChild;
    expect(meta?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
    expect(meta?.getAttribute('content')).toBe(PREVIEW_CSP);
    expect(meta?.nextElementSibling?.textContent).toBe('RUNTIME');
    expect(PREVIEW_CSP).toContain("default-src 'none'");
    expect(PREVIEW_CSP).toContain('img-src data: blob:');
    expect(PREVIEW_CSP).not.toMatch(/https?:|\*/u);
    // 外部の参照は、そのまま残して CSP で止める（コンソールにはランタイムが知らせる）
    expect(result.html).toContain('https://example.com/cat.png');
  });

  it('404 のページにも付ける', () => {
    const result = buildPreviewDocument(project({}), 'nothing.html', '');
    expect(result.html).toContain(PREVIEW_CSP);
  });

  it('止めたことを知らせる文がランタイムに入っている', () => {
    expect(PREVIEW_RUNTIME).toContain('securitypolicyviolation');
    expect(PREVIEW_RUNTIME).toContain(EXTERNAL_BLOCKED_MESSAGE);
    expect(EXTERNAL_BLOCKED_MESSAGE).toBe(
      'このエディターでは外部のサイトから読み込めません。画像は「画像などを追加」でファイルとして入れてください',
    );
  });
});
