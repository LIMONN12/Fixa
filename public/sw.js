// Service worker: офлайн-режим. Кэшируются только файлы приложения с нашего домена.
// ⚠️ Меняйте версию при каждом обновлении сайта — так пользователи получат свежие файлы
const VERSION = 'fixa-v2.1.0';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/css/app.css', '/css/fairy.css', '/css/v2.css', '/fonts/lora.woff',
  '/js/app.js', '/js/ui.js', '/js/i18n.js', '/js/bionic.js', '/js/settings.js', '/js/db.js',
  '/js/config.js', '/js/reader.js', '/js/pager.js', '/js/look.js', '/js/support.js', '/js/covers.js', '/js/views.js', '/js/flow.js', '/js/appearance.js',
  '/js/stats.js', '/js/statsui.js', '/js/celebrate.js', '/js/share.js', '/js/speedtest.js',
  '/js/api.js', '/js/auth.js', '/js/portal.js', '/js/cloud.js', '/js/backup.js', '/js/bytes.js', '/js/positions.js', '/js/install.js', '/js/booksearch.js', '/js/bounce.js', '/js/admin.js', '/js/admin-i18n.js', '/js/quote.js',
  '/js/journey.js', '/js/journey-rules.js', '/js/journey-i18n.js', '/js/journey-ui.js', '/js/shelf.js',
  '/js/v2-i18n.js', '/js/ogonyok.js', '/js/cosmetics.js', '/js/decor.js', '/js/world.js', '/js/items.js', '/js/library.js', '/js/tracks.js', '/js/track-rules.js', '/js/tracker.js', '/js/addbook.js', '/js/club.js', '/js/looksheet.js', '/js/help.js', '/js/social-i18n.js', '/js/people.js', '/js/profile.js',
  '/js/importers/index.js', '/js/importers/zip.js', '/js/importers/extract.js', '/js/importers/epub.js',
  '/js/importers/fb2.js', '/js/importers/docx.js', '/js/importers/pdf.js', '/js/importers/meta.js',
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

  // Навигация: сначала сеть (свежая версия). Без сети — из кэша; при очень медленной сети
  // через 3 секунды открываем сохранённую версию, а сеть тем временем обновит кэш
  if (req.mode === 'navigate') {
    const app = url.pathname === '/' || url.pathname === '/index.html';
    // Ссылка на книгу /b/ID — то же приложение; без сети открываем сохранённое
    const shell = app || /^\/b\/[\w-]{6,32}\/?$/.test(url.pathname);
    const net = fetch(req).then((res) => {
      if (res.ok && app) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('/index.html', copy)); }
      return res;
    });
    e.waitUntil(net.catch(() => {}));
    e.respondWith((async () => {
      const cached = await caches.match(shell ? '/index.html' : req);
      if (!cached) return net.catch(() => Response.error());
      return Promise.race([net.catch(() => cached), new Promise((r) => setTimeout(() => r(cached), 3000))]);
    })());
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
