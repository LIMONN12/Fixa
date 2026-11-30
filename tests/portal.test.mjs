// Тесты API портала: node --test tests/portal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import worker from '../worker.js';
import { createD1 } from './d1shim.mjs';
import { softAuthenticator } from './softauthn.mjs';

const ORIGIN = 'https://fixa.test';
const RP = { rpId: 'fixa.test', origin: ORIGIN };
const newEnv = (extra = {}) => ({ DB: createD1(), ASSETS: { fetch: async () => new Response('asset') }, ...extra });

function client(env, ip = '10.0.0.' + Math.floor(Math.random() * 250)) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const h = { 'X-Fixa': '1', Origin: ORIGIN, 'CF-Connecting-IP': ip, ...headers };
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
  return { call, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}

async function register(cl, auth, { name = 'Анна', handle = 'anna' } = {}) {
  const o = await cl.call('POST', '/api/auth/options', { mode: 'register', name, handle });
  if (o.status !== 200) return o;
  const cred = await auth.create(o.data.publicKey);
  return cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred });
}
async function login(cl, auth, over) {
  const o = await cl.call('POST', '/api/auth/options', { mode: 'login' });
  const cred = await auth.get(o.data.publicKey, over);
  return cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred });
}
const bookBytes = (title) => new Uint8Array(gzipSync(JSON.stringify({ v: 1, title, chapters: [{ title: 'Глава', paras: ['Текст книги ' + title] }] })));
function upload(cl, title, meta = {}, bytes = bookBytes(title)) {
  const m = Buffer.from(JSON.stringify({ title, author: 'Лев Толстой', description: 'Описание', lang: 'ru', words: 3, visibility: 'public', ...meta })).toString('base64url');
  return cl.call('POST', '/api/books', bytes, { 'X-Fixa-Meta': m, 'Content-Type': 'application/octet-stream' });
}
async function user(env, handle, name = handle) {
  const cl = client(env);
  const auth = await softAuthenticator(RP);
  const r = await register(cl, auth, { name, handle });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { cl, auth, user: r.data.user };
}

test('портал: неизвестный путь — 404, без базы — 503', async () => {
  const cl = client({ ASSETS: { fetch: async () => new Response('a') } });
  assert.equal((await cl.call('GET', '/api/nope')).status, 404);
  assert.equal((await cl.call('GET', '/api/books')).status, 503);
  const env = newEnv();
  assert.equal((await client(env).call('GET', '/api/books')).status, 200);
  assert.equal((await client(env).call('GET', '/api/me')).status, 401);
});

test('passkey: регистрация, профиль, выход и вход', async () => {
  const env = newEnv();
  const cl = client(env);
  const auth = await softAuthenticator(RP);
  const r = await register(cl, auth, { name: '  Анна  Каренина ', handle: '@Anna_K' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.user.handle, 'anna_k');
  assert.equal(r.data.user.name, 'Анна Каренина');
  assert.match(r.res.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/);
  const me = await cl.call('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.passkeys, 1);
  const upd = await cl.call('PATCH', '/api/me', { bio: 'Люблю читать', avatar: '🦉', color: 3 });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.user.avatar, '🦉');
  assert.equal((await cl.call('PATCH', '/api/me', { avatar: '<script>' })).status, 400);
  assert.equal((await cl.call('POST', '/api/auth/logout', {})).status, 200);
  assert.equal((await cl.call('GET', '/api/me')).status, 401);
  const li = await login(cl, auth);
  assert.equal(li.status, 200, JSON.stringify(li.data));
  assert.equal(li.data.user.handle, 'anna_k');
  assert.equal((await cl.call('GET', '/api/me')).data.user.bio, 'Люблю читать');
  const pub = await client(env).call('GET', '/api/users/anna_k');
  assert.equal(pub.status, 200);
  assert.equal(pub.data.user.name, 'Анна Каренина');
  assert.equal(pub.data.user.id, undefined, 'id не раскрываем');
});

test('passkey: чужой сайт, подменённая подпись и повтор — отказ', async () => {
  const env = newEnv();
  const { cl, auth } = await user(env, 'boris');
  await cl.call('POST', '/api/auth/logout', {});
  assert.equal((await login(cl, auth, { origin: 'https://evil.test' })).status, 400);
  assert.equal((await login(cl, auth, { badSig: true })).status, 400);
  const o = await cl.call('POST', '/api/auth/options', { mode: 'login' });
  const cred = await auth.get(o.data.publicKey);
  assert.equal((await cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred })).status, 200);
  // Тот же ответ второй раз не принимается
  assert.equal((await cl.call('POST', '/api/auth/verify', { challengeId: o.data.challengeId, credential: cred })).status, 400);
  // Ключ, которого нет в базе
  const stranger = await softAuthenticator(RP);
  assert.equal((await login(client(env), stranger)).status, 401);
  // Регистрация с чужим rpId
  const o2 = await client(env).call('POST', '/api/auth/options', { mode: 'register', name: 'X', handle: 'xavier' });
  const bad = await (await softAuthenticator(RP)).create(o2.data.publicKey, { rpIdHash: new Uint8Array(32) });
  assert.equal((await client(env).call('POST', '/api/auth/verify', { challengeId: o2.data.challengeId, credential: bad })).status, 400);
});

