import { describe, expect, it } from 'vitest';
import {
  createDefaultProject,
  createFile,
  createFolder,
  listTree,
  ProjectError,
  remove,
  rename,
  validateName,
  writeFile,
} from './project.ts';

/**
 * テスト。
 */
describe('最初の状態', () => {
  it('index.html・style.css・script.js の3つがある', () => {
    const project = createDefaultProject();
    expect([...project.files.keys()].toSorted()).toEqual([
      'index.html',
      'script.js',
      'style.css',
    ]);
    expect(project.files.get('index.html')).toContain(
      '<link rel="stylesheet" href="style.css" />',
    );
    expect(project.files.get('index.html')).toContain(
      '<script src="script.js"></script>',
    );
  });
});

/**
 * テスト。
 */
describe('ファイル操作', () => {
  it('フォルダを作って、その中にファイルを作る', () => {
    const project = createDefaultProject();
    expect(createFolder(project, '', 'css')).toBe('css');
    expect(createFile(project, 'css', 'style.css', 'h1{}')).toBe(
      'css/style.css',
    );
    expect(project.files.get('css/style.css')).toBe('h1{}');
  });

  it('同じ名前は作れない（ファイルとフォルダの間でも）', () => {
    const project = createDefaultProject();
    expect(() => createFile(project, '', 'index.html')).toThrow(ProjectError);
    createFolder(project, '', 'css');
    expect(() => createFile(project, '', 'css')).toThrow('もうあります');
  });

  it('ないフォルダの中には作れない', () => {
    expect(() => createFile(createDefaultProject(), 'nope', 'a.css')).toThrow(
      '見つかりません',
    );
  });

  it.each([
    ['', '名前を入力'],
    [' a.css', '空白'],
    ['..', '使えません'],
    ['a/b.css', '使えません'],
    ['a?.css', '使えません'],
  ])('"%s" は名前に使えない', (name, message) => {
    expect(validateName(name)).toContain(message);
  });

  it('日本語や大文字の名前は使える', () => {
    expect(validateName('ねこ.png')).toBeNull();
    expect(validateName('About.html')).toBeNull();
  });

  it('ファイルの名前を変える', () => {
    const project = createDefaultProject();
    const { moved, newPath } = rename(project, 'style.css', 'main.css');
    expect(newPath).toBe('main.css');
    expect(moved.get('style.css')).toBe('main.css');
    expect(project.files.has('style.css')).toBe(false);
    expect(project.files.get('main.css')).toContain('CSS');
  });

  it('フォルダの名前を変えると中身ごと移る', () => {
    const project = createDefaultProject();
    createFolder(project, '', 'css');
    createFolder(project, 'css', 'parts');
    createFile(project, 'css/parts', 'a.css', 'a');
    createFile(project, 'css', 'style.css', 's');
    const { moved } = rename(project, 'css', 'styles');
    expect([...project.folders].toSorted()).toEqual(['styles', 'styles/parts']);
    expect(project.files.get('styles/parts/a.css')).toBe('a');
    expect(project.files.get('styles/style.css')).toBe('s');
    expect(moved.get('css/style.css')).toBe('styles/style.css');
  });

  it('名前を変えるときも、ほかと同じ名前にはできない', () => {
    const project = createDefaultProject();
    expect(() => rename(project, 'style.css', 'script.js')).toThrow(
      'もうあります',
    );
  });

  it('フォルダを消すと中身も消える', () => {
    const project = createDefaultProject();
    createFolder(project, '', 'css');
    createFile(project, 'css', 'style.css');
    createFolder(project, 'css', 'empty');
    expect(remove(project, 'css')).toEqual(['css/style.css']);
    expect(project.folders.size).toBe(0);
    expect(project.files.has('css/style.css')).toBe(false);
  });

  it('writeFile は親フォルダも作る', () => {
    const project = createDefaultProject();
    writeFile(project, 'images/icons/a.png', new Uint8Array([1]));
    expect([...project.folders].toSorted()).toEqual(['images', 'images/icons']);
  });

  it('ツリーはフォルダが先・名前順', () => {
    const project = createDefaultProject();
    createFolder(project, '', 'css');
    createFile(project, 'css', 'style.css');
    createFolder(project, '', 'images');
    expect(
      listTree(project).map((entry) => `${entry.depth}:${entry.path}`),
    ).toEqual([
      '0:css',
      '1:css/style.css',
      '0:images',
      '0:index.html',
      '0:script.js',
      '0:style.css',
    ]);
  });
});
