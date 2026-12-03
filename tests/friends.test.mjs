// Fixa 2.1: друзья (как во ВКонтакте), поиск людей, приватность профиля, виджеты профиля, подборки Open Library.
// node --test tests/friends.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, user, newEnv } from './api-helpers.mjs';
import { installMockWeb, olQueries } from './mockweb.mjs';
import { relationOf } from '../server/friends.js';
import { trackKey } from '../public/js/track-rules.js';

installMockWeb();
const NOW = Date.now();
const rid = () => 'r' + Math.random().toString(36).slice(2, 12);
const friend = (cl, handle, action) => cl.call('POST', `/api/users/${handle}/friend`, { action });
const notesOf = async (cl) => (await cl.call('GET', '/api/me/notes')).data.notes;

test('отношения по двум подпискам', () => {
  assert.equal(relationOf(null, null), 'none');
  assert.equal(relationOf({ friend: 1, declined: 0 }, null), 'outgoing');
  assert.equal(relationOf({ friend: 1, declined: 1 }, null), 'following');
  assert.equal(relationOf({ friend: 0, declined: 0 }, null), 'subscribed');
  assert.equal(relationOf(null, { friend: 1, declined: 0 }), 'incoming');
  assert.equal(relationOf(null, { friend: 1, declined: 1 }), 'none');
  assert.equal(relationOf({ friend: 0 }, { friend: 1, declined: 0 }), 'incoming');
  assert.equal(relationOf({ friend: 1, declined: 1 }, { friend: 1, declined: 1 }), 'friend');
});

test('заявка, принять, уведомления, счётчики; отменить заявку — уведомление исчезает', async () => {
  const env = newEnv();
  const a = await user(env, 'alisa', 'Алиса');
  const b = await user(env, 'boris', 'Борис');
  const r1 = await friend(a.cl, 'boris', 'add');
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.equal(r1.data.relation, 'outgoing');
  assert.equal(r1.data.followers, 1);
  assert.equal(r1.data.friends, 0);
  // Повторная заявка не шумит
  await friend(a.cl, 'boris', 'add');
  let notes = await notesOf(b.cl);
  assert.deepEqual(notes.map((n) => [n.kind, n.actor.handle]), [['friend_req', 'alisa']]);
  // У Бориса — заявка (и в профиле Алисы, и в списке), счётчик в /api/me
  assert.equal((await b.cl.call('GET', '/api/users/alisa')).data.relation, 'incoming');
  const mine = (await b.cl.call('GET', '/api/me/friends')).data;
  assert.deepEqual(mine.incoming.map((u) => u.handle), ['alisa']);
  assert.equal((await b.cl.call('GET', '/api/me')).data.user.requests, 1);
  assert.equal((await b.cl.call('GET', '/api/portal/status')).data.user.requests, 1);
  // Новые книги Бориса уже приходят Алисе в «Подписки» (заявка — это и подписка)
  const feed = await a.cl.call('GET', '/api/books?sort=feed');
  assert.equal(feed.status, 200);
  // Принять
  const r2 = await friend(b.cl, 'alisa', 'add');
  assert.equal(r2.data.relation, 'friend');
  assert.equal(r2.data.friends, 1);
  assert.equal(r2.data.subscribers, 0, 'друзья не считаются подписчиками');
  assert.equal((await a.cl.call('GET', '/api/users/boris')).data.relation, 'friend');
  notes = await notesOf(a.cl);
  assert.deepEqual(notes.map((n) => [n.kind, n.actor.handle]), [['friend_ok', 'boris']]);
  assert.equal((await b.cl.call('GET', '/api/me')).data.user.requests, 0);
  const prof = (await a.cl.call('GET', '/api/users/boris')).data;
  assert.equal(prof.stats.friends, 1);
  assert.equal(prof.stats.subscribers, 0);
  // Отменённая заявка исчезает у адресата
  const c = await user(env, 'vera', 'Вера');
  await friend(c.cl, 'boris', 'add');
  assert.equal((await notesOf(b.cl)).filter((n) => n.kind === 'friend_req').length, 2);
  const r3 = await friend(c.cl, 'boris', 'remove');
  assert.equal(r3.data.relation, 'none');
  assert.equal(r3.data.followers, 1);
  assert.deepEqual((await notesOf(b.cl)).filter((n) => n.kind === 'friend_req').map((n) => n.actor.handle), ['alisa']);
  // Себя в друзья — нельзя; неизвестный — 404; неизвестное действие — 400
  assert.equal((await friend(a.cl, 'alisa', 'add')).status, 400);
  assert.equal((await friend(a.cl, 'nobody', 'add')).status, 404);
  assert.equal((await friend(a.cl, 'boris', 'hug')).status, 400);
  assert.equal((await client(env).call('POST', '/api/users/boris/friend', { action: 'add' })).status, 401);
});

