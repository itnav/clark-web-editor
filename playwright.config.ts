import { defineConfig } from '@playwright/test';

/**
 * iPad Safari に似せた User-Agent（画面の作りは幅で決めているので、主に記録用）。
 */
const IPAD_UA =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/**
 * iPad（タッチあり）の共通設定。
 */
const touch = {
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
  userAgent: IPAD_UA,
};

/**
 * 公開済みのサイトに対して確かめるときの URL（例 https://itnav.github.io/clark-web-editor/）。 未設定なら、ビルド済みの dist を手元で配って確かめる。
 */
const BASE_URL = process.env.BASE_URL;

/**
 * E2E テストの設定。ふだんはビルド済みの dist を vite preview で配って確かめる（BASE_URL があればそのサイトを確かめる）。 Chrome は環境変数 CHROME_PATH（なければ /usr/bin/google-chrome）を使う。
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './.cache/e2e-results',
  fullyParallel: true,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 5000 },
  use: {
    baseURL: BASE_URL ?? 'http://127.0.0.1:4317/',
    launchOptions: {
      executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    },
    locale: 'ja-JP',
    actionTimeout: 10_000,
  },
  projects: [
    {
      name: 'ipad-10-portrait',
      testIgnore: /single-file|offline/u,
      use: { ...touch, viewport: { width: 820, height: 1180 } },
    },
    {
      name: 'ipad-10-landscape',
      testIgnore: /single-file|offline/u,
      use: { ...touch, viewport: { width: 1180, height: 820 } },
    },
    {
      name: 'ipad-mini-portrait',
      testIgnore: /single-file|offline/u,
      use: { ...touch, viewport: { width: 744, height: 1133 } },
    },
    {
      name: 'single-file',
      testMatch: /single-file/u,
      use: { viewport: { width: 1180, height: 820 } },
    },
    {
      name: 'pc',
      testIgnore: /single-file/u,
      use: { viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: BASE_URL
    ? undefined
    : {
        command: 'bunx vite preview --port 4317 --strictPort --host 127.0.0.1',
        url: 'http://127.0.0.1:4317/',
        reuseExistingServer: false,
      },
});
