// Общие помощники сервера портала: ответы, проверка ввода, лимиты, права.
import { b64u, sha256 } from './webauthn.js';

export const DAY = 86400;
export const SESSION_DAYS = 400;
export const MAX_BOOK = 15 * 1024 * 1024; // сжатый текст одной книги
export const CHUNK = 1000 * 1000;         // строка D1 — не больше 2 МБ
export const REPORTS_TO_HIDE = 3;         // столько разных жалоб — и книга скрывается до решения модератора
export const MAX_COVER_S = 64 * 1024;   // обложка для списков
export const MAX_COVER_L = 256 * 1024;  // обложка для страницы книги
export const REASONS = ['copyright', 'illegal', 'spam', 'other'];
// Жанры — общие с приложением и «Путём читателя»
export { GENRES } from '../public/js/journey-rules.js';
export const RESERVED = new Set(['admin', 'administrator', 'api', 'fixa', 'support', 'help', 'me', 'portal', 'root', 'system', 'moderator', 'mod', 'official', 'settings', 'null', 'undefined']);
export const AVATARS = ['📚', '📖', '🦉', '🦊', '🐱', '🐶', '🐼', '🦄', '🐧', '🐢', '🦋', '🐝', '🌙', '☀️', '🌿', '🌸', '🍀', '🌊', '🔥', '⚡', '🚀', '🎧', '☕', '🍵', '🎨', '🧠', '💡', '🎯', '🏔️', '👾'];

export class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export const now = () => Math.floor(Date.now() / 1000);
export const rid = (n) => b64u.enc(crypto.getRandomValues(new Uint8Array(n)));
export const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
export const hashHex = async (s) => hex(await sha256(s));
export const FOREVER = 4102444800; // 2100 год — «бессрочно»
// Место на профиль: личная надбавка от модератора → настройка сайта → переменная QUOTA_MB → 50 МБ
export const quota = (env, site, user) => Math.max(1, Number(user?.quota_mb) || Number(site?.quotaMb) || Number(env.QUOTA_MB) || 50) * 1024 * 1024;
// Общий потолок для книг и переносов: бесплатная база D1 — 500 МБ, оставляем запас под профили и служебные таблицы
export const storageCap = (env) => Math.max(20, Number(env.STORAGE_CAP_MB) || 400) * 1024 * 1024;
export const MAX_IP_UPLOAD = 200 * 1024 * 1024; // в сутки с одного адреса: книги и обложки
export const MAX_LIST_OFFSET = 600;
export const clampInt = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
export const randomOf = (arr) => arr[crypto.getRandomValues(new Uint8Array(1))[0] % arr.length];

export function bytesOf(v) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v);
  throw new Error('blob type');
}
export function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function out(c, data, status = 200) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (c.setCookie) headers['Set-Cookie'] = c.setCookie;
  return new Response(JSON.stringify(data), { status, headers });
}

export const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‎‏‪-‮⁦-⁩]/g;
export function text(v, { min = 0, max, multiline = false }) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new HttpError(400, 'bad_input');
  v = v.normalize('NFC').replace(CTRL, '');
  v = multiline ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n') : v.replace(/\s+/g, ' ');
  v = v.trim();
  if (v.length < min || v.length > max) throw new HttpError(400, 'bad_input');
  return v;
}
/** Шаблон для LIKE: спецсимволы экранированы, длина — не больше 50 байт (предел D1) */
export function likePattern(term) {
  const enc = new TextEncoder();
  let t = String(term);
  const esc = (x) => x.replace(/[\\%_]/g, (m) => '\\' + m);
  while (t && enc.encode(esc(t)).length > 48) t = t.slice(0, -1);
  return '%' + esc(t) + '%';
}
export function cleanHandle(v) {
  const handle = String(v ?? '').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(handle) || RESERVED.has(handle)) throw new HttpError(400, 'bad_handle');
  return handle;
}