test('ник: формат, зарезервированные и занятые', async () => {
  const env = newEnv();
  await user(env, 'vera');
  const cl = client(env);
  for (const h of ['ab', 'admin', 'плохой', 'a b c', 'x'.repeat(21)]) {
    assert.equal((await cl.call('POST', '/api/auth/options', { mode: 'register', name: 'Имя', handle: h })).status, 400, h);
  }
  assert.equal((await cl.call('POST', '/api/auth/options', { mode: 'register', name: 'Имя', handle: 'Vera' })).status, 409);
  assert.equal((await cl.call('POST', '/api/auth/options', { mode: 'register', name: '', handle: 'vera2' })).status, 400);
});

test('CSRF: без заголовка или с чужим Origin — 403', async () => {
  const env = newEnv();
  const cl = client(env);
  assert.equal((await cl.call('POST', '/api/auth/options', { mode: 'login' }, { 'X-Fixa': '' })).status, 403);
  assert.equal((await cl.call('POST', '/api/auth/options', { mode: 'login' }, { Origin: 'https://evil.test' })).status, 403);
});

test('книги: публикация, каталог, поиск, скачивание и счётчик', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'gleb', 'Глеб');
  const r = await upload(cl, 'Война и мир');
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.book.id;
  assert.equal(r.data.book.owner.handle, 'gleb');
  await upload(cl, 'Анна Каренина');
  const guest = client(env);
  const list = await guest.call('GET', '/api/books');
  assert.deepEqual(list.data.books.map((b) => b.title), ['Анна Каренина', 'Война и мир']);
  assert.equal((await guest.call('GET', '/api/books?q=' + encodeURIComponent('ВОЙНА'))).data.books.length, 1);
  assert.equal((await guest.call('GET', '/api/books?q=' + encodeURIComponent('толстой'))).data.books.length, 2);
  assert.equal((await guest.call('GET', '/api/books?q=%25')).data.books.length, 0, '% экранируется');
  const content = await guest.call('GET', `/api/books/${id}/content`);
  assert.equal(content.status, 200);
  assert.equal(content.res.headers.get('Content-Type'), 'application/gzip');
  assert.equal(JSON.parse(gunzipSync(content.data)).title, 'Война и мир');
  await guest.call('GET', `/api/books/${id}/content`); // повтор с того же адреса не считается
  assert.equal((await guest.call('GET', `/api/books/${id}`)).data.book.downloads, 1);
  // Изменение и удаление — только автор
  const other = await user(env, 'dina');
  assert.equal((await other.cl.call('PATCH', `/api/books/${id}`, { title: 'Взлом' })).status, 404);
  assert.equal((await other.cl.call('DELETE', `/api/books/${id}`)).status, 404);
  assert.equal((await cl.call('PATCH', `/api/books/${id}`, { description: 'Роман-эпопея' })).data.book.description, 'Роман-эпопея');
  assert.equal((await cl.call('DELETE', `/api/books/${id}`)).status, 200);
  assert.equal((await guest.call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await cl.call('GET', '/api/me')).data.user.storage, bookBytes('Анна Каренина').length);
});

