// «Путь читателя»: правила опыта и достижений и серверная часть. node --test tests/journey.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, user, newEnv } from './api-helpers.mjs';
import {
  RULES, threshold, levelOf, titleFor, readXP, dayXP, computeJourney, bookKey, coverRange, isCovered, mergeJr, isBookDoc,
  detectLang, momentum, ACHIEVEMENTS, TITLES,
} from '../public/js/journey-rules.js';
import { fb2Genre, subjectGenre, yearOf, langOf, seriesNo } from '../public/js/importers/meta.js';

const NOW = Date.UTC(2026, 11, 3, 12);
const book = (over = {}) => ({
  id: 'r' + Math.random().toString(36).slice(2, 12), key: bookKey('Книга ' + Math.random(), 'Автор', 82500), n: 1,
  title: 'Книга', author: 'Автор', words: 82500, readWords: 82500, readMs: (82500 / 250) * 60000,
  started: NOW - 10 * 864e5, finished: NOW, ...over,
});

test('кривая уровней из ТЗ: 0, 500, 1100, 1800…; звания по уровням', () => {
  assert.deepEqual([1, 2, 3, 4].map(threshold), [0, 500, 1100, 1800]);
  assert.equal(levelOf(0), 1);
  assert.equal(levelOf(499), 1);
  assert.equal(levelOf(500), 2);
  assert.equal(levelOf(1100), 3);
  assert.equal(levelOf(threshold(40)), 40);
  assert.equal(titleFor(1).id, 'curious');
  assert.equal(titleFor(4).id, 'reader');
  assert.equal(titleFor(40).id, 'storyteller');
  // Звания идут по возрастанию уровней и не повторяются
  for (let i = 1; i < TITLES.length; i++) assert.ok(TITLES[i].level > TITLES[i - 1].level);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
});

test('опыт за книгу: база + страницы, короткие тексты меньше, перечитывание и пролистывание — без опыта', () => {
  assert.equal(readXP(book()), 175, '300 страниц прочитаны целиком');
  assert.equal(readXP(book({ n: 2 })), 25, 'перечитывание целиком — четверть базы');
  assert.equal(readXP(book({ n: 2, readWords: 82500 * 0.3 })), 0, 'открыть дочитанную книгу и пролистать — не перечитывание');
  assert.equal(readXP(book({ comeback: true })), 225, 'бонус за дочитанную отложенную книгу');
  // Перечитывание той же книги — не чаще раза в 30 дней
  const k = bookKey('Одна', 'Книга', 82500);
  const first = book({ key: k, finished: NOW - 100 * 864e5, started: NOW - 105 * 864e5 });
  const soon = book({ key: k, n: 2, finished: NOW - 90 * 864e5, started: NOW - 95 * 864e5 });
  const later = book({ key: k, n: 3, finished: NOW, started: NOW - 5 * 864e5 });
  assert.equal(computeJourney({ reads: [first, soon, later] }).breakdown.books, 175 + 0 + 25);
  assert.equal(readXP(book({ readWords: 82500 * 0.1, readMs: 60e6 })), 0, 'в Fixa прочитано меньше пятой части');
  assert.equal(readXP(book({ readWords: 82500 * 0.5, readMs: 60e6 })), 138, 'бонус за страницы — пропорционально прочитанному');
  assert.equal(readXP(book({ readMs: 60000 })), 0, 'за минуту книгу не прочитать');
  assert.equal(readXP(book({ started: NOW - 60000, readMs: 60e6 })), 0, 'время чтения не больше прошедшего');
  assert.equal(readXP(book({ words: 3000, readWords: 3000, readMs: 12 * 60000 })), 18, 'рассказ на 11 страниц');
  assert.equal(readXP(book({ legacy: true })), 100, 'книга, дочитанная до «Пути»');
  assert.equal(readXP(book({ legacy: true, finished: RULES.legacyBefore + 1 })), 0, '«старая» книга с новой датой');
  assert.equal(readXP(book({ words: 300000, readWords: 300000, readMs: 300000 / 250 * 60000 })), 250, 'потолок бонуса за страницы');
});

