// Service worker: офлайн-режим. Кэшируются только файлы приложения с нашего домена.
// ⚠️ Меняйте версию при каждом обновлении сайта — так пользователи получат свежие файлы
const VERSION = 'fixa-v1.4.3';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/css/app.css',
  '/js/app.js', '/js/ui.js', '/js/i18n.js', '/js/bionic.js', '/js/settings.js', '/js/db.js',
  '/js/config.js', '/js/reader.js', '/js/pager.js', '/js/look.js', '/js/support.js', '/js/covers.js', '/js/views.js', '/js/flow.js', '/js/appearance.js',
  '/js/stats.js', '/js/statsui.js', '/js/celebrate.js', '/js/share.js', '/js/speedtest.js',
  '/js/api.js', '/js/auth.js', '/js/portal.js', '/js/cloud.js', '/js/backup.js', '/js/bytes.js', '/js/positions.js', '/js/move.js',
  '/js/importers/index.js', '/js/importers/zip.js', '/js/importers/extract.js', '/js/importers/epub.js',
  '/js/importers/fb2.js', '/js/importers/docx.js', '/js/importers/pdf.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon.svg', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // чужие адреса — напрямую в сеть
  if (url.pathname.startsWith('/api/')) return;     // API никогда не кэшируем

  // Навигация: сначала сеть (свежая версия), офлайн — из кэша
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && url.pathname === '/') caches.open(VERSION).then((c) => c.put('/index.html', res.clone()));
      return res;
    }).catch(async () => (await caches.match('/index.html')) || Response.error()));
    return;
  }

  // Статика: stale-while-revalidate; pdf.js кэшируется при первом использовании
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => cached || Response.error());
    return cached || network;
  })());
});