export function getCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
export const sessionCookie = (token, maxAge) => `fx_s=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export async function readBody(c, max = 16 * 1024) {
  if (Number(c.request.headers.get('Content-Length') || 0) > max) throw new HttpError(413, 'too_large');
  const buf = await c.request.arrayBuffer();
  if (buf.byteLength > max) throw new HttpError(413, 'too_large');
  if (!buf.byteLength) return {};
  try {
    const v = JSON.parse(new TextDecoder().decode(buf));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0;
    return v;
  } catch { throw new HttpError(400, 'bad_json'); }
}

/** Ограничение частоты: счётчик в D1 (amount — «вес» запроса: байты, строки). quiet — вернуть false вместо ошибки */
export async function limit(c, key, max, windowSec, quiet = false, amount = 1) {
  const t = now();
  const row = await c.db.prepare('INSERT INTO rl (key, count, reset) VALUES (?1, ?4, ?2) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rl.reset <= ?3 THEN ?4 ELSE rl.count + ?4 END, reset = CASE WHEN rl.reset <= ?3 THEN ?2 ELSE rl.reset END RETURNING count')
    .bind(key, t + windowSec, t, amount).first();
  if (row && row.count > max) {
    if (quiet) return false;
    throw new HttpError(429, 'rate_limited');
  }
  return true;
}

/** Хватит ли места в базе: книги + переносы не должны упереться в лимит D1 */
export async function checkCapacity(c, add) {
  const row = await c.db.prepare('SELECT COALESCE(SUM(size + cover_size), 0) AS used FROM books').first();
  if ((row?.used || 0) + add > storageCap(c.env)) throw new HttpError(507, 'server_full');
}

/** Начало распакованного gzip: сервер хранит только наши форматы, а не произвольные файлы */
export async function gzipStart(data, n = 48) {
  // Сжатые байты подаются кусками по 4 КБ только по запросу распаковщика, а читаем мы лишь первые n символов
  // и сразу останавливаемся: файл целиком не распаковывается (нет риска «бомбы»), а поток не обрывается
  // посередине — на Cloudflare оборванный gzip даёт ошибку раньше, чем отдаёт уже распакованное начало.
  let off = 0;
  const src = new ReadableStream({
    pull(c) {
      if (off >= data.length) { c.close(); return; }
      c.enqueue(data.slice(off, off + 4096));
      off += 4096;
    },
  }, { highWaterMark: 0 });
  const r = src.pipeThrough(new DecompressionStream('gzip')).getReader();
  const td = new TextDecoder();
  let s = '';
  try {
    while (s.length < n) {
      const { value, done } = await r.read();
      if (done) break;
      s += td.decode(value, { stream: true });
    }
  } catch {}
  r.cancel().catch(() => {});
  return s.slice(0, Math.max(n, 256));
}
export const isGzip = (d) => d.length >= 20 && d[0] === 0x1f && d[1] === 0x8b;

export const requireUser = (c) => { if (!c.user) throw new HttpError(401, 'auth_required'); };
// is_admin: 1 — администратор (всё), 2 — модератор (контент и блокировки, без настроек сайта и ролей)
export const isStaff = (u) => !!u && u.is_admin > 0;
export const requireMod = (c) => { requireUser(c); if (!isStaff(c.user)) throw new HttpError(403, 'forbidden'); };
export const requireAdmin = (c) => { requireUser(c); if (c.user.is_admin !== 1) throw new HttpError(403, 'forbidden'); };
/** Действие, меняющее портал: нужен профиль без блокировки */
export const requireActive = (c) => { requireUser(c); if (c.user.banned > now()) throw new HttpError(403, 'banned'); };
export const background = async (c, p) => { if (c.ctx?.waitUntil) c.ctx.waitUntil(p.catch(() => {})); else await p.catch(() => {}); };

export const pubUser = (u) => ({ handle: u.handle, name: u.name, bio: u.bio, avatar: u.avatar, color: u.color, created: u.created, staff: u.is_admin > 0 || undefined });

// ---------------- Приватность профиля ----------------
// Кто видит Витрину (прочитанное), «Сейчас читаю» и список друзей: все, друзья или только сам человек.
// Огонёк, уровень, достижения и цифры видны всем. find — показывать ли человека в поиске людей.
export const PRIVACY_KEYS = ['shelf', 'reading', 'friends'];
export const PRIVACY_LEVELS = ['all', 'friends', 'me'];
export function privacyOf(u) {
  let p = {};
  try { p = JSON.parse(u?.privacy || '{}') || {}; } catch {}
  const res = {};
  for (const k of PRIVACY_KEYS) res[k] = PRIVACY_LEVELS.includes(p[k]) ? p[k] : 'friends';
  res.find = u?.findable !== 0;
  return res;
}
/** Строка для поиска людей: ник и имя в нижнем регистре (ё → е) */
export const userSearch = (handle, name) => `${handle} ${name}`.normalize('NFC').toLowerCase().replace(/ё/g, 'е');

export const meUser = (u, c) => ({
  ...pubUser(u), id: u.id, isAdmin: u.is_admin > 0, role: u.is_admin === 1 ? 'admin' : u.is_admin === 2 ? 'mod' : 'user', privacy: privacyOf(u),
  storage: u.storage, quota: quota(c.env, c.site, u), adminAvailable: !!c.env.ADMIN_TOKEN,
  banned: u.banned > now() ? u.banned : 0, banReason: u.banned > now() ? u.ban_reason : '', muted: u.muted > now() ? u.muted : 0,
});

export const BOOK_COLS = 'b.id, b.title, b.author, b.description, b.lang, b.genre, b.words, b.size, b.visibility, b.status, b.downloads, b.likes, b.comments, b.featured, b.reports, b.created, b.updated, b.owner, b.cover, b.cover_size, u.handle AS o_handle, u.name AS o_name, u.avatar AS o_avatar, u.color AS o_color, u.banned AS o_banned, u.is_admin AS o_staff';
export const bookOut = (b) => ({
  id: b.id, title: b.title, author: b.author, description: b.description, lang: b.lang, words: b.words, size: b.size,
  genre: b.genre || '', visibility: b.visibility, status: b.status, downloads: b.downloads, likes: b.likes, comments: b.comments || 0,
  featured: b.featured > 0 || undefined, cover: b.cover > 0 ? b.cover : undefined, coverOff: b.cover < 0 || undefined, created: b.created, updated: b.updated,
  owner: { handle: b.o_handle, name: b.o_name, avatar: b.o_avatar, color: b.o_color, staff: b.o_staff > 0 || undefined },
});
export const bookRow = (c, id) => c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.id = ?1`).bind(id).first();
export function canRead(c, b) {
  if (!b || b.status === 'removed') return false;
  if (c.user && (c.user.id === b.owner || c.user.is_admin)) return true;
  // Книги заблокированного профиля не видны, пока блокировка не снята
  return b.visibility === 'public' && b.status === 'ok' && !(b.o_banned > now());
}
export const BOOK_TABLES = ['blobs', 'covers', 'likes', 'reports', 'library', 'progress', 'comments', 'notes'];
/** Сколько места книга занимает у владельца: текст и обложка */
export const bookBytes = (b) => (b.size || 0) + (b.cover_size || 0);
export const deleteBookStmts = (db, id) => [db.prepare('DELETE FROM comment_reports WHERE comment_id IN (SELECT id FROM comments WHERE book_id = ?1)').bind(id)]
  .concat(BOOK_TABLES.map((tbl) => db.prepare(`DELETE FROM ${tbl} WHERE book_id = ?1`).bind(id)))
  .concat(db.prepare('DELETE FROM books WHERE id = ?1').bind(id));