test('опыт за чтение по дням: только новые слова, не быстрее 1500 слов/мин, не больше 100 в день', () => {
  assert.equal(dayXP({ ms: 30 * 60000, words: 7500, xw: 7500 }), 15);
  assert.equal(dayXP({ ms: 30 * 60000, words: 7500, xw: 1000 }), 2, 'перечитанное не в счёт');
  assert.equal(dayXP({ ms: 30 * 60000, words: 7500 }), 15, 'дни до «Пути» — по всем словам');
  assert.equal(dayXP({ ms: 60000, words: 90000, xw: 90000 }), 3, 'за минуту — не больше 1500 слов');
  assert.equal(dayXP({ ms: 20 * 3600e3, words: 1e7, xw: 1e7 }), 100, 'дневной потолок');
  assert.equal(dayXP({ ms: 1e12, words: 1e12, xw: 1e12 }), 100);
});

test('итог: опыт из фактов, повтор тех же фактов ничего не добавляет, лимиты книг', () => {
  const days = { '2026-11-28': { ms: 1800000, words: 7500, xw: 7500, met: true }, '2026-11-29': { ms: 1800000, words: 7500, xw: 2000, met: true } };
  const r = book();
  const a = computeJourney({ days, booksFinished: 1, reads: [r] });
  const b = computeJourney({ days, booksFinished: 1, reads: [r] });
  assert.equal(a.xp, b.xp);
  assert.deepEqual(a.breakdown, { reading: 19, goals: 20, books: 175, achievements: a.breakdown.achievements, quests: 0 });
  assert.ok(a.unlocked.includes('first_book') && a.unlocked.includes('goal_first'));
  // 11-я книга за день опыта не даёт; удалённая из «Прочитанного» — тоже
  const many = Array.from({ length: 11 }, () => book());
  const m = computeJourney({ booksFinished: 11, reads: many });
  assert.equal(m.breakdown.books, 175 * 10);
  const del = computeJourney({ booksFinished: 1, reads: [{ ...r, deleted: true }] });
  assert.equal(del.breakdown.books, 0, 'удалённое прочтение опыта не даёт');
  // Число дочитанных книг из статистики не проверить — опыта за него нет, только достижения
  const counted = computeJourney({ booksFinished: 100000, reads: [] });
  assert.equal(counted.breakdown.books, 0);
  assert.ok(counted.unlocked.includes('books_100'));
  // Старых книг (до «Пути») — не больше 300 с опытом
  const legacy = Array.from({ length: 305 }, (_, i) => book({ legacy: true, finished: NOW - 400 * 864e5 + i }));
  assert.equal(computeJourney({ reads: legacy }).breakdown.books, RULES.legacyMax * 100);
});

