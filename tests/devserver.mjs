// Локальный сервер для тестов: статика из public/ с заголовками из _headers + API-функции с фейковым Paddle.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { installMockWeb } from './mockweb.mjs';
import { createD1 } from './d1shim.mjs';
import { handlePortal } from '../server/portal.js';
import { bookPage, BOOK_PATH } from '../server/share.js';
import { catalogCover, COVER_PATH } from '../server/catalog.js';

const ROOT = new URL('../public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.bcmap': 'application/octet-stream' };

function parseHeaders(txt) {
  const rules = [];
  let cur = null;
  for (const line of txt.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: {} }; rules.push(cur); }
    else { const i = line.indexOf(':'); cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  }
  return rules;
}

export async function startServer(port = 0, envExtra = {}) {
  installMockWeb();
  const env = { DB: createD1(), ADMIN_TOKEN: 'test-admin-token', ...envExtra };
  const rules = parseHeaders(await readFile(join(ROOT, '_headers'), 'utf8'));
  const routes = {
    '/api/fetch': (await import('../functions/api/fetch.js')).onRequestPost,
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith('/api/')) {
        const fn = routes[url.pathname];
        const body = await new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !/^(host|connection|content-length|transfer-encoding)$/i.test(k)));
        const request = new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
        if (!fn && url.pathname === '/api/fetch') { res.writeHead(405); return res.end(); }
        const out = fn ? (req.method === 'POST' ? await fn({ request, env }) : new Response(null, { status: 405 }))
          : COVER_PATH.test(url.pathname) ? await catalogCover(request, env, { waitUntil() {} })
          : await handlePortal(request, env, { waitUntil() {} });
        const outHeaders = {};
        out.headers.forEach((v, k) => { outHeaders[k] = k === 'set-cookie' ? v.replace(/; Secure/i, '') : v; });
        res.writeHead(out.status, outHeaders);
        return res.end(Buffer.from(await out.arrayBuffer()));
      }
      if (BOOK_PATH.test(url.pathname)) {
        const out = await bookPage(new Request(url), { ...env, ASSETS: { fetch: async () => new Response(await readFile(join(ROOT, 'index.html'))) } });
        const hs = {};
        out.headers.forEach((v, k) => { hs[k] = v; });
        delete hs['strict-transport-security'];
        if (hs['content-security-policy']) hs['content-security-policy'] = hs['content-security-policy'].replace('; upgrade-insecure-requests', '');
        res.writeHead(out.status, hs);
        return res.end(await out.text());
      }
      let path = decodeURIComponent(url.pathname);
      if (path.endsWith('/')) path += 'index.html';
      // Как Cloudflare: /legal/privacy отдаёт privacy.html
      if (!extname(path) || /\.(ru|uk)$/.test(path)) { try { if ((await stat(join(ROOT, path + '.html'))).isFile()) path += '.html'; } catch {} }
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      let data;
      try { if (!(await stat(file)).isFile()) throw 0; data = await readFile(file); }
      catch { res.writeHead(404); return res.end('Not found'); }
      const headers = { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' };
      for (const r of rules) {
        const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
        if (re.test(url.pathname)) Object.assign(headers, r.headers);
      }
      delete headers['Strict-Transport-Security'];
      headers['Content-Security-Policy'] = headers['Content-Security-Policy']?.replace('; upgrade-insecure-requests', '');
      res.writeHead(200, headers);
      res.end(data);
    } catch (e) {
      console.error(e);
      res.writeHead(500); res.end();
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  // localhost, а не 127.0.0.1: passkeys (WebAuthn) не работают на IP-адресах
  return { server, url: `http://localhost:${server.address().port}`, env };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startServer(Number(process.env.PORT || 8788));
  console.log('Fixa dev server:', url);
}
