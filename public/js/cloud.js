// Облако: книги и места чтения в профиле. Загрузка, скачивание, синхронизация прогресса.
import { api, cachedMe, ApiError } from './api.js';
import { listDocs, getContent, putDoc, getDoc, getCover } from './db.js';
import { coverPair } from './covers.js';
import { settings } from './settings.js';
import { stats, mergeStats } from './stats.js';
import { sanitizeBook } from './importers/index.js';
import { b64uJson } from './bytes.js';
import { assumeRead, syncJourney } from './journey.js';
import { GENRES } from './journey-rules.js';

export const cloudState = { running: false, last: 0, error: null, done: 0, total: 0, missing: [] };
const listeners = new Set();
export const onCloud = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => { try { fn(cloudState); } catch {} });

export const compressionSupported = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

export async function gzipText(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Распаковка с ограничением размера (защита от «бомб») и прогрессом */
export async function gunzipText(bytes, max = 80 * 1024 * 1024) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { reader.cancel(); throw new ApiError(0, 'too_large'); }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}

/** Книга из облака → проверенный объект книги */
export function parseBook(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.chapters)) throw new ApiError(0, 'bad_content');
  const chapters = json.chapters
    .filter((c) => c && Array.isArray(c.paras))
    .map((c) => ({ title: typeof c.title === 'string' ? c.title : '', paras: c.paras.filter((p) => typeof p === 'string') }));
  const book = sanitizeBook({ title: json.title, author: json.author, chapters, source: 'portal' });
  if (!book.chapters.length) throw new ApiError(0, 'bad_content');
  return book;
}

const langOf = (text) => (/[іїєґ]/i.test(text) ? 'uk' : /[а-яё]/i.test(text) ? 'ru' : /[a-z]/i.test(text) ? 'en' : '');

// Загрузки, которые идут прямо сейчас: чтобы фоновая синхронизация и публикация не создали две копии
const inFlight = new Map();

/** Загрузить книгу из библиотеки в облако (личную или публичную) */
export function uploadDoc(doc, meta = {}) {
  const p = upload(doc, meta).finally(() => { if (inFlight.get(doc.id) === p) inFlight.delete(doc.id); });
  inFlight.set(doc.id, p);
  return p;
}

/** Опубликовать: если личная копия уже в облаке — просто открыть её для всех */
export async function publishDoc(doc, meta) {
  await inFlight.get(doc.id)?.catch(() => {});
  const fresh = (await getDoc(doc.id)) || doc;
  if (fresh.cloudId && fresh.cloudOwn) {
    try {
      const r = await api('/api/books/' + fresh.cloudId, { method: 'PATCH', body: meta });
      doc.cloudId = fresh.cloudId; doc.cloudOwn = true;
      if (meta.visibility === 'public') doc.publishedAt = Date.now();
      await putDoc(doc);
      // Книга лежала в облаке ещё без обложки — отправляем её сейчас, чтобы в портале она была сразу
      if (fresh.cover && !r.book.cover && !r.book.coverOff) await uploadCover(fresh.cloudId, doc.id).then((v) => { if (v) r.book.cover = v; }).catch(() => {});
      return r.book;
    } catch (e) { if (e.status !== 404) throw e; }
  }
  return uploadDoc(doc, meta);
}

async function upload(doc, { visibility = 'private', title = doc.title, author = doc.author || '', description = '', genre = '' } = {}) {
  if (!compressionSupported()) throw new ApiError(0, 'unsupported');
  const content = await getContent(doc.id);
  if (!content?.chapters) throw new ApiError(0, 'not_found');
  const gz = await gzipText(JSON.stringify({ v: 1, title, author, chapters: content.chapters }));
  const sample = content.chapters.slice(0, 2).flatMap((c) => c.paras.slice(0, 10)).join(' ').slice(0, 2000);
  const meta = { title, author, description, genre, lang: langOf(sample), words: doc.wordCount || 0, visibility };
  const res = await api('/api/books', { method: 'POST', body: gz, headers: { 'X-Fixa-Meta': b64uJson(meta), 'Content-Type': 'application/octet-stream' } });
  doc.cloudId = res.book.id;
  doc.cloudOwn = true;
  if (visibility === 'public') doc.publishedAt = Date.now();
  await putDoc(doc);
  // Обложка — отдельным запросом: если не получится, книга всё равно опубликована, а обложка догрузится при синхронизации
  if (doc.cover) await uploadCover(res.book.id, doc.id).then((v) => { if (v) res.book.cover = v; }).catch(() => {});
  return res.book;
}

