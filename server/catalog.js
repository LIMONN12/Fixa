// Каталог для книг без файла («Отмечать»): поиск по названию в Клубе Fixa и в Open Library (openlibrary.org).
// К Open Library обращается только сервер: с понятным User-Agent, с кэшем и лимитами. Приложение
// к чужим сайтам не ходит (строгая CSP), а Open Library не видит адреса и устройства читателей.
// Что нашлось в Open Library, сервер запоминает в таблице catalog — названия в «Сейчас читают»
// берутся только оттуда, а не из того, что прислали приложения.
import { out, limit, BOOK_COLS, bookOut, HttpError, CTRL } from './core.js';

const OL_SEARCH = 'https://openlibrary.org/search.json';
const OL_COVER = 'https://covers.openlibrary.org/b/id/';
const LANGS = ['ru', 'uk', 'en'];
const LANG3 = { ru: 'rus', uk: 'ukr', en: 'eng', de: 'ger', fr: 'fre', es: 'spa', it: 'ita', pl: 'pol', pt: 'por', be: 'bel' };
const FROM3 = Object.fromEntries(Object.entries(LANG3).map(([a, b]) => [b, a]));
const DAY_MS = 864e5;
const OL_TTL = 86400;           // ответ Open Library живёт в кэше сутки
const COVER_TTL = 30 * 86400;   // обложка — месяц
const MAX_COVER = 600 * 1024;
const POP_DAYS = 30;

