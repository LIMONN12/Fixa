// Локальный сервер для тестов: статика из public/ с заголовками из _headers + API-функции с фейковым Paddle.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { installMockWeb } from './mockweb.mjs';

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

export async function startServer(port = 0) {
  installMockWeb();
  const env = {};
  const rules = parseHeaders(await readFile(join(ROOT, '_headers'), 'utf8'));
  const routes = {
    '/api/fetch': (await import('../functions/api/fetch.js')).onRequestPost,
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith('/api/')) {
        const fn = routes[url.pathname];
        if (!fn || req.method !== 'POST') { res.writeHead(405); return res.end(); }
        const body = await new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
        const request = new Request(url, { method: 'POST', headers: req.headers, body });
        const out = await fn({ request, env });
        res.writeHead(out.status, Object.fromEntries(out.headers));
        return res.end(Buffer.from(await out.arrayBuffer()));
      }
      let path = decodeURIComponent(url.pathname);
      if (path.endsWith('/')) path += 'index.html';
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
  return { server, url: `http://127.0.0.1:${server.address().port}`, env };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startServer(Number(process.env.PORT || 8788));
  console.log('Fixa dev server:', url);
}
