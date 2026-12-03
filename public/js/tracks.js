// Книги без файла: бумажные, аудио, в другом приложении («Отмечаю»). Хранятся на устройстве (IndexedDB)
// и, если есть профиль, синхронизируются вместе с «Путём читателя». Страницы и минуты человек отмечает
// сам (или таймером) — они идут в статистику дня; прочитанная книга — в «Путь» (recordTrackRead).
import { listTracks, putTracks, putCover, listDocs } from './db.js';
import { cleanTrack, trackKey, trackShare, AUDIO_MIN_PER_PAGE } from './track-rules.js';
import { bookKey, isBookDoc } from './journey-rules.js';
import { cachedMe } from './api.js';
import { addPaper } from './stats.js';
import { syncPart, scheduleJourneySync, recordTrackRead, updateRead, state as jstate } from './journey.js';
import { makeThumb, forgetCover } from './covers.js';

export { trackShare, trackKey };

let list = null;
let ready = null;
const listeners = new Set();
export const onTracks = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (type, p) => listeners.forEach((fn) => { try { fn(type, p); } catch (e) { console.warn(e); } });

export function initTracks() {
  if (!ready) ready = listTracks().then((l) => { list = l || []; }).catch(() => { list = []; });
  return ready;
}
/** Книги без файла в библиотеке (с прикреплённым файлом книга показывается как обычная) */
export const allTracks = () => (list || []).filter((x) => !x.deleted && !x.docId);
export const getTrack = (id) => (list || []).find((x) => x.id === id) || null;
/** Эта книга уже есть среди книг без файла? По каталогу (Open Library, Клуб) или по названию и автору */
export const findTrack = (title, author, cat = '') => {
  const k = trackKey(title, author);
  return allTracks().find((x) => (cat && x.cat === cat) || x.key === k) || null;
};

/** Статус книги с файлом: что выбрал человек (отложено, хочу) — пока он её снова не открыл; иначе по чтению */
export function docStatus(d) {
  const at = d.statusAt || 0;
  if ((d.status === 'paused' || d.status === 'want') && !((d.lastOpenedAt || 0) > at)) return d.status;
  if (d.finishedAt || (d.progress || 0) >= 0.98) return 'done';
  if (d.lastOpenedAt) return 'reading';
  return 'want';
}

const NOW_DOC_DAYS = 30;
/**
 * «Сейчас читаю» для профиля: книги со статусом «Читаю» — без файла и с файлом (открытые за последний месяц),
 * самые свежие сначала. Вставленный текст и пример не попадают.
 */
export async function nowReading(max = 4) {
  await initTracks();
  const docs = await listDocs().catch(() => []);
  const since = Date.now() - NOW_DOC_DAYS * 864e5;
  const items = [];
  for (const d of docs) {
    if (d.deletedAt || !isBookDoc(d) || docStatus(d) !== 'reading' || (d.lastOpenedAt || 0) < since) continue;
    items.push({ key: bookKey(d.title, d.author, d.wordCount), title: d.title || '', author: d.author || '', pct: Math.round(Math.min(1, d.progress || 0) * 100), fmt: 'fixa', cover: 0, cat: '', at: d.lastOpenedAt || 0, docId: d.id });
  }
  for (const tr of allTracks()) {
    if (tr.status !== 'reading') continue;
    items.push({ key: tr.key, title: tr.title, author: tr.author || '', pct: Math.round(trackShare(tr) * 100), fmt: tr.format || 'paper', cover: tr.cover || 0, cat: tr.cat || '', at: Math.max(tr.updated || 0, tr.started || 0), trackId: tr.id });
  }
  return items.filter((x) => x.title).sort((a, b) => b.at - a.at).slice(0, max);
}

// Только на этом устройстве: обложка уже сохранена, прикреплённый файл, «ещё не ушло на сервер»
const LOCAL = ['dirty', 'hasCover', 'docId'];
const toServer = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !LOCAL.includes(k)));

async function save(tr) {
  tr.updated = Date.now();
  tr.dirty = 1;
  await putTracks([tr]);
  emit('change', tr);
  scheduleJourneySync(3000);
  return tr;
}

/**
 * Добавить книгу без файла. f: { title, author, pages, format, status, genre, lang, year, cat, cover, src }
 * src — адрес обложки (наш сервер): сохраним маленькую копию на устройстве, чтобы она была и без сети.
 */
export async function addTrack(f) {
  await initTracks();
  const now = Date.now();
  const status = f.status || 'want';
  const tr = cleanTrack({
    id: crypto.randomUUID(), title: f.title, author: f.author, pages: f.pages, page: 0, pct: 0, format: f.format || 'paper', status,
    genre: f.genre, lang: f.lang, year: f.year, cat: f.cat, cover: f.cover, added: now, started: status === 'reading' ? now : 0, statusAt: now, updated: now,
  }, now);
  if (!tr) return null;
  tr.dirty = 1;
  list.push(tr);
  await putTracks([tr]);
  emit('change', tr);
  scheduleJourneySync(3000);
  if (f.src) fetchCover(tr, f.src);
  return tr;
}

