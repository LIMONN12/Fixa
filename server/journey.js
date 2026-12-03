// «Путь читателя» на сервере: прочтения из приложения и итог (опыт, уровень, звание), который видят другие.
// Правила — те же, что в приложении (public/js/journey-rules.js), поэтому числа совпадают.
// Сервер не видит само чтение: он принимает факты, проверяет их на правдоподобие и считает опыт сам —
// присланные «готовые» опыт и достижения не принимаются.
import { out, readBody, limit, requireUser, clampInt, CTRL } from './core.js';
import { computeJourney, GENRES, TITLES } from '../public/js/journey-rules.js';
import { cleanLook, cleanLib } from '../public/js/items.js';
import { cleanTrack, MAX_TRACKS, FORMATS, CAT_RE } from '../public/js/track-rules.js';

const DAY_MS = 864e5;
const MAX_READS = 5000;   // прочтений на профиль
const BATCH = 50;         // за один запрос
const PULL = 500;         // отдаём за один запрос
const MIN_TS = Date.UTC(2015, 0, 1);

const READ_COLS = 'id, key, n, title, author, lang, genre, series, series_no, year, words, read_words, read_ms, started, finished, rating, fav, legacy, comeback, memory, deleted, kind, seq, updated';
const TRACK_BATCH = 100;
const MAX_SHELVES = 30;

export const readOut = (r) => ({
  id: r.id, key: r.key, n: r.n, title: r.title, author: r.author, lang: r.lang, genre: r.genre,
  series: r.series, seriesNo: r.series_no, year: r.year, words: r.words, readWords: r.read_words, readMs: r.read_ms,
  started: r.started, finished: r.finished, rating: r.rating, fav: !!r.fav, legacy: !!r.legacy, comeback: !!r.comeback,
  memory: r.memory || '', deleted: !!r.deleted, kind: r.kind || 0, updated: r.updated,
});

const str = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(CTRL, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (v, lo, hi) => clampInt(v, lo, hi);

/** Прочтение из запроса → строка таблицы (или null, если оно неправдоподобно) */
export function cleanRead(x, t) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const id = typeof x.id === 'string' && /^[\w-]{8,64}$/.test(x.id) ? x.id : null;
  const key = typeof x.key === 'string' && /^h[0-9a-f]{8}$/.test(x.key) ? x.key : null;
  if (!id || !key) return null;
  const finished = int(x.finished, 0, t + DAY_MS);
  if (finished < MIN_TS) return null;
  const words = int(x.words, 0, 5e6);
  return {
    id, key, n: int(x.n, 1, 999),
    title: str(x.title, 200), author: str(x.author, 200),
    lang: typeof x.lang === 'string' && /^[a-z]{2}$/.test(x.lang) ? x.lang : '',
    genre: GENRES.includes(x.genre) ? x.genre : '',
    series: str(x.series, 200),
    series_no: Math.min(9999, Math.max(0, Number(x.seriesNo) || 0)),
    year: int(x.year, 0, 2100),
    words,
    read_words: Math.min(words, int(x.readWords, 0, 5e6)),
    read_ms: int(x.readMs, 0, 365 * DAY_MS),
    started: Math.min(int(x.started, 0, t + DAY_MS), finished),
    finished,
    rating: int(x.rating, 0, 5), fav: x.fav ? 1 : 0, legacy: x.legacy ? 1 : 0, comeback: x.comeback ? 1 : 0, deleted: x.deleted ? 1 : 0,
    // Книга без файла: 1 — страницы отмечены вручную, 2 — добавлена уже прочитанной (без опыта за чтение)
    kind: x.kind === 1 || x.kind === 2 ? x.kind : 0,
    // Воспоминание «У костра» — личное: видно только владельцу
    memory: typeof x.memory === 'string' ? x.memory.normalize('NFC').replace(CTRL, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000) : '',
  };
}

/** Свои полки из запроса: до 30 полок, название до 40 знаков, в каждой — ключи книг */
export function cleanShelves(x) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.list)) return null;
  const at = int(x.at, 0, Date.now() + DAY_MS);
  const list = [];
  for (const s of x.list.slice(0, MAX_SHELVES)) {
    if (!s || typeof s !== 'object') continue;
    const id = typeof s.id === 'string' && /^[\w-]{3,24}$/.test(s.id) ? s.id : null;
    const name = str(s.name, 40);
    if (!id || !name) continue;
    const keys = (Array.isArray(s.keys) ? s.keys : []).filter((k) => typeof k === 'string' && /^h[0-9a-f]{8}$/.test(k)).slice(0, 2000);
    list.push({ id, name, keys: [...new Set(keys)] });
  }
  return { list, at };
}