test('достижения: жанры, языки, длинная книга, старая школа, «через не могу», ночи, субботы', () => {
  const G = ['fantasy', 'scifi', 'detective', 'romance', 'horror'];
  const reads = G.map((g, i) => book({ genre: g, lang: ['ru', 'uk', 'en', 'ru', 'ru'][i], finished: NOW - i * 864e5 * 2 }));
  reads.push(book({ words: 200000, readWords: 200000, readMs: 200000 / 250 * 60000, year: 1869, finished: NOW - 20 * 864e5 }));
  reads.push(book({ rating: 1, comeback: true, finished: NOW - 30 * 864e5 }));
  // 4 субботы подряд и 10 ночей
  const days = {};
  for (const k of ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28']) days[k] = { ms: 15 * 60000, words: 3000 };
  for (let i = 1; i <= 10; i++) days[`2026-10-${String(i).padStart(2, '0')}`] = { ms: 15 * 60000, words: 3000, night: 1 };
  const j = computeJourney({ days, reads, booksFinished: 7 });
  for (const id of ['genres_5', 'polyglot', 'long_haul', 'old_school', 'no_way_back', 'comeback', 'night_watch', 'saturdays', 'books_5']) {
    assert.ok(j.unlocked.includes(id), id);
  }
  assert.ok(!j.unlocked.includes('genres_10'));
  assert.ok(!j.unlocked.includes('deep_dive'));
  assert.equal(j.progress.books_10, 7);
});

test('книга или заметка: короткие тексты и статьи не записываются как прочитанные книги', () => {
  assert.equal(isBookDoc({ source: 'fb2', wordCount: 3000 }), true);
  assert.equal(isBookDoc({ source: 'file', wordCount: 1200 }), false);
  assert.equal(isBookDoc({ source: 'paste', wordCount: 3000 }), false);
  assert.equal(isBookDoc({ source: 'web', wordCount: 25000 }), true);
  assert.equal(isBookDoc({ source: 'epub', wordCount: 90000, sample: true }), false);
  assert.equal(isBookDoc(null), false);
});

test('учёт прочитанного: отрезки, повтор не считается, слияние копий', () => {
  const jr = { r: [] };
  assert.equal(coverRange(jr, 0, 1000), 1000);
  assert.equal(coverRange(jr, 500, 1500), 500, 'половина уже прочитана');
  assert.equal(coverRange(jr, 0, 1500), 0);
  assert.equal(coverRange(jr, 3000, 3500), 500);
  assert.deepEqual(jr.r, [[0, 1500], [3000, 3500]]);
  assert.ok(isCovered(jr, 3100) && !isCovered(jr, 2000));
  const m = mergeJr({ r: [[0, 100]], w: 100, ms: 5, s: 10, l: 20 }, { r: [[50, 300]], w: 250, ms: 3, s: 5, l: 30, rv: 1 });
  assert.deepEqual(m, { r: [[0, 300]], w: 250, ms: 5, s: 5, l: 30, rv: 1 });
});

test('метаданные книг: жанры FB2 и EPUB, год, язык, серия; язык по тексту; ключ книги', () => {
  assert.equal(fb2Genre(['sf_fantasy']), 'fantasy');
  assert.equal(fb2Genre(['det_classic']), 'detective');
  assert.equal(fb2Genre(['love_detective']), 'detective');
  assert.equal(fb2Genre(['prose_rus_classic']), 'classics');
  assert.equal(fb2Genre(['sf_horror']), 'horror');
  assert.equal(fb2Genre(['child_tale']), 'kids');
  assert.equal(fb2Genre(['sci_history']), 'history');
  assert.equal(fb2Genre(['unknown', 'sf_space']), 'scifi');
  assert.equal(fb2Genre(['']), '');
  assert.equal(subjectGenre(['Fiction / Fantasy / Epic']), 'fantasy');
  assert.equal(subjectGenre(['Детективы']), 'detective');
  assert.equal(subjectGenre(['Juvenile Fiction']), 'kids');
  assert.equal(subjectGenre(['Классическая проза']), 'classics');
  assert.equal(subjectGenre(['Біографія і мемуари']), 'nonfiction');
  assert.equal(yearOf('1866-01-01'), 1866);
  assert.equal(yearOf('около 1866 г.'), 1866);
  assert.equal(yearOf('nope'), 0);
  assert.equal(langOf('ru-RU'), 'ru');
  assert.equal(langOf('ukr'), 'uk');
  assert.equal(langOf('x'), '');
  assert.equal(seriesNo('3'), 3);
  assert.equal(seriesNo('abc'), 0);
  assert.equal(detectLang('Мама мыла раму, а папа читал газету. Это было давно.'), 'ru');
  assert.equal(detectLang('Їжак і білка ходили до лісу. Це було давно, ще влітку.'), 'uk');
  assert.equal(detectLang('The cat was sitting on the mat and the dog was barking at the moon.'), 'en');
  assert.equal(detectLang('Der Hund und die Katze sind nicht im Haus, das ist sehr gut und ich bin froh.'), 'de');
  assert.equal(bookKey('Война и мир', 'Лев Толстой', 560000), bookKey('ВОЙНА  и мир!', 'Лев  Толстой', 560400));
  assert.notEqual(bookKey('Война и мир', 'Лев Толстой', 560000), bookKey('Анна Каренина', 'Лев Толстой', 560000));
});

test('«Ритм»: дни с чтением за неделю и за неделю до неё', () => {
  const m = momentum({ '2026-12-03': { ms: 120000 }, '2026-12-01': { ms: 90000, met: true }, '2026-11-25': { ms: 600000 }, '2026-12-02': { ms: 1000 } }, '2026-12-03');
  assert.equal(m.days, 2);
  assert.equal(m.prev, 1);
  assert.equal(m.week.length, 7);
  assert.equal(m.week[6].key, '2026-12-03');
  assert.ok(m.week[4].met);
});

// ---------------- Сервер ----------------
const rd = (over = {}) => ({ ...book(), ...over });
const statsBody = (extra = {}) => ({ stats: { v: 1, days: { '2026-12-01': { ms: 1800000, words: 7500, xw: 7500, met: true } }, booksFinished: 1, unlocked: {}, tests: [], flags: {}, ...extra } });

test('сервер: прочтения сохраняются, итог считается сервером, повтор ничего не добавляет', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'reader1');
  assert.equal((await client(env).call('GET', '/api/me/journey')).status, 401);
  await cl.call('PUT', '/api/me/stats', statsBody());
  const r = rd({ genre: 'fantasy', lang: 'ru', rating: 4 });
  const a = await cl.call('PUT', '/api/me/journey', { reads: [r], since: 0, title: '' });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.deepEqual(a.data.accepted, [r.id]);
  assert.equal(a.data.reads.length, 1);
  assert.equal(a.data.reads[0].rating, 4);
  const xp1 = a.data.journey.xp;
  assert.equal(xp1, computeJourney({ ...statsBody().stats, reads: [r] }).xp, 'сервер считает так же, как приложение');
  // Тот же запрос ещё раз — опыт тот же
  const b = await cl.call('PUT', '/api/me/journey', { reads: [r], since: a.data.cursor });
  assert.equal(b.data.journey.xp, xp1);
  // Присланные «готовые» опыт и уровень игнорируются
  const c = await cl.call('PUT', '/api/me/journey', { reads: [], since: 0, xp: 999999, level: 99 });
  assert.equal(c.data.journey.xp, xp1);
  // Нельзя «дорастить» прочитанное правкой: меняются только оценка, жанр и прочее, что правит человек
  const d = await cl.call('PUT', '/api/me/journey', { reads: [{ ...r, words: 300000, readWords: 300000, readMs: 1e9, legacy: true, rating: 5 }], since: 0 });
  const row = d.data.reads.find((x) => x.id === r.id);
  assert.equal(row.words, 82500);
  assert.equal(row.legacy, false);
  assert.equal(row.rating, 5);
  assert.equal(d.data.journey.xp, xp1);
});