test('облако: личные книги видит только владелец, прогресс сохраняется', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'egor');
  const r = await upload(cl, 'Мой дневник', { visibility: 'private' });
  const id = r.data.book.id;
  const guest = client(env);
  assert.equal((await guest.call('GET', '/api/books')).data.books.length, 0);
  assert.equal((await guest.call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await guest.call('GET', `/api/books/${id}/content`)).status, 404);
  assert.equal((await cl.call('GET', `/api/books/${id}/content`)).status, 200);
  assert.equal((await cl.call('PUT', '/api/me/progress', { items: [{ id, pos: { ch: 2, p: 14 }, pct: 0.4, updated: 2000 }] })).status, 200);
  await cl.call('PUT', '/api/me/progress', { items: [{ id, pos: { ch: 0, p: 1 }, pct: 0.1, updated: 1000 }] }); // старее — игнор
  const lib = await cl.call('GET', '/api/me/library');
  assert.equal(lib.data.books.length, 1);
  assert.deepEqual(lib.data.books[0].progress, { pos: { ch: 2, p: 14 }, pct: 0.4, updated: 2000 });
  // Прогресс для чужой книги не пишется
  const other = await user(env, 'fedor');
  await other.cl.call('PUT', '/api/me/progress', { items: [{ id, pos: { ch: 9, p: 9 }, pct: 1, updated: 9000 }] });
  assert.equal((await cl.call('GET', '/api/me/library')).data.books[0].progress.pct, 0.4);
  // Сохранить чужую публичную книгу в своё облако
  const pub = await upload(other.cl, 'Публичная');
  assert.equal((await cl.call('POST', `/api/books/${pub.data.book.id}/save`, {})).status, 200);
  assert.equal((await cl.call('GET', '/api/me/library')).data.books.length, 2);
  // Убрать свою личную копию — место освобождается
  assert.equal((await cl.call('DELETE', `/api/me/library/${id}`)).status, 200);
  assert.equal((await cl.call('GET', '/api/me')).data.user.storage, 0);
});

test('лайки, жалобы и модерация', async () => {
  const env = newEnv({ ADMIN_TOKEN: 'secret-token-123' });
  const { cl } = await user(env, 'irina');
  const id = (await upload(cl, 'Спорная книга')).data.book.id;
  const fan = await user(env, 'kirill');
  assert.equal((await fan.cl.call('POST', `/api/books/${id}/like`, { on: true })).data.likes, 1);
  assert.equal((await fan.cl.call('POST', `/api/books/${id}/like`, { on: true })).data.likes, 1, 'повтор не считается');
  assert.equal((await client(env).call('POST', `/api/books/${id}/like`, { on: true })).status, 401);
  assert.equal((await fan.cl.call('GET', `/api/books/${id}`)).data.liked, true);
  // Три разные жалобы — книга скрыта из каталога
  for (let i = 0; i < 3; i++) assert.equal((await client(env, '7.7.7.' + i).call('POST', `/api/books/${id}/report`, { reason: 'copyright', details: 'моя книга' })).status, 200);
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 0);
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await cl.call('GET', `/api/books/${id}`)).data.book.status, 'hidden', 'автор видит статус');
  // Модератор: неверный ключ — отказ, верный — доступ к очереди
  assert.equal((await fan.cl.call('GET', '/api/admin/queue')).status, 403);
  assert.equal((await fan.cl.call('POST', '/api/admin/claim', { token: 'wrong' })).status, 403);
  assert.equal((await fan.cl.call('POST', '/api/admin/claim', { token: 'secret-token-123' })).status, 200);
  const q = await fan.cl.call('GET', '/api/admin/queue');
  assert.equal(q.data.books[0].id, id);
  assert.deepEqual(q.data.books[0].reasons, ['copyright']);
  assert.equal((await fan.cl.call('POST', `/api/admin/books/${id}`, { action: 'restore' })).status, 200);
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 1);
  assert.equal((await fan.cl.call('POST', `/api/admin/books/${id}`, { action: 'remove' })).status, 200);
  assert.equal((await cl.call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await cl.call('GET', '/api/me')).data.user.storage, 0);
});