test('отклонить: остаётся подписчиком, заявка не висит; убрать из друзей — тоже', async () => {
  const env = newEnv();
  const a = await user(env, 'anton', 'Антон');
  const b = await user(env, 'bella', 'Белла');
  await friend(a.cl, 'bella', 'add');
  const d = await friend(b.cl, 'anton', 'decline');
  assert.equal(d.status, 200);
  assert.equal(d.data.relation, 'none');
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.incoming.length, 0);
  assert.equal((await a.cl.call('GET', '/api/users/bella')).data.relation, 'following');
  assert.equal((await b.cl.call('GET', '/api/users/bella')).data.stats.subscribers, 1);
  const following = (await a.cl.call('GET', '/api/me/friends')).data.following;
  assert.deepEqual(following.map((u) => [u.handle, u.relation]), [['bella', 'following']]);
  // Повторная заявка после отказа не создаёт новую
  assert.equal((await friend(a.cl, 'bella', 'add')).data.relation, 'following');
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.incoming.length, 0);
  // Белла передумала и позвала сама — сразу друзья (Антон ведь звал)
  assert.equal((await friend(b.cl, 'anton', 'add')).data.relation, 'friend');
  // Убрать из друзей: Антон остаётся подписчиком Беллы, без повторной заявки
  const r = await friend(b.cl, 'anton', 'remove');
  assert.equal(r.data.relation, 'none');
  assert.equal((await a.cl.call('GET', '/api/users/bella')).data.relation, 'following');
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.incoming.length, 0);
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.friends.length, 0);
});

test('старая подписка на книги — не заявка; её можно превратить в заявку', async () => {
  const env = newEnv();
  const a = await user(env, 'reader1');
  const b = await user(env, 'author1');
  const f = await a.cl.call('POST', '/api/users/author1/follow', { on: true });
  assert.equal(f.data.following, true);
  assert.equal((await a.cl.call('GET', '/api/users/author1')).data.relation, 'subscribed');
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.incoming.length, 0);
  assert.equal((await b.cl.call('GET', '/api/users/reader1')).data.relation, 'none');
  // Автор зовёт читателя — это заявка читателю (его подписка ещё не согласие дружить)
  assert.equal((await friend(b.cl, 'reader1', 'add')).data.relation, 'outgoing');
  assert.equal((await a.cl.call('GET', '/api/users/author1')).data.relation, 'incoming');
  assert.equal((await friend(a.cl, 'author1', 'add')).data.relation, 'friend');
});

