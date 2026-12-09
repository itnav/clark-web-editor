/**
 * 画面の色（テーマ）。最初は黒（ダーク）。端末の設定（prefers-color-scheme）には合わせない。
 */
export type Theme = 'dark' | 'light';

/**
 * 最初に開いたときのテーマ。
 */
export const DEFAULT_THEME: Theme = 'dark';

/**
 * localStorage に覚えておくときのキー。index.html の先頭のスクリプトも同じキーを読む。
 */
export const THEME_STORAGE_KEY = 'web-editor:theme';

/**
 * テーマを覚えておく場所（localStorage と同じ形の一部）。
 */
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * localStorage を取る。使えない環境（プライベートモード・file:// の一部など）では undefined。
 *
 * @returns localStorage か undefined
 */
export function browserStorage(): ThemeStorage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * 覚えてあるテーマを読む。なければ・読めなければダーク。
 *
 * @param   storage - 覚えておく場所
 *
 * @returns         テーマ
 */
export function loadTheme(
  storage: ThemeStorage | undefined = browserStorage(),
): Theme {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/**
 * テーマを覚える。覚えられなくてもエラーにはしない。
 *
 * @param   theme   - テーマ
 * @param   storage - 覚えておく場所
 *
 * @returns         覚えられたら true
 */
export function saveTheme(
  theme: Theme,
  storage: ThemeStorage | undefined = browserStorage(),
): boolean {
  try {
    if (!storage) {
      return false;
    }
    storage.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

/**
 * 切り替えた先のテーマ。
 *
 * @param   theme - 今のテーマ
 *
 * @returns       もう一方のテーマ
 */
export function otherTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark';
}
