import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createDefaultProject, createFile, createFolder } from './project.ts';
import { exportZip, importZip, zipFileName } from './zip.ts';

/**
 * テスト。
 */
describe('ZIP', () => {
  it('書き出して読み込むと元に戻る（空のフォルダ・画像・日本語も）', () => {
    const project = createDefaultProject();
    createFolder(project, '', 'css');
    createFolder(project, '', 'images');
    createFile(project, 'css', 'style.css', 'h1::after { content: "ねこ"; }');
    createFile(project, '', 'cat.png', new Uint8Array([137, 80, 78, 71]));

    const bytes = exportZip(project);
    expect(Object.keys(unzipSync(bytes))).toContain('css/style.css');

    const back = importZip(bytes);
    expect(back.files.get('css/style.css')).toBe(
      'h1::after { content: "ねこ"; }',
    );
    expect(back.files.get('cat.png')).toEqual(
      new Uint8Array([137, 80, 78, 71]),
    );
    expect([...back.folders].toSorted()).toEqual(['css', 'images']);
  });

  it('1つのフォルダに包まれた ZIP は、そのフォルダを外して読む', () => {
    const zip = zipSync({
      '__MACOSX/my-site/._index.html': strToU8('x'),
      'my-site/.DS_Store': strToU8('x'),
      'my-site/css/style.css': strToU8('p{}'),
      'my-site/index.html': strToU8('\uFEFF<h1>hi</h1>'),
    });
    const project = importZip(zip);
    expect([...project.files.keys()].toSorted()).toEqual([
      'css/style.css',
      'index.html',
    ]);
    expect(project.files.get('index.html')).toBe('<h1>hi</h1>');
  });

  it('空の ZIP はエラー', () => {
    expect(() => importZip(zipSync({}))).toThrow('ファイルがありません');
  });

  it('ファイル名に日時が入る', () => {
    expect(zipFileName(new Date(2026, 11, 9, 8, 5))).toBe(
      'my-site-20261209-0805.zip',
    );
  });
});
