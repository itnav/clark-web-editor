import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * 予備の1ファイル版（dist-single/web-editor.html）を file:// で開いても、 Service Worker なしでフォルダとパスのプレビューが動くことを確かめる。
 */
const SINGLE_FILE_URL = new URL(
  '../dist-single/web-editor.html',
  import.meta.url,
).href;

/**
 * テスト。
 */
test('1ファイル版を file:// で開いても ./css/style.css が読み込まれ、JS が動く', async ({
  page,
}) => {
  expect(SINGLE_FILE_URL.startsWith('file://')).toBe(true);
  expect(fileURLToPath(SINGLE_FILE_URL)).toContain('dist-single');
  await page.goto(SINGLE_FILE_URL);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.locator('.tree-item[data-path=""]').click();
  await page.locator('#new-folder').click();
  await page.locator('dialog input').fill('css');
  await page.locator('dialog .dialog-ok').click();
  await page.locator('#new-file').click();
  await page.locator('dialog input').fill('style.css');
  await page.locator('dialog .dialog-ok').click();
  await expect(page.locator('#editor-path')).toHaveText('css/style.css');
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('h1 { color: rgb(0, 128, 0); }');

  await page.locator('.tree-item[data-path="index.html"]').click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(
    '<!DOCTYPE html><html><head><link rel="stylesheet" href="./css/style.css"></head><body><h1>hi</h1><p id="out"></p><script src="script.js"></script></body></html>',
  );
  await page.locator('.tree-item[data-path="script.js"]').click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(
    "document.querySelector('#out').textContent = 7 + 5;",
  );

  await page.locator('#refresh').click();
  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(0, 128, 0)');
  await expect(frame.locator('#out')).toHaveText('12');

  await expect(page.locator('#save-status')).toHaveText('保存しました');
  await page.reload();
  await expect(
    page.locator('.tree-item[data-path="css/style.css"]'),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
