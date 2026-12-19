// Service Worker з автоматичним версіонуванням кешу (__BUILD_ID__ штампується під час vite build):
// - /version.json та навігація: завжди network-first (no-store)
// - /assets/ (хезшовані чанки Vite): cache-first (immutable)
// - нехешована статика (/models/, /fonts/, /icons/, /mark.svg): stale-while-revalidate + авто-очистка при зміні BUILD_ID
const CACHE = 'zk-static-__BUILD_ID__';

self.addEventListener('install', (e) => {
  e.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  const msg = e.data;
  if (msg === 'SKIP_WAITING' || msg?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (msg === 'PURGE_ALL' || msg?.type === 'PURGE_ALL') {
    e.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
});

const isHashedAsset = (url) => url.pathname.startsWith('/assets/');
const isUnhashedStatic = (url) => (
  url.pathname.startsWith('/fonts/')
  || url.pathname.startsWith('/icons/')
  || url.pathname.startsWith('/models/')
  || url.pathname === '/mark.svg'
  || url.pathname === '/apple-touch-icon.png'
  || url.pathname === '/manifest.webmanifest'
);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // version.json: НІКОЛИ не кешувати
  if (url.pathname === '/version.json') {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  // Навігація і документи: мережа перша з no-store, кеш лише офлайн
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
    return;
  }

  // Хешовані Vite-чанки: immutable cache-first
  if (isHashedAsset(url)) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res && res.status === 200) cache.put(req, res.clone()).catch(() => {});
        return res;
      }),
    );
    return;
  }

  // Нехешовані ресурси (моделі, шрифти, іконки): stale-while-revalidate
  if (isUnhashedStatic(url)) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const net = fetch(req)
          .then((res) => {
            if (res && res.status === 200) cache.put(req, res.clone()).catch(() => {});
            return res;
          })
          .catch(() => null);
        return hit || (await net) || Response.error();
      }),
    );
  }
});
