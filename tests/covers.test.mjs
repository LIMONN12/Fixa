// Тесты обложек в портале: node --test tests/covers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, user, upload, newEnv, grant } from './api-helpers.mjs';
import { imageInfo, coverOk } from '../server/core.js';
import { SCHEMA, ensureSchema } from '../server/schema.js';
import { createD1 } from './d1shim.mjs';
import { jpeg, png, webp } from './images.mjs';


const pair = (small = jpeg(120, 180, 300), large = jpeg(420, 630, 2000)) => {
  const body = new Uint8Array(small.length + large.length);
  body.set(small); body.set(large, small.length);
  return { body, split: small.length };
};
const putCover = (cl, id, p = pair(), headers = {}) => cl.call('PUT', `/api/books/${id}/cover`, p.body, { 'X-Fixa-Split': String(p.split), 'Content-Type': 'application/octet-stream', ...headers });

test('заголовки картинок: JPEG, PNG, WebP и мусор', () => {
  assert.deepEqual(imageInfo(jpeg(300, 450)), { type: 'image/jpeg', w: 300, h: 450 });
  assert.deepEqual(imageInfo(png(200, 300)), { type: 'image/png', w: 200, h: 300 });
  assert.deepEqual(imageInfo(webp('VP8 ', 210, 320)), { type: 'image/webp', w: 210, h: 320 });
  assert.deepEqual(imageInfo(webp('VP8L', 211, 321)), { type: 'image/webp', w: 211, h: 321 });
  assert.deepEqual(imageInfo(webp('VP8X', 212, 322)), { type: 'image/webp', w: 212, h: 322 });
  assert.equal(imageInfo(new TextEncoder().encode('<html><script>alert(1)</script></html>'.padEnd(64))), null);
  assert.equal(imageInfo(new Uint8Array(10)), null);
  assert.equal(imageInfo('строка'), null);
  // JPEG, где сканирование начинается раньше размеров кадра — не картинка для нас
  const bad = jpeg(); bad[27] = 0xda;
  assert.equal(imageInfo(bad), null);
  assert.equal(coverOk(imageInfo(png(20000, 20000))), false, 'картинка-бомба');
  assert.equal(coverOk(imageInfo(png(8, 8))), false, 'слишком маленькая');
  assert.equal(coverOk(imageInfo(png(420, 630))), true);
});

