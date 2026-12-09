import {
  basename,
  extname,
  mimeType,
  relativePath,
  resolveRef,
} from './path.ts';
import { type Project } from './project.ts';

/**
 * プレビュー用の HTML を組み立てる。
 *
 * 方式：HTML の中の相対パス（`style.css`・`./css/style.css`・`../` など）を本物の URL と同じ規則で解決し、 見つかったファイルは data: URL に置き換えて1つの HTML（iframe の srcdoc）にする。 Service Worker を使わないので、file:// で開いた1ファイル版でも同じように動く。
 *
 * 見つからないファイルは読み込まれないようにし（本物のサイトで 404 になるのと同じ）、警告を返す。
 */

/**
 * 見つからないファイルを指したときに置き換える URL（読み込みに必ず失敗し、通信もしない）。
 */
export const MISSING_URL = 'about:invalid';

/**
 * プレビューに付ける Content-Security-Policy。 外部のサイト（画像・CSS・JS・フォントなど）からは読み込めないようにし、data:（エディター内のファイルを置き換えたもの）と、ページの中に書いたものだけを許す。
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src data: 'unsafe-inline' 'unsafe-eval'",
  "style-src data: 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  'connect-src data: blob:',
  'frame-src data:',
  'object-src data:',
  'worker-src data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/**
 * 外部から読み込もうとしたときに、コンソールに出す文。
 */
export const EXTERNAL_BLOCKED_MESSAGE =
  'このエディターでは外部のサイトから読み込めません。画像は「画像などを追加」でファイルとして入れてください';

/**
 * プレビューに表示する警告。
 */
export interface PreviewWarning {
  /**
   * 参照を書いたファイル
   */
  file: string;
  /**
   * 解決しようとしたパス
   */
  path: string;
  /**
   * 書かれていた参照
   */
  ref: string;
  /**
   * 画面に出す文（ヒントつき）
   */
  message: string;
}

/**
 * プレビューの組み立て結果。
 */
export interface PreviewDocument {
  html: string;
  warnings: PreviewWarning[];
}

/**
 * UTF-8 の文字列またはバイト列を base64 にする。
 *
 * @param   data - 中身
 *
 * @returns      base64 文字列
 */