/** Отправить обложку своей книги в профиль: две JPEG-картинки одним запросом */
export async function uploadCover(cloudId, docId) {
  const blob = await getCover(docId).catch(() => null);
  const pair = blob && await coverPair(blob);
  if (!pair) return 0;
  const res = await api(`/api/books/${encodeURIComponent(cloudId)}/cover`, {
    method: 'PUT', body: new Blob([pair.small, pair.large]),
    headers: { 'X-Fixa-Split': String(pair.small.size), 'Content-Type': 'application/octet-stream' },
  });
  return res.cover || 0;
}

/** Обложка книги из портала для сохранения на устройстве */
async function fetchCover(id, v) {
  if (!(v > 0)) return null;
  try {
    const res = await api(`/api/books/${encodeURIComponent(id)}/cover?v=${v}`, { raw: true });
    const blob = await res.blob();
    return blob.size ? { blob } : null;
  } catch { return null; }
}

/** Скачать книгу из облака/портала вместе с обложкой (cover — её версия). onProgress(0..1) */
export async function fetchBook(id, size = 0, onProgress, cover = 0) {
  const res = await api(`/api/books/${encodeURIComponent(id)}/content`, { raw: true });
  const total = Number(res.headers.get('Content-Length')) || size || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress?.(Math.min(1, got / total));
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  const book = parseBook(JSON.parse(await gunzipText(bytes)));
  const pic = await fetchCover(id, cover);
  if (pic) book.cover = pic;
  return book;
}

export async function localByCloudId(id) {
  return (await listDocs()).find((d) => d.cloudId === id && !d.deletedAt) || null;
}

/** Отправить место чтения (keepalive — чтобы ушло даже при закрытии приложения) */
/** Статистика и достижения: забрать из профиля, объединить с местными и сохранить обратно */
let statsPushed = '';
export async function syncStats() {
  if (!cachedMe()) return;
  const r = await api('/api/me/stats');
  if (r.stats) mergeStats(r.stats);
  const body = JSON.stringify(stats);
  if (body === statsPushed && r.stats) return;
  await api('/api/me/stats', { method: 'PUT', body: { stats } });
  statsPushed = body;
}

/** Только отправить (после чтения, при сворачивании) — без лишних запросов, если ничего не менялось */
export function pushStats({ keepalive = false } = {}) {
  if (!cachedMe()) return Promise.resolve();
  const body = JSON.stringify(stats);
  if (body === statsPushed) return Promise.resolve();
  return api('/api/me/stats', { method: 'PUT', body: { stats }, keepalive: keepalive && body.length < 60000 })
    .then(() => { statsPushed = body; }).catch(() => {});
}

export function pushProgress(docs, { keepalive = false } = {}) {
  if (!cachedMe()) return Promise.resolve();
  const items = docs.filter((d) => d.cloudId && d.posAt && d.posAt > (d.syncedPosAt || 0))
    .slice(0, 100).map((d) => ({ id: d.cloudId, pos: d.pos, pct: d.progress || 0, updated: d.posAt }));
  if (!items.length) return Promise.resolve();
  return api('/api/me/progress', { method: 'PUT', body: { items }, keepalive }).then(async () => {
    for (const d of docs) if (items.some((i) => i.id === d.cloudId)) { d.syncedPosAt = d.posAt; await putDoc(d).catch(() => {}); }
  });
}

/**
 * Синхронизация: новые книги → в облако (если включено), места чтения → в обе стороны.
 * Возвращает список книг, которые есть в облаке, но нет на устройстве.
 */
