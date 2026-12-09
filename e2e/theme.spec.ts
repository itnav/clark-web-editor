import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * スクリーンショットの保存先（リポジトリには入れない）。
 */
const SCREENSHOT_DIR = fileURLToPath(
  new URL('../.cache/e2e-screenshots/', import.meta.url),
);
mkdirSync(SCREENSHOT_DIR, { recursive: true });

/**
 * ダークの背景色（--color-page）。
 */
const DARK_PAGE = 'rgb(13, 17, 23)';
/**
 * ライトの背景色（--color-page）。
 */
const LIGHT_PAGE = 'rgb(255, 255, 255)';

/**
 * タッチ端末ならタップ、そうでなければクリック。
 *
 * @param locator - 押す要素
 */
async function tap(locator: Locator): Promise<void> {
  const hasTouch = await locator
    .page()
    .evaluate(() => navigator.maxTouchPoints > 0);
  await (hasTouch ? locator.tap() : locator.click());
}

/**
 * 狭い画面ならタブを押して、その区画を出す。
 *
 * @param page - ページ
 * @param pane - 出したい区画
 */
async function show(
  page: Page,
  pane: 'editor' | 'files' | 'preview',
): Promise<void> {
  const tab = page.locator(`[data-tab-button="${pane}"]`);
  if (await tab.isVisible()) {
    await tap(tab);
  }
  await expect(page.locator(`.pane-${pane}`)).toBeVisible();
}

/**
 * 開いて、準備ができるまで待つ。
 *
 * @param page - ページ
 */
async function open(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.cm-content')).toBeVisible();
}

/**
 * テーマが画面に出ているかを確かめる。
 *
 * @param page  - ページ
 * @param theme - テーマ
 */
async function expectTheme(page: Page, theme: 'dark' | 'light'): Promise<void> {
  const toggle = page.locator('#theme-toggle');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    theme === 'dark' ? DARK_PAGE : LIGHT_PAGE,
  );
  await expect(page.locator('.cm-editor')).toHaveCSS(
    'background-color',
    theme === 'dark' ? DARK_PAGE : LIGHT_PAGE,
  );
  await expect(toggle).toHaveText(theme === 'dark' ? '☀️' : '🌙');
  await expect(toggle).toHaveAttribute(
    'aria-label',
    theme === 'dark'
      ? '白い画面（ライト）に切り替える'
      : '黒い画面（ダーク）に切り替える',
  );
}

/**
 * プレビュー（生徒のページ）の文字色と背景色。
 *
 * @param   page - ページ
 *
 * @returns      文字色, 背景色
 */
async function previewColors(page: Page): Promise<[string, string]> {
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  const body = page.frameLocator('#preview').locator('body');
  await expect(body).toBeVisible();
  return body.evaluate((element) => {
    const style = getComputedStyle(element);
    const root = getComputedStyle(element.ownerDocument.documentElement);
    return [style.color, root.backgroundColor] as [string, string];
  });
}

/**
 * テスト。
 */
test('最初は黒（ダーク）。切り替えると白になり、読み込み直しても保たれる。プレビューは変わらない', async ({
  page,
}, testInfo) => {
  const shot = (name: string): Promise<Buffer> =>
    page.screenshot({
      path: `${SCREENSHOT_DIR}${testInfo.project.name}-theme-${name}.png`,
    });

  await open(page);
  await expectTheme(page, 'dark');
  await show(page, 'editor');
  await shot('dark-editor');
  await show(page, 'files');
  await shot('dark-files');
  const darkPreview = await previewColors(page);
  await shot('dark-preview');
  // 生徒のページはブラウザーのふつうの表示（黒い文字）のまま
  expect(darkPreview[0]).toBe('rgb(0, 0, 0)');

  await tap(page.locator('#theme-toggle'));
  await expectTheme(page, 'light');
  expect(
    await page.evaluate(() => localStorage.getItem('web-editor:theme')),
  ).toBe('light');
  expect(await previewColors(page)).toEqual(darkPreview);

  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expectTheme(page, 'light');
  await show(page, 'editor');
  await shot('light-editor');
  await show(page, 'files');
  await shot('light-files');

  await tap(page.locator('#theme-toggle'));
  await expectTheme(page, 'dark');
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expectTheme(page, 'dark');
});

/**
 * テスト。
 */
test('localStorage が使えなくても、黒で開いて切り替えられる', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('使えません', 'SecurityError');
      },
    });
  });
  await open(page);
  await expectTheme(page, 'dark');
  await tap(page.locator('#theme-toggle'));
  await expectTheme(page, 'light');
});