/** Обложка с сервера → миниатюра в IndexedDB (ключ «t:id») */
const coverTries = new Set();
export async function fetchCover(tr, src = coverRemote(tr)) {
  if (!src || tr.hasCover || coverTries.has(tr.id) || navigator.onLine === false) return false;
  coverTries.add(tr.id);
  try {
    const res = await fetch(src);
    if (!res.ok) return false;
    const thumb = await makeThumb({ blob: await res.blob() }, 240, 0.84);
    if (!thumb) return false;
    await putCover('t:' + tr.id, thumb);
    forgetCover('t:' + tr.id);
    tr.hasCover = true;
    await putTracks([tr]);
    emit('cover', tr);
    return true;
  } catch { return false; }
}
/** Адрес обложки на нашем сервере: Open Library (через прокси) или Клуб */
export function coverRemote(tr) {
  if (!tr?.cover) return null;
  if (tr.cat.startsWith('ol:')) return `/api/catalog/cover/${tr.cover}`;
  if (tr.cat.startsWith('fx:')) return `/api/books/${encodeURIComponent(tr.cat.slice(3))}/cover?s=1&v=${tr.cover}`;
  return null;
}
/** Для coverEl(): локальная копия или ссылка на сервер */
export const coverDoc = (tr) => ({ id: 't:' + tr.id, title: tr.title, author: tr.author, cover: !!tr.hasCover, src: tr.hasCover ? null : coverRemote(tr) });

/** Изменить поля (название, автор, страницы, формат, жанр) */
export async function editTrack(id, patch) {
  const tr = getTrack(id);
  if (!tr) return null;
  const next = cleanTrack({ ...tr, ...patch, updated: Date.now() });
  if (!next) return null;
  Object.assign(tr, next);
  return save(tr);
}

/**
 * Сменить статус. «Прочитано» — через finishTrack (там прочтение и поздравление).
 * Из «Прочитано» обратно — прочтение убирается из «Пути» (отметили по ошибке).
 */
export async function setStatus(id, status, { reread = false } = {}) {
  const tr = getTrack(id);
  if (!tr || tr.status === status) return tr;
  if (status === 'done') return finishTrack(id);
  if (tr.status === 'done') {
    // Перечитываю — прочтение остаётся в «Пути», страницы — с начала; отметил по ошибке — прочтение убираем
    if (reread) { tr.page = 0; tr.pct = 0; }
    else if (tr.readId) await updateRead(tr.readId, { deleted: true }).catch(() => {});
    tr.readId = '';
    tr.finished = 0;
  }
  tr.status = status;
  tr.statusAt = Date.now();
  if (status === 'reading' && !tr.started) tr.started = Date.now();
  await save(tr);
  return tr;
}

/**
 * Отметить прочитанное: страница (или процент) и минуты. Новые страницы и минуты — в статистику дня
 * (цель, серия, поручения). Аудио: «страницы» считаются по минутам.
 */
export async function logProgress(id, { page = null, pct = null, minutes = 0 } = {}) {
  const tr = getTrack(id);
  if (!tr) return null;
  const ms = Math.max(0, Math.min(12 * 60, Math.round(minutes || 0))) * 60000;
  let credit = 0;
  if (page !== null && tr.pages) {
    const p = Math.max(0, Math.min(tr.pages, Math.round(page)));
    credit = Math.max(0, p - (tr.page || 0));
    tr.page = p;
  }
  if (pct !== null) tr.pct = Math.max(0, Math.min(100, Math.round(pct)));
  if (tr.format === 'audio') credit = Math.floor(ms / 60000 / AUDIO_MIN_PER_PAGE);
  if (ms > 0 || credit > 0) addPaper({ ms, pages: credit, session: true });
  tr.ms = (tr.ms || 0) + ms;
  if (tr.status === 'want' || tr.status === 'paused') { tr.status = 'reading'; tr.statusAt = Date.now(); }
  if (!tr.started) tr.started = Date.now();
  await save(tr);
  return { tr, credit, ms, done: trackShare(tr) >= 1 && tr.status !== 'done' };
}

/** Книга прочитана: прочтение в «Путь» (один раз), статус — «Прочитано» */
export async function finishTrack(id, { rating = 0, genre = '' } = {}) {
  const tr = getTrack(id);
  if (!tr) return null;
  if (genre) tr.genre = genre;
  if (tr.pages && tr.status !== 'done' && tr.page > 0 && tr.page < tr.pages && tr.page >= tr.pages * 0.9) tr.page = tr.pages;
  let res = null;
  if (!tr.readId) {
    res = await recordTrackRead(tr, { rating, genre: tr.genre });
    tr.readId = res.read.id;
  }
  tr.status = 'done';
  tr.statusAt = Date.now();
  tr.finished = Date.now();
  await save(tr);
  return res;
}