export async function syncNow({ upload = settings.cloudSync } = {}) {
  if (!cachedMe() || cloudState.running) return cloudState;
  cloudState.running = true; cloudState.error = null; cloudState.done = 0; cloudState.total = 0;
  emit();
  try {
    let docs = (await listDocs()).filter((d) => !d.deletedAt);
    if (upload) {
      const todo = docs.filter((d) => !d.cloudId && !d.sample);
      cloudState.total = todo.length;
      emit();
      for (const d of todo) {
        const fresh = await getDoc(d.id);
        if (!fresh || fresh.cloudId || fresh.deletedAt || inFlight.has(d.id)) { cloudState.done++; continue; }
        try { await uploadDoc(fresh); }
        catch (e) { if (e.code === 'quota' || e.code === 'server_full' || e.code === 'rate_limited' || e.code === 'banned' || e.code === 'blocked' || e.code === 'readonly' || e.code === 'offline' || e.code === 'unsupported') { cloudState.error = e.code; break; } }
        cloudState.done++;
        emit();
      }
    }
    await pushProgress(docs);
    await syncStats().catch(() => {});
    await syncJourney().catch(() => {});
    const lib = await api('/api/me/library');
    docs = (await listDocs()).filter((d) => !d.deletedAt);
    const byCloud = new Map(docs.filter((d) => d.cloudId).map((d) => [d.cloudId, d]));
    for (const b of lib.books) {
      const d = byCloud.get(b.id);
      const p = b.progress;
      if (d && p && p.pos && p.updated > (d.posAt || 0)) {
        assumeRead(d, d.progress || 0, p.pct || 0); // прочитанное на другом устройстве — тоже прочитано
        d.pos = { ch: p.pos.ch | 0, p: p.pos.p | 0 };
        d.progress = p.pct;
        d.posAt = d.syncedPosAt = p.updated;
        await putDoc(d);
      }
    }
    await backfillCovers(lib.books, byCloud);
    cloudState.missing = lib.books.filter((b) => !byCloud.has(b.id));
    cloudState.storage = lib.storage;
    cloudState.quota = lib.quota;
    cloudState.count = lib.books.length;
    cloudState.last = Date.now();
  } catch (e) {
    cloudState.error = e.code || 'error';
  } finally {
    cloudState.running = false;
    emit();
  }
  return cloudState;
}

/** Скачать из облака книги, которых нет на этом устройстве */
// Обложки своих книг, опубликованных до того, как портал стал их хранить. За один раз — немного,
// и каждую книгу пробуем не чаще раза за запуск приложения.
const coverTried = new Set();
async function backfillCovers(books, byCloud) {
  const me = cachedMe()?.handle;
  const todo = books.filter((b) => b.owner?.handle === me && !b.cover && !b.coverOff && byCloud.get(b.id)?.cover && !coverTried.has(b.id)).slice(0, 6);
  for (const b of todo) {
    coverTried.add(b.id);
    try { await uploadCover(b.id, byCloud.get(b.id).id); }
    catch (e) { if (['quota', 'server_full', 'rate_limited', 'banned', 'blocked', 'readonly', 'offline'].includes(e.code)) break; }
  }
}

export async function restoreMissing(saveBook, onProgress) {
  const list = [...cloudState.missing];
  let n = 0;
  for (const b of list) {
    try {
      const book = await fetchBook(b.id, b.size, undefined, b.cover);
      const extra = { ...(GENRES.includes(b.genre) ? { genre: b.genre } : {}), ...(/^[a-z]{2}$/.test(b.lang || '') ? { lang: b.lang } : {}) };
      const doc = await saveBook(book, false, { cloudId: b.id, cloudOwn: b.owner?.handle === cachedMe()?.handle, source: 'cloud', ...extra });
      if (doc && b.progress?.pos) {
        assumeRead(doc, 0, b.progress.pct || 0);
        doc.pos = b.progress.pos; doc.progress = b.progress.pct; doc.posAt = doc.syncedPosAt = b.progress.updated;
        await putDoc(doc);
      }
      cloudState.missing = cloudState.missing.filter((x) => x.id !== b.id);
    } catch {}
    onProgress?.(++n, list.length);
  }
  emit();
  return n;
}

// Автосинхронизация: при запуске, при появлении сети и не чаще раза в 10 минут при возвращении в приложение
let timer = 0;
export function scheduleSync(delay = 2500) {
  clearTimeout(timer);
  timer = setTimeout(() => { if (cachedMe() && navigator.onLine !== false) syncNow(); }, delay);
}
addEventListener('online', () => scheduleSync(1500));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - cloudState.last > 10 * 60 * 1000) scheduleSync(1500);
});
