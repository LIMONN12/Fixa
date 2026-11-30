// Общие помощники для тестов API: клиент с cookie, регистрация по passkey, загрузка книги
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import worker from '../worker.js';
import { createD1 } from './d1shim.mjs';
import { softAuthenticator } from './softauthn.mjs';

export const ORIGIN = 'https://fixa.test';
export const RP = { rpId: 'fixa.test', origin: ORIGIN };
export const newEnv = (extra = {}) => ({ DB: createD1(), ASSETS: { fetch: async () => new Response('asset') }, ...extra });
let ipN = 0;
export const nextIp = () => `10.${(ipN >> 16) & 255}.${(ipN >> 8) & 255}.${ipN++ & 255}`;

export function client(env, ip = nextIp(), base = {}) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const h = { 'X-Fixa': '1', Origin: ORIGIN, 'CF-Connecting-IP': ip, ...base, ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (body instanceof Uint8Array) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: method === 'GET' ? undefined : payload }), env, { waitUntil() {} });
    const sc = res.headers.get('Set-Cookie');
    if (sc) { const v = /fx_s=([^;]*)/.exec(sc)[1]; cookie = v ? 'fx_s=' + v : ''; }
    const data = (res.headers.get('Content-Type') || '').includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, data, res };
  }
  return { call, ip, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}

export async function register(cl, auth, { name = 'Анна', handle = 'anna' } = {}) {
  const o = await cl.call('POST', '/api/auth/options', { mode: 'register', name, handle });
  if (o.status !== 200) return o;
  const cred = await auth.create(o.data.publicKey);
  return cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred });
}
export async function login(cl, auth, over) {
  const o = await cl.call('POST', '/api/auth/options', { mode: 'login' });
  if (o.status !== 200) return o;
  const cred = await auth.get(o.data.publicKey, over);
  return cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred });
}
export const bookBytes = (title) => new Uint8Array(gzipSync(JSON.stringify({ v: 1, title, chapters: [{ title: 'Глава', paras: ['Текст книги ' + title] }] })));
export function upload(cl, title, meta = {}, bytes = bookBytes(title)) {
  const m = Buffer.from(JSON.stringify({ title, author: 'Лев Толстой', description: 'Описание', lang: 'ru', words: 3, visibility: 'public', ...meta })).toString('base64url');
  return cl.call('POST', '/api/books', bytes, { 'X-Fixa-Meta': m, 'Content-Type': 'application/octet-stream' });
}
export async function user(env, handle, name = handle, opts = {}) {
  const cl = client(env, opts.ip, opts.headers);
  const auth = await softAuthenticator(RP);
  const r = await register(cl, auth, { name, handle });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { cl, auth, user: r.data.user, id: r.data.user.id };
}
/** Сделать профиль администратором (как это делает владелец через SQL) или модератором */
export function grant(env, id, role = 1) { env.DB.raw.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(role, id); }
