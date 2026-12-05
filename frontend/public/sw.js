// NEXORA service worker — Prompt 4
// Strategies:
//  - Static assets (JS/CSS/icons/manifest/fonts): CacheFirst (stale while revalidate for same-origin files)
//  - Navigations: NetworkFirst, cache "/" shell, offline.html as last resort
//  - API GET metadata (projects/tasks/issues/...): NetworkFirst with bounded cache; never cache auth/secret-ish paths
//  - API writes: pass through (offline queue is handled in the page via sync queue)
const VERSION = 'nexora-v1';
const STATIC_CACHE = VERSION + '-static';
const META_CACHE = VERSION + '-meta';
const OFFLINE_URL = '/offline.html';
const PRECACHE = ['/', '/index.html', '/manifest.webmanifest', '/offline.html', '/icons/icon-192.png', '/icons/icon-512.png'];
const NEVER_CACHE_PATHS = [/\/auth\//i, /\/token/i, /\/secret/i, /\/password/i, /\/login/i, /\/oauth/i];

function isNeverCache(url) {
  return NEVER_CACHE_PATHS.some((re) => re.test(url.pathname));
}
function isStaticAsset(url) {
  return /\.(js|css|png|jpg|jpeg|svg|ico|webp|woff2?|ttf|webmanifest)$/i.test(url.pathname);
}
function isApiRead(url, request) {
  return request.method === 'GET' && url.pathname.startsWith('/api/') && !isNeverCache(url);
}
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    fetch(request).then((res) => { if (res && res.status === 200) cache.put(request, res.clone()); }).catch(() => {});
    return cached;
  }
  const res = await fetch(request);
  if (res && res.status === 200 && request.method === 'GET') cache.put(request, res.clone());
  return res;
}
async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.status === 200 && request.method === 'GET' && !isNeverCache(new URL(request.url))) {
      cache.put(request, res.clone());
    }
    return res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const fb = await cache.match(fallbackUrl) || await caches.match(fallbackUrl);
      if (fb) return fb;
    }
    throw err;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // writes go to network; page-level queue handles offline retries
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (isNeverCache(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, STATIC_CACHE, OFFLINE_URL));
    return;
  }
  if (url.origin === self.location.origin && isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }
  if (isApiRead(url, request)) {
    event.respondWith(networkFirst(request, META_CACHE));
    return;
  }
  // Cross-origin fonts/CDN: network only (no unaudited caching).
});
