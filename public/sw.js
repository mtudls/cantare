// Cantare service worker (v017).
// Shell: precached, served cache-first (warm start needs no network). A new sw.js version replaces it as a whole.
// Carol pack: /data/pack.<ver>.json is immutable; kept in its own cache that survives shell updates.
// Never touched: /cue.bin, /cdn-cgi/, /api/, /ws, /admin (live or private).
const VERSION = '017';
const SHELL_CACHE = `cantare-pwa-${VERSION}`;
const DATA_CACHE = 'cantare-data';
const SHELL = [
  '/index.html',
  '/styles.css',
  '/icons/icon.svg',
  '/icons/badge-monochrome.png',
  '/js/app.js',
  '/js/carols.js',
  '/js/audio.js',
  '/js/sync.js',
  '/js/qr.js',
  '/js/labels.js',
  '/js/carol-timing.js',
];
const VARIANTS = ['/v1', '/v2', '/v3'];
const BYPASS = ['/cue.bin', '/cdn-cgi/', '/api/', '/ws', '/admin', '/manifest.webmanifest', '/sw.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

function isOk(res) {
  return res && res.ok && res.type === 'basic';
}

// Shell page: cached copy at once, refreshed in the background for the next start.
async function shellPage(req, key) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(key);
  const fresh = fetch(req)
    .then((res) => {
      if (isOk(res)) cache.put(key, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) return cached;
  return (await fresh) || (await cache.match('/index.html')) || Response.error();
}

async function cacheFirst(req, cacheName, onStore) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (isOk(res)) {
    await cache.put(req, res.clone());
    if (onStore) onStore(cache);
  }
  return res;
}

// Offline start must still find the pack: last good meta is the fallback.
async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (isOk(res)) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || Response.error();
  }
}

// Keep only the newest pack file.
async function prunePacks(cache, keepUrl) {
  for (const k of await cache.keys()) {
    const p = new URL(k.url).pathname;
    if (/^\/data\/pack\..+\.json$/.test(p) && k.url !== keepUrl) cache.delete(k);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (BYPASS.some((p) => path === p || path.startsWith(p))) return;

  if (req.mode === 'navigate') {
    const key = VARIANTS.includes(path.replace(/\/$/, '')) ? path.replace(/\/$/, '') : '/index.html';
    event.respondWith(shellPage(req, key));
    return;
  }

  if (path === '/data/pack-meta.json') {
    event.respondWith(networkFirst(req, DATA_CACHE));
    return;
  }
  if (path.startsWith('/data/')) {
    event.respondWith(cacheFirst(req, DATA_CACHE, (cache) => prunePacks(cache, req.url)));
    return;
  }

  event.respondWith(cacheFirst(req, SHELL_CACHE));
});

// Notification icon & monochrome status-bar badge support (non-blocking if notifications disabled)
self.addEventListener('push', (event) => {
  let data = { title: 'Cantare', body: '' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Cantare', {
      body: data.body || '',
      icon: '/api/logo/192.png',
      badge: '/icons/badge-monochrome.png',
      silent: true,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow('/');
    })
  );
});
