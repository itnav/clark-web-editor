/// <reference lib="webworker" />

/*
 * オフライン用の Service Worker。
 *
 * エディター本体（1つの HTML にすべて入っている）とアイコンなどを保存しておき、
 * 通信できないときは保存したものを返す。通信できるときは常に新しいものを取りに行く（ネットワーク優先）。
 * 生徒のファイルのプレビューには使っていない（プレビューは data: URL 方式）。
 */

const sw = /** @type {ServiceWorkerGlobalScope} */ (
  /** @type {unknown} */ (self)
);
// github.io では同じ組織の別サイトとオリジン（保存場所）を共有するため、名前に接頭辞をつけ、自分のキャッシュだけを扱う
const CACHE_PREFIX = 'clark-web-editor-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_FILES))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (
    request.method !== 'GET' ||
    new URL(request.url).origin !== sw.location.origin
  ) {
    return;
  }
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) {
          return cached;
        }
        const fallback =
          request.mode === 'navigate'
            ? await cache.match('./index.html')
            : undefined;
        return fallback ?? Response.error();
      }),
  );
});
