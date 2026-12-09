import { describe, expect, it } from 'vitest';
import {
  basename,
  dirname,
  extname,
  joinPath,
  relativePath,
  resolveRef,
} from './path.ts';

/**
 * テスト。
 */
describe('resolveRef（本物の URL と同じ解決）', () => {
  it.each([
    ['index.html', 'style.css', 'style.css'],
    ['index.html', './style.css', 'style.css'],
    ['index.html', './css/style.css', 'css/style.css'],
    ['index.html', 'css/style.css', 'css/style.css'],
    ['pages/about.html', '../css/style.css', 'css/style.css'],
    ['pages/about.html', 'style.css', 'pages/style.css'],
    ['pages/about.html', '/css/style.css', 'css/style.css'],
    ['css/style.css', '../images/cat.png', 'images/cat.png'],
    ['css/style.css', 'images/cat.png', 'css/images/cat.png'],
    ['index.html', '../style.css', 'style.css'],
    ['index.html', 'images/%E7%8C%AB.png', 'images/猫.png'],
    ['index.html', 'images/猫.png', 'images/猫.png'],
    ['index.html', 'style.css?v=2', 'style.css'],
    ['a b/index.html', 'my style.css', 'a b/my style.css'],
  ])('%s から "%s" → %s', (from, ref, expected) => {
    expect(resolveRef(from, ref)).toMatchObject({
      kind: 'local',
      path: expected,
    });
  });

  it.each([
    'https://example.com/a.css',
    '//example.com/a.css',
    'data:text/css,body{}',
    'mailto:a@example.com',
    '#top',
    '',
  ])('"%s" は外部扱い', (ref) => {
    expect(resolveRef('index.html', ref)).toEqual({ kind: 'external' });
  });

  it('大文字・小文字はそのまま（本物のサーバーと同じく区別する）', () => {
    expect(resolveRef('index.html', 'Style.css')).toMatchObject({
      path: 'Style.css',
    });
  });
});

/**
 * テスト。
 */
describe('パスの部品', () => {
  it('dirname / basename / extname / joinPath', () => {
    expect(dirname('css/style.css')).toBe('css');
    expect(dirname('index.html')).toBe('');
    expect(basename('css/style.css')).toBe('style.css');
    expect(extname('css/Style.CSS')).toBe('css');
    expect(extname('.gitignore')).toBe('');
    expect(joinPath('', 'a.html')).toBe('a.html');
    expect(joinPath('css', 'a.css')).toBe('css/a.css');
  });

  it.each([
    ['index.html', 'css/style.css', './css/style.css'],
    ['index.html', 'style.css', './style.css'],
    ['pages/about.html', 'css/style.css', '../css/style.css'],
    ['a/b/c.html', 'a/x.png', '../x.png'],
    ['css/style.css', 'css/img/a.png', './img/a.png'],
  ])('relativePath(%s, %s) → %s', (from, to, expected) => {
    expect(relativePath(from, to)).toBe(expected);
    expect(resolveRef(from, expected)).toMatchObject({ path: to });
  });
});
