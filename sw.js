// 記帳 PWA 的 Service Worker：外殼 cache-first，換版時改下面的 VERSION 就會自動更新。
const VERSION = '115.12.16.02-a';
const CACHE = 'ledger-' + VERSION;
const PH = 'https://unpkg.com/@phosphor-icons/web@2.1.2/src/regular/';
const SHELL = ['./', './index.html', './app.css', './app.js', './dash.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
const EXTRA = [PH + 'style.css', PH + 'Phosphor.woff2'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    // 圖示字型：失敗也不擋安裝（離線時先裝不起來的話下次上線會補）
    await Promise.allSettled(EXTRA.map(async u => {
      const r = await fetch(u, { mode: 'cors' });
      if (r.ok) await c.put(u, r);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('ledger-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return; // POST（API）一律放行
  const url = new URL(req.url);
  if (url.pathname.endsWith('/dev-data.json')) return; // 本機測試資料不快取
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        const r = await fetch(req);
        if (r.ok) c.put(req, r.clone());
        return r;
      } catch (err) {
        if (req.mode === 'navigate') return (await c.match('./index.html')) || Response.error();
        return Response.error();
      }
    })());
  } else if (url.origin === 'https://unpkg.com') {
    // 圖示字型：有快取就用，同時背景更新
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});