test('загрузка: только gzip, лимит места, лимит размера', async () => {
  const env = newEnv({ QUOTA_MB: '1' });
  const { cl } = await user(env, 'lena');
  assert.equal((await upload(cl, 'Не книга', {}, new TextEncoder().encode('<html>phishing</html>'.repeat(5)))).status, 400);
  assert.equal((await upload(cl, '')).status, 400);
  assert.equal((await client(env).call('POST', '/api/books', bookBytes('x'), { 'X-Fixa-Meta': 'e30' })).status, 401);
  // Сжатый текст книги в нашем формате, но любой нужной длины (случайный текст почти не сжимается)
  const randomBook = (n) => gzipSync(Buffer.from(JSON.stringify({ v: 1, title: 'Большая', author: '', chapters: [{ title: '', paras: [randomBytes(n).toString('base64')] }] })));
  // Gzip без нашего формата внутри — отклоняется
  assert.equal((await upload(cl, 'Чужой файл', {}, gzipSync(Buffer.from('MZ\x90\x00 not a book at all, just some binary payload')))).status, 400);
  const big = randomBook(1.0 * 1024 * 1024);
  assert.equal((await upload(cl, 'Большая', {}, big)).status, 413);
  // Книга больше одного куска БД собирается обратно целиком
  const env2 = newEnv();
  const u2 = await user(env2, 'misha');
  const multi = new Uint8Array(randomBook(2.3 * 1000 * 1000));
  assert.ok(multi.length > 2 * 1000 * 1000, 'три куска');
  const r = await upload(u2.cl, 'Три куска', {}, multi);
  assert.equal(r.status, 201);
  const got = await u2.cl.call('GET', `/api/books/${r.data.book.id}/content`);
  assert.equal(got.data.length, multi.length);
  assert.deepEqual(got.data.slice(-5), multi.slice(-5));
});

test('удаление профиля стирает книги, ключи и сессии', async () => {
  const env = newEnv();
  const { cl, auth } = await user(env, 'nina');
  await upload(cl, 'Книга Нины');
  assert.equal((await cl.call('DELETE', '/api/me')).status, 200);
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 0);
  assert.equal((await client(env).call('GET', '/api/users/nina')).status, 404);
  assert.equal((await login(client(env), auth)).status, 401);
  // Ник снова свободен
  assert.equal((await client(env).call('POST', '/api/auth/options', { mode: 'register', name: 'Нина', handle: 'nina' })).status, 200);
});

test('частота регистраций с одного адреса ограничена', async () => {
  const env = newEnv();
  const cl = client(env, '9.9.9.9');
  let last;
  for (let i = 0; i < 11; i++) last = await cl.call('POST', '/api/auth/options', { mode: 'register', name: 'Спам', handle: 'spam' + i });
  assert.equal(last.status, 429);
});

test('перенос на новый адрес: код, библиотека и вход в профиль', async () => {
  const env = newEnv();
  const auth = await softAuthenticator(RP);
  const old = client(env);
  assert.equal((await register(old, auth, { handle: 'mover' })).status, 200);
  const backup = gzipSync(Buffer.from(JSON.stringify({ app: 'fixa', v: 1, books: [], pad: 'x'.repeat(2_500_000) })));
  const big = new Uint8Array(2_600_000); big.set(backup); // несколько кусков
  big.set(gzipSync(Buffer.from('y'.repeat(10))).subarray(0, 2), 0);
  const up = await old.call('POST', '/api/transfer', big);
  assert.equal(up.status, 201);
  assert.match(up.data.code, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.equal(up.data.withProfile, true);

  const fresh = client(env);
  assert.equal((await fresh.call('POST', '/api/transfer/claim', { code: 'AAAAA-AAAAA' })).status, 404);
  const pretty = up.data.code.slice(0, 5).toLowerCase() + '-' + up.data.code.slice(5);
  const got = await fresh.call('POST', '/api/transfer/claim', { code: pretty });
  assert.equal(got.status, 200);
  assert.deepEqual(Buffer.from(got.data), Buffer.from(big));
  assert.equal(got.res.headers.get('X-Fixa-Session'), '1');
  const me = await fresh.call('GET', '/api/me');
  assert.equal(me.data.user.handle, 'mover');

  // Второй раз данные отдаются, но вход — нет
  const other = client(env);
  const again = await other.call('POST', '/api/transfer/claim', { code: up.data.code });
  assert.equal(again.status, 200);
  assert.equal(again.res.headers.get('X-Fixa-Session'), null);
  assert.equal((await other.call('GET', '/api/me')).status, 401);

  assert.equal((await fresh.call('POST', '/api/transfer/done', { code: up.data.code })).status, 200);
  assert.equal((await fresh.call('POST', '/api/transfer/claim', { code: up.data.code })).status, 404);

  const anon = client(env);
  const bad = await anon.call('POST', '/api/transfer', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]));
  assert.equal(bad.status, 400);
  assert.equal((await anon.call('POST', '/api/transfer', gzipSync(Buffer.from('{}')))).status, 400); // не наш формат
  const anonUp = await anon.call('POST', '/api/transfer', gzipSync(Buffer.from('{"app":"fixa","v":1,"books":[]}')));
  assert.equal(anonUp.status, 201);
  assert.equal(anonUp.data.withProfile, false);
});

