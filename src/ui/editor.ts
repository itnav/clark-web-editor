import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  completionStatus,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
} from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from '@codemirror/search';
import {
  EditorState,
  type Extension,
  Facet,
  type StateCommand,
} from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {
  emmetConfig,
  EmmetKnownSyntax,
  expandAbbreviation,
} from '@emmetio/codemirror6-plugin';
import { tags as t } from '@lezer/highlight';
import { extname } from '../core/path.ts';

/**
 * エディターの見た目。色は style.css の CSS 変数（--cm-*）で決めるので、テーマを切り替えても作り直さなくてよい。
 */
const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--cm-bg)',
    color: 'var(--cm-text)',
  },
  '.cm-content': {
    caretColor: 'var(--cm-cursor)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--cm-cursor)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    {
      backgroundColor: 'var(--cm-selection)',
    },
  '.cm-activeLine': {
    backgroundColor: 'var(--cm-active-line)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--cm-gutter-bg)',
    borderRight: '1px solid var(--color-border)',
    color: 'var(--cm-gutter-text)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--cm-active-line)',
    color: 'var(--cm-text)',
  },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--cm-bracket)',
    outline: '1px solid var(--cm-bracket-outline)',
  },
  '&.cm-focused .cm-nonmatchingBracket': {
    backgroundColor: 'transparent',
    outline: '1px solid var(--syn-invalid)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--color-bg-raised)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text)',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--color-primary-button)',
    color: '#fff',
  },
});

/**
 * 検索・置換パネルなどの日本語の表示。
 */
const japanesePhrases = EditorState.phrases.of({
  Find: '検索',
  Replace: '置換',
  next: '次へ',
  previous: '前へ',
  all: 'すべて選ぶ',
  'match case': '大文字と小文字を区別',
  regexp: '正規表現',
  'by word': '単語単位',
  replace: '置換',
  'replace all': 'すべて置換',
  close: '閉じる',
  'current match': '今の一致',
  'on line': '行目',
  'replaced $ matches': '$ か所を置換しました',
  'replaced match on line $': '$ 行目を置換しました',
  'Go to line': '行へ移動',
  go: '移動',
  Completions: '入力の候補',
  'Control character': '制御文字',
  'folded code': '折りたたんだコード',
  unfold: '開く',
  to: '〜',
});

/**
 * Emmet の共通設定。`!` のひな形を日本語のページ（lang="ja"）にする。
 */
const EMMET_GLOBAL = { markup: { variables: { lang: 'ja' } } };

/**
 * Emmet を使うファイルか（HTML・CSS だけ true）。
 */
const emmetEnabledFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});

/**
 * カーソルの位置に字下げ（スペース2つ）を入れる。範囲を選んでいたら、その行をまとめて字下げする。
 *
 * @param   target          - エディターの状態と dispatch
 * @param   target.state    - 状態
 * @param   target.dispatch - 変更を反映する関数
 *
 * @returns                 いつも true
 */
const insertIndent: StateCommand = ({ state, dispatch }) => {
  if (state.selection.ranges.some((range) => !range.empty)) {
    return indentMore({ state, dispatch });
  }
  dispatch(
    state.update(state.replaceSelection(state.facet(indentUnit)), {
      scrollIntoView: true,
      userEvent: 'input.indent',
    }),
  );
  return true;
};

/**
 * Tab の動き（VS Code と同じ）：入力の候補が出ていれば決める → Emmet の省略記法なら展開 → どちらでもなければ字下げ。
 *
 * @param   view - エディター
 *
 * @returns      いつも true（フォーカスを外に移さない）
 */
export function tabCommand(view: EditorView): boolean {
  if (completionStatus(view.state) === 'active' && acceptCompletion(view)) {
    return true;
  }
  const emmetEnabled = view.state.facet(emmetEnabledFacet);
  if (
    emmetEnabled &&
    view.state.selection.ranges.length === 1 &&
    view.state.selection.main.empty &&
    expandAbbreviation(view)
  ) {
    return true;
  }
  return insertIndent(view);
}

/**
 * 色分け。どちらのテーマでも背景との差（コントラスト）が 4.5:1 以上になる色を style.css に置いている。
 */
const highlightStyle = HighlightStyle.define([
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.modifier,
      t.self,
    ],
    color: 'var(--syn-keyword)',
  },
  { tag: [t.tagName], color: 'var(--syn-tag)' },
  { tag: [t.attributeName], color: 'var(--syn-attribute)' },
  {
    tag: [t.string, t.special(t.string), t.attributeValue, t.regexp, t.url],
    color: 'var(--syn-string)',
  },
  {
    tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color],
    color: 'var(--syn-number)',
  },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: 'var(--syn-comment)',
    fontStyle: 'italic',
  },
  {
    tag: [t.propertyName, t.definition(t.propertyName)],
    color: 'var(--syn-property)',
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.function(t.definition(t.variableName)),
    ],
    color: 'var(--syn-function)',
  },
  {
    tag: [
      t.className,
      t.typeName,
      t.namespace,
      t.labelName,
      t.constant(t.name),
    ],
    color: 'var(--syn-type)',
  },
  {
    tag: [t.definition(t.variableName), t.special(t.variableName)],
    color: 'var(--syn-variable)',
  },
  {
    tag: [t.operator, t.punctuation, t.bracket, t.angleBracket, t.separator],
    color: 'var(--syn-punctuation)',
  },
  {
    tag: [t.meta, t.documentMeta, t.processingInstruction],
    color: 'var(--syn-meta)',
  },
  { tag: t.invalid, color: 'var(--syn-invalid)' },
  { tag: t.heading, fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.link, textDecoration: 'underline' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
]);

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
   * カーソルの位置に文字を入れる（記号バー用）。 キーボードで打ったときと同じく、かっこ・引用符を閉じる、閉じタグを入れる、なども働く。
   *
   * @param text - 入れる文字
   */
  insert(text: string): void {
    if (this.currentPath === null) {
      return;
    }
    const { view } = this;
    const { state } = view;
    const { from, to } = state.selection.main;
    const plain = () =>
      state.update(state.replaceSelection(text), {
        scrollIntoView: true,
        userEvent: 'input.type',
      });
    const handled =
      state.selection.ranges.length === 1 &&
      state
        .facet(EditorView.inputHandler)
        .some((handler) => handler(view, from, to, text, plain));
    if (!handled) {
      view.dispatch(plain());
    }
    view.focus();
  }

  /**
   * Tab と同じ動き（記号バー用）。Emmet の省略記法なら展開し、できなければ字下げ。
   */
  tab(): void {
    if (this.currentPath === null) {
      return;
    }
    tabCommand(this.view);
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
      language.push(
        html(),
        emmetEnabledFacet.of(true),
        emmetConfig.of({
          config: EMMET_GLOBAL,
          syntax: EmmetKnownSyntax.html,
        }),
      );

      break;
    }
    case 'css': {
      language.push(
        css(),
        emmetEnabledFacet.of(true),
        emmetConfig.of({
          config: EMMET_GLOBAL,
          syntax: EmmetKnownSyntax.css,
        }),
      );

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
    editorTheme,
    syntaxHighlighting(highlightStyle),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ icons: false }),
    search({ top: true }),
    highlightSelectionMatches(),
    japanesePhrases,
    keymap.of([
      { key: 'Tab', run: tabCommand, shift: indentLess },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...completionKeymap,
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
