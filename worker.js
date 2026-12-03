// Точка входа Cloudflare Workers: /api/fetch → импорт статьи, остальные /api/* → портал, /b/ID → ссылка на книгу,
// остальное → статика из public/
import { onRequestPost as fetchPage } from './functions/api/fetch.js';
import { handlePortal, guardFetch, HttpError } from './server/portal.js';
import { bookPage, BOOK_PATH } from './server/share.js';
import { catalogCover, COVER_PATH } from './server/catalog.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    // www.fixareading.com → fixareading.com
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    if (pathname === '/api/fetch') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
      try { await guardFetch(request, env); }
      catch (e) {
        if (e instanceof HttpError) return new Response(JSON.stringify({ error: 'Too many requests' }), { status: e.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
        console.error('fetch guard', e); // база недоступна — не мешаем импорту
      }
      return fetchPage({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    // Обложки Open Library для поиска по названию — без базы, из кэша Cloudflare
    if (COVER_PATH.test(pathname)) return catalogCover(request, env, ctx);
    if (pathname.startsWith('/api/')) return handlePortal(request, env, ctx);
    // Ссылка на книгу с превью для соцсетей и мессенджеров
    if (BOOK_PATH.test(pathname) && (request.method === 'GET' || request.method === 'HEAD')) return bookPage(request, env);
    return env.ASSETS.fetch(request);
  },
};
