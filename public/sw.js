// Мінімальний Service Worker без застарілого HTML-кешу: статика й шрифти cache-first, сторінки завжди network-first.
const CACHE = 'zk-static-v1';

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

const isStaticAsset = (url) => (
  url.pathname.startsWith('/assets/')
  || url.pathname.startsWith('/fonts/')
  || url.pathname.startsWith('/icons/')
  || url.pathname.startsWith('/models/')
  || url.pathname === '/mark.svg'
  || url.pathname === '/apple-touch-icon.png'
);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isStaticAsset(url)) {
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

  // Навігація і документи: мережа перша, кеш лише офлайн
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
  }
});
