import { expect, test } from '@playwright/test';

test('一度開けば、通信できなくても Service Worker でエディターが開ける', async ({
  context,
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Service Worker がページを受け持つまで待つ
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expect(
    page.locator('.tree-item[data-path="index.html"]'),
  ).toBeVisible();
  await context.setOffline(false);
});
