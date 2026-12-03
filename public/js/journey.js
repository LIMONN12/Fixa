// «Путь читателя» на устройстве: прочтения, опыт, уровни и достижения.
// Правила — в journey-rules.js (общие с сервером), здесь — хранение, учёт прочитанного и синхронизация.
// Без профиля всё работает на устройстве; с профилем прочтения уходят на сервер, и он считает то же самое.
import './journey-i18n.js';
import { computeJourney, bookKey, achievementById, titleFor, coverRange, isCovered, detectLang, isBookDoc, GENRES, RULES, pagesOf } from './journey-rules.js';
import { stats, onStats, setBadgeCheck, announce, saveStats, bookFinished } from './stats.js';
import { listReads, putReads, deleteReads, listDocs, getDoc, putDoc } from './db.js';
import { api, cachedMe, onAuth } from './api.js';

const KEY = 'fixa.journey';
const DAY = 864e5;

function loadState() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 1) return { look: {}, lookAt: 0, lib: [], libAt: 0, start: {}, ...s }; } catch {}
  return { v: 1, seen: 0, title: '', migrated: 0, pulled: 0, owner: '', visited: 0, shelves: [], shelvesAt: 0, shelfView: 'spines', look: {}, lookAt: 0, lib: [], libAt: 0, start: {} };
}
export const state = loadState();
function saveState() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }

let reads = null;     // все прочтения (в памяти, из IndexedDB)
let ready = null;
let cache = null;
let quiet = 0;        // >0 — достижения отмечаем без всплывающих поздравлений (их покажет экран «Книга прочитана»)
let quietFresh = [];
const listeners = new Set();
export const onJourney = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (type, p) => listeners.forEach((fn) => { try { fn(type, p); } catch (e) { console.warn(e); } });

export const allReads = () => (reads || []).filter((r) => !r.deleted);

function facts(list = reads || []) {
  return {
    days: stats.days, booksFinished: stats.booksFinished, bestStreak: stats.bestStreak, flowBest: stats.flowBest,
    tests: stats.tests, flags: stats.flags, librarySize: stats.librarySize, libraryMax: stats.libraryMax, reads: list,
  };
}

/** Текущий итог: опыт, уровень, звание, достижения */
export function journey() {
  if (!cache) cache = computeJourney(facts());
  return cache;
}

/** Звание в профиле: выбранное (если уже открыто) или текущее по уровню */
export function shownTitle(j = journey()) {
  return state.title && j.titles.includes(state.title) ? state.title : j.title;
}
export function setTitle(id) {
  state.title = id;
  saveState();
  emit('change');
  scheduleJourneySync(1000);
}
export function markVisited() { if (!state.visited) { state.visited = 1; saveState(); emit('visited'); } }

export function initJourney() {
  if (ready) return ready;
  ready = (async () => {
    reads = await listReads().catch(() => []);
    if (!state.migrated) await migrate().catch((e) => console.warn('journey migrate', e));
    setBadgeCheck(() => check());
    const first = !state.seen;
    // Первый расчёт после обновления — без поздравлений за давно сделанное
    quiet++;
    try { check(); } finally { quiet--; quietFresh = []; }
    if (first) { state.seen = journey().level; saveState(); }
    onStats((type) => { if (type === 'change') { cache = null; emit('change'); } });
    onAuth((me) => { if (me) scheduleJourneySync(2500); });
    emit('ready');
  })();
  return ready;
}

/** Проверить новые достижения и уровень (вызывается при каждом изменении статистики) */
function check() {
  if (!reads) return [];
  cache = null;
  const j = journey();
  const fresh = [];
  const now = Date.now();
  for (const id of j.unlocked) {
    if (stats.unlocked[id]) continue;
    stats.unlocked[id] = now;
    const a = achievementById(id);
    if (a) fresh.push(a);
  }
  if (fresh.length) saveStats();
  if (quiet) quietFresh.push(...fresh);
  else fresh.forEach((a) => announce(a));
  if (state.seen && j.level > state.seen) {
    const from = state.seen;
    state.seen = j.level;
    saveState();
    if (!quiet) emit('level', { level: j.level, from, title: j.title, newTitle: titleFor(from).id !== j.title });
  }
  return fresh;
}