/** Удаление профиля со всем, что к нему привязано: книги, лайки, комментарии, подписки, облако, ключи, сессии */
export function deleteUserStmts(db, id) {
  const mine = 'SELECT id FROM books WHERE owner = ?1';
  const q = (sql) => db.prepare(sql).bind(id);
  return [
    q('UPDATE books SET likes = MAX(0, likes - 1) WHERE id IN (SELECT book_id FROM likes WHERE user_id = ?1) AND owner != ?1'),
    q("UPDATE books SET comments = (SELECT COUNT(*) FROM comments m WHERE m.book_id = books.id AND m.status = 'ok' AND m.user_id != ?1) WHERE id IN (SELECT book_id FROM comments WHERE user_id = ?1) AND owner != ?1"),
    q('UPDATE users SET followers = MAX(0, followers - 1) WHERE id IN (SELECT target FROM follows WHERE user_id = ?1)'),
    q(`DELETE FROM comment_reports WHERE comment_id IN (SELECT id FROM comments WHERE user_id = ?1 OR book_id IN (${mine}))`),
    ...BOOK_TABLES.map((tbl) => q(`DELETE FROM ${tbl} WHERE book_id IN (${mine})`)),
    q('DELETE FROM books WHERE owner = ?1'),
    ...['likes', 'library', 'progress', 'credentials', 'sessions', 'user_stats', 'comments', 'notes', 'reads', 'journey', 'tracks'].map((tbl) => q(`DELETE FROM ${tbl} WHERE user_id = ?1`)),
    q('DELETE FROM follows WHERE user_id = ?1 OR target = ?1'),
    q('DELETE FROM notes WHERE actor = ?1'),
    q('DELETE FROM users WHERE id = ?1'),
  ];
}
export const isUnique = (e) => /UNIQUE|constraint/i.test(String(e?.message || e));

