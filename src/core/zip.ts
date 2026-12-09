import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { isTextPath } from './path.ts';
import { validateName, type FileContent, type Project } from './project.ts';

/**
 * ZIP への書き出しと、ZIP からの読み込み（提出・持ち帰り用）。
 */

/**
 * プロジェクトを ZIP にする。空のフォルダもフォルダとして入れる。
 *
 * @param   project - プロジェクト
 *
 * @returns         ZIP のバイト列
 */
export function exportZip(project: Project): Uint8Array {
  const entries: Zippable = {};
  for (const folder of project.folders) {
    entries[`${folder}/`] = new Uint8Array(0);
  }
  for (const [path, content] of project.files) {
    entries[path] = typeof content === 'string' ? strToU8(content) : content;
  }
  return zipSync(entries, { level: 6 });
}

/**
 * 読み込みで無視するもの（Mac が勝手に入れるファイルなど）。
 *
 * @param path - パス
 */
function isJunk(path: string): boolean {
  return (
    path.startsWith('__MACOSX/') ||
    path.split('/').some((part) => part === '.DS_Store' || part === 'Thumbs.db')
  );
}

/**
 * ZIP を読み込んでプロジェクトにする。 すべてが1つのフォルダに入っていて、そのフォルダの外に index.html がないときは、そのフォルダを外す （「my-site/index.html」のような ZIP もそのまま使えるように）。
 *
 * @param   bytes - ZIP のバイト列
 *
 * @returns       プロジェクト
 */
export function importZip(bytes: Uint8Array): Project {
  const raw = unzipSync(bytes);
  let paths = Object.keys(raw).filter((path) => !isJunk(path));
  if (paths.length === 0) {
    throw new Error('ZIP の中にファイルがありません。');
  }

  const tops = new Set(paths.map((path) => path.split('/')[0]));
  const [onlyTop] = tops;
  let prefix = '';
  if (
    tops.size === 1 &&
    onlyTop !== undefined &&
    paths.every((path) => path.startsWith(`${onlyTop}/`))
  ) {
    prefix = `${onlyTop}/`;
  }
  paths = paths.filter((path) => path !== prefix);

  const project: Project = { files: new Map(), folders: new Set() };
  for (const zipPath of paths) {
    const data = raw[zipPath];
    const isFolder = zipPath.endsWith('/');
    const path = zipPath.slice(prefix.length).replace(/\/$/u, '');
    const parts = path.split('/');
    if (path === '' || parts.some((part) => validateName(part) !== null)) {
      continue;
    }
    for (let index = 1; index < parts.length; index += 1) {
      project.folders.add(parts.slice(0, index).join('/'));
    }
    if (isFolder) {
      project.folders.add(path);
    } else if (data) {
      const content: FileContent = isTextPath(path)
        ? strFromU8(data).replace(/^\uFEFF/u, '')
        : data;
      project.files.set(path, content);
    }
  }
  if (project.files.size === 0) {
    throw new Error('ZIP の中に使えるファイルがありません。');
  }
  return project;
}

/**
 * 2桁にそろえる。
 *
 * @param   value - 数
 *
 * @returns       2桁の文字列
 */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * 書き出す ZIP のファイル名（例：my-site-20261209-1030.zip）。
 *
 * @param   date - 日時
 *
 * @returns      ファイル名
 */
export function zipFileName(date: Date = new Date()): string {
  return `my-site-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.zip`;
}