// ---------------- Переход на «Путь» ----------------
// Книги, которые читали до обновления, читали в Fixa: считаем прочитанным всё до текущего места,
// а уже дочитанные записываем в «Прочитанное» (с базовым опытом — подробностей о них нет).
async function migrate() {
  const docs = await listDocs();
  const have = new Set(reads.map((r) => r.key));
  const add = [];
  for (const d of docs) {
    if (d.sample || d.deletedAt) continue;
    const wc = d.wordCount || 0;
    let changed = false;
    if (!d.jr && wc && (d.progress > 0 || d.finishedAt)) {
      const w = Math.round(Math.min(1, d.finishedAt ? 1 : d.progress || 0) * wc);
      d.jr = { r: w ? [[0, w]] : [], w, ms: Math.round((w / 250) * 60000), s: d.createdAt || 0, l: d.lastOpenedAt || d.createdAt || 0 };
      changed = true;
    }
    if (!d.lang) {
      const l = detectLang(`${d.title || ''} ${d.preview || ''}`);
      if (l) { d.lang = l; changed = true; }
    }
    if (d.finishedAt && isBookDoc(d)) {
      const key = bookKey(d.title, d.author, wc);
      if (!have.has(key)) {
        have.add(key);
        add.push(makeRead(d, { legacy: true, finished: d.finishedAt, started: Math.min(d.createdAt || d.finishedAt, d.finishedAt) }));
      }
    }
    if (changed) await putDoc(d).catch(() => {});
  }
  if (add.length) { await putReads(add); reads.push(...add); }
  state.migrated = 1;
  saveState();
}

function makeRead(doc, extra = {}) {
  const jr = doc.jr || {};
  const now = Date.now();
  return {
    id: crypto.randomUUID(), key: bookKey(doc.title, doc.author, doc.wordCount), n: 1,
    docId: doc.id || '', cloudId: doc.cloudId || '',
    title: String(doc.title || '').slice(0, 200), author: String(doc.author || '').slice(0, 200),
    lang: doc.lang || '', genre: GENRES.includes(doc.genre) ? doc.genre : '',
    series: String(doc.series || '').slice(0, 200), seriesNo: doc.seriesNo || 0, year: doc.year || 0,
    words: doc.wordCount || 0, readWords: Math.round(jr.w || 0), readMs: Math.round(jr.ms || 0),
    started: jr.s || doc.createdAt || now, finished: now,
    rating: 0, fav: !!doc.favorite, comeback: !!jr.rv, legacy: false, deleted: false,
    updated: now, dirty: 1,
    ...extra,
  };
}

// ---------------- Учёт прочитанного в книге ----------------
export function ensureJr(doc) {
  if (!doc.jr) doc.jr = { r: [], w: 0, ms: 0, s: 0, l: 0 };
  return doc.jr;
}

/** Пролистали вперёд от from до to (доли книги): сколько из этих слов прочитано впервые */
export function coverForward(doc, from, to) {
  const wc = doc.wordCount || 0;
  return wc ? coverRange(ensureJr(doc), from * wc, to * wc) : 0;
}

/** Слово номер w (от начала книги) читается впервые? Сразу отмечает его прочитанным (для Flow) */
export function freshWord(doc, w) {
  const jr = ensureJr(doc);
  if (isCovered(jr, w)) return false;
  coverRange(jr, w, w + 1);
  return true;
}

/** Дочитанную книгу начали заново: отсюда считаем повторное прочтение */
export function startPass(doc) {
  ensureJr(doc).p = { s: Date.now(), w: 0, ms: 0 };
}