test('приватность: Витрина, «Сейчас читаю» и друзья — друзьям; можно открыть всем или скрыть', async () => {
  const env = newEnv();
  const o = await user(env, 'owner1', 'Ольга');
  const f = await user(env, 'friend1', 'Фёдор');
  const s = await user(env, 'stranger1', 'Степан');
  const guest = client(env);
  // Ольга читает: прочтение с воспоминанием, облик Огонька, статистика, «Сейчас читаю»
  const read = { id: rid(), key: trackKey('Мастер и Маргарита', 'Булгаков'), n: 1, title: 'Мастер и Маргарита', author: 'Булгаков', words: 120000, readWords: 120000, readMs: 4e6, started: NOW - 3 * 864e5, finished: NOW - 864e5, rating: 5, fav: true, memory: 'Личное воспоминание' };
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await o.cl.call('PUT', '/api/me/stats', { stats: { days: { [today]: { ms: 30 * 60000 }, '2026-01-02': { ms: 20 * 60000 }, '2026-01-03': { ms: 1000 } }, bestStreak: 4 } })).status, 200);
  const j = await o.cl.call('PUT', '/api/me/journey', {
    reads: [read], since: 0,
    look: { name: 'Искра', hat: 'beanie', at: NOW },
    now: { list: [{ key: trackKey('Хоббит', 'Толкин'), title: 'Хоббит', author: 'Толкин', pct: 42, fmt: 'paper', cover: 502, cat: 'ol:OL1002W' }, { title: '', pct: 10 }, { title: 'Злой', fmt: 'scroll', cat: 'evil:1', pct: 500 }], at: NOW },
  });
  assert.equal(j.status, 200, JSON.stringify(j.data));
  await friend(f.cl, 'owner1', 'add');
  await friend(o.cl, 'friend1', 'add');
  // Всем видно: Огонёк, уровень, достижения, цифры
  for (const [who, cl] of [['гость', guest], ['незнакомец', s.cl], ['друг', f.cl]]) {
    const w = (await cl.call('GET', '/api/users/owner1')).data.widgets;
    assert.equal(w.og.name, 'Искра', who);
    assert.equal(w.og.hat, 'beanie', who);
    assert.equal(w.og.mood, 'joy', who);
    assert.equal(w.counts.books, 1, who);
    assert.equal(w.counts.days, 2, who + ': день меньше минуты не считается');
    assert.equal(w.counts.streak, 4, who);
    assert.ok(w.ach.includes('first_book'), who);
    assert.equal(JSON.stringify(w).includes('Личное воспоминание'), false, who + ': воспоминание не видно никому');
    assert.equal(JSON.stringify(w).includes('readMs'), false);
  }
  // По умолчанию — друзьям
  const stranger = (await s.cl.call('GET', '/api/users/owner1')).data.widgets;
  assert.deepEqual(stranger.shelf, { locked: 'friends' });
  assert.deepEqual(stranger.reading, { locked: 'friends' });
  assert.equal(stranger.friends.locked, 'friends');
  assert.equal(stranger.friends.n, 1);
  assert.equal((await s.cl.call('GET', '/api/users/owner1/friends')).status, 403);
  const fr = (await f.cl.call('GET', '/api/users/owner1')).data.widgets;
  assert.deepEqual(fr.shelf.reads.map((r) => [r.title, r.rating, r.fav]), [['Мастер и Маргарита', 5, true]]);
  assert.equal(fr.shelf.vit.wall, 'w-stars');
  assert.deepEqual(fr.reading.list.map((x) => [x.title, x.pct, x.fmt, x.cover, x.cat]), [['Хоббит', 42, 'paper', 502, 'ol:OL1002W'], ['Злой', 100, 'fixa', 0, '']]);
  assert.deepEqual(fr.friends.list.map((u) => u.handle), ['friend1']);
  assert.equal((await f.cl.call('GET', '/api/users/owner1/friends')).data.users[0].handle, 'friend1');
  // Свой профиль: всё и настройки
  const own = (await o.cl.call('GET', '/api/users/owner1')).data;
  assert.deepEqual(own.privacy, { shelf: 'friends', reading: 'friends', friends: 'friends', find: true });
  assert.equal(own.relation, 'self');
  assert.ok(own.widgets.shelf.reads);
  // «Публичная страница»: свой профиль глазами не-друга
  const asGuest = (await o.cl.call('GET', '/api/users/owner1?as=guest')).data;
  assert.equal(asGuest.relation, 'none');
  assert.deepEqual(asGuest.widgets.shelf, { locked: 'friends' });
  assert.equal(asGuest.own, true);
  // Открыть Витрину всем, «Сейчас читаю» скрыть даже от друзей
  const p = await o.cl.call('PATCH', '/api/me', { privacy: { shelf: 'all', reading: 'me' } });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.deepEqual(p.data.user.privacy, { shelf: 'all', reading: 'me', friends: 'friends', find: true });
  assert.ok((await guest.call('GET', '/api/users/owner1')).data.widgets.shelf.reads.length === 1);
  assert.deepEqual((await f.cl.call('GET', '/api/users/owner1')).data.widgets.reading, { locked: 'me' });
  assert.equal((await o.cl.call('PATCH', '/api/me', { privacy: { shelf: 'everyone' } })).status, 400);
  assert.equal((await o.cl.call('PATCH', '/api/me', { privacy: 'all' })).status, 400);
  // Убрали из друзей — Витрина «друзьям» снова закрыта
  await o.cl.call('PATCH', '/api/me', { privacy: { shelf: 'friends' } });
  await friend(o.cl, 'friend1', 'remove');
  assert.deepEqual((await f.cl.call('GET', '/api/users/owner1')).data.widgets.shelf, { locked: 'friends' });
});

