import { describe, expect, it } from 'vitest';
import {
  createDefaultProject,
  createFile,
  createFolder,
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

/**
 * css フォルダ・images フォルダのあるプロジェクト。
 */
function sample(): Project {
  const project = createDefaultProject();
  createFolder(project, '', 'css');
  createFolder(project, '', 'images');
  createFolder(project, 'images', 'icons');
  writeFile(project, 'images/icons/cat.png', new Uint8Array([1, 2, 3]));
  return project;
}

describe('移動', () => {
  it('ファイルをフォルダへ移す。中身はそのまま、パスは書き換えない', () => {
    const project = sample();
    const result = move(project, 'style.css', 'css');
    expect(result.newPath).toBe('css/style.css');
    expect([...result.moved]).toEqual([['style.css', 'css/style.css']]);
    expect(project.files.has('style.css')).toBe(false);
    expect(project.files.get('css/style.css')).toContain('CSS');
    expect(project.files.get('index.html')).toContain('href="style.css"');
  });

  it('いちばん上のフォルダへ戻せる', () => {
    const project = sample();
    move(project, 'style.css', 'css');
    expect(move(project, 'css/style.css', '').newPath).toBe('style.css');
    expect(project.files.has('style.css')).toBe(true);
  });

  it('フォルダは中身ごと移る（空のフォルダも残る）', () => {
    const project = sample();
    createFolder(project, 'images', 'empty');
    const result = move(project, 'images', 'css');
    expect(result.newPath).toBe('css/images');
    expect([...result.moved]).toEqual([
      ['images/icons/cat.png', 'css/images/icons/cat.png'],
    ]);
    expect([...project.folders].toSorted()).toEqual([
      'css',
      'css/images',
      'css/images/empty',
      'css/images/icons',
    ]);
  });

  it('今と同じ場所なら何もしない', () => {
    const project = sample();
    const result = move(project, 'images/icons', 'images');
    expect(result.newPath).toBe('images/icons');
    expect(result.moved.size).toBe(0);
    expect(moveProblem(project, 'images/icons', 'images')).toBeNull();
  });

  it('移動先に同じ名前があれば止める', () => {
    const project = sample();
    createFile(project, 'css', 'style.css', 'a');
    expect(() => move(project, 'style.css', 'css')).toThrow(
      '「css」フォルダには、同じ名前の「style.css」がもうあります。',
    );
    expect(project.files.get('style.css')).toContain('CSS');
    expect(project.files.get('css/style.css')).toBe('a');
  });

  it('同じ名前のフォルダがあっても止める', () => {
    const project = sample();
    createFolder(project, 'css', 'images');
    expect(moveProblem(project, 'images', 'css')).toContain(
      '同じ名前の「images」がもうあります',
    );
  });

  it('自分の中・自分の子孫フォルダへは移せない', () => {
    const project = sample();
    expect(() => move(project, 'images', 'images')).toThrow(ProjectError);
    expect(moveProblem(project, 'images', 'images')).toBe(
      'フォルダ「images」を、そのフォルダ自身の中には移動できません。',
    );
    expect(moveProblem(project, 'images', 'images/icons')).toBe(
      'フォルダ「images」を、その中にある「images/icons」には移動できません。',
    );
    expect(project.files.has('images/icons/cat.png')).toBe(true);
  });

  it('名前の一部が同じだけのフォルダ（images2）へは移せる', () => {
    const project = sample();
    createFolder(project, '', 'images2');
    expect(move(project, 'images', 'images2').newPath).toBe('images2/images');
  });

  it('ないもの・ないフォルダは止める', () => {
    const project = sample();
    expect(moveProblem(project, 'nothing.css', 'css')).toContain(
      '見つかりません',
    );
    expect(moveProblem(project, 'style.css', 'nothing')).toContain(
      '見つかりません',
    );
    expect(moveProblem(project, 'style.css', 'index.html')).toContain(
      '見つかりません',
    );
  });

  it('いちばん上のフォルダの表示名', () => {
    expect(folderLabel('')).toBe('いちばん上のフォルダ');
    expect(folderLabel('css')).toBe('「css」フォルダ');
  });
});