/** Сессия чтения засчитала время и новые слова — записываем в книгу */
export function creditReading(doc, { ms = 0, words = 0, xw = 0 } = {}) {
  const jr = ensureJr(doc);
  const now = Date.now();
  // Повторное прочтение: в счёт идут все прочитанные слова, не только новые
  if (jr.p) { jr.p.w = Math.round((jr.p.w + Math.max(0, words)) * 100) / 100; jr.p.ms = Math.round(jr.p.ms + Math.max(0, ms)); }
  if (xw > 0) {
    // Вернулись к книге после месяца перерыва посередине — «Рукописи не горят», если дочитаете
    if (jr.l && now - jr.l >= 30 * DAY && doc.progress >= 0.05 && doc.progress <= 0.9) jr.rv = 1;
    if (!jr.s) jr.s = now;
    jr.l = now;
  }
  jr.w = Math.round(((jr.w || 0) + Math.max(0, xw)) * 100) / 100;
  jr.ms = Math.round((jr.ms || 0) + Math.max(0, ms));
}

/** Место чтения пришло с другого устройства: то, что там прочитали, тоже прочитано в Fixa */
export function assumeRead(doc, from, to) {
  const wc = doc.wordCount || 0;
  if (!wc || !(to > from)) return;
  const jr = ensureJr(doc);
  const fresh = coverRange(jr, from * wc, to * wc);
  if (fresh > 0) {
    jr.w = Math.round((jr.w || 0) + fresh);
    jr.ms = Math.round((jr.ms || 0) + (fresh / 250) * 60000);
    jr.l = Date.now();
  }
}

// ---------------- Книга прочитана ----------------
/**
 * Записать прочтение. Возвращает { read, before, after, fresh, bookXp, achXp } для экрана «Книга прочитана».
 * Опыт и достижения пересчитываются из фактов, поэтому повторный вызов для той же книги опыта не добавит.
 */
export async function recordCompletion(doc) {
  await initJourney();
  // Короткая заметка или статья — не книга: не записываем и не празднуем
  if (!isBookDoc(doc)) return null;
  const key = bookKey(doc.title, doc.author, doc.wordCount);
  const same = allReads().filter((r) => r.key === key);
  const n = same.length ? Math.max(...same.map((r) => r.n | 0)) + 1 : 1;
  if (!doc.lang) doc.lang = detectLang(`${doc.title || ''} ${doc.preview || ''}`);
  // Повторное прочтение записываем, только если книгу правда читали заново (хотя бы половину) —
  // просто открыть дочитанную книгу и пролистать в конец недостаточно
  const jr = ensureJr(doc);
  const pass = jr.p || { s: jr.s, w: jr.w || 0, ms: jr.ms || 0 };
  if (n > 1 && pass.w < RULES.rereadMinShare * (doc.wordCount || 0)) return null;
  const read = makeRead(doc, n > 1 ? { n, readWords: Math.round(pass.w), readMs: Math.round(pass.ms), started: pass.s || Date.now() } : { n });
  if (jr.p) { jr.pd = jr.p.s; delete jr.p; }
  const before = journey();
  let fresh = [];
  quiet++;
  quietFresh = [];
  try {
    reads.push(read);
    cache = null;
    if (n === 1) bookFinished(doc); // счётчик книг в статистике; достижения отмечаются тихо
    check();
    fresh = quietFresh;
  } finally { quiet--; quietFresh = []; }
  await putReads([read]).catch((e) => console.warn(e));
  const after = journey();
  emit('reads');
  emit('change');
  scheduleJourneySync(2000);
  return {
    read, before, after, fresh,
    bookXp: after.breakdown.books - before.breakdown.books,
    achXp: after.breakdown.achievements - before.breakdown.achievements,
  };
}