// Open Library просит назваться и оставить адрес для связи — это открытый адрес поддержки Fixa (его можно заменить переменной CONTACT_EMAIL)
const userAgent = (env) => `Fixa/2.1 (+https://fixareading.com; ${String(env?.CONTACT_EMAIL || 'fixareading@gmail.com').replace(/[^\w.@+-]/g, '')})`;
const clean = (s, max) => (typeof s === 'string' ? s.normalize('NFC').replace(CTRL, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const edgeCache = () => (typeof caches !== 'undefined' && caches.default ? caches.default : null);

// Не больше трёх запросов в секунду к Open Library из одного экземпляра сервера
let olTimes = [];
async function pace() {
  for (let i = 0; i < 20; i++) {
    const t = Date.now();
    olTimes = olTimes.filter((x) => t - x < 1000);
    if (olTimes.length < 3) { olTimes.push(t); return; }
    await new Promise((r) => setTimeout(r, 1000 - (t - olTimes[0]) + 5));
  }
  throw new HttpError(503, 'catalog_busy');
}

async function olFetch(env, url) {
  await pace();
  const opts = { headers: { 'User-Agent': userAgent(env), Accept: 'application/json, image/*' }, redirect: 'follow' };
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(7000);
  return fetch(url, opts);
}

/** Запрос для поиска: без лишних знаков, в нижнем регистре, ё → е */
export const normQuery = (q) => clean(q, 80).toLowerCase().replace(/ё/g, 'е').replace(/["«»“”„]/g, '').replace(/[:()[\]{}^~*?\\/!+&|-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Одна работа из ответа Open Library → карточка. Название — из издания на языке читателя, если такое нашлось */
export function olItem(d, lang) {
  if (!d || typeof d !== 'object') return null;
  const m = /^\/works\/(OL\d{1,10}W)$/.exec(d.key || '');
  if (!m) return null;
  const ed = Array.isArray(d.editions?.docs) ? d.editions.docs[0] : null;
  const edLangs = Array.isArray(ed?.language) ? ed.language : [];
  const mine = ed && clean(ed.title, 200) && edLangs.includes(LANG3[lang]);
  const title = clean(mine ? ed.title : d.title, 200);
  if (!title) return null;
  const authors = (Array.isArray(d.author_name) ? d.author_name : []).map((a) => clean(a, 120)).filter(Boolean);
  const edCover = mine && Number.isInteger(ed.cover_i) && ed.cover_i > 0 ? ed.cover_i : 0;
  const cover = edCover || (Number.isInteger(d.cover_i) && d.cover_i > 0 ? d.cover_i : 0);
  const langs = (Array.isArray(d.language) ? d.language : []).map((x) => FROM3[x]).filter(Boolean);
  return {
    src: 'ol', id: 'ol:' + m[1], title, author: [...new Set(authors)].slice(0, 2).join(', '),
    year: Number.isInteger(d.first_publish_year) && d.first_publish_year > 0 && d.first_publish_year < 2100 ? d.first_publish_year : 0,
    pages: Number.isInteger(d.number_of_pages_median) && d.number_of_pages_median > 0 && d.number_of_pages_median < 20000 ? d.number_of_pages_median : 0,
    cover: cover > 0 && cover < 2e9 ? cover : 0,
    lang: mine ? lang : (langs.includes(lang) ? lang : langs[0] || ''),
    editions: Number.isInteger(d.edition_count) ? d.edition_count : 0,
  };
}

async function openLibrary(c, q, lang) {
  const key = new Request(`${c.url.origin}/__cache/ol?lang=${lang}&q=${encodeURIComponent(q)}`);
  const cache = edgeCache();
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) { try { return { items: await hit.json(), cached: true }; } catch {} }
  }
  const fields = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,language,edition_count,editions,editions.key,editions.title,editions.language,editions.cover_i';
  const url = `${OL_SEARCH}?q=${encodeURIComponent(q)}&fields=${fields}&limit=12&lang=${lang}`;
  const res = await olFetch(c.env, url);
  if (!res.ok) throw new Error('ol ' + res.status);
  const data = await res.json();
  const seen = new Set();
  const items = (Array.isArray(data?.docs) ? data.docs : []).map((d) => olItem(d, lang)).filter((x) => x && !seen.has(x.id) && seen.add(x.id)).slice(0, 10);
  if (cache) {
    const p = cache.put(key, new Response(JSON.stringify(items), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${OL_TTL}` } })).catch(() => {});
    if (c.ctx?.waitUntil) c.ctx.waitUntil(p);
  }
  return { items, cached: false };
}

/** Запомнить найденное (для «Сейчас читают»): названия и обложки — те, что дала Open Library */
function remember(c, items) {
  if (!items.length) return null;
  const t = Date.now();
  return c.db.batch(items.map((x) => c.db.prepare('INSERT INTO catalog (id, title, author, year, pages, cover, lang, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(id) DO UPDATE SET title = ?2, author = ?3, year = ?4, pages = ?5, cover = ?6, lang = ?7, updated = ?8')
    .bind(x.id, x.title, x.author, x.year, x.pages, x.cover, x.lang, t))).catch(() => {});
}

const fixaItem = (b) => {
  const o = bookOut(b);
  return { src: 'fx', id: 'fx:' + o.id, bookId: o.id, title: o.title, author: o.author, lang: o.lang, genre: o.genre, words: o.words, cover: o.cover || 0, likes: o.likes };
};

async function fixaBooks(c, q) {
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?1 AND b.search LIKE ?2 ESCAPE '\\' ORDER BY b.likes DESC, b.downloads DESC LIMIT 5`)
    .bind(Math.floor(Date.now() / 1000), likeOf(q)).all()).results;
  return rows.map(fixaItem);
}
// Шаблон LIKE как в поиске Клуба (поле search — название и автор в нижнем регистре)
function likeOf(term) {
  const enc = new TextEncoder();
  let t = String(term);
  const esc = (x) => x.replace(/[\\%_]/g, (m) => '\\' + m);
  while (t && enc.encode(esc(t)).length > 48) t = t.slice(0, -1);
  return '%' + esc(t) + '%';
}

/** GET /api/catalog/search?q=…&lang=ru — книги Клуба с файлами и Open Library */
async function search(c) {
  const raw = clean(c.url.searchParams.get('q') || '', 80);
  const q = normQuery(raw);
  const lang = LANGS.includes(c.url.searchParams.get('lang')) ? c.url.searchParams.get('lang') : 'en';
  if (q.length < 2) return out(c, { fixa: [], ol: [], olOk: true });
  await limit(c, 'cat:' + c.ip, 240, 3600);
  const [fixa, ol] = await Promise.all([
    fixaBooks(c, raw.toLowerCase()).catch(() => []),
    openLibrary(c, q, lang).catch((e) => { console.warn('openlibrary', String(e?.message || e)); return null; }),
  ]);
  if (ol && !ol.cached) {
    const p = remember(c, ol.items);
    if (p && c.ctx?.waitUntil) c.ctx.waitUntil(p);
  }
  return out(c, { fixa, ol: ol?.items || [], olOk: !!ol });
}

// ---------------- Подборки без поиска ----------------
// Разделы «Все книги»: темы Open Library. Сначала — книги, у которых есть издание на языке читателя
// (название — из него), если таких мало — добавляются остальные. Ответ живёт в кэше сутки.
export const SHELVES = {
  classics: 'subject:"classic literature"',
  fantasy: 'subject:fantasy',
  scifi: 'subject:"science fiction"',
  detective: 'subject:"detective and mystery stories"',
  adventure: 'subject:"adventure stories"',
  romance: 'subject:"love stories"',
  kids: 'subject:"juvenile fiction"',
  historical: 'subject:"historical fiction"',
  poetry: 'subject:poetry',
};
const SHELF_SIZE = 16;

async function olShelf(c, shelf, lang) {
  const fields = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,language,edition_count,editions,editions.key,editions.title,editions.language,editions.cover_i';
  const get = async (q) => {
    const res = await olFetch(c.env, `${OL_SEARCH}?q=${encodeURIComponent(q)}&fields=${fields}&limit=24&sort=editions&lang=${lang}`);
    if (!res.ok) throw new Error('ol ' + res.status);
    const data = await res.json();
    return (Array.isArray(data?.docs) ? data.docs : []).map((d) => olItem(d, lang)).filter(Boolean);
  };
  const base = SHELVES[shelf];
  let items;
  if (lang === 'en') items = await get(base);
  else {
    items = await get(`${base} AND language:${LANG3[lang]}`).catch(() => []);
    if (items.length < 8) items = [...items, ...(await get(base))];
  }
  const seen = new Set();
  items = items.filter((x) => !seen.has(x.id) && seen.add(x.id));
  // С обложкой — вперёд (порядок внутри сохраняется)
  return [...items.filter((x) => x.cover), ...items.filter((x) => !x.cover)].slice(0, SHELF_SIZE);
}

/** GET /api/catalog/browse?shelf=fantasy&lang=ru — подборка по теме для «Все книги» */
async function browse(c) {
  const shelf = Object.hasOwn(SHELVES, c.url.searchParams.get('shelf') || '') ? c.url.searchParams.get('shelf') : null;
  if (!shelf) throw new HttpError(400, 'bad_input');
  const lang = LANGS.includes(c.url.searchParams.get('lang')) ? c.url.searchParams.get('lang') : 'en';
  const cache = edgeCache();
  const key = new Request(`${c.url.origin}/__cache/olshelf?lang=${lang}&s=${shelf}`);
  const reply = (body) => new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return reply(hit.body);
  }
  await limit(c, 'catb:' + c.ip, 120, 3600);
  let items;
  try { items = await olShelf(c, shelf, lang); }
  catch (e) { console.warn('openlibrary shelf', String(e?.message || e)); return out(c, { items: [], ok: false }); }
  const body = JSON.stringify({ items, ok: true });
  if (items.length) {
    const p = Promise.all([
      cache ? cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${OL_TTL}` } })).catch(() => {}) : null,
      remember(c, items),
    ]);
    if (c.ctx?.waitUntil) c.ctx.waitUntil(p);
  }
  return reply(body);
}

/** GET /api/catalog/popular — «Сейчас читают в Fixa»: книги, которые отмечают или берут в Клубе хотя бы двое */
async function popular(c) {
  const cache = edgeCache();
  const key = new Request(`${c.url.origin}/__cache/popular`);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  const since = Date.now() - POP_DAYS * DAY_MS;
  const [tr, lib] = await c.db.batch([
    c.db.prepare("SELECT cat, COUNT(DISTINCT user_id) AS n FROM tracks WHERE deleted = 0 AND cat != '' AND updated > ?1 AND status IN ('reading', 'done') GROUP BY cat ORDER BY n DESC LIMIT 40").bind(since),
    c.db.prepare('SELECT book_id, COUNT(*) AS n FROM library WHERE added > ?1 GROUP BY book_id ORDER BY n DESC LIMIT 40').bind(Math.floor(since / 1000)),
  ]);
  const counts = new Map();
  for (const r of tr.results) counts.set(r.cat, (counts.get(r.cat) || 0) + r.n);
  for (const r of lib.results) counts.set('fx:' + r.book_id, (counts.get('fx:' + r.book_id) || 0) + r.n);
  const top = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 16);
  const ol = top.filter(([id]) => id.startsWith('ol:')).map(([id]) => id);
  const fx = top.filter(([id]) => id.startsWith('fx:')).map(([id]) => id.slice(3));
  const ph = (n, from = 1) => Array.from({ length: n }, (_, i) => '?' + (i + from)).join(',');
  const olRows = ol.length ? (await c.db.prepare(`SELECT id, title, author, year, pages, cover, lang FROM catalog WHERE id IN (${ph(ol.length)})`).bind(...ol).all()).results : [];
  const fxRows = fx.length ? (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.id IN (${ph(fx.length, 2)}) AND b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?1`).bind(Math.floor(Date.now() / 1000), ...fx).all()).results : [];
  const byId = new Map([...olRows.map((r) => [r.id, { src: 'ol', ...r }]), ...fxRows.map((b) => [`fx:${b.id}`, fixaItem(b)])]);
  const items = top.map(([id, n]) => (byId.has(id) ? { ...byId.get(id), readers: n } : null)).filter(Boolean);
  const body = JSON.stringify({ items });
  if (cache) {
    const p = cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } })).catch(() => {});
    if (c.ctx?.waitUntil) c.ctx.waitUntil(p);
  }
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export const catalogRoutes = [
  ['GET', /^\/api\/catalog\/search$/, search],
  ['GET', /^\/api\/catalog\/popular$/, popular],
  ['GET', /^\/api\/catalog\/browse$/, browse],
];