test('www-адрес перенаправляется на основной', async () => {
  const res = await worker.fetch(new Request('https://www.fixareading.com/legal/terms.html?a=1'), newEnv(), { waitUntil() {} });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('Location'), 'https://fixareading.com/legal/terms.html?a=1');
});

test('статистика и достижения хранятся в профиле и удаляются вместе с ним', async () => {
  const env = newEnv();
  const auth = await softAuthenticator(RP);
  const cl = client(env);
  assert.equal((await cl.call('GET', '/api/me/stats')).status, 401);
  assert.equal((await register(cl, auth, { handle: 'reader1' })).status, 200);
  assert.deepEqual((await cl.call('GET', '/api/me/stats')).data, { stats: null, updated: 0 });
  assert.equal((await cl.call('PUT', '/api/me/stats', { stats: { nope: 1 } })).status, 400);
  const stats = { v: 1, days: { '2026-11-30': { ms: 60000, words: 250, pages: 2, flow: 0 } }, unlocked: { first_book: 1 }, booksFinished: 1 };
  assert.equal((await cl.call('PUT', '/api/me/stats', { stats })).status, 200);
  const got = await cl.call('GET', '/api/me/stats');
  assert.deepEqual(got.data.stats, stats);
  assert.ok(got.data.updated > 0);
  assert.equal((await cl.call('DELETE', '/api/me')).status, 200);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM user_stats').get().n, 0);
});

test('перенос нельзя создать на основном адресе; общий потолок места', async () => {
  const env = newEnv({ STORAGE_CAP_MB: '20' });
  const body = gzipSync(Buffer.from('{"app":"fixa","v":1,"books":[]}'));
  const main = await worker.fetch(new Request('https://fixareading.com/api/transfer', { method: 'POST', headers: { 'X-Fixa': '1', Origin: 'https://fixareading.com', 'CF-Connecting-IP': '9.9.9.9' }, body }), env, { waitUntil() {} });
  assert.equal(main.status, 403);
  // Почти полная база: новая книга не влезает в общий потолок
  env.DB.raw.prepare("INSERT INTO books (id, owner, title, size, chunks, visibility, created, updated) VALUES ('fillerbook1', 'x', 't', 20971500, 0, 'private', 0, 0)").run();
  const { cl } = await user(env, 'olga');
  const r = await upload(cl, 'Не влезет');
  assert.equal(r.status, 507);
  assert.equal(r.data.error, 'server_full');
});

test('соль для хэшей IP создаётся сама и не меняется', async () => {
  const env = newEnv();
  await client(env).call('GET', '/api/books');
  const s1 = env.DB.raw.prepare("SELECT v FROM meta WHERE k = 'ip_salt'").get().v;
  assert.ok(s1 && s1.length >= 24);
  await client(env).call('GET', '/api/books');
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM meta WHERE k = 'ip_salt'").get().n, 1);
  assert.equal(env.DB.raw.prepare("SELECT v FROM meta WHERE k = 'ip_salt'").get().v, s1);
});

test('каталог: смещение ограничено, поток запросов с одного адреса режется', async () => {
  const env = newEnv();
  const r = await client(env).call('GET', '/api/books?offset=999999');
  assert.equal(r.status, 200);
  assert.equal(r.data.next, null);
  const cl = client(env, '7.7.7.7');
  let last = 0;
  for (let i = 0; i < 260; i++) last = (await cl.call('GET', '/api/portal/status')).status;
  assert.equal(last, 429);
});
