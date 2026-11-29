// Точка входа Cloudflare Workers: /api/fetch → импорт статьи, остальное → статика из public/
import { onRequestPost as fetchPage } from './functions/api/fetch.js';

const routes = { '/api/fetch': fetchPage };

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      const fn = routes[pathname];
      if (!fn) return new Response('Not found', { status: 404 });
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
      return fn({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    return env.ASSETS.fetch(request);
  },
};
