/**
 * 仮想ファイルシステムのパス操作。
 *
 * パスはプロジェクトのルートからの相対パスで、先頭に `/` を付けない（例：`css/style.css`）。 ルートフォルダそのものは空文字列 `''` で表す。
 */

/**
 * 相対パスを解決するときに使う架空のオリジン。実際には通信しない。
 */
const VIRTUAL_ORIGIN = 'http://project.invalid';

/**
 * パスの親フォルダを返す。ルート直下なら `''`。
 *
 * @param   path - パス
 *
 * @returns      親フォルダのパス
 */
export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/**
 * パスの最後の名前（ファイル名・フォルダ名）を返す。
 *
 * @param   path - パス
 *
 * @returns      名前
 */
export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * フォルダと名前をつないでパスにする。
 *
 * @param   folder - フォルダのパス（ルートは `''`）
 * @param   name   - 名前
 *
 * @returns        パス
 */
export function joinPath(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

/**
 * 拡張子を小文字で返す（ドットなし）。拡張子がなければ `''`。
 *
 * @param   path - パス
 *
 * @returns      拡張子
 */
export function extname(path: string): string {
  const name = basename(path);
  const index = name.lastIndexOf('.');
  return index <= 0 ? '' : name.slice(index + 1).toLowerCase();
}

/**
 * `child` が `folder` の中（子孫）にあるか。
 *
 * @param   child  - 調べるパス
 * @param   folder - フォルダのパス
 *
 * @returns        中にあれば true
 */
export function isInside(child: string, folder: string): boolean {
  return folder === '' ? child !== '' : child.startsWith(`${folder}/`);
}

/**
 * 参照の解決結果。
 */
export type ResolvedRef =
  | { kind: 'external' }
  | { kind: 'local'; path: string; hash: string };

/**
 * HTML や CSS の中に書かれた参照（`./css/style.css` など）を、本物の Web サーバーと同じ規則で解決する。
 *
 * - `http:` `https:` `data:` `mailto:` などスキーム付き、`//example.com` は外部（external）
 * - `#top` のようにハッシュだけのものも外部扱い（ファイルを指さない）
 * - `/css/style.css` のような `/` 始まりはプロジェクトのルートから
 * - `../` でルートより上には行けない（本物の URL と同じくルートで止まる）
 * - `?` 以降は無視する
 *
 * @param   fromFile - 参照を書いたファイルのパス（例：`index.html`）
 * @param   ref      - 書かれた参照
 *
 * @returns          解決結果
 */
export function resolveRef(fromFile: string, ref: string): ResolvedRef {
  const trimmed = ref.trim();
  if (trimmed === '' || trimmed.startsWith('#')) {
    return { kind: 'external' };
  }
  let url: URL;
  try {
    url = new URL(trimmed, `${VIRTUAL_ORIGIN}/${fromFile}`);
  } catch {
    return { kind: 'external' };
  }
  if (url.origin !== VIRTUAL_ORIGIN) {
    return { kind: 'external' };
  }
  let path = url.pathname.slice(1);
  try {
    path = decodeURIComponent(path);
  } catch {
    // 不正な % エンコードはそのまま扱う
  }
  return { kind: 'local', path, hash: url.hash };
}

/**
 * `fromFile` から `toPath` を指す相対パスを作る（ヒント表示用）。
 *
 * @param   fromFile - 起点のファイル
 * @param   toPath   - 指したいファイル
 *
 * @returns          `./css/style.css` や `../images/cat.png` のような相対パス
 */
export function relativePath(fromFile: string, toPath: string): string {
  const fromParts = dirname(fromFile).split('/').filter(Boolean);
  const toParts = toPath.split('/');
  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length - 1 &&
    fromParts[common] === toParts[common]
  ) {
    common += 1;
  }
  const ups = fromParts.length - common;
  const rest = toParts.slice(common).join('/');
  return ups === 0 ? `./${rest}` : `${'../'.repeat(ups)}${rest}`;
}

/**
 * 拡張子 → MIME タイプ。
 */
const MIME_TYPES: Record<string, string> = {
  avif: 'image/avif',
  css: 'text/css',
  csv: 'text/csv',
  gif: 'image/gif',
  htm: 'text/html',
  html: 'text/html',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  js: 'text/javascript',
  json: 'application/json',
  md: 'text/markdown',
  mjs: 'text/javascript',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  otf: 'font/otf',
  png: 'image/png',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  txt: 'text/plain',
  wav: 'audio/wav',
  webm: 'video/webm',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  xml: 'application/xml',
};

/**
 * 拡張子から MIME タイプを返す。
 *
 * @param   path - パス
 *
 * @returns      MIME タイプ
 */
export function mimeType(path: string): string {
  return MIME_TYPES[extname(path)] ?? 'application/octet-stream';
}

/**
 * エディターで編集する（文字の）拡張子。
 */
const TEXT_EXTENSIONS = new Set([
  'css',
  'csv',
  'htm',
  'html',
  'js',
  'json',
  'md',
  'mjs',
  'svg',
  'txt',
  'xml',
]);

/**
 * エディターで文字として編集できるファイルか。
 *
 * @param   path - パス
 *
 * @returns      文字のファイルなら true
 */
export function isTextPath(path: string): boolean {
  return TEXT_EXTENSIONS.has(extname(path)) || extname(path) === '';
}
