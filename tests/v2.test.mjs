// Fixa 2.0: книги без файла, облик Огонька и полки, поиск по названию (Open Library), поручения.
// node --test tests/v2.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, user, newEnv, nextIp } from './api-helpers.mjs';
import { installMockWeb, olQueries } from './mockweb.mjs';
import worker from '../worker.js';
import { computeJourney, readXP, RULES, questsFor, questXP, dayXP } from '../public/js/journey-rules.js';
import { cleanTrack, trackKey, trackShare } from '../public/js/track-rules.js';
import { cleanLook, cleanLib, LOOK_DEFAULT, ITEMS } from '../public/js/items.js';
import { olItem, normQuery } from '../server/catalog.js';

installMockWeb();
const NOW = Date.UTC(2026, 11, 3, 12);
const tr = (over = {}) => ({ id: 't' + Math.random().toString(36).slice(2, 12), title: 'Маленький принц', author: 'Антуан де Сент-Экзюпери', pages: 112, page: 46, format: 'paper', status: 'reading', cat: 'ol:OL1001W', cover: 501, added: NOW - 864e5, started: NOW - 864e5, updated: NOW, ...over });

test('книга без файла: чистка полей, ключ по названию и автору, доля прочитанного', () => {
  const t = cleanTrack(tr({ page: 999, status: 'nope', format: 'scroll', cat: 'evil:1', title: '  Маленький\u0007 принц ', genre: 'fantasy', lang: 'RU' }), NOW);
  assert.equal(t.page, 112, 'страница не больше числа страниц');
  assert.equal(t.status, 'want');
  assert.equal(t.format, 'paper');
  assert.equal(t.cat, '');
  assert.equal(t.title, 'Маленький принц');
  assert.equal(t.lang, '');
  assert.equal(t.key, trackKey('маленький  принц!', 'Антуан де Сент-Экзюпери'));
  assert.equal(cleanTrack({ id: 'short', title: 'x' }), null);
  assert.equal(cleanTrack({ id: 'abcdefgh', title: '   ' }), null);
  assert.equal(cleanTrack(tr({ updated: NOW + 10 * 864e5 }), NOW).updated, NOW + 864e5, 'время из будущего срезается');
  assert.equal(trackShare(cleanTrack(tr(), NOW)), 46 / 112);
  assert.equal(trackShare(cleanTrack(tr({ pages: 0, pct: 30, format: 'audio' }), NOW)), 0.3);
  assert.equal(trackShare(cleanTrack(tr({ status: 'done', finished: NOW }), NOW)), 1);
});

test('опыт без файла: половина награды по доле страниц, «уже прочитано» — 10, лимиты в день и всего', () => {
  const paper = { key: 'h00000001', n: 1, kind: 1, words: 112 * RULES.wordsPerPage, readWords: 112 * RULES.wordsPerPage, finished: NOW, started: NOW - 864e5 };
  const full = readXP({ ...paper, kind: 0, readMs: 1e9, started: NOW - 10 * 864e5 });
  assert.ok(readXP(paper) > 0);
  assert.ok(readXP(paper) <= Math.ceil(full / 2) + 1, `${readXP(paper)} vs ${full}`);
  assert.equal(readXP({ ...paper, readWords: 0 }), 0, 'страницы не отмечены — опыта нет');
  assert.equal(readXP({ key: 'h1', n: 1, kind: 2, finished: NOW }), RULES.shelfXp);
  const many = Array.from({ length: 40 }, (_, i) => ({ key: 'h' + String(i).padStart(8, '0'), n: 1, kind: 2, finished: NOW - i * 1000 }));
  assert.equal(computeJourney({ reads: many }).breakdown.books, RULES.shelfMax * RULES.shelfXp, 'не больше 30 книг «уже прочитано»');
  const three = [0, 1, 2].map((i) => ({ ...paper, key: 'h0000000' + i, finished: NOW + i }));
  assert.equal(computeJourney({ reads: three }).breakdown.books, readXP(paper) * RULES.paperBooksPerDay, 'не больше двух бумажных книг в день');
  // «Уже прочитано» не считается прочитанной книгой для достижений
  assert.equal(computeJourney({ reads: many }).unlocked.includes('first_book'), false);
  // Страницы, отмеченные в день: вдвое меньше опыта и не больше лимита
  assert.equal(dayXP({ pp: 80 }), Math.floor(80 / RULES.paperPagesPerXp));
  assert.equal(dayXP({ pp: 5000 }), RULES.paperXpDay);
});