/** Оценка, жанр, «любимая», воспоминание у прочтения */
export async function updateRead(id, patch) {
  await initJourney();
  const r = reads.find((x) => x.id === id);
  if (!r) return null;
  if ('rating' in patch) r.rating = Math.max(0, Math.min(5, patch.rating | 0));
  if ('genre' in patch) r.genre = GENRES.includes(patch.genre) ? patch.genre : '';
  if ('fav' in patch) r.fav = !!patch.fav;
  if ('memory' in patch) r.memory = String(patch.memory || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 1000);
  if ('deleted' in patch) r.deleted = !!patch.deleted;
  r.updated = Date.now();
  r.dirty = 1;
  await putReads([r]);
  // Жанр запоминаем и у самой книги: пригодится в следующий раз
  if ('genre' in patch && r.genre && r.docId) {
    const d = await getDoc(r.docId).catch(() => null);
    if (d && !d.deletedAt) { d.genre = r.genre; await putDoc(d).catch(() => {}); }
  }
  check(); // например, «Через не могу» за одну звезду — поздравим сразу
  emit('reads');
  emit('change');
  scheduleJourneySync(3000);
  return r;
}

/**
 * Книга без файла прочитана. Страницы отмечали — прочтение «бумажное» (половина награды по доле страниц),
 * не отмечали — «уже прочитано» (немного опыта, не больше 30 книг). Возвращает то же, что recordCompletion.
 */
export async function recordTrackRead(tr, { rating = 0, genre = '' } = {}) {
  await initJourney();
  const same = allReads().filter((r) => r.key === tr.key);
  const n = same.length ? Math.max(...same.map((r) => r.n | 0)) + 1 : 1;
  const pages = Math.max(0, tr.pages | 0);
  const marked = pages ? Math.min(pages, tr.page | 0) : 0;
  const kind = marked > 0 ? 1 : 2;
  const now = Date.now();
  const read = {
    id: crypto.randomUUID(), key: tr.key, n, kind, docId: '', cloudId: '', trackId: tr.id,
    title: String(tr.title || '').slice(0, 200), author: String(tr.author || '').slice(0, 200),
    lang: tr.lang || '', genre: GENRES.includes(genre || tr.genre) ? genre || tr.genre : '',
    series: String(tr.series || '').slice(0, 200), seriesNo: tr.seriesNo || 0, year: tr.year || 0,
    // Число страниц нужно и «уже прочитанной» — для корешка на Витрине (опыт за неё от страниц не зависит)
    words: pages * RULES.wordsPerPage, readWords: kind === 1 ? marked * RULES.wordsPerPage : 0, readMs: Math.round(tr.ms || 0),
    started: Math.min(tr.started || tr.added || now, now), finished: now,
    rating: Math.max(0, Math.min(5, rating | 0)), fav: false, comeback: false, legacy: false, deleted: false, memory: '',
    updated: now, dirty: 1,
  };
  const before = journey();
  let fresh = [];
  quiet++;
  quietFresh = [];
  try {
    reads.push(read);
    cache = null;
    check();
    fresh = quietFresh;
  } finally { quiet--; quietFresh = []; }
  await putReads([read]).catch((e) => console.warn(e));
  const after = journey();
  emit('reads');
  emit('change');
  scheduleJourneySync(2000);
  return { read, before, after, fresh, bookXp: after.breakdown.books - before.breakdown.books, achXp: after.breakdown.achievements - before.breakdown.achievements };
}

// ---------------- Книги «Прочитанного» ----------------
/**
 * Прочтения, собранные по книгам: одна книга — одна запись, сколько бы раз её ни перечитывали.
 * Оценка и воспоминание — из последнего прочтения, где они есть; «любимая» — если отмечено хоть раз.
 */