/**
 * «Сейчас читаю» для профиля: до четырёх книг (название, автор, процент, формат, обложка Open Library).
 * Приложение присылает список целиком при синхронизации; если человек скрыл его от всех — пустой.
 */
export function cleanNow(x) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.list)) return null;
  const at = int(x.at, 0, Date.now() + DAY_MS);
  const list = [];
  for (const it of x.list.slice(0, 8)) {
    if (!it || typeof it !== 'object') continue;
    const title = str(it.title, 200);
    if (!title) continue;
    list.push({
      key: typeof it.key === 'string' && /^h[0-9a-f]{8}$/.test(it.key) ? it.key : '',
      title, author: str(it.author, 200), pct: int(it.pct, 0, 100),
      fmt: it.fmt === 'fixa' || FORMATS.includes(it.fmt) ? it.fmt : 'fixa',
      cover: int(it.cover, 0, 2e9), cat: typeof it.cat === 'string' && CAT_RE.test(it.cat) ? it.cat : '',
    });
    if (list.length >= 4) break;
  }
  return { list, at };
}

/** Цифры для чужого профиля: книг на Витрине, дней с книгой, лучшая серия, последний день чтения */
function publicSummary(days, reads, j) {
  const on = Object.entries(days && typeof days === 'object' ? days : {})
    .filter(([k, d]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && d && typeof d === 'object' && (Number(d.ms) || 0) + (Number(d.pm) || 0) >= 60000)
    .map(([k]) => k).sort();
  return { books: new Set(reads.map((r) => r.key)).size, days: on.length, streak: j.summary?.bestStreak || 0, last: on[on.length - 1] || '' };
}

const NEXT_SEQ = '(SELECT COALESCE(MAX(seq), 0) + 1 FROM reads)';

/**
 * Пересчитать итог профиля по его статистике и прочтениям и сохранить (его видят другие).
 * chosen — выбранное звание (undefined — оставить прежний выбор).
 */
export async function recompute(c, userId, chosen, shelves, extra = {}) {
  const [st, rd, jr] = await c.db.batch([
    c.db.prepare('SELECT data FROM user_stats WHERE user_id = ?1').bind(userId),
    c.db.prepare('SELECT key, n, lang, genre, year, words, read_words, read_ms, started, finished, rating, legacy, comeback, kind FROM reads WHERE user_id = ?1 AND deleted = 0').bind(userId),
    c.db.prepare('SELECT data FROM journey WHERE user_id = ?1').bind(userId),
  ]);
  const parse = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const s = parse(st.results[0]?.data);
  const reads = rd.results.map((r) => ({
    key: r.key, n: r.n, lang: r.lang, genre: r.genre, year: r.year, words: r.words, readWords: r.read_words, readMs: r.read_ms,
    started: r.started, finished: r.finished, rating: r.rating, legacy: !!r.legacy, comeback: !!r.comeback, kind: r.kind || 0,
  }));
  const j = computeJourney({
    days: s.days, booksFinished: s.booksFinished, bestStreak: s.bestStreak, flowBest: s.flowBest, tests: s.tests,
    flags: s.flags, librarySize: s.librarySize, libraryMax: s.libraryMax, reads,
  });
  const prev = parse(jr.results[0]?.data);
  const pick = chosen !== undefined ? chosen : (typeof prev.chosen === 'string' ? prev.chosen : '');
  const title = pick && j.titles.includes(pick) ? pick : j.title;
  // Полки: сохраняем версию, изменённую позже
  const had = prev.shelves && Array.isArray(prev.shelves.list) ? prev.shelves : { list: [], at: 0 };
  const keep = shelves && shelves.at > (had.at || 0) ? shelves : had;
  // Облик Огонька и полки библиотеки — тоже «кто позже изменил, тот и прав»
  const newer = (incoming, old) => (incoming && incoming.at > (old?.at || 0) ? incoming : old || null);
  const look = newer(extra.look, prev.look && typeof prev.look === 'object' ? cleanLook(prev.look) : null);
  const lib = newer(extra.lib, prev.lib && Array.isArray(prev.lib.list) ? cleanLib(prev.lib) : null);
  const nowReading = newer(extra.now, prev.now && Array.isArray(prev.now.list) ? cleanNow(prev.now) : null);
  const pub = publicSummary(s.days, reads, j);
  await c.db.prepare('INSERT INTO journey (user_id, xp, level, title, data, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(user_id) DO UPDATE SET xp = ?2, level = ?3, title = ?4, data = ?5, updated = ?6')
    .bind(userId, j.xp, j.level, title, JSON.stringify({ chosen: pick, unlocked: j.unlocked, breakdown: j.breakdown, shelves: keep, look, lib, now: nowReading, pub }), Date.now()).run();
  return { journey: { xp: j.xp, level: j.level, title, chosen: pick, cur: j.cur, next: j.next, titles: j.titles, unlocked: j.unlocked, breakdown: j.breakdown }, shelves: keep, look, lib };
}

// ---------------- Книги без файла ----------------
const TRACK_NEXT_SEQ = '(SELECT COALESCE(MAX(seq), 0) + 1 FROM tracks)';
const trackOut = (r) => {
  let d = {};
  try { d = JSON.parse(r.data || '{}') || {}; } catch {}
  return { ...d, id: r.id, deleted: !!r.deleted, updated: r.updated };
};
async function tracksSince(c, since) {
  const rows = (await c.db.prepare(`SELECT id, data, deleted, seq, updated FROM tracks WHERE user_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ${PULL + 1}`).bind(c.user.id, since).all()).results;
  const page = rows.slice(0, PULL);
  return { tracks: page.map(trackOut), tracksMore: rows.length > PULL, tracksCursor: page.length ? page[page.length - 1].seq : since };
}
/** Записать присланные книги без файла: новее — заменяет, старее — пропускается (её свежая версия уйдёт обратно) */
async function putTracks(c, list, t) {
  const incoming = list.slice(0, TRACK_BATCH).map((x) => cleanTrack(x, t)).filter(Boolean);
  const accepted = [], skipped = [];
  if (!incoming.length) return { tAccepted: accepted, tSkipped: skipped };
  const ids = incoming.map((x) => x.id);
  const ph = ids.map((_, i) => '?' + (i + 1)).join(',');
  const byId = new Map((await c.db.prepare(`SELECT id, user_id, updated FROM tracks WHERE id IN (${ph})`).bind(...ids).all()).results.map((r) => [r.id, r]));
  let total = (await c.db.prepare('SELECT COUNT(*) AS n FROM tracks WHERE user_id = ?1').bind(c.user.id).first())?.n || 0;
  const stmts = [];
  for (const x of incoming) {
    const own = byId.get(x.id);
    if (own && own.user_id !== c.user.id) { skipped.push(x.id); continue; }
    if (own && own.updated >= x.updated) { accepted.push(x.id); continue; }
    if (!own && total >= MAX_TRACKS) { skipped.push(x.id); continue; }
    const { id, deleted, updated, ...data } = x;
    const upd = Math.min(updated || t, t);
    stmts.push(own
      ? c.db.prepare(`UPDATE tracks SET key = ?1, cat = ?2, status = ?3, data = ?4, deleted = ?5, updated = ?6, seq = ${TRACK_NEXT_SEQ} WHERE id = ?7 AND user_id = ?8`)
        .bind(x.key, x.cat, x.status, JSON.stringify(data), deleted ? 1 : 0, upd, id, c.user.id)
      : c.db.prepare(`INSERT INTO tracks (id, user_id, key, cat, status, data, deleted, seq, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ${TRACK_NEXT_SEQ}, ?8)`)
        .bind(id, c.user.id, x.key, x.cat, x.status, JSON.stringify(data), deleted ? 1 : 0, upd));
    if (!own) total++;
    accepted.push(x.id);
  }
  if (stmts.length) await c.db.batch(stmts);
  return { tAccepted: accepted, tSkipped: skipped };
}

async function changedSince(c, since) {
  const rows = (await c.db.prepare(`SELECT ${READ_COLS} FROM reads WHERE user_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ${PULL + 1}`).bind(c.user.id, since).all()).results;
  const more = rows.length > PULL;
  const page = rows.slice(0, PULL);
  return { reads: page.map(readOut), more, cursor: page.length ? page[page.length - 1].seq : since };
}

async function getJourney(c) {
  requireUser(c);
  const since = clampInt(c.url.searchParams.get('since') || 0, 0, 1e15);
  const tsince = clampInt(c.url.searchParams.get('tsince') || 0, 0, 1e15);
  const { journey, shelves, look, lib } = await recompute(c, c.user.id);
  return out(c, { journey, shelves, look, lib, ...(await changedSince(c, since)), ...(await tracksSince(c, tsince)) });
}

async function putJourney(c) {
  requireUser(c);
  await limit(c, 'jr:' + c.user.id, 600, 86400);
  const body = await readBody(c, 160 * 1024);
  const t = Date.now();
  const incoming = (Array.isArray(body.reads) ? body.reads : []).slice(0, BATCH).map((x) => cleanRead(x, t)).filter(Boolean);
  const accepted = [], rejected = [], skipped = [];
  if (incoming.length) {
    const ids = incoming.map((r) => r.id);
    const ph = (n, from = 1) => Array.from({ length: n }, (_, i) => '?' + (i + from)).join(',');
    const byId = new Map((await c.db.prepare(`SELECT ${READ_COLS}, user_id FROM reads WHERE id IN (${ph(ids.length)})`).bind(...ids).all()).results.map((r) => [r.id, r]));
    const keys = [...new Set(incoming.map((r) => r.key))];
    const byBook = new Map((await c.db.prepare(`SELECT ${READ_COLS} FROM reads WHERE user_id = ?1 AND key IN (${ph(keys.length, 2)})`).bind(c.user.id, ...keys).all()).results.map((r) => [`${r.key}:${r.n}`, r]));
    let total = (await c.db.prepare('SELECT COUNT(*) AS n FROM reads WHERE user_id = ?1').bind(c.user.id).first())?.n || 0;
    const stmts = [];
    for (const r of incoming) {
      const own = byId.get(r.id);
      if (own && own.user_id !== c.user.id) { skipped.push(r.id); continue; }
      if (own) {
        // Меняться может только то, что человек правит сам; сколько и когда прочитано — нет
        stmts.push(c.db.prepare(`UPDATE reads SET title = ?1, author = ?2, lang = ?3, genre = ?4, series = ?5, series_no = ?6, year = ?7, rating = ?8, fav = ?9, deleted = ?10, updated = ?11, memory = ?14, seq = ${NEXT_SEQ} WHERE id = ?12 AND user_id = ?13`)
          .bind(r.title, r.author, r.lang, r.genre, r.series, r.series_no, r.year, r.rating, r.fav, r.deleted, t, r.id, c.user.id, r.memory));
        accepted.push(r.id);
        continue;
      }
      const dup = byBook.get(`${r.key}:${r.n}`);
      if (dup) { rejected.push({ id: r.id, canonical: readOut(dup) }); continue; }
      if (total >= MAX_READS) { skipped.push(r.id); continue; }
      stmts.push(c.db.prepare(`INSERT INTO reads (id, user_id, key, n, title, author, lang, genre, series, series_no, year, words, read_words, read_ms, started, finished, rating, fav, legacy, comeback, deleted, memory, kind, seq, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?23, ?24, ${NEXT_SEQ}, ?22)`)
        .bind(r.id, c.user.id, r.key, r.n, r.title, r.author, r.lang, r.genre, r.series, r.series_no, r.year, r.words, r.read_words, r.read_ms, r.started, r.finished, r.rating, r.fav, r.legacy, r.comeback, r.deleted, t, r.memory, r.kind));
      byBook.set(`${r.key}:${r.n}`, { ...r, seq: 0, updated: t });
      total++;
      accepted.push(r.id);
    }
    if (stmts.length) await c.db.batch(stmts);
  }
  const tr = Array.isArray(body.tracks) ? await putTracks(c, body.tracks, t) : { tAccepted: [], tSkipped: [] };
  const chosen = 'title' in body ? (typeof body.title === 'string' && TITLES.some((x) => x.id === body.title) ? body.title : '') : undefined;
  const { journey, shelves, look, lib } = await recompute(c, c.user.id, chosen, cleanShelves(body.shelves), { look: cleanLook(body.look), lib: cleanLib(body.lib), now: cleanNow(body.now) });
  const since = clampInt(body.since || 0, 0, 1e15);
  const tsince = clampInt(body.tsince || 0, 0, 1e15);
  return out(c, { journey, shelves, look, lib, accepted, rejected, skipped, ...tr, ...(await changedSince(c, since)), ...(await tracksSince(c, tsince)) });
}

/** Уровень и звание для чужого профиля (если есть) */
export async function publicJourney(c, userId) {
  const r = await c.db.prepare('SELECT level, title FROM journey WHERE user_id = ?1').bind(userId).first();
  return r ? { level: r.level, title: TITLES.some((x) => x.id === r.title) ? r.title : 'curious' } : null;
}

export const journeyRoutes = [
  ['GET', /^\/api\/me\/journey$/, getJourney],
  ['PUT', /^\/api\/me\/journey$/, putJourney],
];