test('поручения: три в день, одни и те же на любом устройстве; опыт — только за выполненные', () => {
  const day = Math.floor(NOW / 864e5);
  const q = questsFor(day);
  assert.equal(q.length, 3);
  assert.equal(new Set(q).size, 3);
  assert.deepEqual(questsFor(day), q);
  assert.equal(questXP({}), 0);
  assert.equal(questXP({ '2026-12-03': { ms: 1000 } }), 0);
  const big = { '2026-12-03': { ms: 3600e3, pm: 0, pp: 60, s: 3, flow: 600e3, met: true, words: 9000 } };
  assert.ok(questXP(big) > 0);
  // До выхода 2.0 поручений не было
  assert.equal(questXP({ '2026-11-20': big['2026-12-03'] }), 0);
});

test('облик и полки: только известные вещи, имя — до 24 знаков', () => {
  const l = cleanLook({ name: 'Искорка-Искорка-Искорка-Искорка', hat: 'crown', neck: 'tie', skin: 'gold', vit: { wall: 'w-flowers', deco: { 0: 'globe', 1: 'pizza', 999: 'owl' } }, room: { items: ['rug', 'tv'] }, at: NOW });
  assert.equal(l.name.length, 24);
  assert.equal(l.hat, 'crown');
  assert.equal(l.neck, 'none');
  assert.equal(l.skin, LOOK_DEFAULT.skin);
  assert.deepEqual(l.vit.deco, { 0: 'globe' });
  assert.deepEqual(l.room.items, ['rug']);
  assert.equal(cleanLook('x'), null);
  const lib = cleanLib({ list: [{ id: 'fav1', name: 'Любимое', icon: 'heart', keys: ['h0000000a', 'bad'], wood: 'cherry', deco: ['globe', 'nope'] }, { id: 'aut1', name: 'Читаю', mode: 'auto', by: 'status', value: 'weird' }, { id: 'fav1', name: 'Дубль' }], at: NOW });
  assert.equal(lib.list.length, 2);
  assert.deepEqual(lib.list[0].keys, ['h0000000a']);
  assert.deepEqual(lib.list[0].deco, ['globe']);
  assert.equal(lib.list[1].value, 'reading');
  assert.ok(ITEMS.every((x) => x.id && x.cat && x.cond), 'у каждой вещи есть условие');
});