test('поиск людей: только по нику целиком; списка «всех» нет; скрытые и ограниченные не находятся', async () => {
  const env = newEnv();
  const me = await user(env, 'searcher', 'Искатель');
  await user(env, 'mariya_k', 'Мария Ёлкина');
  const hidden = await user(env, 'hiddenone', 'Мария Скрытная');
  const banned = await user(env, 'bannedone', 'Мария Ограниченная');
  env.DB.raw.prepare('UPDATE users SET banned = ? WHERE id = ?').run(Math.floor(Date.now() / 1000) + 86400, banned.id);
  await hidden.cl.call('PATCH', '/api/me', { privacy: { find: false } });
  const find = async (q, cl = me.cl) => (await cl.call('GET', '/api/people?q=' + encodeURIComponent(q))).data.users.map((u) => u.handle);
  assert.deepEqual(await find('mariya_k'), ['mariya_k']);
  assert.deepEqual(await find('@Mariya_K'), ['mariya_k'], 'регистр и @ не важны');
  const one = (await me.cl.call('GET', '/api/people?q=mariya_k')).data.users[0];
  assert.equal(one.relation, 'none');
  assert.equal(one.level, 1);
  assert.deepEqual(await find('mariya'), [], 'часть ника не подходит');
  assert.deepEqual(await find('Мария'), [], 'по имени не ищем');
  assert.deepEqual(await find(''), [], 'без запроса — никого');
  assert.deepEqual((await me.cl.call('GET', '/api/people')).data.users, []);
  assert.deepEqual(await find('searcher'), [], 'себя не ищем');
  assert.deepEqual(await find('hiddenone'), [], 'скрылся из поиска');
  assert.deepEqual(await find('bannedone'), [], 'ограниченный');
  // Гость тоже может найти по нику
  assert.deepEqual(await find('mariya_k', client(env)), ['mariya_k']);
  // По прямой ссылке скрытый профиль открывается
  assert.equal((await me.cl.call('GET', '/api/users/hiddenone')).status, 200);
});

test('удаление профиля: дружбы и заявки исчезают, счётчики пересчитаны', async () => {
  const env = newEnv();
  const a = await user(env, 'gone1');
  const b = await user(env, 'stay1');
  await friend(a.cl, 'stay1', 'add');
  await friend(b.cl, 'gone1', 'add');
  assert.equal((await b.cl.call('GET', '/api/me/friends')).data.friends.length, 1);
  await a.cl.call('DELETE', '/api/me', { confirm: 'gone1' });
  const mine = (await b.cl.call('GET', '/api/me/friends')).data;
  assert.equal(mine.friends.length + mine.incoming.length + mine.following.length, 0);
  assert.equal((await b.cl.call('GET', '/api/users/stay1')).data.stats.followers, 0);
});

test('подборки Open Library: на языке читателя, добор без языка, кэш на сутки, сбой — без кэша', async () => {
  const env = newEnv();
  const anon = client(env);
  const store = new Map();
  const prev = globalThis.caches;
  globalThis.caches = { default: { async match(req) { const r = store.get(req.url); return r ? r.clone() : undefined; }, async put(req, res) { store.set(req.url, res.clone()); } } };
  try {
    olQueries.length = 0;
    const r = await anon.call('GET', '/api/catalog/browse?shelf=fantasy&lang=ru');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.ok, true);
    // Сначала с изданием по-русски (русские названия), потом добор без языка; с обложкой — вперёд
    assert.deepEqual(r.data.items.map((x) => x.title), ['Маленький принц', 'Хоббит, или Туда и обратно', 'Мастер и Маргарита', 'A Wizard of Earthsea']);
    assert.deepEqual(olQueries.map((q) => [q.q, q.sort]), [['subject:fantasy and language:rus', 'editions'], ['subject:fantasy', 'editions']]);
    // Второй раз — из кэша, без запроса к Open Library
    const again = await anon.call('GET', '/api/catalog/browse?shelf=fantasy&lang=ru');
    assert.equal(again.data.items.length, 4);
    assert.equal(olQueries.length, 2);
    // Английский — без фильтра языка
    olQueries.length = 0;
    const en = await anon.call('GET', '/api/catalog/browse?shelf=scifi&lang=en');
    assert.deepEqual(en.data.items.map((x) => x.title), ['Dune']);
    assert.deepEqual(olQueries.map((q) => q.q), ['subject:"science fiction"']);
    // Найденное — в каталоге (для «Сейчас читают»)
    assert.equal((await env.DB.prepare('SELECT title FROM catalog WHERE id = ?1').bind('ol:OL1006W').first()).title, 'A Wizard of Earthsea');
    // Сбой Open Library — пустая подборка, не кэшируется
    const bad = await anon.call('GET', '/api/catalog/browse?shelf=poetry&lang=ru');
    assert.equal(bad.status, 200);
    assert.equal(bad.data.ok, false);
    assert.equal([...store.keys()].some((k) => k.includes('s=poetry')), false);
    assert.equal((await anon.call('GET', '/api/catalog/browse?shelf=evil&lang=ru')).status, 400);
  } finally {
    if (prev === undefined) delete globalThis.caches; else globalThis.caches = prev;
  }
});
