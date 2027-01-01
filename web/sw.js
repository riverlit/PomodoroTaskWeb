const CACHE_NAME = 'ptw-app-shell-v108';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest?v=108',
  './css/app.css?v=108',
  './js/storage-idb.js',
  './js/color-picker.js',
  './js/date-range-picker.js',
  './js/stats-charts.js',
  './js/stats-ui.js',
  './js/fx-rates.js',
  './js/ledger-stats-charts.js',
  './js/ledger-stats-ui.js',
  './js/ledger-ui.js',
  './js/sound.js',
  './js/mobile-bridge.js',
  './js/timer-engine.js',
  './js/sync-client.js',
  './js/app.js?v=108',
  './icons/favicon.svg?v=108',
  './icons/icon-192.png?v=108',
  './icons/icon-512.png?v=108',
  './icons/apple-touch-icon.png?v=108'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network-first with cache fallback for offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Static assets: network-first (ETag revalidated) with cache fallback so HTML/CSS/JS never go out of sync after deploy
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('./index.html');
      }
    })
  );
});
