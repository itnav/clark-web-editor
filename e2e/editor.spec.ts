import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

/**
 * スクリーンショットの保存先（リポジトリには入れない）。
 */
const SCREENSHOT_DIR = fileURLToPath(
  new URL('../.cache/e2e-screenshots/', import.meta.url),
);
/**
 * 保存先を作る。
 */
mkdirSync(SCREENSHOT_DIR, { recursive: true });

/**
 * 電卓の index.html。
 */
const INDEX_HTML = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<title>電卓</title>
<link rel="stylesheet" href="./css/style.css">
</head>
<body>
<h1>たし算</h1>
<input id="a" type="number"> + <input id="b" type="number">
<button id="calc">=</button>
<span id="result"></span>
<script src="script.js"></script>
</body>
</html>
`;

/**
 * css/style.css。
 */
const STYLE_CSS = `h1 {
color: rgb(200, 0, 0);
}
`;

/**
 * 電卓の script.js。
 */
const SCRIPT_JS = `const button = document.querySelector('#calc');
button.addEventListener('click', () => {
const a = Number(document.querySelector('#a').value);
const b = Number(document.querySelector('#b').value);
document.querySelector('#result').textContent = a + b;
console.log('答え', a + b);
});
`;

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
 * 狭い画面ならタブを押して、その区画を出す（1タップで行けることも確かめる）。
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
 * ファイル一覧の項目。
 *
 * @param page - ページ
 * @param path - パス
 */
async function treeItem(page: Page, path: string): Promise<Locator> {
  await show(page, 'files');
  return page.locator(`.tree-item[data-path="${path}"]`);
}

/**
 * ファイル一覧からファイルを開く。
 *
 * @param page - ページ
 * @param path - パス
 */
async function openFile(page: Page, path: string): Promise<void> {
  await tap(await treeItem(page, path));
  await show(page, 'editor');
  await expect(page.locator('#editor-path')).toHaveText(path);
}

/**
 * エディターの中身を入れ替える。
 *
 * @param page - ページ
 * @param text - 入れる中身
 */
async function setEditorText(page: Page, text: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
}

/**
 * ダイアログに答える（value が null なら入力せずに OK）。
 *
 * @param page  - ページ
 * @param value - 入力する名前
 */
async function answerDialog(page: Page, value: string | null): Promise<void> {
  const dialog = page.locator('dialog.dialog');
  await expect(dialog).toBeVisible();
  if (value !== null) {
    await dialog.locator('input').fill(value);
  }
  await tap(dialog.locator('.dialog-ok'));
  await expect(dialog).toBeHidden();
}

/**
 * テスト。
 */
test('css フォルダを作って ./css/style.css を読み、電卓が動き、読み込み直しても残り、ZIP で書き出せる', async ({
  page,
}, testInfo) => {
  const shot = (name: string): Promise<Buffer> =>
    page.screenshot({
      path: `${SCREENSHOT_DIR}${testInfo.project.name}-${name}.png`,
    });

  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');

  // 最初は3つのファイルがある
  await show(page, 'files');
  for (const path of ['index.html', 'style.css', 'script.js']) {
    await expect(page.locator(`.tree-item[data-path="${path}"]`)).toBeVisible();
  }

  // css フォルダを作り、その中に style.css を作る
  await tap(await treeItem(page, ''));
  await tap(page.locator('#new-folder'));
  await answerDialog(page, 'css');
  await expect(page.locator('#target-folder')).toHaveText('作る場所：css/');
  await tap(page.locator('#new-file'));
  await answerDialog(page, 'style.css');
  await show(page, 'editor');
  await expect(page.locator('#editor-path')).toHaveText('css/style.css');
  await setEditorText(page, STYLE_CSS);

  // 記号バー：タップで記号が入り、エディターのフォーカスが外れない
  await page.keyboard.press('ControlOrMeta+End');
  await tap(page.locator('.symbol', { hasText: /^\/$/u }));
  await tap(page.locator('.symbol', { hasText: /^\/$/u }));
  await expect(page.locator('.cm-content')).toContainText('//');
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');

  await openFile(page, 'index.html');
  await setEditorText(page, INDEX_HTML);
  await openFile(page, 'script.js');
  await setEditorText(page, SCRIPT_JS);
  await shot('1-editor');

  // プレビューで 7 + 5 = 12
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(200, 0, 0)');
  await frame.locator('#a').fill('7');
  await frame.locator('#b').fill('5');
  await tap(frame.locator('#calc'));
  await expect(frame.locator('#result')).toHaveText('12');
  await expect(page.locator('#console-list')).toContainText('答え 12');
  await shot('2-preview');
  await show(page, 'files');
  await shot('3-files');

  // 読み込み直しても残っている
  await expect(page.locator('#save-status')).toHaveText('保存しました');
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expect(await treeItem(page, 'css/style.css')).toBeVisible();
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(page.frameLocator('#preview').locator('h1')).toHaveCSS(
    'color',
    'rgb(200, 0, 0)',
  );
  await page.frameLocator('#preview').locator('#a').fill('7');
  await page.frameLocator('#preview').locator('#b').fill('5');
  await tap(page.frameLocator('#preview').locator('#calc'));
  await expect(page.frameLocator('#preview').locator('#result')).toHaveText(
    '12',
  );

  // ZIP で書き出す
  const downloadPromise = page.waitForEvent('download');
  await tap(page.locator('#export-zip'));
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^my-site-\d{8}-\d{4}\.zip$/u);
  const zipPath = testInfo.outputPath('site.zip');
  await download.saveAs(zipPath);
  const entries = unzipSync(new Uint8Array(await readFile(zipPath)));
  expect(Object.keys(entries).toSorted()).toEqual([
    'css/',
    'css/style.css',
    'index.html',
    'script.js',
    'style.css',
  ]);
  expect(strFromU8(entries['index.html'] ?? new Uint8Array())).toContain(
    './css/style.css',
  );

  // パスを間違えると CSS が効かない（本物と同じ）。コンソールにヒントが出る
  await openFile(page, 'index.html');
  await setEditorText(
    page,
    INDEX_HTML.replace('./css/style.css', './style.css'),
  );
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(page.frameLocator('#preview').locator('h1')).not.toHaveCSS(
    'color',
    'rgb(200, 0, 0)',
  );
  await openFile(page, 'index.html');
  await setEditorText(
    page,
    INDEX_HTML.replace('./css/style.css', './css/styles.css'),
  );
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(page.frameLocator('#preview').locator('h1')).not.toHaveCSS(
    'color',
    'rgb(200, 0, 0)',
  );
  await expect(page.locator('#console-list')).toContainText(
    '"./css/styles.css" が見つからないので読み込まれませんでした',
  );
  await shot('4-wrong-path');
});

/**
 * テスト。
 */
test('名前変更・削除（確認つき）・最初からやり直す', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');

  await tap(await treeItem(page, 'style.css'));
  await show(page, 'files');
  await tap(page.locator('#rename'));
  await answerDialog(page, 'main.css');
  await expect(page.locator('.tree-item[data-path="main.css"]')).toBeVisible();
  await expect(page.locator('.tree-item[data-path="style.css"]')).toHaveCount(
    0,
  );

  // 削除は確認が出て、「やめる」なら消えない
  await tap(page.locator('#delete'));
  await tap(page.locator('dialog.dialog .dialog-cancel'));
  await expect(page.locator('.tree-item[data-path="main.css"]')).toBeVisible();
  await tap(page.locator('#delete'));
  await answerDialog(page, null);
  await expect(page.locator('.tree-item[data-path="main.css"]')).toHaveCount(0);

  await tap(page.locator('#reset'));
  await answerDialog(page, null);
  await show(page, 'files');
  await expect(page.locator('.tree-item[data-path="style.css"]')).toBeVisible();
});

/**
 * テスト。
 */
test('JavaScript のエラーがコンソールに出る・リンクで別のページへ行ける', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await openFile(page, 'script.js');
  await setEditorText(page, 'console.log("start");\nnotDefined();\n');
  await openFile(page, 'index.html');
  await setEditorText(
    page,
    '<!DOCTYPE html><html><body><a id="go" href="about.html">about</a><script src="script.js"></script></body></html>',
  );
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(page.locator('#console-list')).toContainText('start');
  await expect(page.locator('#console-list .console-error')).toContainText(
    'notDefined',
  );
  await expect(page.locator('#console-list .console-error')).toContainText(
    'script.js の 2 行目',
  );

  await tap(page.frameLocator('#preview').locator('#go'));
  await expect(page.frameLocator('#preview').locator('h1')).toHaveText(
    '404 Not Found',
  );
  await expect(page.locator('#preview-label')).toHaveText('about.html の表示');
});