// ---------------- Обложки Open Library ----------------
export const COVER_PATH = /^\/api\/catalog\/cover\/(\d{1,10})$/;
const coverFloods = new Map();
/**
 * GET /api/catalog/cover/123 — обложка Open Library через наш сервер (CSP приложения пускает картинки
 * только со своего адреса). Без базы: кэш Cloudflare на месяц, грубый лимит на адрес.
 */
export async function catalogCover(request, env, ctx) {
  const m = COVER_PATH.exec(new URL(request.url).pathname);
  if (!m || (request.method !== 'GET' && request.method !== 'HEAD')) return new Response('Not found', { status: 404 });
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const t = Date.now();
  let f = coverFloods.get(ip);
  if (!f || t - f.t > 60000) { f = { n: 0, t }; coverFloods.set(ip, f); }
  if (coverFloods.size > 20000) coverFloods.clear();
  if (++f.n > 240) return new Response('Too many requests', { status: 429 });
  const cache = edgeCache();
  const key = new Request(new URL(request.url).origin + '/__cache/cover/' + m[1]);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit;
  }
  let res;
  try { res = await olFetch(env, `${OL_COVER}${m[1]}-M.jpg?default=false`); } catch { return new Response('Bad gateway', { status: 502 }); }
  const type = (res.headers.get('Content-Type') || '').split(';')[0].trim();
  let reply;
  if (res.ok && /^image\/(jpeg|png|gif|webp)$/.test(type)) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_COVER || buf.byteLength < 100) reply = new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=86400' } });
    else reply = new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${COVER_TTL}, immutable`, 'X-Content-Type-Options': 'nosniff' } });
  } else if (res.status === 404) {
    reply = new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=86400' } });
  } else {
    return new Response('Bad gateway', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
  if (cache) {
    const p = cache.put(key, reply.clone()).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  return reply;
}