// ---------------- Настройки сайта ----------------
// Хранятся одной строкой в meta.site; на каждом инстансе кэшируются на 30 секунд.
export const SITE_DEFAULTS = { signups: true, signupCap: 0, publishing: 'open', comments: true, readonly: false, quotaMb: 0, notice: '', noticeId: 0 };
const siteCache = new WeakMap();
export async function getSite(db, fresh = false) {
  const hit = siteCache.get(db);
  if (hit && !fresh && Date.now() - hit.t < 30000) return hit.v;
  let v = { ...SITE_DEFAULTS };
  try {
    const row = await db.prepare("SELECT v FROM meta WHERE k = 'site'").first();
    if (row) v = { ...v, ...JSON.parse(row.v) };
  } catch {}
  siteCache.set(db, { t: Date.now(), v });
  return v;
}
export async function saveSite(db, v) {
  await db.prepare("INSERT INTO meta (k, v) VALUES ('site', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(JSON.stringify(v)).run();
  siteCache.set(db, { t: Date.now(), v });
}
export const publicSite = (s) => ({ signups: !!s.signups && !s.readonly, publishing: s.readonly ? 'closed' : s.publishing, comments: !!s.comments && !s.readonly, readonly: !!s.readonly, notice: s.notice ? { id: s.noticeId, text: s.notice } : null });

// ---------------- Блокировки адресов ----------------
// Ключ — хэш IP. Список читается из базы не чаще раза в минуту на инстанс.
const blockCache = new WeakMap();
export async function isBlocked(db, ip) {
  let hit = blockCache.get(db);
  if (!hit || Date.now() - hit.t > 60000) {
    const rows = (await db.prepare('SELECT key, expires FROM blocks WHERE expires > ?1 LIMIT 2000').bind(now()).all()).results;
    hit = { t: Date.now(), m: new Map(rows.map((r) => [r.key, r.expires])) };
    blockCache.set(db, hit);
  }
  return (hit.m.get(ip) || 0) > now();
}
export const forgetBlocks = (db) => blockCache.delete(db);

// ---------------- Журнал действий ----------------
/** Запись в журнал (хранится 30 дней). Не должна ломать основное действие */
export function logEvent(c, kind, { actor = c.user?.id || '', target = '', info = '' } = {}) {
  const p = c.db.prepare('INSERT INTO log (t, kind, actor, target, ip, info) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(now(), kind, actor, String(target).slice(0, 64), c.ip || '', String(info).slice(0, 300)).run();
  return background(c, p);
}

// ---------------- Счётчики по дням ----------------
// Копятся в памяти инстанса и раз в минуту одной пачкой уходят в базу: статистика почти не тратит записи D1.
export const dayOf = (t = now()) => Math.floor(t / DAY);
const meters = new WeakMap();
function meter(db) {
  let m = meters.get(db);
  if (!m) { m = { n: new Map(), visits: [], seen: new Set(), last: Date.now() }; meters.set(db, m); }
  return m;
}
export function bump(db, k, n = 1) {
  if (!db) return;
  const m = meter(db), key = dayOf() + ':' + k;
  m.n.set(key, (m.n.get(key) || 0) + n);
}
/** Уникальный посетитель портала за день (по хэшу адреса) */
export function visit(db, ip) {
  if (!db || !ip) return;
  const m = meter(db), key = dayOf() + ':' + ip;
  if (m.seen.has(key)) return;
  if (m.seen.size > 50000) m.seen.clear();
  m.seen.add(key);
  m.visits.push([dayOf(), ip]);
}
export async function flushMeters(db, force = false) {
  const m = meter(db);
  if (!force && Date.now() - m.last < 60000 && m.visits.length < 200) return;
  m.last = Date.now();
  if (!m.n.size && !m.visits.length) return;
  const stmts = [];
  for (const [key, n] of m.n) {
    const i = key.indexOf(':');
    stmts.push(db.prepare('INSERT INTO daily (day, k, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, k) DO UPDATE SET n = n + ?3').bind(Number(key.slice(0, i)), key.slice(i + 1), n));
  }
  for (const [day, ip] of m.visits.splice(0, 400)) stmts.push(db.prepare('INSERT OR IGNORE INTO visits (day, ip) VALUES (?1, ?2)').bind(day, ip));
  m.n.clear();
  await db.batch(stmts);
}

// ---------------- Устройство и страна сессии ----------------
/** Грубая метка устройства («iPhone · Safari») — без версии и полного User-Agent */
export function uaLabel(request) {
  const ua = request.headers.get('User-Agent') || '';
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /EdgA?\/|EdgiOS/.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\/|OPiOS/.test(ua) ? 'Opera' : /YaBrowser/.test(ua) ? 'Yandex'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ').slice(0, 40);
}
export function countryOf(request) {
  const v = String(request.cf?.country || request.headers.get('CF-IPCountry') || '').toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? v : '';
}

// ---------------- Уборка ----------------
/** Просроченные сессии, счётчики, переносы; журнал старше 30 дней, уведомления старше 90; свод посетителей по дням */
export async function cleanup(db) {
  const t = now(), today = dayOf(t);
  await db.batch(['challenges', 'sessions', 'blocks'].map((tbl) => db.prepare(`DELETE FROM ${tbl} WHERE expires < ?1`).bind(t))
    .concat(db.prepare('DELETE FROM rl WHERE reset < ?1').bind(t))
    .concat(db.prepare('DELETE FROM log WHERE t < ?1').bind(t - 30 * DAY))
    .concat(db.prepare('DELETE FROM notes WHERE created < ?1').bind(t - 90 * DAY))
    // Хэши адресов по дням живут 31 день (для «людей за неделю и месяц»), потом остаётся только число за день
    .concat(db.prepare("INSERT INTO daily (day, k, n) SELECT day, 'uv', COUNT(*) FROM visits WHERE day < ?1 GROUP BY day ON CONFLICT(day, k) DO UPDATE SET n = excluded.n").bind(today - 31))
    .concat(db.prepare('DELETE FROM visits WHERE day < ?1').bind(today - 31))
    .concat(db.prepare('DELETE FROM daily WHERE day < ?1').bind(today - 400)));
  forgetBlocks(db);
}

// ---------------- Картинки ----------------
const ascii = (d, i, n) => String.fromCharCode(...d.subarray(i, i + n));
/** Тип и размеры картинки по заголовку файла: JPEG, PNG или WebP. Для всего остального — null */
export function imageInfo(d) {
  if (!(d instanceof Uint8Array) || d.length < 32) return null;
  // PNG: подпись и первый блок IHDR с шириной и высотой
  if (d[0] === 0x89 && ascii(d, 1, 3) === 'PNG' && d[4] === 0x0d && d[5] === 0x0a && d[6] === 0x1a && d[7] === 0x0a) {
    if (ascii(d, 12, 4) !== 'IHDR') return null;
    const u32 = (i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
    return { type: 'image/png', w: u32(16), h: u32(20) };
  }
  // WebP: RIFF-контейнер и один из трёх видов первого блока
  if (ascii(d, 0, 4) === 'RIFF' && ascii(d, 8, 4) === 'WEBP') {
    const kind = ascii(d, 12, 4);
    if (kind === 'VP8 ' && d[23] === 0x9d && d[24] === 0x01 && d[25] === 0x2a) {
      return { type: 'image/webp', w: (d[26] | (d[27] << 8)) & 0x3fff, h: (d[28] | (d[29] << 8)) & 0x3fff };
    }
    if (kind === 'VP8L' && d[20] === 0x2f) {
      const v = (d[21] | (d[22] << 8) | (d[23] << 16) | (d[24] << 24)) >>> 0;
      return { type: 'image/webp', w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { type: 'image/webp', w: 1 + (d[24] | (d[25] << 8) | (d[26] << 16)), h: 1 + (d[27] | (d[28] << 8) | (d[29] << 16)) };
    return null;
  }
  // JPEG: идём по маркерам до кадра SOFn, в нём высота и ширина
  if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) {
    let i = 2;
    while (i + 9 < d.length) {
      if (d[i] !== 0xff) return null;
      const m = d[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
      if (m === 0xd9 || m === 0xda) return null;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { type: 'image/jpeg', h: (d[i + 5] << 8) | d[i + 6], w: (d[i + 7] << 8) | d[i + 8] };
      }
      const len = (d[i + 2] << 8) | d[i + 3];
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}
/** Картинка подходит для обложки: известный формат и разумные размеры (без «картинок-бомб» на гигапиксели) */
export const coverOk = (info) => !!info && info.w >= 16 && info.h >= 16 && info.w <= 1600 && info.h <= 2400 && info.w * info.h <= 2.6e6;
