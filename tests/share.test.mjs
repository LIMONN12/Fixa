// Ссылка на книгу /b/ID с превью для соцсетей: node --test tests/share.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';
import { user, upload, newEnv, ORIGIN } from './api-helpers.mjs';
import { SECURITY_HEADERS, withBookMeta } from '../server/share.js';
import { jpeg } from './images.mjs';

const INDEX = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const envWithIndex = () => newEnv({ ASSETS: { fetch: async () => new Response(INDEX, { headers: { 'Content-Type': 'text/html', ETag: '"x"' } }) } });
const get = async (env, path) => {
  const res = await worker.fetch(new Request(ORIGIN + path), env, { waitUntil() {} });
  return { res, html: await res.text() };
};
const meta = (html, key) => [...html.matchAll(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`, 'g'))].map((m) => m[1]);

test('заголовки безопасности совпадают с public/_headers', () => {
  const block = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split(/\n(?=\S)/).find((b) => b.startsWith('/*'));
  const fromFile = Object.fromEntries(block.split('\n').slice(1).filter((l) => l.trim()).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
  assert.deepEqual(SECURITY_HEADERS, fromFile);
});

test('метатеги: экранирование и замена общих', () => {
  const html = withBookMeta(INDEX, { id: 'abcdef123', title: 'Книга "><script>alert(1)</script>', author: 'Автор & Ко', description: '', lang: 'ru', cover: 0 }, 'https://fixareading.com');
  assert.ok(!html.includes('<script>alert'), 'нет внедрённого кода');
  assert.match(html, /<title>Книга &quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; — Автор &amp; Ко · Fixa<\/title>/);
  assert.equal(meta(html, 'og:title').length, 1, 'один og:title');
  assert.equal(meta(html, 'description').length, 1, 'одно описание');
  assert.match(meta(html, 'description')[0], /Читайте бесплатно в Fixa/);
  assert.equal(meta(html, 'og:image')[0], 'https://fixareading.com/icons/og.jpg', 'без обложки — общая картинка');
  assert.equal(meta(html, 'twitter:card')[0], 'summary_large_image');
  assert.match(html, /<link rel="canonical" href="https:\/\/fixareading.com\/b\/abcdef123">/);
  assert.ok(html.includes('<script type="module" src="/js/app.js"></script>'), 'приложение на месте');
});

test('/b/ID: открытая книга с обложкой, личная и неизвестная', async () => {
  const env = envWithIndex();
  const owner = await user(env, 'owner');
  const id = (await upload(owner.cl, 'Ссылка на книгу', { author: 'Автор', description: 'Короткое описание\nв две строки' })).data.book.id;
  const small = jpeg(120, 180, 200), large = jpeg(420, 630, 900);
  const body = new Uint8Array(small.length + large.length); body.set(small); body.set(large, small.length);
  const v = (await owner.cl.call('PUT', `/api/books/${id}/cover`, body, { 'X-Fixa-Split': String(small.length), 'Content-Type': 'application/octet-stream' })).data.cover;

  const { res, html } = await get(env, '/b/' + id);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type'), /text\/html/);
  assert.match(res.headers.get('Content-Security-Policy'), /script-src 'self'/);
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(res.headers.get('ETag'), null);
  assert.match(res.headers.get('Cache-Control'), /public, max-age=600/);
  assert.equal(meta(html, 'og:title')[0], 'Ссылка на книгу — Автор');
  assert.equal(meta(html, 'og:description')[0], 'Короткое описание в две строки');
  assert.equal(meta(html, 'og:image')[0], `${ORIGIN}/api/books/${id}/cover?v=${v}`);
  assert.equal(meta(html, 'twitter:card')[0], 'summary');
  assert.equal(meta(html, 'og:url')[0], `${ORIGIN}/b/${id}`);
  // Картинка по этой ссылке доступна без входа
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/books/${id}/cover?v=${v}`), env, { waitUntil() {} })).status, 200);

  const priv = (await upload(owner.cl, 'Секретная книга', { visibility: 'private' })).data.book.id;
  const p = await get(env, '/b/' + priv);
  assert.equal(p.res.status, 200);
  assert.ok(!p.html.includes('Секретная книга'), 'название личной книги не раскрывается');
  assert.match(p.res.headers.get('Cache-Control'), /no-store/);
  const u = await get(env, '/b/nosuchbook1');
  assert.ok(u.html.includes('Fixa — Read With Focus'), 'неизвестная — обычная страница');
  assert.equal((await get(env, '/b/a')).res.status, 200, 'короткий адрес — просто статика');
});