test('сервер: книги без файла синхронизируются; старая версия не перезаписывает новую; чужие не трогаются', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'paper1');
  const a = tr({ updated: Date.now() - 5000 });
  const r1 = await cl.call('PUT', '/api/me/journey', { reads: [], since: 0, tsince: 0, tracks: [a, { id: 'x', title: '' }] });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.deepEqual(r1.data.tAccepted, [a.id]);
  assert.equal(r1.data.tracks.length, 1);
  assert.equal(r1.data.tracks[0].page, 46);
  assert.equal(r1.data.tracks[0].key, trackKey(a.title, a.author), 'ключ считает сервер');
  const cursor = r1.data.tracksCursor;
  // Свежее изменение — принимается и приходит по курсору
  const newer = { ...a, page: 80, updated: Date.now() - 1000 };
  const r2 = await cl.call('PUT', '/api/me/journey', { tsince: cursor, tracks: [newer] });
  assert.equal(r2.data.tracks.length, 1);
  assert.equal(r2.data.tracks[0].page, 80);
  // Старое — не перезаписывает
  const r3 = await cl.call('PUT', '/api/me/journey', { tsince: 0, tracks: [{ ...a, page: 10, updated: Date.now() - 4000 }] });
  assert.equal(r3.data.tracks.find((x) => x.id === a.id).page, 80);
  // GET с курсором
  const g = await cl.call('GET', `/api/me/journey?tsince=${r2.data.tracksCursor}`);
  assert.equal(g.data.tracks.length, 0);
  // Чужой не может изменить мою книгу
  const { cl: other } = await user(env, 'paper2');
  const r4 = await other.call('PUT', '/api/me/journey', { tsince: 0, tracks: [{ ...a, page: 1, updated: Date.now() }] });
  assert.deepEqual(r4.data.tSkipped, [a.id]);
  assert.equal(r4.data.tracks.length, 0);
  assert.equal((await cl.call('GET', '/api/me/journey?tsince=0')).data.tracks[0].page, 80);
  // Удаление профиля стирает и книги без файла
  await cl.call('DELETE', '/api/me', { confirm: 'paper1' });
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM tracks WHERE user_id IN (SELECT id FROM users WHERE handle = ?1)').bind('paper1').first();
  assert.equal(left.n, 0);
});

test('сервер: прочтения без файла (kind) хранятся и считаются как в приложении', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'paper3');
  const r = { id: 'rk' + Math.random().toString(36).slice(2, 10), key: trackKey('Хоббит', 'Толкин'), n: 1, kind: 1, title: 'Хоббит', author: 'Толкин', words: 310 * RULES.wordsPerPage, readWords: 200 * RULES.wordsPerPage, readMs: 0, started: NOW - 864e5, finished: NOW };
  const s = { id: 'rs' + Math.random().toString(36).slice(2, 10), key: trackKey('Дюна', 'Герберт'), n: 1, kind: 2, title: 'Дюна', author: 'Герберт', words: 0, readWords: 0, readMs: 0, started: NOW - 864e5, finished: NOW - 1000 };
  const res = await cl.call('PUT', '/api/me/journey', { reads: [r, s], since: 0 });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.reads.map((x) => x.kind).sort(), [1, 2]);
  assert.equal(res.data.journey.xp, computeJourney({ reads: [r, s] }).xp);
  assert.equal(res.data.journey.breakdown.books, readXP(r) + RULES.shelfXp);
});

test('сервер: облик Огонька и полки библиотеки — кто позже изменил, тот и прав', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'looker');
  const t0 = Date.now() - 10000;
  const a = await cl.call('PUT', '/api/me/journey', { look: { name: 'Искра', hat: 'beanie', at: t0 }, lib: { list: [{ id: 'fav1', name: 'Любимое', keys: [] }], at: t0 } });
  assert.equal(a.data.look.name, 'Искра');
  assert.equal(a.data.lib.list[0].name, 'Любимое');
  // Устаревшее — не принимается
  const b = await cl.call('PUT', '/api/me/journey', { look: { name: 'Старое', at: t0 - 5000 }, lib: { list: [], at: t0 - 5000 } });
  assert.equal(b.data.look.name, 'Искра');
  assert.equal(b.data.lib.list.length, 1);
  // Новое — принимается и приходит на другое устройство
  await cl.call('PUT', '/api/me/journey', { look: { name: 'Светлячок', hat: 'nonsense', at: t0 + 5000 } });
  const g = await cl.call('GET', '/api/me/journey');
  assert.equal(g.data.look.name, 'Светлячок');
  assert.equal(g.data.look.hat, 'none');
  assert.equal(g.data.lib.list.length, 1);
});

