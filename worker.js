// Точка входа Cloudflare Workers: /api/fetch → импорт статьи, остальные /api/* → портал, остальное → статика из public/
import { onRequestPost as fetchPage } from './functions/api/fetch.js';
import { handlePortal } from './server/portal.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/fetch') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
      return fetchPage({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname.startsWith('/api/')) return handlePortal(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