test('обложки: загрузка, ссылки с версией, кэш, права', async () => {
  const env = newEnv();
  const owner = await user(env, 'owner');
  const other = await user(env, 'other');
  const id = (await upload(owner.cl, 'С обложкой')).data.book.id;
  const before = (await owner.cl.call('GET', '/api/me')).data.user.storage;

  assert.equal((await putCover(client(env), id)).status, 401, 'гость');
  assert.equal((await putCover(other.cl, id)).status, 404, 'чужая книга');
  const r = await putCover(owner.cl, id);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const v = r.data.cover;
  assert.ok(v > 0);

  const book = (await client(env).call('GET', `/api/books/${id}`)).data.book;
  assert.equal(book.cover, v, 'версия в карточке');
  const listed = (await client(env).call('GET', '/api/books')).data.books.find((b) => b.id === id);
  assert.equal(listed.cover, v, 'версия в каталоге');

  const small = await client(env).call('GET', `/api/books/${id}/cover?s=1&v=${v}`);
  assert.equal(small.status, 200);
  assert.equal(small.res.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(small.data.length, pair().split);
  assert.match(small.res.headers.get('Cache-Control'), /public, max-age=31536000, immutable/);
  assert.equal(small.res.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  assert.equal(small.res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(small.res.headers.get('Set-Cookie'), null);
  const large = await client(env).call('GET', `/api/books/${id}/cover?v=${v}`);
  assert.equal(large.data.length, pair().body.length - pair().split);
  const stale = await client(env).call('GET', `/api/books/${id}/cover?s=1&v=1`);
  assert.match(stale.res.headers.get('Cache-Control'), /private/, 'старая версия не кэшируется надолго');

  // Место считается вместе с обложкой; замена учитывает разницу
  const st = (await owner.cl.call('GET', '/api/me')).data.user.storage;
  assert.equal(st - before, pair().body.length);
  const bigger = pair(jpeg(120, 180, 500), jpeg(420, 630, 5000));
  const r2 = await putCover(owner.cl, id, bigger);
  assert.ok(r2.data.cover > v, 'новая версия');
  assert.equal((await owner.cl.call('GET', '/api/me')).data.user.storage - before, bigger.body.length);

  // Удаление книги освобождает место и убирает обложку
  assert.equal((await owner.cl.call('DELETE', `/api/books/${id}`)).status, 200);
  assert.equal((await owner.cl.call('GET', '/api/me')).data.user.storage, 0, 'других книг нет — место свободно');
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM covers').get().n, 0);
});

test('обложки: проверка файла', async () => {
  const env = newEnv();
  const owner = await user(env, 'owner');
  const id = (await upload(owner.cl, 'Проверка')).data.book.id;
  const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>'.padEnd(400, ' '));
  assert.equal((await putCover(owner.cl, id, pair(html, jpeg()))).data.error, 'bad_image', 'HTML вместо картинки');
  assert.equal((await putCover(owner.cl, id, pair(jpeg(), png(20000, 20000)))).data.error, 'bad_image', 'огромная картинка');
  const p = pair();
  assert.equal((await putCover(owner.cl, id, p, { 'X-Fixa-Split': '' })).data.error, 'bad_image', 'без длины первой картинки');
  assert.equal((await putCover(owner.cl, id, p, { 'X-Fixa-Split': String(p.body.length) })).data.error, 'bad_image', 'вторая пустая');
  assert.equal((await putCover(owner.cl, id, p, { 'X-Fixa-Split': '1e3' })).status, 400);
  const huge = pair(jpeg(), jpeg(420, 630, 300 * 1024));
  assert.equal((await putCover(owner.cl, id, huge)).status, 413, 'слишком большая');
  assert.equal((await putCover(owner.cl, id, pair(png(180, 270), webp('VP8X', 420, 630)))).status, 200, 'PNG и WebP тоже можно');
  const s = await client(env).call('GET', `/api/books/${id}/cover?s=1`);
  assert.equal(s.res.headers.get('Content-Type'), 'image/png');
});

test('обложки: личные книги, скрытые книги, модератор', async () => {
  const env = newEnv();
  const owner = await user(env, 'owner');
  const mod = await user(env, 'moder');
  grant(env, mod.id, 2);
  const priv = (await upload(owner.cl, 'Личная', { visibility: 'private' })).data.book.id;
  assert.equal((await putCover(owner.cl, priv)).status, 200);
  assert.equal((await owner.cl.call('GET', `/api/books/${priv}/cover?s=1`)).status, 200, 'владельцу видно');
  assert.equal((await client(env).call('GET', `/api/books/${priv}/cover?s=1`)).status, 404, 'гостю нет');
  assert.equal((await mod.cl.call('GET', `/api/books/${priv}/cover?s=1`)).status, 404, 'модератору тоже нет — как и текст личной книги');
  assert.match((await owner.cl.call('GET', `/api/books/${priv}/cover?s=1&v=1`)).res.headers.get('Cache-Control'), /private/);

  const pub = (await upload(owner.cl, 'Открытая')).data.book.id;
  assert.equal((await putCover(owner.cl, pub)).status, 200);
  env.DB.raw.prepare("UPDATE books SET status = 'hidden' WHERE id = ?").run(pub);
  assert.equal((await client(env).call('GET', `/api/books/${pub}/cover?s=1`)).status, 404, 'скрытая книга');
  assert.equal((await mod.cl.call('GET', `/api/books/${pub}/cover?s=1`)).status, 200, 'модератор видит обложку скрытой книги');
  env.DB.raw.prepare("UPDATE books SET status = 'ok' WHERE id = ?").run(pub);

  // Модератор убирает обложку — владелец не может загрузить её снова
  const st = (await owner.cl.call('GET', '/api/me')).data.user.storage;
  assert.equal((await mod.cl.call('POST', `/api/admin/books/${pub}`, { action: 'uncover' })).status, 200);
  const b = (await client(env).call('GET', `/api/books/${pub}`)).data.book;
  assert.equal(b.cover, undefined);
  assert.equal(b.coverOff, true);
  assert.equal((await client(env).call('GET', `/api/books/${pub}/cover?s=1`)).status, 404);
  assert.equal((await owner.cl.call('GET', '/api/me')).data.user.storage, st - pair().body.length, 'место освобождено');
  const again = await putCover(owner.cl, pub);
  assert.equal(again.status, 403);
  assert.equal(again.data.error, 'cover_blocked');
  const log = (await mod.cl.call('GET', '/api/admin/log')).data.items;
  assert.ok(JSON.stringify(log).includes('mod.book_uncover'), 'действие в журнале');

  // Владелец сам убирает обложку и может вернуть
  const own = (await upload(owner.cl, 'Своя')).data.book.id;
  await putCover(owner.cl, own);
  assert.equal((await owner.cl.call('DELETE', `/api/books/${own}/cover`)).status, 200);
  assert.equal((await client(env).call('GET', `/api/books/${own}`)).data.book.coverOff, true);
  assert.equal((await putCover(owner.cl, own)).status, 200, 'своя обложка — можно снова');
  // Чужой обычный профиль убрать не может
  const other = await user(env, 'other');
  assert.equal((await other.cl.call('DELETE', `/api/books/${own}/cover`)).status, 404);
});

test('обновление базы: старая база получает столбцы обложек и теряет таблицы переноса', async () => {
  const db = createD1();
  for (const sql of SCHEMA.filter((s) => !s.includes('covers'))) db.raw.exec(sql);
  db.raw.exec("CREATE TABLE transfers (id TEXT PRIMARY KEY, user_id TEXT, size INTEGER NOT NULL, chunks INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)");
  db.raw.exec("CREATE TABLE transfer_blobs (tid TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (tid, idx))");
  db.raw.exec("INSERT INTO meta (k, v) VALUES ('schema_v', '1')");
  // Столбцы первой версии уже есть
  for (const sql of ["ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0", "ALTER TABLE books ADD COLUMN genre TEXT NOT NULL DEFAULT ''"]) db.raw.exec(sql);
  await ensureSchema(db);
  const cols = db.raw.prepare('PRAGMA table_info(books)').all().map((c) => c.name);
  assert.ok(cols.includes('cover') && cols.includes('cover_size'));
  assert.ok(!cols.includes('featured'), 'миграции первой версии не повторялись');
  assert.equal(db.raw.prepare("SELECT v FROM meta WHERE k = 'schema_v'").get().v, '3');
  assert.ok(db.raw.prepare("SELECT name FROM sqlite_master WHERE name = 'covers'").get());
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'transfer%'").get().n, 0, 'таблицы переноса удалены');
});