test('поиск по названию: Клуб Fixa и Open Library, название на языке читателя, кэш и лимит', async () => {
  const env = newEnv({ CONTACT_EMAIL: 'hello@fixa.test' });
  const anon = client(env);
  olQueries.length = 0;
  const r = await anon.call('GET', '/api/catalog/search?q=' + encodeURIComponent('Маленький принц') + '&lang=ru');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.olOk, true);
  const lp = r.data.ol.find((x) => x.id === 'ol:OL1001W');
  assert.ok(lp, JSON.stringify(r.data.ol));
  assert.equal(lp.title, 'Маленький принц');
  assert.equal(lp.pages, 112);
  assert.equal(lp.cover, 501);
  assert.equal(lp.year, 1943);
  assert.match(olQueries[0].ua, /^Fixa\/2\.1 \(\+https:\/\/fixareading\.com; hello@fixa\.test\)$/);
  assert.equal(olQueries[0].lang, 'ru');
  // Английский интерфейс — английское издание
  const en = await anon.call('GET', '/api/catalog/search?q=hobbit&lang=en');
  assert.equal(en.data.ol[0].title, 'The Hobbit');
  // Слишком короткий запрос — ничего не ищем
  const short = await anon.call('GET', '/api/catalog/search?q=a&lang=ru');
  assert.deepEqual(short.data.ol, []);
  // Open Library недоступна — отвечаем без неё, а не ошибкой
  const down = await anon.call('GET', '/api/catalog/search?q=' + encodeURIComponent('ошибка') + '&lang=ru');
  assert.equal(down.status, 200);
  assert.equal(down.data.olOk, false);
  // Найденное запомнено для «Сейчас читают»
  const row = await env.DB.prepare('SELECT title, cover FROM catalog WHERE id = ?1').bind('ol:OL1001W').first();
  assert.equal(row.title, 'Маленький принц');
  assert.equal(normQuery('  «Мастер» и (Маргарита)!  '), 'мастер и маргарита');
  assert.equal(olItem({ key: '/books/OL1M', title: 'x' }, 'ru'), null, 'только работы (works)');
});

test('обложки Open Library идут через наш сервер; неизвестные — 404', async () => {
  const env = newEnv();
  const ok = await worker.fetch(new Request('https://fixa.test/api/catalog/cover/501', { headers: { 'CF-Connecting-IP': nextIp() } }), env, { waitUntil() {} });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Content-Type'), 'image/png');
  assert.match(ok.headers.get('Cache-Control'), /max-age=2592000/);
  const missing = await worker.fetch(new Request('https://fixa.test/api/catalog/cover/404', { headers: { 'CF-Connecting-IP': nextIp() } }), env, { waitUntil() {} });
  assert.equal(missing.status, 404);
  const bad = await worker.fetch(new Request('https://fixa.test/api/catalog/cover/abc'), env, { waitUntil() {} });
  assert.equal(bad.status, 404);
});

test('«Сейчас читают в Fixa»: только книги, которые отмечают хотя бы двое, названия — из каталога', async () => {
  const env = newEnv();
  const anon = client(env);
  await anon.call('GET', '/api/catalog/search?q=' + encodeURIComponent('Маленький принц') + '&lang=ru');
  const users = [];
  for (const h of ['pop1', 'pop2', 'pop3']) users.push((await user(env, h)).cl);
  const now = Date.now();
  // Двое читают «Маленького принца» (один прислал другое название — его не покажем)
  await users[0].call('PUT', '/api/me/journey', { tracks: [tr({ id: 'tpop000001', updated: now })] });
  await users[1].call('PUT', '/api/me/journey', { tracks: [tr({ id: 'tpop000002', title: 'Плохое название', updated: now })] });
  // Один — «Хоббита»: одного мало
  await users[2].call('PUT', '/api/me/journey', { tracks: [tr({ id: 'tpop000003', cat: 'ol:OL1002W', title: 'Хоббит', updated: now })] });
  const p = await anon.call('GET', '/api/catalog/popular');
  assert.equal(p.status, 200);
  assert.equal(p.data.items.length, 1, JSON.stringify(p.data));
  assert.equal(p.data.items[0].title, 'Маленький принц');
  assert.equal(p.data.items[0].readers, 2);
});
