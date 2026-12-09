import { basename, dirname, isInside, joinPath } from './path.ts';

/**
 * ファイルの中身。文字のファイルは string、画像などは Uint8Array。
 */
export type FileContent = string | Uint8Array;

/**
 * 生徒が作るサイト一式（仮想ファイルシステム）。
 */
export interface Project {
  /**
   * パス → 中身
   */
  files: Map<string, FileContent>;
  /**
   * フォルダのパス（中が空のフォルダも残すため、ファイルとは別に持つ）。
   */
  folders: Set<string>;
}

/**
 * ツリーに表示する1項目。
 */
export interface TreeEntry {
  depth: number;
  kind: 'file' | 'folder';
  name: string;
  path: string;
}

/**
 * 操作できないときのエラー（メッセージはそのまま画面に出す）。
 */
export class ProjectError extends Error {
  override name = 'ProjectError';
}

/**
 * 最初の index.html。
 */
const DEFAULT_INDEX_HTML = `<!DOCTYPE html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>はじめてのページ</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <h1>こんにちは</h1>

    <script src="script.js"></script>
  </body>
</html>
`;

/**
 * 最初の style.css。
 */
const DEFAULT_STYLE_CSS = `/* ここに CSS を書きます */
`;

/**
 * 最初の script.js。
 */
const DEFAULT_SCRIPT_JS = `// ここに JavaScript を書きます
`;

/**
 * 最初の状態（index.html・style.css・script.js の3つ）を作る。
 *
 * @returns 新しいプロジェクト
 */
export function createDefaultProject(): Project {
  return {
    files: new Map<string, FileContent>([
      ['index.html', DEFAULT_INDEX_HTML],
      ['style.css', DEFAULT_STYLE_CSS],
      ['script.js', DEFAULT_SCRIPT_JS],
    ]),
    folders: new Set(),
  };
}

/**
 * 名前に使えない文字（Windows でも ZIP を開けるように）。
 */
