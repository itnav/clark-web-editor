import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME,
  loadTheme,
  otherTheme,
  saveTheme,
  THEME_STORAGE_KEY,
  type ThemeStorage,
} from './theme.ts';

/**
 * localStorage の代わり。
 *
 * @returns 中身を Map に持つ入れ物
 */
function memoryStorage(): ThemeStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/**
 * 読み書きのたびにエラーを投げる入れ物（使えない localStorage）。
 */
const brokenStorage: ThemeStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

/**
 * テスト。
 */
describe('テーマ（黒・白）', () => {
  it('最初はダーク', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(loadTheme(memoryStorage())).toBe('dark');
  });

  it('切り替えて覚えたものが、読み直しても同じ', () => {
    const storage = memoryStorage();
    const next = otherTheme(loadTheme(storage));
    expect(next).toBe('light');
    expect(saveTheme(next, storage)).toBe(true);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('light');
    expect(loadTheme(storage)).toBe('light');
    expect(saveTheme(otherTheme(loadTheme(storage)), storage)).toBe(true);
    expect(loadTheme(storage)).toBe('dark');
  });

  it('おかしな値はダークに戻す', () => {
    const storage = memoryStorage();
    storage.setItem(THEME_STORAGE_KEY, 'pink');
    expect(loadTheme(storage)).toBe('dark');
  });

  it('localStorage が使えなくても落ちない', () => {
    expect(loadTheme(brokenStorage)).toBe('dark');
    expect(saveTheme('light', brokenStorage)).toBe(false);
  });
});
