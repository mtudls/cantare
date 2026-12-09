// Cantare service worker (version & build stamp injected per deploy from content).
// Shell: precached per build stamp and served only from that cache (warm start needs no network; no version skew).
// Carol pack: /data/pack.<ver>.json is immutable; kept in its own cache that survives shell updates.
// Never touched: /cue.bin, /cdn-cgi/, /api/, /ws, /admin (live or private).
const VERSION = '__BUILD_STAMP__';
const STAMP = '__STAMP__';
const SHELL_CACHE = `cantare-pwa-${VERSION}`;
const DATA_CACHE = 'cantare-data';
const SHELL_INDEX = STAMP && STAMP !== '__STAMP__' ? `/index.html?v=${STAMP}` : '/index.html';
const SHELL = [
  '/index.html',
  '/styles.css',
  '/icons/icon.svg',
  '/icons/badge-monochrome.png',
  '/js/shell.js', // carols + labels + playhead + cue + sync + app, built by scripts/build-shell.mjs
  '/js/audio.js',
  '/js/qr.js',
  '/js/carol-timing.js',
  '/js/move-sheet.js', // „Przenieś moją aplikację…” sheet, loaded on tap
  '/js/carol-search.js', // conductor songbook search, loaded on first focus
];
const VARIANTS = ['/v1', '/v2', '/v3'];
const BYPASS = ['/cue.bin', '/cdn-cgi/', '/api/', '/ws', '/admin', '/js/admin', '/manifest.webmanifest', '/sw.js'];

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

// Shell page: always the copy installed with this version, so the HTML and its scripts can never
// come from different releases. A new release arrives as a new sw.js, which installs a whole new shell.
async function shellPage(req, key) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = (await cache.match(key)) || (await cache.match(SHELL_INDEX)) || (await cache.match('/index.html'));
  if (cached) return cached;
  return fetch(req);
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

// Offline or on a saturated cell the last good meta answers after 3 s instead of hanging for 30+.
async function networkFirst(req, cacheName, timeoutMs = 3000) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  const fresh = fetch(req).then((res) => {
    if (isOk(res)) cache.put(req, res.clone());
    return res;
  });
  if (!cached) return fresh;
  fresh.catch(() => {});
  const late = new Promise((resolve) => setTimeout(() => resolve(cached), timeoutMs));
  return Promise.race([fresh.catch(() => cached), late]);
}

// No network and no stored meta: describe the pack file this phone already holds.
async function packMetaFromCache() {
  const cache = await caches.open(DATA_CACHE);
  for (const k of await cache.keys()) {
    const m = /^\/data\/pack\.(.+)\.json$/.exec(new URL(k.url).pathname);
    if (m) {
      return new Response(JSON.stringify({ ver: m[1], url: `/data/pack.${m[1]}.json` }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }
  return Response.error();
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
  if (req.referrer) {
    try {
      if (new URL(req.referrer).pathname.startsWith('/admin')) return;
    } catch {
      /* ignore */
    }
  }

  if (req.mode === 'navigate') {
    const key = VARIANTS.includes(path.replace(/\/$/, '')) ? path.replace(/\/$/, '') : SHELL_INDEX;
    event.respondWith(shellPage(req, key));
    return;
  }

  if (path === '/data/pack-meta.json') {
    event.respondWith(networkFirst(req, DATA_CACHE).catch(packMetaFromCache));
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
