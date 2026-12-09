import {
  cursorCharLeft,
  cursorCharRight,
  redo,
  undo,
} from '@codemirror/commands';
import {
  dirname,
  extname,
  isTextPath,
  mimeType,
  resolveRef,
} from '../core/path.ts';
import { PREVIEW_RUNTIME } from '../core/preview-runtime.ts';
import { buildPreviewDocument, toDataUrl } from '../core/preview.ts';
import {
  createDefaultProject,
  createFile,
  createFolder,
  exists,
  folderLabel,
  listTree,
  move,
  moveProblem,
  ProjectError,
  remove,
  rename,
  validateName,
  writeFile,
  type Project,
  type Relocation,
} from '../core/project.ts';
import { ProjectStorage } from '../core/storage.ts';
import { loadTheme, otherTheme, saveTheme, type Theme } from '../core/theme.ts';
import { exportZip, importZip, zipFileName } from '../core/zip.ts';
import { askName, choose, confirmAction } from './dialog.ts';
import { CodeEditor } from './editor.ts';
import { TreeDrag } from './tree-drag.ts';

/**
 * 狭い画面のタブ。
 */
type Tab = 'editor' | 'files' | 'preview';
/**
 * コンソールの種類。
 */
type ConsoleLevel = 'debug' | 'error' | 'info' | 'log' | 'warn';

/**
 * 入力が止まってからプレビューを作り直すまでの時間（ミリ秒）。
 */
const AUTO_REFRESH_DELAY = 800;
/**
 * 入力が止まってから保存するまでの時間（ミリ秒）。
 */
const SAVE_DELAY = 400;
/**
 * コンソールに残す行数の上限。
 */
const MAX_CONSOLE_ENTRIES = 300;

/**
 * 記号バーのボタン（表示, 入れる文字）。
 */
const SYMBOLS: [label: string, text: string][] = [
  ['<', '<'],
  ['>', '>'],
  ['/', '/'],
  ['"', '"'],
  ["'", "'"],
  ['=', '='],
  ['{', '{'],
  ['}', '}'],
  ['(', '('],
  [')', ')'],
  [';', ';'],
  [':', ':'],
  ['#', '#'],
  ['.', '.'],
  ['[', '['],
  [']', ']'],
  ['+', '+'],
];

/**
 * id で要素を取る（なければエラー）。
 *
 * @param id - 要素の id
 */
function element<T extends HTMLElement>(id: string): T {
  const found = document.querySelector<HTMLElement>(`#${id}`);
  if (!found) {
    throw new Error(`#${id} がありません`);
  }
  return found as T;
}

/**
 * タップ（クリック）で処理を呼ぶ。
 *
 * @param target  - 押す要素
 * @param handler - 押したときの処理
 */
function onTap(target: HTMLElement, handler: () => unknown): void {
  target.addEventListener('click', () => {
    void handler();
  });
}

/**
 * エディター全体。
 */
export class App {
  private readonly editor: CodeEditor;
  private openPath: string | null = null;
  private previewDirty = true;
  private previewPath = 'index.html';
  private previewTimer: ReturnType<typeof setTimeout> | undefined;
  private project: Project = createDefaultProject();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private selectedPath = '';
  private readonly storage = new ProjectStorage();
  private theme: Theme = loadTheme();

  private readonly dom = {
    autoRefresh: element<HTMLInputElement>('auto-refresh'),
    binaryView: element<HTMLDivElement>('binary-view'),
    console: element<HTMLElement>('console'),
    consoleCount: element<HTMLSpanElement>('console-count'),
    consoleList: element<HTMLOListElement>('console-list'),
    editorPath: element<HTMLSpanElement>('editor-path'),
    preview: element<HTMLIFrameElement>('preview'),
    previewLabel: element<HTMLSpanElement>('preview-label'),
    saveStatus: element<HTMLSpanElement>('save-status'),
    targetFolder: element<HTMLParagraphElement>('target-folder'),
    tree: element<HTMLUListElement>('tree'),
    uploadInput: element<HTMLInputElement>('upload-input'),
    zipInput: element<HTMLInputElement>('zip-input'),
  };

