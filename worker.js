// Точка входа Cloudflare Workers: /api/fetch → импорт статьи, остальные /api/* → портал, остальное → статика из public/
import { onRequestPost as fetchPage } from './functions/api/fetch.js';
import { handlePortal } from './server/portal.js';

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
      return fetchPage({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname.startsWith('/api/')) return handlePortal(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