function toBase64(data: string | Uint8Array): string {
  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let binary = '';
  const chunk = 0x80_00;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCodePoint(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * data: URL を作る。
 *
 * @param   mime - MIME タイプ
 * @param   data - 中身
 *
 * @returns      data: URL
 */
export function toDataUrl(mime: string, data: string | Uint8Array): string {
  const charset = typeof data === 'string' ? ';charset=utf-8' : '';
  return `data:${mime}${charset};base64,${toBase64(data)}`;
}

/**
 * プレビュー用に参照を data: URL へ置き換える係。CSS は1回の組み立ての中で使い回す。
 */
class PreviewBuilder {
  readonly warnings: PreviewWarning[] = [];
  private readonly cssCache = new Map<string, string>();
  private readonly cssInProgress = new Set<string>();

  constructor(private readonly project: Project) {}

  /**
   * 参照を data: URL に置き換える。外部はそのまま、見つからなければ MISSING_URL。
   *
   * @param   fromFile - 参照を書いたファイル
   * @param   ref      - 書かれた参照
   *
   * @returns          置き換え後の URL
   */
  rewrite(fromFile: string, ref: string): string {
    const resolved = resolveRef(fromFile, ref);
    if (resolved.kind === 'external') {
      return ref;
    }
    const content = this.project.files.get(resolved.path);
    if (content === undefined) {
      this.warnMissing(fromFile, ref, resolved.path);
      return MISSING_URL;
    }
    if (extname(resolved.path) === 'css' && typeof content === 'string') {
      return this.cssDataUrl(resolved.path, content);
    }
    if (
      ['js', 'mjs'].includes(extname(resolved.path)) &&
      typeof content === 'string'
    ) {
      // エラーの行番号にファイル名を出すため sourceURL を付ける
      return toDataUrl(
        'text/javascript',
        `${content}\n//# sourceURL=${encodeURI(resolved.path)}\n`,
      );
    }
    return toDataUrl(mimeType(resolved.path), content) + resolved.hash;
  }

  /**
   * CSS の中の url() と @import を、その CSS ファイルの場所から解決して置き換える。
   *
   * @param   fromFile - CSS を書いたファイル（HTML の style なら HTML のパス）
   * @param   css      - CSS
   *
   * @returns          置き換え後の CSS
   */
  rewriteCss(fromFile: string, css: string): string {
    return css
      .replaceAll(
        /@import\s+(["'])([^"']+)\1/gu,
        (_match, quote: string, ref: string) =>
          `@import ${quote}${this.rewrite(fromFile, ref)}${quote}`,
      )
      .replaceAll(
        /url\(\s*(["']?)([^"')]+)\1\s*\)/gu,
        (match, quote: string, ref: string) => {
          if (ref.startsWith('data:')) {
            return match;
          }
          return `url(${quote || '"'}${this.rewrite(fromFile, ref)}${quote || '"'})`;
        },
      );
  }

  private cssDataUrl(path: string, css: string): string {
    const cached = this.cssCache.get(path);
    if (cached) {
      return cached;
    }
    if (this.cssInProgress.has(path)) {
      // @import が輪になっているときは空にする（無限ループを防ぐ）
      return toDataUrl('text/css', '');
    }
    this.cssInProgress.add(path);
    const url = toDataUrl(
      'text/css',
      `${this.rewriteCss(path, css)}\n/*# sourceURL=${encodeURI(path)} */\n`,
    );
    this.cssInProgress.delete(path);
    this.cssCache.set(path, url);
    return url;
  }

  private warnMissing(fromFile: string, ref: string, path: string): void {
    let hint = '';
    const lower = path.toLowerCase();
    const allPaths = [...this.project.files.keys()];
    const sameIgnoringCase = allPaths.find(
      (candidate) => candidate.toLowerCase() === lower,
    );
    const sameName = allPaths.filter(
      (candidate) => basename(candidate).toLowerCase() === basename(lower),
    );
    if (sameIgnoringCase) {
      hint = `大文字と小文字は区別されます。「${sameIgnoringCase}」のことなら、${fromFile} からは "${relativePath(fromFile, sameIgnoringCase)}" と書きます。`;
    } else if (sameName.length > 0 && sameName[0] !== undefined) {
      hint = `「${sameName[0]}」のことなら、${fromFile} からは "${relativePath(fromFile, sameName[0])}" と書きます。`;
    }
    this.warnings.push({
      file: fromFile,
      path,
      ref,
      message: `${fromFile} の "${ref}" が見つからないので読み込まれませんでした（${path || '/'} というファイルはありません）。${hint}`,
    });
  }
}

/**
 * 置き換える対象（要素, 属性）。
 */
const URL_ATTRIBUTES: [selector: string, attribute: string][] = [
  ['link[href]', 'href'],
  ['script[src]', 'src'],
  ['img[src]', 'src'],
  ['source[src]', 'src'],
  ['video[src]', 'src'],
  ['video[poster]', 'poster'],
  ['audio[src]', 'src'],
  ['track[src]', 'src'],
  ['input[type="image"][src]', 'src'],
  ['embed[src]', 'src'],
  ['object[data]', 'data'],
];

/**
 * プレビュー用の HTML を組み立てる。
 *
 * @param   project       - プロジェクト
 * @param   htmlPath      - 表示する HTML ファイルのパス
 * @param   runtimeScript - いちばん最初に実行するスクリプト（コンソールの中継など）
 *
 * @returns               組み立てた HTML と警告
 */
export function buildPreviewDocument(
  project: Project,
  htmlPath: string,
  runtimeScript: string,
): PreviewDocument {
  const builder = new PreviewBuilder(project);
  const source = project.files.get(htmlPath);
  if (typeof source !== 'string') {
    return {
      html: notFoundPage(htmlPath, runtimeScript),
      warnings: [
        {
          file: htmlPath,
          path: htmlPath,
          ref: htmlPath,
          message: `${htmlPath} が見つかりません。`,
        },
      ],
    };
  }

  const document_ = new DOMParser().parseFromString(source, 'text/html');

  for (const [selector, attribute] of URL_ATTRIBUTES) {
    for (const element of document_.querySelectorAll(selector)) {
      const ref = element.getAttribute(attribute) ?? '';
      // <link rel="preconnect"> などファイルを読まないものはそのまま
      if (
        element.tagName === 'LINK' &&
        !/\b(?:stylesheet|icon|preload|modulepreload)\b/iu.test(
          element.getAttribute('rel') ?? '',
        )
      ) {
        continue;
      }
      element.setAttribute(attribute, builder.rewrite(htmlPath, ref));
      if (element instanceof HTMLScriptElement) {
        element.dataset.previewSrc = ref;
      }
    }
  }
  for (const element of document_.querySelectorAll(
    'img[srcset], source[srcset]',
  )) {
    const srcset = element.getAttribute('srcset') ?? '';
    element.setAttribute(
      'srcset',
      srcset
        .split(',')
        .map((part) => {
          const [ref = '', ...descriptor] = part.trim().split(/\s+/u);
          return [builder.rewrite(htmlPath, ref), ...descriptor].join(' ');
        })
        .join(', '),
    );
  }
  for (const element of document_.querySelectorAll('style')) {
    element.textContent = builder.rewriteCss(htmlPath, element.textContent);
  }
  for (const element of document_.querySelectorAll('[style]')) {
    element.setAttribute(
      'style',
      builder.rewriteCss(htmlPath, element.getAttribute('style') ?? ''),
    );
  }

  // いちばん最初に CSP、その次にコンソールの中継（読み込みが止められたことも知らせる）
  const runtime = document_.createElement('script');
  runtime.textContent = runtimeScript;
  document_.head.prepend(runtime);
  document_.head.prepend(cspMeta(document_));

  const doctype = document_.doctype ? '<!DOCTYPE html>\n' : '';
  return {
    html: doctype + document_.documentElement.outerHTML,
    warnings: builder.warnings,
  };
}

/**
 * ファイルがないときに出す、本物の 404 に似せたページ。
 *
 * @param   path          - 開こうとしたパス
 * @param   runtimeScript - 中継用スクリプト
 *
 * @returns               HTML
 */
function notFoundPage(path: string, runtimeScript: string): string {
  const escaped = path.replaceAll(
    /[&<>"]/gu,
    (character) => `&#${character.codePointAt(0)};`,
  );
  return `<!DOCTYPE html><html lang="ja"><head><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><meta charset="UTF-8"><script>${runtimeScript}</script></head><body style="font-family:sans-serif;padding:1rem"><h1>404 Not Found</h1><p>「${escaped}」というファイルはありません。</p></body></html>`;
}

/**
 * CSP の meta 要素を作る。
 *
 * @param   document_ - 組み立て中の文書
 *
 * @returns           meta 要素
 */
function cspMeta(document_: Document): HTMLMetaElement {
  const meta = document_.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = PREVIEW_CSP;
  return meta;
}