  constructor() {
    this.editor = new CodeEditor(element('editor-host'), (path, text) => {
      this.project.files.set(path, text);
      this.changed();
    });
  }

  /**
   * 保存してあるものを読み込んで始める。
   */
  async start(): Promise<void> {
    this.applyTheme();
    this.bindEvents();
    this.buildSymbolBar();
    try {
      const loaded = await this.storage.load();
      if (loaded) {
        this.project = loaded.project;
        this.openPath = loaded.openPath;
      }
      this.setSaveStatus('');
    } catch {
      this.setSaveStatus(
        'このブラウザーでは保存できません。ZIP 書き出しで保存してください。',
        true,
      );
    }
    void navigator.storage?.persist?.().catch(() => false);
    const first =
      this.openPath && this.project.files.has(this.openPath)
        ? this.openPath
        : this.project.files.has('index.html')
          ? 'index.html'
          : [...this.project.files.keys()][0];
    this.renderTree();
    if (first) {
      this.openFile(first, false);
    }
    this.refreshPreviewIfVisible();
    document.body.dataset.ready = 'true';
  }

  // ---------------------------------------------------------------- 画面の切り替え

  private setTab(tab: Tab): void {
    document.body.dataset.tab = tab;
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      '[data-tab-button]',
    )) {
      button.setAttribute(
        'aria-pressed',
        String(button.dataset.tabButton === tab),
      );
    }
    if (tab === 'preview' && this.previewDirty) {
      this.refreshPreview();
    }
  }

  // ---------------------------------------------------------------- テーマ（黒・白）

  private applyTheme(): void {
    document.documentElement.dataset.theme = this.theme;
    const toLight = this.theme === 'dark';
    const button = element<HTMLButtonElement>('theme-toggle');
    const label = toLight
      ? '白い画面（ライト）に切り替える'
      : '黒い画面（ダーク）に切り替える';
    button.textContent = toLight ? '☀️' : '🌙';
    button.setAttribute('aria-label', label);
    button.title = label;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', toLight ? '#010409' : '#ffffff');
  }

  private toggleTheme(): void {
    this.theme = otherTheme(this.theme);
    saveTheme(this.theme);
    this.applyTheme();
  }

  private isNarrow(): boolean {
    return globalThis.matchMedia('(max-width: 999px)').matches;
  }

  // ---------------------------------------------------------------- イベント

  private bindEvents(): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      '[data-tab-button]',
    )) {
      onTap(button, () => this.setTab(button.dataset.tabButton as Tab));
    }
    this.setTab((document.body.dataset.tab as Tab | undefined) ?? 'editor');

    onTap(element('new-file'), () => this.newFile());
    onTap(element('new-folder'), () => this.newFolder());
    onTap(element('upload'), () => this.dom.uploadInput.click());
    onTap(element('rename'), () => this.renameSelected());
    onTap(element('move'), () => this.moveSelected());
    onTap(element('help'), () => this.openHelp());
    new TreeDrag(this.dom.tree, {
      check: (path, folder) => moveProblem(this.project, path, folder),
      drop: (path, folder) => this.moveEntry(path, folder),
    });
    onTap(element('delete'), () => this.deleteSelected());
    onTap(element('export-zip'), () => this.exportZip());
    onTap(element('import-zip'), () => this.dom.zipInput.click());
    onTap(element('reset'), () => this.resetProject());
    onTap(element('theme-toggle'), () => this.toggleTheme());
    onTap(element('refresh'), () => this.refreshPreview());
    onTap(element('console-clear'), () => this.clearConsole());
    onTap(element('console-toggle'), () => {
      this.dom.console.dataset.open =
        this.dom.console.dataset.open === 'true' ? 'false' : 'true';
    });
    this.dom.zipInput.addEventListener('change', () => void this.importZip());
    this.dom.uploadInput.addEventListener(
      'change',
      () => void this.uploadFiles(),
    );
    this.dom.tree.addEventListener('click', (event) => {
      const item = (event.target as HTMLElement).closest<HTMLElement>(
        '[data-path]',
      );
      if (item) {
        this.selectEntry(item.dataset.path ?? '', item.dataset.kind === 'file');
      }
    });

    globalThis.addEventListener('message', (event) =>
      this.onPreviewMessage(event),
    );
    // ページを閉じる・切り替える直前に、待たずに保存する
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void this.saveNow();
      }
    });
    globalThis.addEventListener('pagehide', () => void this.saveNow());
  }

  private buildSymbolBar(): void {
    const bar = element<HTMLDivElement>('symbol-bar');
    const add = (label: string, title: string, action: () => void): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'symbol';
      button.textContent = label;
      button.title = title;
      // ボタンを押してもエディターからフォーカスが外れない（＝キーボードが閉じない）ようにする
      button.addEventListener('pointerdown', (event) => event.preventDefault());
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', action);
      bar.append(button);
    };
    add('↶', '元に戻す', () => {
      undo(this.editor.view);
      this.editor.view.focus();
    });
    add('↷', 'やり直し', () => {
      redo(this.editor.view);
      this.editor.view.focus();
    });
    add('Tab', 'Tab（Emmet の省略記法を展開、できなければ字下げ）', () =>
      this.editor.tab(),
    );
    add('←', 'カーソルを左へ', () => {
      cursorCharLeft(this.editor.view);
      this.editor.view.focus();
    });
    add('→', 'カーソルを右へ', () => {
      cursorCharRight(this.editor.view);
      this.editor.view.focus();
    });
    for (const [label, text] of SYMBOLS) {
      add(label, `${label} を入れる`, () => this.editor.insert(text));
    }
  }

  // ---------------------------------------------------------------- ファイル一覧

  /**
   * 新しく作るものを入れるフォルダ。
   */
  private targetFolder(): string {
    if (
      this.selectedPath === '' ||
      this.project.folders.has(this.selectedPath)
    ) {
      return this.selectedPath;
    }
    return dirname(this.selectedPath);
  }

  private renderTree(): void {
    const items: HTMLLIElement[] = [];
    const makeItem = (
      path: string,
      kind: 'file' | 'folder' | 'root',
      name: string,
      depth: number,
    ): HTMLLIElement => {
      const li = document.createElement('li');
      li.className = `tree-item tree-${kind}`;
      li.dataset.path = path;
      li.dataset.kind = kind;
      li.role = 'treeitem';
      li.style.setProperty('--depth', String(depth));
      li.setAttribute('aria-selected', String(path === this.selectedPath));
      if (kind === 'file' && path === this.openPath) {
        li.classList.add('is-open');
      }
      const icon = document.createElement('span');
      icon.className = 'tree-icon';
      icon.textContent = kind === 'file' ? fileIcon(path) : '📁';
      const label = document.createElement('span');
      label.className = 'tree-name';
      label.textContent = name;
      li.append(icon, label);
      return li;
    };
    items.push(makeItem('', 'root', 'いちばん上のフォルダ', 0));
    for (const entry of listTree(this.project)) {
      items.push(makeItem(entry.path, entry.kind, entry.name, entry.depth + 1));
    }
    this.dom.tree.replaceChildren(...items);
    const target = this.targetFolder();
    this.dom.targetFolder.textContent = `作る場所：${target === '' ? 'いちばん上のフォルダ' : `${target}/`}`;
    const hasSelection = this.selectedPath !== '';
    element<HTMLButtonElement>('rename').disabled = !hasSelection;
    element<HTMLButtonElement>('move').disabled = !hasSelection;
    element<HTMLButtonElement>('delete').disabled = !hasSelection;
  }

  private selectEntry(path: string, isFile: boolean): void {
    this.selectedPath = path;
    if (isFile) {
      this.openFile(path, true);
    } else {
      this.renderTree();
    }
  }

  private openFile(path: string, switchTab: boolean): void {
    const content = this.project.files.get(path);
    if (content === undefined) {
      return;
    }
    this.openPath = path;
    this.selectedPath = path;
    this.dom.editorPath.textContent = path;
    if (typeof content === 'string' && isTextPath(path)) {
      this.dom.binaryView.hidden = true;
      this.editor.open(path, content);
    } else {
      this.editor.close();
      this.showBinary(path, content);
    }
    const isHtml = extname(path) === 'html' || extname(path) === 'htm';
    if (isHtml && this.previewPath !== path) {
      this.previewPath = path;
      this.previewDirty = true;
      this.schedulePreview();
    }
    this.renderTree();
    this.scheduleSave();
    if (switchTab && this.isNarrow()) {
      this.setTab('editor');
    }
  }

  private showBinary(path: string, content: string | Uint8Array): void {
    const view = this.dom.binaryView;
    view.hidden = false;
    view.replaceChildren();
    const note = document.createElement('p');
    note.textContent = `「${path}」は文字ではないファイルなので、ここでは編集できません。`;
    view.append(note);
    if (mimeType(path).startsWith('image/')) {
      const image = document.createElement('img');
      image.alt = path;
      image.src = toDataUrl(mimeType(path), content);
      view.append(image);
    }
  }

  private async newFile(): Promise<void> {
    const folder = this.targetFolder();
    const name = await askName({
      message: `作る場所：${folder === '' ? 'いちばん上のフォルダ' : `${folder}/`} 拡張子（.html・.css・.js）まで入れてください。`,
      ok: '作る',
      title: '新しいファイル',
      validate: (value) => problemFor(this.project, folder, value),
      value: '',
    });
    if (name === null) {
      return;
    }
    const path = this.run(() =>
      createFile(this.project, folder, name, templateFor(name)),
    );
    if (path) {
      this.changed();
      this.openFile(path, true);
    }
  }

  private async newFolder(): Promise<void> {
    const folder = this.targetFolder();
    const name = await askName({
      message: `作る場所：${folder === '' ? 'いちばん上のフォルダ' : `${folder}/`}`,
      ok: '作る',
      title: '新しいフォルダ',
      validate: (value) => problemFor(this.project, folder, value),
      value: '',
    });
    if (name === null) {
      return;
    }
    const path = this.run(() => createFolder(this.project, folder, name));
    if (path) {
      this.selectedPath = path;
      this.changed();
      this.renderTree();
    }
  }

  private async renameSelected(): Promise<void> {
    const path = this.selectedPath;
    if (path === '' || !exists(this.project, path)) {
      return;
    }
    const oldName = path.slice(path.lastIndexOf('/') + 1);
    const name = await askName({
      message: `「${path}」の新しい名前`,
      ok: '変える',
      title: '名前を変える',
      validate: (value) =>
        value === oldName
          ? null
          : problemFor(this.project, dirname(path), value),
      value: oldName,
    });
    if (name === null || name === oldName) {
      return;
    }
    const result = this.run(() => rename(this.project, path, name));
    if (result) {
      this.followRelocation(result);
    }
  }

  /**
   * 名前変更・移動のあと、開いているファイル・プレビュー・選択を新しいパスに合わせ、保存する。
   *
   * @param result - 付け替えの結果
   */
  private followRelocation(result: Relocation): void {
    this.editor.renamePaths(result.moved);
    this.selectedPath = result.newPath;
    if (this.openPath && result.moved.has(this.openPath)) {
      this.openPath = result.moved.get(this.openPath) ?? null;
      this.dom.editorPath.textContent = this.openPath ?? '';
    }
    if (result.moved.has(this.previewPath)) {
      this.previewPath = result.moved.get(this.previewPath) ?? 'index.html';
    }
    this.changed();
    this.renderTree();
  }

  /**
   * ファイルかフォルダを別のフォルダへ移す（ドラッグ＆ドロップと「移動…」の共通）。 中に書かれたパスは書き換えない。
   *
   * @param path   - 移すもの
   * @param folder - 移動先のフォルダ（ルートは `''`）
   */
  private moveEntry(path: string, folder: string): void {
    const problem = moveProblem(this.project, path, folder);
    if (problem) {
      void confirmAction({
        message: problem,
        ok: 'OK',
        title: '移動できません',
      });
      return;
    }
    const result = this.run(() => move(this.project, path, folder));
    if (result && result.newPath !== path) {
      this.followRelocation(result);
    }
  }

  private async moveSelected(): Promise<void> {
    const path = this.selectedPath;
    if (path === '' || !exists(this.project, path)) {
      return;
    }
    const folders = [
      '',
      ...[...this.project.folders].toSorted((a, b) =>
        a.localeCompare(b, 'ja', { numeric: true }),
      ),
    ];
    const current = dirname(path);
    const choices = folders.map((candidate) => ({
      disabled:
        candidate === current
          ? '今ここにあります'
          : (moveProblem(this.project, path, candidate) ?? undefined),
      label: candidate === '' ? 'いちばん上のフォルダ' : `${candidate}/`,
      value: candidate,
    }));
    if (folders.length === 1 && current === '') {
      void confirmAction({
        message:
          '移せるフォルダがありません。先に「＋ フォルダ」でフォルダを作ってください。',
        ok: 'OK',
        title: '移動',
      });
      return;
    }
    const folder = await choose({
      choices,
      message: `「${path}」をどのフォルダへ移しますか？ 中に書いたパス（./css/style.css など）は変わらないので、移したあとで自分で直してください。`,
      ok: '移動する',
      title: '移動',
    });
    if (folder !== null) {
      this.moveEntry(path, folder);
    }
  }

  private openHelp(): void {
    const dialog = element<HTMLDialogElement>('help-dialog');
    dialog.showModal();
  }

  private async deleteSelected(): Promise<void> {
    const path = this.selectedPath;
    if (path === '' || !exists(this.project, path)) {
      return;
    }
    const isFolder = this.project.folders.has(path);
    const ok = await confirmAction({
      danger: true,
      message: isFolder
        ? `フォルダ「${path}」と、その中のファイルをすべて削除します。元に戻せません。`
        : `「${path}」を削除します。元に戻せません。`,
      ok: '削除する',
      title: '削除しますか？',
    });
    if (!ok) {
      return;
    }
    const removed = this.run(() => remove(this.project, path));
    if (!removed) {
      return;
    }
    this.selectedPath = dirname(path);
    if (removed.includes(this.previewPath) || this.previewPath === path) {
      this.previewPath = 'index.html';
    }
    if (
      this.openPath &&
      (this.openPath === path || removed.includes(this.openPath))
    ) {
      this.openPath = null;
      this.editor.close();
      this.dom.binaryView.hidden = true;
      this.dom.editorPath.textContent = 'ファイルを選んでください';
    }
    this.changed();
    this.renderTree();
  }

  private async uploadFiles(): Promise<void> {
    const files = [...(this.dom.uploadInput.files ?? [])];
    this.dom.uploadInput.value = '';
    const folder = this.targetFolder();
    for (const file of files) {
      const problem = validateName(file.name);
      if (problem) {
        this.showError(`「${file.name}」：${problem}`);
        continue;
      }
      const path = folder === '' ? file.name : `${folder}/${file.name}`;
      if (this.project.folders.has(path)) {
        this.showError(
          `「${path}」は同じ名前のフォルダがあるので追加できません。`,
        );
        continue;
      }
      if (this.project.files.has(path)) {
        const ok = await confirmAction({
          message: `「${path}」はもうあります。新しいファイルで置き換えますか？`,
          ok: '置き換える',
          title: '同じ名前のファイルがあります',
        });
        if (!ok) {
          continue;
        }
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const content = isTextPath(path)
        ? new TextDecoder().decode(bytes).replace(/^\uFEFF/u, '')
        : bytes;
      writeFile(this.project, path, content);
      this.selectedPath = path;
      if (this.openPath === path) {
        this.openFile(path, false);
      }
    }
    this.changed();
    this.renderTree();
  }

  // ---------------------------------------------------------------- ZIP・やり直し

  private exportZip(): void {
    const bytes = exportZip(this.project);
    const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = zipFileName();
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  private async importZip(): Promise<void> {
    const file = this.dom.zipInput.files?.[0];
    this.dom.zipInput.value = '';
    if (!file) {
      return;
    }
    const ok = await confirmAction({
      danger: true,
      message: `「${file.name}」を読み込むと、今のファイルはすべて置き換わります。先に「ZIP 書き出し」で保存しておくと安心です。`,
      ok: '読み込む',
      title: 'ZIP を読み込みますか？',
    });
    if (!ok) {
      return;
    }
    try {
      const project = importZip(new Uint8Array(await file.arrayBuffer()));
      this.replaceProject(project);
    } catch (error) {
      this.showError(
        `ZIP を読み込めませんでした。${error instanceof Error ? error.message : ''}`,
      );
    }
  }

  private async resetProject(): Promise<void> {
    const ok = await confirmAction({
      danger: true,
      message:
        '今のファイルをすべて消して、最初の状態（index.html・style.css・script.js）に戻します。元に戻せません。',
      ok: '最初からやり直す',
      title: '最初からやり直しますか？',
    });
    if (ok) {
      this.replaceProject(createDefaultProject());
    }
  }

  private replaceProject(project: Project): void {
    this.project = project;
    this.editor.reset();
    this.openPath = null;
    this.selectedPath = '';
    this.previewPath = 'index.html';
    const first = project.files.has('index.html')
      ? 'index.html'
      : [...project.files.keys()][0];
    this.renderTree();
    if (first) {
      this.openFile(first, false);
    }
    this.changed();
    this.refreshPreviewIfVisible();
  }

  // ---------------------------------------------------------------- 保存

  private changed(): void {
    this.previewDirty = true;
    this.scheduleSave();
    this.schedulePreview();
  }

  private scheduleSave(): void {
    this.setSaveStatus('保存中…');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), SAVE_DELAY);
  }

  private async saveNow(): Promise<void> {
    clearTimeout(this.saveTimer);
    try {
      await this.storage.save(this.project, this.openPath);
      this.setSaveStatus('保存しました');
    } catch {
      this.setSaveStatus(
        '保存できませんでした。ZIP 書き出しで保存してください。',
        true,
      );
    }
  }

  private setSaveStatus(text: string, isError = false): void {
    this.dom.saveStatus.textContent = text;
    this.dom.saveStatus.classList.toggle('is-error', isError);
  }

  private showError(message: string): void {
    void confirmAction({ message, ok: 'OK', title: 'できませんでした' });
  }

  private run<T>(action: () => T): T | null {
    try {
      return action();
    } catch (error) {
      if (error instanceof ProjectError) {
        this.showError(error.message);
        return null;
      }
      throw error;
    }
  }

  // ---------------------------------------------------------------- プレビュー

  private schedulePreview(): void {
    clearTimeout(this.previewTimer);
    // 狭い画面でプレビューが隠れているときは、プレビューを開いたときに作り直す
    if (
      !this.dom.autoRefresh.checked ||
      (this.isNarrow() && document.body.dataset.tab !== 'preview')
    ) {
      return;
    }
    this.previewTimer = setTimeout(
      () => this.refreshPreview(),
      AUTO_REFRESH_DELAY,
    );
  }

  private refreshPreviewIfVisible(): void {
    if (this.isNarrow() && document.body.dataset.tab !== 'preview') {
      this.previewDirty = true;
    } else {
      this.refreshPreview();
    }
  }

  /**
   * プレビューを作り直す（本物のブラウザーの「再読み込み」と同じく、コンソールも空にする）。
   */
  refreshPreview(): void {
    clearTimeout(this.previewTimer);
    this.previewDirty = false;
    const { html, warnings } = buildPreviewDocument(
      this.project,
      this.previewPath,
      PREVIEW_RUNTIME,
    );
    this.dom.previewLabel.textContent = `${this.previewPath} の表示`;
    this.clearConsole();
    for (const warning of warnings) {
      this.addConsole('warn', warning.message);
    }
    // 毎回 iframe を作り直す（前のページのタイマーなどを確実に止める。
    // また、隠れている間に srcdoc を差し替えると表示されないことがあるため）
    const frame = this.dom.preview.cloneNode(false) as HTMLIFrameElement;
    frame.srcdoc = html;
    this.dom.preview.replaceWith(frame);
    this.dom.preview = frame;
  }

  private onPreviewMessage(event: MessageEvent): void {
    if (event.source !== this.dom.preview.contentWindow) {
      return;
    }
    const data = event.data as {
      __webEditorPreview?: boolean;
      href?: string;
      level?: ConsoleLevel;
      text?: string;
      type?: string;
    };
    if (!data || data.__webEditorPreview !== true) {
      return;
    }
    if (data.type === 'console') {
      this.addConsole(data.level ?? 'log', String(data.text ?? ''));
    } else if (data.type === 'navigate' && typeof data.href === 'string') {
      const resolved = resolveRef(this.previewPath, data.href);
      if (resolved.kind === 'external') {
        this.addConsole(
          'info',
          `外のサイトへのリンク（${data.href}）は、プレビューでは開きません。`,
        );
        return;
      }
      this.previewPath = resolved.path;
      this.refreshPreview();
    }
  }

  private clearConsole(): void {
    this.dom.consoleList.replaceChildren();
    this.updateConsoleCount();
  }

  private addConsole(level: ConsoleLevel, text: string): void {
    const item = document.createElement('li');
    item.className = `console-entry console-${level}`;
    item.dataset.level = level;
    item.textContent = text;
    this.dom.consoleList.append(item);
    while (this.dom.consoleList.childElementCount > MAX_CONSOLE_ENTRIES) {
      this.dom.consoleList.firstElementChild?.remove();
    }
    item.scrollIntoView({ block: 'nearest' });
    this.updateConsoleCount();
  }

  private updateConsoleCount(): void {
    const errors = this.dom.consoleList.querySelectorAll(
      '[data-level="error"]',
    ).length;
    const warnings = this.dom.consoleList.querySelectorAll(
      '[data-level="warn"]',
    ).length;
    const parts: string[] = [];
    if (errors > 0) {
      parts.push(`エラー ${errors}`);
    }
    if (warnings > 0) {
      parts.push(`注意 ${warnings}`);
    }
    this.dom.consoleCount.textContent =
      parts.length > 0 ? `（${parts.join('・')}）` : '';
    this.dom.consoleCount.classList.toggle('has-error', errors > 0);
  }
}