const FORBIDDEN_CHARACTERS = /[/\\:*?"<>|]/u;

/**
 * ファイル名・フォルダ名として使えるか調べる。
 *
 * @param   name - 名前
 *
 * @returns      使えなければ理由（日本語）、使えれば null
 */
export function validateName(name: string): string | null {
  if (name.trim() === '') {
    return '名前を入力してください。';
  }
  if (name !== name.trim()) {
    return '名前の最初と最後に空白は使えません。';
  }
  if (name === '.' || name === '..') {
    return '「.」「..」は名前に使えません。';
  }
  if (FORBIDDEN_CHARACTERS.test(name)) {
    return String.raw`名前に / \ : * ? " < > | は使えません。`;
  }
  return null;
}

/**
 * そのパスにファイルかフォルダがあるか。
 *
 * @param   project - プロジェクト
 * @param   path    - パス
 *
 * @returns         あれば true
 */
export function exists(project: Project, path: string): boolean {
  return project.files.has(path) || project.folders.has(path);
}

/**
 * 親フォルダをすべてフォルダ一覧に入れる。
 *
 * @param project - プロジェクト
 * @param path    - パス
 */
function ensureParentFolders(project: Project, path: string): void {
  let folder = dirname(path);
  while (folder !== '') {
    project.folders.add(folder);
    folder = dirname(folder);
  }
}

/**
 * 作れるか調べ、作るパスを返す。作れなければ ProjectError。
 *
 * @param project - プロジェクト
 * @param folder  - フォルダのパス
 * @param name    - 名前
 */
function assertCanCreate(
  project: Project,
  folder: string,
  name: string,
): string {
  const problem = validateName(name);
  if (problem) {
    throw new ProjectError(problem);
  }
  if (folder !== '' && !project.folders.has(folder)) {
    throw new ProjectError(`フォルダ「${folder}」が見つかりません。`);
  }
  const path = joinPath(folder, name);
  if (exists(project, path)) {
    throw new ProjectError(
      `「${path}」はもうあります。別の名前にしてください。`,
    );
  }
  return path;
}

/**
 * ファイルを作る。
 *
 * @param   project - プロジェクト
 * @param   folder  - 作る場所（ルートは `''`）
 * @param   name    - ファイル名
 * @param   content - 中身
 *
 * @returns         作ったファイルのパス
 */
export function createFile(
  project: Project,
  folder: string,
  name: string,
  content: FileContent = '',
): string {
  const path = assertCanCreate(project, folder, name);
  project.files.set(path, content);
  return path;
}

/**
 * フォルダを作る。
 *
 * @param   project - プロジェクト
 * @param   folder  - 作る場所（ルートは `''`）
 * @param   name    - フォルダ名
 *
 * @returns         作ったフォルダのパス
 */
export function createFolder(
  project: Project,
  folder: string,
  name: string,
): string {
  const path = assertCanCreate(project, folder, name);
  project.folders.add(path);
  return path;
}

/**
 * ファイルの中身を書き換える（なければ作る）。
 *
 * @param project - プロジェクト
 * @param path    - パス
 * @param content - 中身
 */
export function writeFile(
  project: Project,
  path: string,
  content: FileContent,
): void {
  if (project.folders.has(path)) {
    throw new ProjectError(`「${path}」はフォルダです。`);
  }
  ensureParentFolders(project, path);
  project.files.set(path, content);
}

/**
 * パスの付け替え（名前変更・移動）の結果。
 */
export interface Relocation {
  /**
   * 移ったファイルのパスの対応（古い → 新しい）
   */
  moved: Map<string, string>;
  /**
   * 新しいパス
   */
  newPath: string;
}

/**
 * ファイルかフォルダ（中身ごと）を newPath に付け替える。調べるのは呼ぶ側。
 *
 * @param   project - プロジェクト
 * @param   path    - 今のパス
 * @param   newPath - 新しいパス
 *
 * @returns         付け替えの結果
 */
function relocate(project: Project, path: string, newPath: string): Relocation {
  const moved = new Map<string, string>();
  const move = (oldPath: string): string =>
    newPath + oldPath.slice(path.length);

  if (project.files.has(path)) {
    project.files.set(newPath, project.files.get(path) ?? '');
    project.files.delete(path);
    moved.set(path, newPath);
    return { moved, newPath };
  }

  for (const folder of project.folders) {
    if (folder === path || isInside(folder, path)) {
      project.folders.delete(folder);
      project.folders.add(move(folder));
    }
  }
  for (const [filePath, content] of project.files) {
    if (isInside(filePath, path)) {
      project.files.delete(filePath);
      project.files.set(move(filePath), content);
      moved.set(filePath, move(filePath));
    }
  }
  return { moved, newPath };
}

/**
 * ファイルかフォルダの名前を変える。フォルダなら中身ごと移る。
 *
 * @param   project - プロジェクト
 * @param   path    - 今のパス
 * @param   newName - 新しい名前
 *
 * @returns         新しいパスと、移ったパスの対応（古い → 新しい）
 */
export function rename(
  project: Project,
  path: string,
  newName: string,
): Relocation {
  if (!exists(project, path)) {
    throw new ProjectError(`「${path}」が見つかりません。`);
  }
  if (basename(path) === newName) {
    return { moved: new Map(), newPath: path };
  }
  const newPath = assertCanCreate(project, dirname(path), newName);
  return relocate(project, path, newPath);
}

/**
 * フォルダの表示名（ルートは「いちばん上のフォルダ」）。
 *
 * @param   folder - フォルダのパス
 *
 * @returns        表示名
 */
export function folderLabel(folder: string): string {
  return folder === '' ? 'いちばん上のフォルダ' : `「${folder}」フォルダ`;
}

/**
 * ファイルかフォルダを、別のフォルダへ移せるか調べる。
 *
 * @param   project - プロジェクト
 * @param   path    - 移すもののパス
 * @param   folder  - 移動先のフォルダ（ルートは `''`）
 *
 * @returns         移せなければ理由（日本語）、移せれば null（今と同じ場所でも null）
 */
export function moveProblem(
  project: Project,
  path: string,
  folder: string,
): string | null {
  if (path === '' || !exists(project, path)) {
    return `「${path}」が見つかりません。`;
  }
  if (folder !== '' && !project.folders.has(folder)) {
    return `フォルダ「${folder}」が見つかりません。`;
  }
  if (dirname(path) === folder) {
    return null;
  }
  const isFolder = project.folders.has(path);
  if (isFolder && (folder === path || isInside(folder, path))) {
    return folder === path
      ? `フォルダ「${path}」を、そのフォルダ自身の中には移動できません。`
      : `フォルダ「${path}」を、その中にある「${folder}」には移動できません。`;
  }
  const newPath = joinPath(folder, basename(path));
  if (exists(project, newPath)) {
    return `${folderLabel(folder)}には、同じ名前の「${basename(path)}」がもうあります。先にどちらかの名前を変えてください。`;
  }
  return null;
}

/**
 * ファイルかフォルダ（中身ごと）を、別のフォルダへ移す。 中に書かれたパス（`./css/style.css` など）は書き換えない（生徒が自分で直す）。
 *
 * @param   project - プロジェクト
 * @param   path    - 移すもののパス
 * @param   folder  - 移動先のフォルダ（ルートは `''`）
 *
 * @returns         新しいパスと、移ったパスの対応（古い → 新しい）。今と同じ場所なら moved は空
 */
export function move(
  project: Project,
  path: string,
  folder: string,
): Relocation {
  const problem = moveProblem(project, path, folder);
  if (problem) {
    throw new ProjectError(problem);
  }
  if (dirname(path) === folder) {
    return { moved: new Map(), newPath: path };
  }
  return relocate(project, path, joinPath(folder, basename(path)));
}

/**
 * ファイルかフォルダを消す。フォルダなら中身ごと消える。
 *
 * @param   project - プロジェクト
 * @param   path    - パス
 *
 * @returns         消えたファイルのパス
 */
export function remove(project: Project, path: string): string[] {
  if (!exists(project, path)) {
    throw new ProjectError(`「${path}」が見つかりません。`);
  }
  if (project.files.delete(path)) {
    return [path];
  }
  const removed: string[] = [];
  for (const folder of project.folders) {
    if (folder === path || isInside(folder, path)) {
      project.folders.delete(folder);
    }
  }
  for (const filePath of project.files.keys()) {
    if (isInside(filePath, path)) {
      project.files.delete(filePath);
      removed.push(filePath);
    }
  }
  return removed;
}

/**
 * 名前を日本語・数字の順で比べる。
 *
 * @param a - 比べるもの
 * @param b - 比べるもの
 */
function compareNames(a: string, b: string): number {
  return a.localeCompare(b, 'ja', { numeric: true });
}

/**
 * ツリー表示用に、フォルダを先・名前順で並べた一覧を作る。
 *
 * @param   project - プロジェクト
 *
 * @returns         表示順に並んだ項目
 */
export function listTree(project: Project): TreeEntry[] {
  const result: TreeEntry[] = [];
  const allFolders = new Set(project.folders);
  for (const path of project.files.keys()) {
    let folder = dirname(path);
    while (folder !== '') {
      allFolders.add(folder);
      folder = dirname(folder);
    }
  }
  const walk = (folder: string, depth: number): void => {
    const folders = [...allFolders]
      .filter((path) => dirname(path) === folder)
      .toSorted(compareNames);
    const files = [...project.files.keys()]
      .filter((path) => dirname(path) === folder)
      .toSorted(compareNames);
    for (const path of folders) {
      result.push({ depth, kind: 'folder', name: basename(path), path });
      walk(path, depth + 1);
    }
    for (const path of files) {
      result.push({ depth, kind: 'file', name: basename(path), path });
    }
  };
  walk('', 0);
  return result;
}

/**
 * プロジェクトを複製する（保存や書き出し用）。
 *
 * @param   project - プロジェクト
 *
 * @returns         複製
 */
export function cloneProject(project: Project): Project {
  return { files: new Map(project.files), folders: new Set(project.folders) };
}
