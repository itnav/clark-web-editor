import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * スクリーンショットの保存先（リポジトリには入れない）。
 */
const SCREENSHOT_DIR = fileURLToPath(
  new URL('../.cache/e2e-screenshots/', import.meta.url),
);
mkdirSync(SCREENSHOT_DIR, { recursive: true });

/**
 * 赤い h1 の style.css。
 */
const STYLE_CSS = `h1 {
  color: rgb(200, 0, 0);
}
`;

/**
 * タッチ端末か。
 *
 * @param   page - ページ
 *
 * @returns      タッチ端末なら true
 */
function hasTouch(page: Page): Promise<boolean> {
  return page.evaluate(() => navigator.maxTouchPoints > 0);
}

/**
 * タッチ端末ならタップ、そうでなければクリック。
 *
 * @param locator - 押す要素
 */
async function tap(locator: Locator): Promise<void> {
  await ((await hasTouch(locator.page())) ? locator.tap() : locator.click());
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
 * ファイル一覧の項目。
 *
 * @param   page - ページ
 * @param   path - パス（ルートは `''`）
 *
 * @returns      項目
 */
function treeItem(page: Page, path: string): Locator {
  return page.locator(`.tree-item[data-path="${path}"]`);
}

/**
 * 要素の真ん中の位置。
 *
 * @param   locator - 要素
 *
 * @returns         画面上の位置
 */
async function center(locator: Locator): Promise<{ x: number; y: number }> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('要素が見えません');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * タッチの1点。
 *
 * @param   x - 画面上の x
 * @param   y - 画面上の y
 *
 * @returns   CDP に渡す touchPoints
 */
function point(
  x: number,
  y: number,
): { id: number; radiusX: number; radiusY: number; x: number; y: number }[] {
  return [
    { x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4 },
  ];
}

/**
 * 本物の指と同じ経路（タッチ → Pointer Events・スクロール）で、長押ししてから動かして離す。
 *
 * @param page      - ページ
 * @param from      - 始めの位置
 * @param to        - 離す位置
 * @param holdMs    - 長押しする時間（0 ならすぐ動かす＝スクロール）
 * @param onHovered - 離す前（落とし先の上にいる間）に呼ぶ
 */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  holdMs: number,
  onHovered?: () => Promise<void>,
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: point(from.x, from.y),
  });
  if (holdMs > 0) {
    await page.waitForTimeout(holdMs);
  }
  const steps = 12;
  for (let index = 1; index <= steps; index += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(
        from.x + ((to.x - from.x) * index) / steps,
        from.y + ((to.y - from.y) * index) / steps,
      ),
    });
    await page.waitForTimeout(16);
  }
  await onHovered?.();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp.detach();
}

/**
 * マウスで押したまま動かして離す。
 *
 * @param page      - ページ
 * @param from      - 始めの位置
 * @param to        - 離す位置
 * @param onHovered - 離す前に呼ぶ
 */
async function mouseDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  onHovered?: () => Promise<void>,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await onHovered?.();
  await page.mouse.up();
}

/**
 * ファイル一覧で、source を target（フォルダか、ファイルのあるフォルダ）へドラッグする（タッチなら長押し）。
 *
 * @param page      - ページ
 * @param source    - つかむ項目のパス
 * @param target    - 落とす項目のパス
 * @param onHovered - 離す前に呼ぶ
 */