/**
 * 新しく作る名前の問題を調べる。
 *
 * @param project - プロジェクト
 * @param folder  - フォルダのパス
 * @param name    - 名前
 */
function problemFor(
  project: Project,
  folder: string,
  name: string,
): string | null {
  const problem = validateName(name);
  if (problem) {
    return problem;
  }
  const path = folder === '' ? name : `${folder}/${name}`;
  return exists(project, path)
    ? `「${path}」はもうあります。別の名前にしてください。`
    : null;
}

/**
 * ファイルの種類のアイコン。
 *
 * @param path - パス
 */
function fileIcon(path: string): string {
  switch (extname(path)) {
    case 'html':
    case 'htm': {
      return '🌐';
    }
    case 'css': {
      return '🎨';
    }
    case 'js':
    case 'mjs': {
      return '⚙️';
    }
    default: {
      return mimeType(path).startsWith('image/') ? '🖼️' : '📄';
    }
  }
}

/**
 * 新しいファイルの最初の中身。HTML だけはひな形を入れる。
 *
 * @param   name - ファイル名
 *
 * @returns      中身
 */
function templateFor(name: string): string {
  if (extname(name) === 'html' || extname(name) === 'htm') {
    return `<!DOCTYPE html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name.replace(/\.html?$/u, '')}</title>
  </head>
  <body>

  </body>
</html>
`;
  }
  return '';
}