export function books() {
  const by = new Map();
  for (const r of allReads()) {
    let b = by.get(r.key);
    if (!b) by.set(r.key, (b = { key: r.key, reads: [] }));
    b.reads.push(r);
  }
  return [...by.values()].map((b) => {
    const rs = b.reads.sort((x, y) => x.finished - y.finished);
    const last = rs[rs.length - 1];
    const latest = (f) => [...rs].reverse().find((r) => r[f])?.[f];
    return {
      key: b.key, reads: rs, last, first: rs[0],
      title: last.title, author: last.author, genre: latest('genre') || '', lang: latest('lang') || '',
      year: latest('year') || 0, series: latest('series') || '', seriesNo: latest('seriesNo') || 0,
      words: last.words, pages: pagesOf(last.words), docId: latest('docId') || '',
      rating: latest('rating') || 0, memory: latest('memory') || '', fav: rs.some((r) => r.fav),
      comeback: rs.some((r) => r.comeback), times: rs.length, finished: last.finished,
      readMs: rs.reduce((t, r) => t + (r.readMs || 0), 0),
    };
  });
}

/** Изменить книгу: оценка, жанр и воспоминание — у последнего прочтения, «любимая» и удаление — у всех */
export async function updateBook(key, patch) {
  await initJourney();
  const list = allReads().filter((r) => r.key === key).sort((a, b) => a.finished - b.finished);
  if (!list.length) return;
  const last = list[list.length - 1];
  const own = {}, all = {};
  for (const k of ['rating', 'genre', 'memory']) if (k in patch) own[k] = patch[k];
  for (const k of ['fav', 'deleted']) if (k in patch) all[k] = patch[k];
  if (Object.keys(own).length) await updateRead(last.id, own);
  if (Object.keys(all).length) for (const r of list) await updateRead(r.id, all);
}

// ---------------- Свои полки ----------------
const shelfId = () => Math.random().toString(36).slice(2, 10);
function shelvesChanged() { state.shelvesAt = Date.now(); saveState(); emit('shelves'); emit('change'); scheduleJourneySync(3000); }
export const shelves = () => (Array.isArray(state.shelves) ? state.shelves : (state.shelves = []));
export function addShelf(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!n || shelves().length >= 30) return null;
  const sh = { id: shelfId(), name: n, keys: [] };
  shelves().push(sh);
  shelvesChanged();
  return sh;
}
export function renameShelf(id, name) {
  const sh = shelves().find((x) => x.id === id);
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!sh || !n) return;
  sh.name = n;
  shelvesChanged();
}
export function removeShelf(id) {
  state.shelves = shelves().filter((x) => x.id !== id);
  shelvesChanged();
}
export function toggleShelf(id, key) {
  const sh = shelves().find((x) => x.id === id);
  if (!sh) return;
  sh.keys = sh.keys.includes(key) ? sh.keys.filter((k) => k !== key) : [key, ...sh.keys].slice(0, 2000);
  shelvesChanged();
}
export function setShelfView(v) { state.shelfView = v; saveState(); }

/** Облик Огонька и украшения (look), полки библиотеки (lib): сохранить, разослать и отправить в профиль */
export function touch(kind) {
  state[kind + 'At'] = Date.now();
  saveState();
  emit(kind);
  emit('change');
  scheduleJourneySync(3000);
}
/** Местное (не синхронизируемое) — например, «С чего начать» и увиденные украшения */
export function saveLocal() { saveState(); }

// ---------------- Синхронизация с профилем ----------------
const OUT = ['id', 'key', 'n', 'title', 'author', 'lang', 'genre', 'series', 'seriesNo', 'year', 'words', 'readWords', 'readMs', 'started', 'finished', 'rating', 'fav', 'legacy', 'comeback', 'deleted', 'memory', 'kind'];

// Другие данные, которые ездят вместе с «Путём» (книги без файла): { collect(), absorb(res), pending(), reset() }
const parts = [];
export function syncPart(p) { parts.push(p); }
const toServer = (r) => Object.fromEntries(OUT.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]]));
const fromServer = (s) => ({
  ...s, fav: !!s.fav, legacy: !!s.legacy, comeback: !!s.comeback, deleted: !!s.deleted, docId: '', cloudId: '', dirty: 0,
});

let syncing = null;
let syncTimer = 0;
export function scheduleJourneySync(ms = 3000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncJourney().catch(() => {}); }, ms);
}