test('сервер: та же книга с другого устройства — одна запись, вторая отклоняется с правильной', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'reader2');
  const r1 = rd();
  await cl.call('PUT', '/api/me/journey', { reads: [r1] });
  const r2 = { ...r1, id: 'other-device-1' };
  const res = await cl.call('PUT', '/api/me/journey', { reads: [r2], since: 0 });
  assert.deepEqual(res.data.accepted, []);
  assert.equal(res.data.rejected.length, 1);
  assert.equal(res.data.rejected[0].canonical.id, r1.id);
  // Мусор и неправдоподобное отбрасывается
  const bad = await cl.call('PUT', '/api/me/journey', { reads: [{ id: 'x' }, { ...rd(), key: 'nothex' }, { ...rd(), finished: 5 }, 'строка', null] });
  assert.equal(bad.status, 200);
  assert.deepEqual(bad.data.accepted, []);
});

test('сервер: курсор отдаёт изменения с других устройств; удаление профиля стирает путь', async () => {
  const env = newEnv();
  const { cl, auth } = await user(env, 'reader3');
  const first = await cl.call('PUT', '/api/me/journey', { reads: [rd(), rd()], since: 0 });
  const cursor = first.data.cursor;
  assert.equal(first.data.reads.length, 2);
  // «Другое устройство» правит оценку
  const r = first.data.reads[0];
  await cl.call('PUT', '/api/me/journey', { reads: [{ ...r, rating: 2 }] });
  const pull = await cl.call('GET', `/api/me/journey?since=${cursor}`);
  assert.equal(pull.data.reads.length, 1);
  assert.equal(pull.data.reads[0].rating, 2);
  assert.ok(pull.data.cursor > cursor);
  // Звание: только из открытых
  const t1 = await cl.call('PUT', '/api/me/journey', { title: 'storyteller' });
  assert.equal(t1.data.journey.title, 'curious');
  // Профиль виден другим с уровнем и званием, но без прочтений
  const pub = await client(env).call('GET', '/api/users/reader3');
  assert.equal(pub.data.journey.level, t1.data.journey.level);
  assert.equal(pub.data.journey.title, 'curious');
  assert.equal(JSON.stringify(pub.data).includes(r.title), false);
  // Удаление профиля
  const del = await cl.call('DELETE', '/api/me');
  assert.equal(del.status, 200);
  const left = env.DB.raw.prepare('SELECT (SELECT COUNT(*) FROM reads) AS r, (SELECT COUNT(*) FROM journey) AS j').get();
  assert.deepEqual({ ...left }, { r: 0, j: 0 });
  void auth;
});