/** Убрать из библиотеки (можно вернуть: removeTrack(id, false)) */
export async function removeTrack(id, on = true) {
  const tr = getTrack(id);
  if (!tr) return;
  tr.deleted = !!on;
  await save(tr);
}

/** К книге прикрепили файл: дальше она читается в Fixa, а запись без файла уходит из списка */
export async function attachDoc(id, docId) {
  const tr = getTrack(id);
  if (!tr) return;
  tr.docId = docId;
  await putTracks([tr]);
  emit('change', tr);
}

// ---------------- Таймер «Читаю сейчас» ----------------
// Живёт в localStorage: можно закрыть приложение, почитать и вернуться
const TIMER = 'fixa.timer';
const MAX_TIMER = 6 * 3600e3;
export function timer() {
  try { const v = JSON.parse(localStorage.getItem(TIMER) || 'null'); return v && typeof v.id === 'string' && v.start > 0 ? v : null; } catch { return null; }
}
export function startTimer(id) {
  try { localStorage.setItem(TIMER, JSON.stringify({ id, start: Date.now() })); } catch {}
  emit('timer');
}
/** Остановить: сколько минут прошло (не больше 6 часов) */
export function stopTimer() {
  const v = timer();
  try { localStorage.removeItem(TIMER); } catch {}
  emit('timer');
  return v ? Math.max(0, Math.round(Math.min(Date.now() - v.start, MAX_TIMER) / 60000)) : 0;
}
export const timerMs = () => { const v = timer(); return v ? Math.min(Date.now() - v.start, MAX_TIMER) : 0; };

// ---------------- Синхронизация (вместе с «Путём») ----------------
const skipped = new Set(); // сервер не принял (лимит, чужой id) — до перезапуска не повторяем
let nowList = null;
syncPart({
  // «Сейчас читаю» уходит один раз за синхронизацию; если человек скрыл его ото всех — пустым списком
  async prepare() {
    const hidden = cachedMe()?.privacy?.reading === 'me';
    nowList = hidden ? [] : (await nowReading().catch(() => null))?.map(({ at, docId, trackId, ...x }) => x) ?? null;
  },
  collect(body) {
    const dirty = (list || []).filter((x) => x.dirty && !skipped.has(x.id)).slice(0, 100);
    body.tracks = dirty.map(toServer);
    body.tsince = jstate.tpulled || 0;
    if (nowList) { body.now = { list: nowList, at: Date.now() }; nowList = null; }
    return new Map(dirty.map((x) => [x.id, x.updated]));
  },
  async absorb(res, sent) {
    if (!list) await initTracks();
    const changed = new Set();
    const ok = new Set(res.tAccepted || []);
    for (const id of res.tSkipped || []) skipped.add(id);
    for (const x of list) if (sent?.has(x.id) && ok.has(x.id) && x.updated === sent.get(x.id)) { x.dirty = 0; changed.add(x); }
    for (const s of res.tracks || []) {
      const clean = cleanTrack(s);
      if (!clean) continue;
      const cur = getTrack(clean.id);
      if (cur) {
        if (cur.dirty && cur.updated > clean.updated) continue; // здесь новее — уйдёт следующим запросом
        const keep = { hasCover: cur.hasCover, docId: cur.docId };
        Object.assign(cur, clean, keep, { dirty: 0 });
        changed.add(cur);
      } else {
        const fresh = { ...clean, dirty: 0 };
        list.push(fresh);
        changed.add(fresh);
      }
    }
    if (res.tracksCursor) jstate.tpulled = Math.max(jstate.tpulled || 0, res.tracksCursor);
    if (changed.size) {
      await putTracks([...changed]).catch(() => {});
      emit('change');
    }
  },
  more: (res) => !!res.tracksMore || (list || []).some((x) => x.dirty && !skipped.has(x.id)),
  async reset() {
    if (!list) await initTracks();
    for (const x of list) x.dirty = 1;
    jstate.tpulled = 0;
    if (list.length) await putTracks(list).catch(() => {});
  },
});

// ---------------- Резервная копия ----------------
export async function exportTracks() {
  await initTracks();
  return list.map(toServer);
}
export async function importTracks(arr) {
  await initTracks();
  const add = [];
  for (const x of Array.isArray(arr) ? arr : []) {
    const c = cleanTrack(x);
    if (!c || getTrack(c.id)) continue;
    add.push({ ...c, dirty: 1 });
  }
  if (!add.length) return 0;
  list.push(...add);
  await putTracks(add);
  emit('change');
  scheduleJourneySync(3000);
  return add.length;
}

/** Для тестов */
export function _resetTracks() { list = null; ready = null; }