export function syncJourney() {
  const me = cachedMe();
  if (!me || navigator.onLine === false) return Promise.resolve(null);
  if (syncing) return syncing;
  syncing = (async () => {
    await initJourney();
    // Другой профиль на этом устройстве — всё местное отправим в него заново
    if (state.owner !== me.handle) {
      state.owner = me.handle;
      state.pulled = 0;
      for (const r of reads) r.dirty = 1;
      for (const p of parts) await p.reset?.();
      saveState();
    }
    // Сервер считает опыт и по статистике — она уходит первой
    try { const m = await import('./cloud.js'); await m.pushStats(); } catch {}
    for (const p of parts) await p.prepare?.();
    let res = null;
    const skipped = new Set(); // сервер не принял (например, лимит) — не повторяем в этот раз
    const pending = () => reads.filter((r) => r.dirty && !skipped.has(r.id));
    for (let round = 0; round < 20; round++) {
      const dirty = pending().slice(0, 50);
      const sent = new Map(dirty.map((r) => [r.id, r.updated]));
      const body = { reads: dirty.map(toServer), since: state.pulled || 0, title: state.title || '', shelves: { list: shelves(), at: state.shelvesAt || 0 }, look: { ...(state.look || {}), at: state.lookAt || 0 }, lib: { list: Array.isArray(state.lib) ? state.lib : [], at: state.libAt || 0 } };
      const sentParts = parts.map((p) => p.collect(body));
      res = await api('/api/me/journey', { method: 'PUT', body });
      for (const id of res.skipped || []) skipped.add(id);
      for (let i = 0; i < parts.length; i++) await parts[i].absorb(res, sentParts[i]);
      await absorb(res, sent);
      if (!res.more && !pending().length && !parts.some((p) => p.more(res))) break;
    }
    return res?.journey || null;
  })().finally(() => { syncing = null; });
  return syncing;
}

async function absorb(res, sent) {
  const changed = new Set(), removed = [];
  const accepted = new Set(res.accepted || []);
  for (const r of reads) {
    if (sent.has(r.id) && accepted.has(r.id) && r.updated === sent.get(r.id)) { r.dirty = 0; changed.add(r); }
  }
  const take = (s, mine) => {
    const cur = reads.find((r) => r.id === s.id);
    if (cur) {
      if (cur.dirty) return; // местная правка ещё не ушла — она новее
      Object.assign(cur, fromServer(s), { docId: cur.docId, cloudId: cur.cloudId });
      changed.add(cur);
      return;
    }
    const local = fromServer(s);
    // Та же книга с тем же номером прочтения записана здесь под другим id — оставляем серверную
    for (const dup of [mine, ...reads.filter((r) => r.key === s.key && r.n === s.n)]) {
      if (!dup || dup.id === s.id || !reads.includes(dup)) continue;
      if (dup.rating && !local.rating) { local.rating = dup.rating; local.dirty = 1; local.updated = Date.now(); }
      if (dup.genre && !local.genre) { local.genre = dup.genre; local.dirty = 1; local.updated = Date.now(); }
      local.docId = local.docId || dup.docId;
      reads.splice(reads.indexOf(dup), 1);
      removed.push(dup.id);
    }
    reads.push(local);
    changed.add(local);
  };
  for (const x of res.rejected || []) {
    const mine = reads.find((r) => r.id === x.id);
    if (x.canonical) take(x.canonical, mine);
    else if (mine) { reads.splice(reads.indexOf(mine), 1); removed.push(mine.id); }
  }
  for (const s of res.reads || []) take(s);
  if (removed.length) await deleteReads(removed).catch(() => {});
  if (changed.size) await putReads([...changed].filter((r) => reads.includes(r))).catch(() => {});
  if (res.cursor) state.pulled = Math.max(state.pulled || 0, res.cursor);
  // Полки: берём ту версию, что изменили позже (здесь или на другом устройстве)
  if (res.shelves && Array.isArray(res.shelves.list) && (res.shelves.at || 0) > (state.shelvesAt || 0)) {
    state.shelves = res.shelves.list;
    state.shelvesAt = res.shelves.at;
    emit('shelves');
  }
  if (res.look && typeof res.look === 'object' && (res.look.at || 0) > (state.lookAt || 0)) {
    const { at, ...look } = res.look;
    state.look = look;
    state.lookAt = at;
    emit('look');
  }
  if (res.lib && Array.isArray(res.lib.list) && (res.lib.at || 0) > (state.libAt || 0)) {
    state.lib = res.lib.list;
    state.libAt = res.lib.at;
    emit('lib');
  }
  if (res.journey) state.server = { xp: res.journey.xp, level: res.journey.level, at: Date.now() };
  saveState();
  // Дочитанные на другом устройстве книги отмечаем дочитанными и здесь — чтобы не записать их второй раз
  const arrived = [...changed].filter((r) => !r.docId && !r.deleted);
  if (arrived.length) {
    const docs = await listDocs().catch(() => []);
    for (const r of arrived) {
      const d = docs.find((x) => !x.deletedAt && !x.sample && bookKey(x.title, x.author, x.wordCount) === r.key);
      if (!d) continue;
      r.docId = d.id;
      if (!d.finishedAt) { d.finishedAt = r.finished; await putDoc(d).catch(() => {}); }
    }
    await putReads(arrived).catch(() => {});
  }
  cache = null;
  check();
  emit('reads');
  emit('change');
}

