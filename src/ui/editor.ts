import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { extname } from '../core/path.ts';

/**
 * CodeMirror 6 のエディター。ファイルごとに状態（取り消し履歴など）を持ち、切り替えて使う。
 */
export class CodeEditor {
  readonly view: EditorView;
  private currentPath: string | null = null;
  private readonly states = new Map<string, EditorState>();

  constructor(
    parent: HTMLElement,
    private readonly onChange: (path: string, text: string) => void,
  ) {
    this.view = new EditorView({
      parent,
      dispatch: (transaction) => {
        this.view.update([transaction]);
        if (transaction.docChanged && this.currentPath !== null) {
          this.onChange(this.currentPath, this.view.state.doc.toString());
        }
      },
    });
    this.view.dom.hidden = true;
  }

  /**
   * 開いているファイルのパス。
   */
  get path(): string | null {
    return this.currentPath;
  }

  /**
   * ファイルを開く。
   *
   * @param path - パス
   * @param text - 中身
   */
  open(path: string, text: string): void {
    if (this.currentPath !== null) {
      this.states.set(this.currentPath, this.view.state);
    }
    let state = this.states.get(path);
    if (!state || state.doc.toString() !== text) {
      state = EditorState.create({
        doc: text,
        extensions: extensionsFor(path),
      });
    }
    this.currentPath = path;
    this.view.setState(state);
    this.view.dom.hidden = false;
  }

  /**
   * 何も開いていない状態にする。
   */
  close(): void {
    if (this.currentPath !== null) {
      this.states.set(this.currentPath, this.view.state);
    }
    this.currentPath = null;
    this.view.dom.hidden = true;
  }

  /**
   * パスが変わったとき（名前変更）に、保存してある状態を付け替える。
   *
   * @param moved - 古いパス → 新しいパス
   */
  renamePaths(moved: Map<string, string>): void {
    for (const [oldPath, newPath] of moved) {
      const state = this.states.get(oldPath);
      this.states.delete(oldPath);
      if (state) {
        // 拡張子が変わると色分けも変わるので作り直す
        this.states.set(
          newPath,
          EditorState.create({
            doc: state.doc,
            extensions: extensionsFor(newPath),
          }),
        );
      }
      if (this.currentPath === oldPath) {
        this.currentPath = null;
        this.open(
          newPath,
          state?.doc.toString() ?? this.view.state.doc.toString(),
        );
      }
    }
  }

  /**
   * すべての状態を捨てる（やり直し・ZIP 読み込みのとき）。
   */
  reset(): void {
    this.states.clear();
    this.currentPath = null;
    this.view.dom.hidden = true;
  }

  /**
   * カーソルの位置に文字を入れる（記号バー用）。
   *
   * @param text - 入れる文字。`\t` なら字下げ
   */
  insert(text: string): void {
    if (this.currentPath === null) {
      return;
    }
    const { state } = this.view;
    const insertText = text === '\t' ? state.facet(indentUnit) : text;
    this.view.dispatch(
      state.update(state.replaceSelection(insertText), {
        scrollIntoView: true,
        userEvent: 'input.type',
      }),
    );
    this.view.focus();
  }
}

/**
 * ファイルの種類に合わせた設定。
 *
 * @param   path - パス
 *
 * @returns      CodeMirror の拡張
 */
function extensionsFor(path: string): Extension[] {
  const extension = extname(path);
  const language: Extension[] = [];
  switch (extension) {
    case 'html':
    case 'htm': {
      language.push(html());

      break;
    }
    case 'css': {
      language.push(css());

      break;
    }
    case 'js':
    case 'mjs':
    case 'json': {
      language.push(javascript());

      break;
    }
    // No default
  }
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    drawSelection(),
    indentOnInput(),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ icons: false }),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
    }),
    ...language,
  ];
}
