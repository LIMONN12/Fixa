// Юнит-тесты серверных функций: node --test tests/server.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installMockPaddle, testEnv, IDS } from './mockpaddle.mjs';
import { onRequestPost as claim } from '../functions/api/license/claim.js';
import { onRequestPost as refresh } from '../functions/api/license/refresh.js';
import { onRequestPost as portal } from '../functions/api/license/portal.js';
import { onRequestPost as fetchPage, checkUrl } from '../functions/api/fetch.js';
import { signToken } from '../server/lib.js';

installMockPaddle();
const { env } = await testEnv();
const ORIGIN = 'https://fixa.test';

const req = (path, body, headers = {}) => new Request(ORIGIN + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': String(Math.random()), ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const call = async (fn, path, body, headers) => {
  const res = await fn({ request: req(path, body, headers), env });
  return { status: res.status, body: await res.json() };
};

test('claim: paid yearly subscription → token', async () => {
  const r = await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly });
  assert.equal(r.status, 200);
  assert.equal(r.body.plan, 'yearly');
  assert.match(r.body.token, /^[\w-]+\.[\w-]+$/);
});

test('claim: processing payment → 409 (client retries)', async () => {
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnProcessing })).status, 409);
});

test('claim: unpaid / other product / unknown → rejected', async () => {
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnUnpaid })).status, 403);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnOther })).status, 403);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: 'txn_' + 'z'.repeat(26) })).status, 404);
});

test('claim: lifetime ok, refunded lifetime rejected', async () => {
  const ok = await call(claim, '/api/license/claim', { transactionId: IDS.txnLifetime });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.plan, 'lifetime');
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnRefunded })).status, 403);
});

test('claim: input validation (path injection, bad JSON, wrong origin, wrong content type, oversize)', async () => {
  assert.equal((await call(claim, '/api/license/claim', { transactionId: '../customers/ctm_x' })).status, 400);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly + '/../x' })).status, 400);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: 123 })).status, 400);
  assert.equal((await call(claim, '/api/license/claim', '{bad')).status, 400);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call(claim, '/api/license/claim', { x: 'a'.repeat(10000) })).status, 413);
});

test('claim: rate limit per IP', async () => {
  let last;
  for (let i = 0; i < 17; i++) last = await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly }, { 'CF-Connecting-IP': '1.2.3.4' });
  assert.equal(last.status, 429);
});

test('refresh: valid token renews; forged/tampered rejected', async () => {
  const { body } = await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly });
  const r = await call(refresh, '/api/license/refresh', { token: body.token });
  assert.equal(r.status, 200);

  // Подмена payload (например, план или срок) ломает подпись
  const [p, s] = body.token.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  payload.exp = Date.now() + 1e12;
  const tampered = Buffer.from(JSON.stringify(payload)).toString('base64url') + '.' + s;
  assert.equal((await call(refresh, '/api/license/refresh', { token: tampered })).status, 401);

  // Токен, подписанный чужим ключом
  const other = await testEnv();
  const foreign = await signToken(other.env, { plan: 'lifetime', txn: IDS.txnLifetime, exp: Date.now() + 1e9 });
  assert.equal((await call(refresh, '/api/license/refresh', { token: foreign })).status, 401);
  assert.equal((await call(refresh, '/api/license/refresh', { token: 'garbage' })).status, 401);
});

test('refresh: canceled subscription → 403', async () => {
  const token = await signToken(env, { plan: 'yearly', sub: IDS.subCanceled, txn: IDS.txnYearly, exp: Date.now() - 1000 });
  assert.equal((await call(refresh, '/api/license/refresh', { token })).status, 403);
});

test('refresh: lifetime token re-checks refund', async () => {
  const token = await signToken(env, { plan: 'lifetime', txn: IDS.txnRefunded, exp: Date.now() });
  assert.equal((await call(refresh, '/api/license/refresh', { token })).status, 403);
});

test('portal: returns Paddle URL only for valid token', async () => {
  const { body } = await call(claim, '/api/license/claim', { transactionId: IDS.txnYearly });
  const r = await call(portal, '/api/license/portal', { token: body.token });
  assert.equal(r.status, 200);
  assert.match(r.body.url, /^https:\/\/customer-portal\.paddle\.com\//);
  assert.equal((await call(portal, '/api/license/portal', { token: 'x.y' })).status, 401);
});

test('fetch proxy: requires Pro token', async () => {
  assert.equal((await call(fetchPage, '/api/fetch', { url: 'https://example.com', token: null })).status, 402);
  const expired = await signToken(env, { plan: 'yearly', sub: IDS.subActive, exp: Date.now() - 1 });
  assert.equal((await call(fetchPage, '/api/fetch', { url: 'https://example.com', token: expired })).status, 402);
});

test('fetch proxy: SSRF protection', () => {
  const bad = [
    'http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'file:///etc/passwd',
    'gopher://example.com/', 'http://user:pass@example.com/', 'https://example.com:8080/', 'http://intranet/',
    'http://printer.local/', 'http://metadata.google.internal/', 'javascript:alert(1)', 'http://[fd00::1]/',
  ];
  for (const u of bad) assert.throws(() => checkUrl(u), undefined, u);
  for (const u of ['https://example.com/a?b=1', 'http://news.ycombinator.com/', 'https://сайт.рф/статья']) assert.doesNotThrow(() => checkUrl(u), u);
});

test('fetch proxy: redirect to internal address is blocked', async () => {
  const token = await signToken(env, { plan: 'yearly', sub: IDS.subActive, exp: Date.now() + 1e7 });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input?.url || input);
    if (u.startsWith('https://redirect.example')) return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } });
    if (u.startsWith('https://big.example')) return new Response('x'.repeat(4 * 1024 * 1024), { headers: { 'Content-Type': 'text/html' } });
    if (u.startsWith('https://json.example')) return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
    if (u.startsWith('https://ok.example')) return new Response('<html><body><article><p>Hello world, this is an article.</p></article></body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    return realFetch(input);
  };
  try {
    assert.equal((await call(fetchPage, '/api/fetch', { url: 'https://redirect.example/', token })).status, 400);
    assert.equal((await call(fetchPage, '/api/fetch', { url: 'https://big.example/', token })).status, 413);
    assert.equal((await call(fetchPage, '/api/fetch', { url: 'https://json.example/', token })).status, 415);
    const ok = await call(fetchPage, '/api/fetch', { url: 'https://ok.example/', token });
    assert.equal(ok.status, 200);
    assert.match(ok.body.html, /Hello world/);
  } finally { globalThis.fetch = realFetch; installMockPaddle(realFetch); }
});

test('server errors do not leak internals', async () => {
  const res = await claim({ request: req('/api/license/claim', { transactionId: IDS.txnYearly }), env: { ...env, LICENSE_PRIVATE_JWK: '{broken' } });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'Server error' });
});
