// Юнит-тесты сервера: node --test tests/server.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
import { onRequestPost as fetchPage, checkUrl } from '../functions/api/fetch.js';

const ORIGIN = 'https://fixa.test';
const req = (path, body, headers = {}) => new Request(ORIGIN + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': String(Math.random()), ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const call = async (body, headers) => {
  const res = await fetchPage({ request: req('/api/fetch', body, headers), env: {} });
  return { status: res.status, body: await res.json() };
};

test('worker: статика и маршрутизация API', async () => {
  const env = { ASSETS: { fetch: async (r) => new Response('asset:' + new URL(r.url).pathname) } };
  const ctx = { waitUntil() {} };
  assert.equal(await (await worker.fetch(new Request(ORIGIN + '/js/app.js'), env, ctx)).text(), 'asset:/js/app.js');
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/fetch'), env, ctx)).status, 405);
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/license/claim', { method: 'POST' }), env, ctx)).status, 404);
});

test('fetch: защита от SSRF', () => {
  const bad = [
    'http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'file:///etc/passwd',
    'gopher://example.com/', 'http://user:pass@example.com/', 'https://example.com:8080/', 'http://intranet/',
    'http://printer.local/', 'http://metadata.google.internal/', 'javascript:alert(1)', 'http://[fd00::1]/',
  ];
  for (const u of bad) assert.throws(() => checkUrl(u), undefined, u);
  for (const u of ['https://example.com/a?b=1', 'http://news.ycombinator.com/', 'https://сайт.рф/статья']) assert.doesNotThrow(() => checkUrl(u), u);
});

test('fetch: проверка запроса (Origin, тип, размер, JSON)', async () => {
  assert.equal((await call({ url: 'https://ok.example/' }, { Origin: 'https://evil.example' })).status, 403);
  const noOrigin = await fetchPage({ request: new Request(ORIGIN + '/api/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"url":"https://ok.example/"}' }), env: {} });
  assert.equal(noOrigin.status, 403);
  assert.equal((await call({ url: 'https://ok.example/' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call('{bad')).status, 400);
  assert.equal((await call({ url: 'x'.repeat(9000) })).status, 413);
  assert.equal((await call({ url: 123 })).status, 400);
});

test('fetch: редиректы, размер, тип, лимит частоты', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input?.url || input);
    if (u.startsWith('https://redirect.example')) return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } });
    if (u.startsWith('https://big.example')) return new Response('x'.repeat(4 * 1024 * 1024), { headers: { 'Content-Type': 'text/html' } });
    if (u.startsWith('https://json.example')) return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
    if (u.startsWith('https://ok.example')) return new Response('<p>Hello world, this is an article.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    return realFetch(input);
  };
  try {
    assert.equal((await call({ url: 'https://redirect.example/' })).status, 400);
    assert.equal((await call({ url: 'https://big.example/' })).status, 413);
    assert.equal((await call({ url: 'https://json.example/' })).status, 415);
    const ok = await call({ url: 'https://ok.example/' });
    assert.equal(ok.status, 200);
    assert.match(ok.body.html, /Hello world/);
    let last;
    for (let i = 0; i < 12; i++) last = await call({ url: 'https://ok.example/' }, { 'CF-Connecting-IP': '9.9.9.9' });
    assert.equal(last.status, 429);
  } finally { globalThis.fetch = realFetch; }
});

test('импорт по ссылке не загружает свой же сайт', () => {
  assert.throws(() => checkUrl('https://fixareading.com/api/books', ['fixareading.com']), /Host not allowed/);
  assert.throws(() => checkUrl('https://www.fixareading.com/', ['fixareading.com']), /Host not allowed/);
  assert.doesNotThrow(() => checkUrl('https://example.com/fixareading.com', ['fixareading.com']));
});