test('сервер: воспоминание «У костра» и свои полки — только владельцу, полки синхронизируются', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'reader5');
  const r = rd({ memory: '  Эта книга научила меня\r\n\r\n\r\n\r\nне сдаваться.  ' });
  const a = await cl.call('PUT', '/api/me/journey', { reads: [r], since: 0, shelves: { list: [{ id: 'abc1', name: 'Любимые', keys: [r.key, 'плохой'] }, { id: '!', name: 'x' }], at: 1000 } });
  assert.equal(a.data.reads[0].memory, 'Эта книга научила меня\n\nне сдаваться.');
  assert.deepEqual(a.data.shelves, { list: [{ id: 'abc1', name: 'Любимые', keys: [r.key] }], at: 1000 });
  // Более старая версия полок не затирает новую
  const b = await cl.call('PUT', '/api/me/journey', { shelves: { list: [], at: 500 } });
  assert.equal(b.data.shelves.list.length, 1);
  const c2 = await cl.call('PUT', '/api/me/journey', { shelves: { list: [], at: 2000 } });
  assert.equal(c2.data.shelves.list.length, 0);
  // Чужие воспоминания не видны на публичной странице
  const pub = await client(env).call('GET', '/api/users/reader5');
  assert.equal(JSON.stringify(pub.data).includes('научила'), false);
  // Убранное из «Прочитанного» опыта не даёт
  const before = (await cl.call('GET', '/api/me/journey')).data.journey.xp;
  const del = await cl.call('PUT', '/api/me/journey', { reads: [{ ...r, deleted: true }] });
  assert.ok(del.data.journey.xp < before, `${before} → ${del.data.journey.xp}`);
});

test('сервер: выбранное звание сохраняется и показывается, когда открыто', async () => {
  const env = newEnv();
  const { cl } = await user(env, 'reader4');
  // Много дней чтения → несколько уровней
  const days = {};
  for (let i = 1; i <= 28; i++) days[`2026-11-${String(i).padStart(2, '0')}`] = { ms: 3600e3, words: 60000, xw: 60000, met: true };
  await cl.call('PUT', '/api/me/stats', { stats: { v: 1, days, booksFinished: 0, unlocked: {}, tests: [], flags: {} } });
  const j = (await cl.call('PUT', '/api/me/journey', { title: 'reader' })).data.journey;
  assert.ok(j.level >= 3, String(j.level));
  assert.equal(j.title, 'reader');
  const again = (await cl.call('GET', '/api/me/journey')).data.journey;
  assert.equal(again.title, 'reader', 'выбор помнится');
  assert.equal((await client(env).call('GET', '/api/users/reader4')).data.journey.title, 'reader');
});