async function drag(
  page: Page,
  source: string,
  target: string,
  onHovered?: () => Promise<void>,
): Promise<void> {
  await show(page, 'files');
  const from = await center(treeItem(page, source));
  const to = await center(treeItem(page, target));
  await ((await hasTouch(page))
    ? touchDrag(page, from, to, 650, onHovered)
    : mouseDrag(page, from, to, onHovered));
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
 * ファイル一覧からファイルを開く。
 *
 * @param page - ページ
 * @param path - パス
 */
async function openFile(page: Page, path: string): Promise<void> {
  await show(page, 'files');
  await tap(treeItem(page, path));
  await show(page, 'editor');
  await expect(page.locator('#editor-path')).toHaveText(path);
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
 * フォルダを作る。
 *
 * @param page - ページ
 * @param name - フォルダ名
 */
async function newFolder(page: Page, name: string): Promise<void> {
  await show(page, 'files');
  await tap(treeItem(page, ''));
  await tap(page.locator('#new-folder'));
  const dialog = page.locator('dialog.dialog');
  await dialog.locator('input').fill(name);
  await tap(dialog.locator('.dialog-ok'));
  await expect(treeItem(page, name)).toBeVisible();
}

test('style.css を css フォルダへドラッグで移すと、パスが壊れてコンソールに出て、index.html を直すと効く', async ({
  page,
}, testInfo) => {
  await open(page);
  await openFile(page, 'style.css');
  await setEditorText(page, STYLE_CSS);
  await newFolder(page, 'css');

  // 落とす前：落とし先のフォルダが強調され、「へ移動」と出る
  await drag(page, 'style.css', 'css', async () => {
    await expect(treeItem(page, 'css')).toHaveClass(/is-drop-target/u);
    await expect(page.locator('.drag-ghost')).toContainText(
      '「css」フォルダへ移動',
    );
    await page.screenshot({
      path: `${SCREENSHOT_DIR}${testInfo.project.name}-drag.png`,
    });
  });
  await expect(page.locator('.drag-ghost')).toHaveCount(0);
  await expect(treeItem(page, 'css/style.css')).toBeVisible();
  await expect(treeItem(page, 'style.css')).toHaveCount(0);
  // 移したファイルを開いたまま、エディターも新しいパスについていく
  await expect(page.locator('#editor-path')).toHaveText('css/style.css');

  // パスは書き換えないので、プレビューのコンソールに見つからないと出る
  await show(page, 'preview');
  const console_ = page.locator('#console-list');
  await expect(console_).toContainText(
    'index.html の "style.css" が見つからないので読み込まれませんでした',
  );
  await expect(console_).toContainText('"./css/style.css" と書きます');
  const h1 = page.frameLocator('#preview').locator('h1');
  await expect(h1).not.toHaveCSS('color', 'rgb(200, 0, 0)');

  // 生徒が index.html を直すと効く
  await openFile(page, 'index.html');
  const html = await page.evaluate(() =>
    [...document.querySelectorAll('.cm-line')]
      .map((line) => line.textContent)
      .join('\n'),
  );
  await setEditorText(
    page,
    html.replace('href="style.css"', 'href="./css/style.css"'),
  );
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(h1).toHaveCSS('color', 'rgb(200, 0, 0)');
  await expect(console_).not.toContainText('見つからない');

  // 読み込み直しても、移した結果が残っている（IndexedDB）
  await page.waitForTimeout(700);
  await open(page);
  await show(page, 'files');
  await expect(treeItem(page, 'css/style.css')).toBeVisible();
  await expect(treeItem(page, 'style.css')).toHaveCount(0);
});

test('移せない場所（自分の中のフォルダ）に落とすと止めて知らせ、つかまずに動かすとスクロールになる', async ({
  page,
}) => {
  await open(page);
  await newFolder(page, 'images');
  await show(page, 'files');
  await tap(treeItem(page, 'images'));
  await tap(page.locator('#new-folder'));
  const dialog = page.locator('dialog.dialog');
  await dialog.locator('input').fill('icons');
  await tap(dialog.locator('.dialog-ok'));
  await expect(treeItem(page, 'images/icons')).toBeVisible();

  await drag(page, 'images', 'images/icons', async () => {
    await expect(treeItem(page, 'images/icons')).toHaveClass(
      /is-drop-invalid/u,
    );
    await expect(page.locator('.drag-ghost')).toContainText(
      'ここには移動できません',
    );
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('移動できません');
  await expect(dialog).toContainText(
    'フォルダ「images」を、その中にある「images/icons」には移動できません。',
  );
  await tap(dialog.locator('.dialog-ok'));
  await expect(treeItem(page, 'images/icons')).toBeVisible();

  if (await hasTouch(page)) {
    // 長押しせずに指を動かす＝スクロール。何も移らない
    const from = await center(treeItem(page, 'script.js'));
    const to = await center(treeItem(page, 'images'));
    await touchDrag(page, from, to, 0);
    await page.waitForTimeout(300);
    await expect(page.locator('.drag-ghost')).toHaveCount(0);
    await expect(treeItem(page, 'script.js')).toBeVisible();
    await expect(treeItem(page, 'images/script.js')).toHaveCount(0);
  }
});

test('「移動…」で移動先を選べる。同じ名前があるフォルダは選べない', async ({
  page,
}) => {
  await open(page);
  await newFolder(page, 'js');
  await show(page, 'files');
  await tap(treeItem(page, 'script.js'));
  await show(page, 'files');
  await tap(page.locator('#move'));
  const dialog = page.locator('dialog.dialog');
  await expect(dialog).toContainText('「script.js」をどのフォルダへ移しますか');
  await expect(
    dialog.locator('.dialog-choice', { hasText: 'いちばん上のフォルダ' }),
  ).toContainText('今ここにあります');
  await tap(dialog.locator('.dialog-choice', { hasText: 'js/' }));
  await tap(dialog.locator('.dialog-ok'));
  await expect(treeItem(page, 'js/script.js')).toBeVisible();
  await expect(page.locator('#editor-path')).toHaveText('js/script.js');

  // 同じ名前があるフォルダは選べない
  await tap(treeItem(page, ''));
  await tap(page.locator('#new-file'));
  await dialog.locator('input').fill('script.js');
  await tap(dialog.locator('.dialog-ok'));
  await show(page, 'files');
  await tap(treeItem(page, 'script.js'));
  await show(page, 'files');
  await tap(page.locator('#move'));
  const jsChoice = dialog.locator('.dialog-choice', { hasText: 'js/' });
  await expect(jsChoice.locator('input')).toBeDisabled();
  await expect(jsChoice).toContainText('同じ名前の「script.js」がもうあります');
  await tap(dialog.locator('.dialog-cancel'));
});

test('Emmet・閉じタグ・コメントの切り替え・検索（キーボード）と、記号バーの Tab・元に戻す', async ({
  page,
}) => {
  await open(page);
  await openFile(page, 'index.html');
  await setEditorText(page, '');
  const content = page.locator('.cm-content');
  const text = (): Promise<string> =>
    page.evaluate(() =>
      [...document.querySelectorAll('.cm-line')]
        .map((line) => line.textContent)
        .join('\n'),
    );

  await page.keyboard.type('ul>li*3');
  await page.keyboard.press('Tab');
  expect(await text()).toBe(
    '<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>',
  );

  await setEditorText(page, '');
  await page.keyboard.type('<p>');
  expect(await text()).toBe('<p></p>');

  await page.keyboard.press('ControlOrMeta+/');
  expect(await text()).toBe('<!-- <p></p> -->');

  // 記号バーの Tab でも Emmet が広がる。元に戻すボタンで戻る
  await setEditorText(page, 'div');
  await tap(page.locator('.symbol', { hasText: /^Tab$/u }));
  expect(await text()).toBe('<div></div>');
  await tap(page.locator('.symbol[title="元に戻す"]'));
  expect(await text()).toBe('div');

  // 検索と置換（日本語の表示）
  await content.click();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.locator('.cm-search')).toBeVisible();
  await expect(page.locator('.cm-search')).toContainText('すべて置換');
  await page.keyboard.press('Escape');

  // CSS の省略記法
  await openFile(page, 'style.css');
  await setEditorText(page, 'h1 {\n  m10');
  await page.keyboard.press('Tab');
  expect(await text()).toContain('margin: 10px;');
});

test('外部のサイトの画像は読み込まず、コンソールに日本語で知らせる', async ({
  page,
}) => {
  // 外部へ届いた（応答があった）通信。CSP で止められたものは応答がない
  const reached: string[] = [];
  const blocked: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('example.com')) {
      reached.push(response.url());
    }
  });
  page.on('requestfailed', (request) => {
    if (request.url().includes('example.com')) {
      blocked.push(request.failure()?.errorText ?? '');
    }
  });
  await open(page);
  await openFile(page, 'index.html');
  await setEditorText(
    page,
    '<!DOCTYPE html>\n<html lang="ja">\n<head><meta charset="UTF-8"><title>t</title></head>\n<body>\n<img src="https://example.com/cat.png" alt="ねこ">\n</body>\n</html>\n',
  );
  await show(page, 'preview');
  await tap(page.locator('#refresh'));
  await expect(page.locator('#console-list')).toContainText(
    'このエディターでは外部のサイトから読み込めません。画像は「画像などを追加」でファイルとして入れてください（https://example.com/cat.png）',
  );
  expect(reached).toEqual([]);
  for (const reason of blocked) {
    expect(reason).toMatch(/csp/iu);
  }
});

test('イトナブのロゴは新しいタブで開き、ヘルプにコピーライトと操作の一覧がある', async ({
  page,
}) => {
  await open(page);
  await expect(page).toHaveTitle('Web エディター｜イトナブ');
  const brand = page.locator('a.brand');
  await expect(brand).toHaveAttribute('href', 'https://itnav.co.jp/');
  await expect(brand).toHaveAttribute('target', '_blank');
  await expect(brand.locator('svg path[fill="#3e9f78"]')).toHaveCount(3);
  await tap(page.locator('#help'));
  const help = page.locator('#help-dialog');
  await expect(help).toBeVisible();
  await expect(help).toContainText('© 2026 ITNAV（株式会社イトナブ）');
  await expect(help).toContainText('ZIP 書き出し');
  await expect(help).toContainText('検索と置換');
  await expect(
    help.locator('a[href="https://github.com/itnav/clark-web-editor"]'),
  ).toBeVisible();
  await tap(help.locator('button[type="submit"]'));
  await expect(help).toBeHidden();
});