// ---------------- Резервная копия ----------------
export async function exportReads() {
  await initJourney();
  return reads.map(({ dirty, ...r }) => r);
}

/** Прочтения из файла копии: добавляем те, которых тут нет (по id и по «книга + номер прочтения») */
export async function importReads(list) {
  await initJourney();
  const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, n) : '');
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, v) : 0);
  const add = [];
  for (const x of list) {
    if (!x || typeof x.id !== 'string' || !/^[\w-]{8,64}$/.test(x.id) || typeof x.key !== 'string' || !/^h[0-9a-f]{8}$/.test(x.key)) continue;
    const n = Math.max(1, Math.min(999, x.n | 0));
    if (reads.some((r) => r.id === x.id || (r.key === x.key && r.n === n))) continue;
    const words = Math.round(num(x.words, 5e6));
    add.push({
      id: x.id, key: x.key, n, docId: str(x.docId, 64), cloudId: str(x.cloudId, 64),
      title: str(x.title, 200), author: str(x.author, 200), lang: /^[a-z]{2}$/.test(x.lang || '') ? x.lang : '',
      genre: GENRES.includes(x.genre) ? x.genre : '', series: str(x.series, 200), seriesNo: num(x.seriesNo, 9999), year: Math.round(num(x.year, 2100)),
      words, readWords: Math.min(words, Math.round(num(x.readWords, 5e6))), readMs: Math.round(num(x.readMs, 365 * DAY)),
      started: num(x.started, 4e12), finished: num(x.finished, 4e12) || Date.now(), rating: Math.min(5, Math.max(0, x.rating | 0)),
      fav: !!x.fav, comeback: !!x.comeback, legacy: !!x.legacy, deleted: !!x.deleted, memory: str(x.memory, 1000), updated: Date.now(), dirty: 1,
      kind: x.kind === 1 || x.kind === 2 ? x.kind : 0,
    });
  }
  if (!add.length) return 0;
  reads.push(...add);
  await putReads(add);
  quiet++;
  try { check(); } finally { quiet--; quietFresh = []; }
  emit('reads');
  emit('change');
  scheduleJourneySync(3000);
  return add.length;
}

/** Для тестов */
export async function _resetJourney() {
  Object.assign(state, { v: 1, seen: 0, title: '', migrated: 0, pulled: 0, owner: '', visited: 0, shelves: [], shelvesAt: 0, shelfView: 'spines', look: {}, lookAt: 0, lib: [], libAt: 0, start: {}, tpulled: 0 });
  saveState();
  reads = null; ready = null; cache = null;
}
