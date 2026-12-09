// @vitest-environment jsdom
import { toggleComment } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { afterEach, describe, expect, it } from 'vitest';
import { CodeEditor } from './editor.ts';

// jsdom には文字の位置を測る機能がないので、空の値を返すようにする
for (const proto of [Range.prototype, Element.prototype]) {
  const target = proto as unknown as {
    getBoundingClientRect: () => DOMRect;
    getClientRects: () => DOMRectList;
  };
  target.getClientRects = () =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;
  target.getBoundingClientRect = () => new DOMRect();
}

/**
 * 開いたエディター。
 */
let editor: CodeEditor | undefined;

afterEach(() => {
  editor?.view.destroy();
  editor = undefined;
  document.body.replaceChildren();
});

/**
 * ファイルを開き、カーソルを最後（`|` があればそこ）に置く。
 *
 * @param path - パス
 * @param text - 中身（`|` はカーソルの位置）
 */
function open(path: string, text: string): CodeEditor {
  const host = document.createElement('div');
  document.body.append(host);
  editor = new CodeEditor(host, () => {});
  const cursor = text.includes('|') ? text.indexOf('|') : text.length;
  editor.open(path, text.replace('|', ''));
  editor.view.dispatch({ selection: { anchor: cursor } });
  ensureSyntaxTree(editor.view.state, editor.view.state.doc.length, 5000);
  return editor;
}

/**
 * 中身。
 *
 * @param target - エディター
 */
function text(target: CodeEditor): string {
  return target.view.state.doc.toString();
}

describe('Emmet（Tab）', () => {
  it('div → <div></div>（カーソルはタグの間）', () => {
    const target = open('index.html', 'div');
    target.tab();
    expect(text(target)).toBe('<div></div>');
    expect(target.view.state.selection.main.head).toBe(5);
  });

  it('! → HTML のひな形', () => {
    const target = open('index.html', '!');
    target.tab();
    expect(text(target)).toContain('<!DOCTYPE html>');
    expect(text(target)).toContain('<html lang="ja">');
    expect(text(target)).toContain('<body>');
  });

  it('ul>li*3 → li が3つ', () => {
    const target = open('index.html', 'ul>li*3');
    target.tab();
    expect(text(target)).toBe(
      '<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>',
    );
  });

  it('CSS：m10 → margin: 10px;', () => {
    const target = open('style.css', 'h1 {\n  m10|\n}');
    target.tab();
    expect(text(target)).toBe('h1 {\n  margin: 10px;\n}');
  });

  it('展開できないところでは字下げ（スペース2つ）', () => {
    const target = open('index.html', '<p>\n|</p>');
    target.tab();
    expect(text(target)).toBe('<p>\n  </p>');
  });

  it('JavaScript では Emmet を使わず字下げ', () => {
    const target = open('script.js', 'div');
    target.tab();
    expect(text(target)).toBe('div  ');
  });
});

describe('入力の助け', () => {
  it('記号バーで > を入れると閉じタグが入る', () => {
    const target = open('index.html', '<p');
    target.insert('>');
    expect(text(target)).toBe('<p></p>');
    expect(target.view.state.selection.main.head).toBe(3);
  });

  it('記号バーで ( を入れると ) も入る', () => {
    const target = open('script.js', 'alert');
    target.insert('(');
    expect(text(target)).toBe('alert()');
  });

  it('コメントの切り替え（HTML・CSS・JS）', () => {
    const html = open('index.html', '<p>a</p>');
    toggleComment(html.view);
    expect(text(html)).toBe('<!-- <p>a</p> -->');
    toggleComment(html.view);
    expect(text(html)).toBe('<p>a</p>');
    html.view.destroy();

    const style = open('style.css', 'h1 { color: red; }');
    toggleComment(style.view);
    expect(text(style)).toBe('/* h1 { color: red; } */');
    style.view.destroy();

    const script = open('script.js', 'alert(1);');
    toggleComment(script.view);
    expect(text(script)).toBe('// alert(1);');
  });
});
