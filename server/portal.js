// API портала Fixa: профили по passkey, публикация и скачивание книг, облачная библиотека,
// лайки, жалобы и модерация. Хранилище — Cloudflare D1 (книги лежат сжатыми кусками в таблице blobs).
import { ensureSchema } from './schema.js';
import { b64u, sha256, verifyRegistration, verifyAssertion, AuthError } from './webauthn.js';

const DAY = 86400;
const SESSION_DAYS = 400;
const MAX_BOOK = 15 * 1024 * 1024; // сжатый текст одной книги
const CHUNK = 1000 * 1000;         // строка D1 — не больше 2 МБ
const REPORTS_TO_HIDE = 3;         // столько разных жалоб — и книга скрывается до решения модератора
const MAX_TRANSFER = 50 * 1024 * 1024; // резервная копия при переезде на новый адрес
const TRANSFER_HOURS = 24;
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без похожих 0/O и 1/I
const REASONS = ['copyright', 'illegal', 'spam', 'other'];
const RESERVED = new Set(['admin', 'administrator', 'api', 'fixa', 'support', 'help', 'me', 'portal', 'root', 'system', 'moderator', 'mod', 'official', 'settings', 'null', 'undefined']);
export const AVATARS = ['📚', '📖', '🦉', '🦊', '🐱', '🐶', '🐼', '🦄', '🐧', '🐢', '🦋', '🐝', '🌙', '☀️', '🌿', '🌸', '🍀', '🌊', '🔥', '⚡', '🚀', '🎧', '☕', '🍵', '🎨', '🧠', '💡', '🎯', '🏔️', '👾'];

export class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

const now = () => Math.floor(Date.now() / 1000);
const rid = (n) => b64u.enc(crypto.getRandomValues(new Uint8Array(n)));
const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
const hashHex = async (s) => hex(await sha256(s));
const quota = (env) => Math.max(1, Number(env.QUOTA_MB) || 50) * 1024 * 1024;
// Общий потолок для книг и переносов: бесплатная база D1 — 500 МБ, оставляем запас под профили и служебные таблицы
const storageCap = (env) => Math.max(20, Number(env.STORAGE_CAP_MB) || 400) * 1024 * 1024;
const MAX_IP_UPLOAD = 200 * 1024 * 1024; // в сутки с одного адреса — книги и переносы вместе
const MAX_LIST_OFFSET = 600;
const clampInt = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
const randomOf = (arr) => arr[crypto.getRandomValues(new Uint8Array(1))[0] % arr.length];

function bytesOf(v) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v);
  throw new Error('blob type');
}
function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function out(c, data, status = 200) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (c.setCookie) headers['Set-Cookie'] = c.setCookie;
  return new Response(JSON.stringify(data), { status, headers });
}

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‎‏‪-‮⁦-⁩]/g;
function text(v, { min = 0, max, multiline = false }) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new HttpError(400, 'bad_input');
  v = v.normalize('NFC').replace(CTRL, '');
  v = multiline ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n') : v.replace(/\s+/g, ' ');
  v = v.trim();
  if (v.length < min || v.length > max) throw new HttpError(400, 'bad_input');
  return v;
}
function cleanHandle(v) {
  const handle = String(v ?? '').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(handle) || RESERVED.has(handle)) throw new HttpError(400, 'bad_handle');
  return handle;
}

function getCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
const sessionCookie = (token, maxAge) => `fx_s=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function readBody(c, max = 16 * 1024) {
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
async function limit(c, key, max, windowSec, quiet = false, amount = 1) {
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
async function checkCapacity(c, add) {
  const row = await c.db.prepare('SELECT (SELECT COALESCE(SUM(size), 0) FROM books) + (SELECT COALESCE(SUM(size), 0) FROM transfers) AS used').first();
  if ((row?.used || 0) + add > storageCap(c.env)) throw new HttpError(507, 'server_full');
}

/** Начало распакованного gzip: сервер хранит только наши форматы, а не произвольные файлы */
async function gzipStart(data, n = 48) {
  const ds = new DecompressionStream('gzip');
  const w = ds.writable.getWriter();
  w.write(data.subarray(0, Math.min(data.length, 512))).catch(() => {}); // мало байт — без риска «бомбы»
  w.close().catch(() => {});
  const r = ds.readable.getReader();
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
  return s;
}
const isGzip = (d) => d.length >= 20 && d[0] === 0x1f && d[1] === 0x8b;

const requireUser = (c) => { if (!c.user) throw new HttpError(401, 'auth_required'); };
const requireAdmin = (c) => { requireUser(c); if (!c.user.is_admin) throw new HttpError(403, 'forbidden'); };
const background = async (c, p) => { if (c.ctx?.waitUntil) c.ctx.waitUntil(p.catch(() => {})); else await p.catch(() => {}); };

const pubUser = (u) => ({ handle: u.handle, name: u.name, bio: u.bio, avatar: u.avatar, color: u.color, created: u.created });
const meUser = (u, env) => ({ ...pubUser(u), id: u.id, isAdmin: !!u.is_admin, storage: u.storage, quota: quota(env), adminAvailable: !!env.ADMIN_TOKEN });

const BOOK_COLS = 'b.id, b.title, b.author, b.description, b.lang, b.words, b.size, b.visibility, b.status, b.downloads, b.likes, b.reports, b.created, b.updated, b.owner, u.handle AS o_handle, u.name AS o_name, u.avatar AS o_avatar, u.color AS o_color';
const bookOut = (b) => ({
  id: b.id, title: b.title, author: b.author, description: b.description, lang: b.lang, words: b.words, size: b.size,
  visibility: b.visibility, status: b.status, downloads: b.downloads, likes: b.likes, created: b.created, updated: b.updated,
  owner: { handle: b.o_handle, name: b.o_name, avatar: b.o_avatar, color: b.o_color },
});
const bookRow = (c, id) => c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.id = ?1`).bind(id).first();
function canRead(c, b) {
  if (!b || b.status === 'removed') return false;
  if (c.user && (c.user.id === b.owner || c.user.is_admin)) return true;
  return b.visibility === 'public' && b.status === 'ok';
}
const deleteBookStmts = (db, id) => ['blobs', 'likes', 'reports', 'library', 'progress'].map((tbl) => db.prepare(`DELETE FROM ${tbl} WHERE book_id = ?1`).bind(id))
  .concat(db.prepare('DELETE FROM books WHERE id = ?1').bind(id));
const isUnique = (e) => /UNIQUE|constraint/i.test(String(e?.message || e));

// ---------------- Вход по passkey ----------------
async function authOptions(c) {
  const b = await readBody(c);
  if (b.mode === 'login') {
    await limit(c, 'login:' + c.ip, 40, 600);
    const challenge = rid(32), id = rid(16);
    await c.db.prepare('INSERT INTO challenges (id, challenge, kind, data, expires) VALUES (?1, ?2, ?3, ?4, ?5)').bind(id, challenge, 'login', '', now() + 300).run();
    return out(c, { challengeId: id, publicKey: { challenge, rpId: c.rpId, timeout: 120000, userVerification: 'preferred', allowCredentials: [] } });
  }
  if (b.mode !== 'register' && b.mode !== 'add') throw new HttpError(400, 'bad_mode');
  let userId, name, handle, exclude = [];
  if (b.mode === 'add') {
    requireUser(c);
    ({ id: userId, name, handle } = c.user);
    exclude = (await c.db.prepare('SELECT id FROM credentials WHERE user_id = ?1').bind(userId).all()).results.map((r) => ({ type: 'public-key', id: r.id }));
  } else {
    await limit(c, 'reg:' + c.ip, 10, 3600);
    name = text(b.name, { min: 1, max: 40 });
    handle = cleanHandle(b.handle);
    if (await c.db.prepare('SELECT 1 FROM users WHERE handle = ?1').bind(handle).first()) throw new HttpError(409, 'handle_taken');
    userId = rid(16);
  }
  const challenge = rid(32), id = rid(16);
  await c.db.prepare('INSERT INTO challenges (id, challenge, kind, data, expires) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(id, challenge, b.mode, JSON.stringify({ userId, name, handle }), now() + 300).run();
  return out(c, {
    challengeId: id,
    publicKey: {
      rp: { name: 'Fixa', id: c.rpId },
      user: { id: userId, name: handle, displayName: name },
      challenge,
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -8 }, { type: 'public-key', alg: -257 }],
      timeout: 120000,
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
      excludeCredentials: exclude,
    },
  });
}

async function authVerify(c) {
  const b = await readBody(c, 64 * 1024);
  if (typeof b.challengeId !== 'string' || b.challengeId.length > 64) throw new HttpError(400, 'bad_input');
  // Одноразовый вызов: удаляем сразу
  const ch = await c.db.prepare('DELETE FROM challenges WHERE id = ?1 RETURNING *').bind(b.challengeId).first();
  if (!ch || ch.expires < now()) throw new HttpError(400, 'challenge_expired');
  const cred = b.credential;
  let user;
  if (ch.kind === 'login') {
    if (typeof cred?.id !== 'string' || cred.id.length > 1400) throw new HttpError(400, 'bad_input');
    const stored = await c.db.prepare('SELECT * FROM credentials WHERE id = ?1').bind(cred.id).first();
    if (!stored) throw new HttpError(401, 'unknown_credential');
    const { signCount } = await verifyAssertion({ credential: cred, challenge: ch.challenge, origin: c.origin, rpId: c.rpId, stored });
    await c.db.prepare('UPDATE credentials SET sign_count = ?1, last_used = ?2 WHERE id = ?3').bind(signCount, now(), stored.id).run();
    user = await c.db.prepare('SELECT * FROM users WHERE id = ?1').bind(stored.user_id).first();
    if (!user) throw new HttpError(401, 'unknown_credential');
  } else {
    const data = JSON.parse(ch.data);
    const reg = await verifyRegistration({ credential: cred, challenge: ch.challenge, origin: c.origin, rpId: c.rpId });
    if (await c.db.prepare('SELECT 1 FROM credentials WHERE id = ?1').bind(reg.credId).first()) throw new HttpError(409, 'credential_exists');
    const t = now();
    const credStmt = c.db.prepare('INSERT INTO credentials (id, user_id, alg, jwk, sign_count, created, last_used) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)')
      .bind(reg.credId, data.userId, reg.alg, JSON.stringify(reg.jwk), reg.signCount, t);
    if (ch.kind === 'add') {
      if (!c.user || c.user.id !== data.userId) throw new HttpError(401, 'auth_required');
      await credStmt.run();
      return out(c, { user: meUser(c.user, c.env), added: true });
    }
    try {
      await c.db.batch([
        c.db.prepare('INSERT INTO users (id, handle, name, avatar, color, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
          .bind(data.userId, data.handle, data.name, randomOf(AVATARS), crypto.getRandomValues(new Uint8Array(1))[0] % 12, t),
        credStmt,
      ]);
    } catch (e) {
      if (isUnique(e)) throw new HttpError(409, 'handle_taken'); // ник успели занять, пока подтверждали Face ID
      throw e;
    }
    user = await c.db.prepare('SELECT * FROM users WHERE id = ?1').bind(data.userId).first();
  }
  const token = rid(32);
  await c.db.prepare('INSERT INTO sessions (id, user_id, created, expires) VALUES (?1, ?2, ?3, ?4)')
    .bind(await hashHex(token), user.id, now(), now() + SESSION_DAYS * DAY).run();
  c.setCookie = sessionCookie(token, SESSION_DAYS * DAY);
  return out(c, { user: meUser(user, c.env) });
}

async function logout(c) {
  if (c.sid) await c.db.prepare('DELETE FROM sessions WHERE id = ?1').bind(c.sid).run();
  c.setCookie = sessionCookie('', 0);
  return out(c, { ok: true });
}

// ---------------- Профиль ----------------
async function getMe(c) {
  requireUser(c);
  const keys = await c.db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?1').bind(c.user.id).first();
  return out(c, { user: { ...meUser(c.user, c.env), passkeys: keys?.n || 0 } });
}

async function updateMe(c) {
  requireUser(c);
  const b = await readBody(c);
  const u = { ...c.user };
  if ('name' in b) u.name = text(b.name, { min: 1, max: 40 });
  if ('bio' in b) u.bio = text(b.bio, { max: 300, multiline: true });
  if ('avatar' in b) { if (!AVATARS.includes(b.avatar)) throw new HttpError(400, 'bad_avatar'); u.avatar = b.avatar; }
  if ('color' in b) { const n = Number(b.color); if (!Number.isInteger(n) || n < 0 || n > 11) throw new HttpError(400, 'bad_input'); u.color = n; }
  if ('handle' in b && String(b.handle).toLowerCase().replace(/^@/, '') !== u.handle) {
    u.handle = cleanHandle(b.handle);
    if (await c.db.prepare('SELECT 1 FROM users WHERE handle = ?1').bind(u.handle).first()) throw new HttpError(409, 'handle_taken');
  }
  try {
    await c.db.prepare('UPDATE users SET name = ?1, bio = ?2, avatar = ?3, color = ?4, handle = ?5 WHERE id = ?6')
      .bind(u.name, u.bio, u.avatar, u.color, u.handle, u.id).run();
  } catch (e) { if (isUnique(e)) throw new HttpError(409, 'handle_taken'); throw e; }
  return out(c, { user: meUser(u, c.env) });
}

/** Удаление профиля вместе с книгами, лайками, облаком и ключами */
async function deleteMe(c) {
  requireUser(c);
  const id = c.user.id;
  const mine = 'SELECT id FROM books WHERE owner = ?1';
  await c.db.batch([
    c.db.prepare(`UPDATE books SET likes = MAX(0, likes - 1) WHERE id IN (SELECT book_id FROM likes WHERE user_id = ?1) AND owner != ?1`).bind(id),
    ...['blobs', 'likes', 'reports', 'library', 'progress'].map((tbl) => c.db.prepare(`DELETE FROM ${tbl} WHERE book_id IN (${mine})`).bind(id)),
    c.db.prepare('DELETE FROM books WHERE owner = ?1').bind(id),
    ...['likes', 'library', 'progress', 'credentials', 'sessions', 'user_stats'].map((tbl) => c.db.prepare(`DELETE FROM ${tbl} WHERE user_id = ?1`).bind(id)),
    c.db.prepare('DELETE FROM users WHERE id = ?1').bind(id),
  ]);
  c.setCookie = sessionCookie('', 0);
  return out(c, { ok: true });
}

async function getUser(c, handle) {
  const u = await c.db.prepare('SELECT * FROM users WHERE handle = ?1').bind(handle.toLowerCase()).first();
  if (!u) throw new HttpError(404, 'not_found');
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.owner = ?1 AND b.visibility = 'public' AND b.status = 'ok' ORDER BY b.created DESC LIMIT 300`).bind(u.id).all()).results;
  const stats = rows.reduce((s, r) => ({ books: s.books + 1, likes: s.likes + r.likes, downloads: s.downloads + r.downloads }), { books: 0, likes: 0, downloads: 0 });
  return out(c, { user: pubUser(u), books: rows.map(bookOut), stats, own: c.user?.id === u.id });
}

// ---------------- Книги ----------------
async function listBooks(c) {
  // Гостям (без входа) каталог отдаётся из кэша Cloudflare на 30 секунд — меньше чтений базы при наплыве
  const edge = !c.user && !c.setCookie && typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const key = edge ? new Request(c.url.toString(), { method: 'GET' }) : null;
  if (edge) {
    const hit = await edge.match(key).catch(() => null);
    if (hit) return hit;
  }
  const res = await listBooksFresh(c);
  if (edge && res.ok) {
    const copy = new Response(res.clone().body, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30', 'X-Content-Type-Options': 'nosniff' } });
    const p = edge.put(key, copy).catch(() => {});
    if (c.ctx?.waitUntil) c.ctx.waitUntil(p);
  }
  return res;
}

async function listBooksFresh(c) {
  const q = c.url.searchParams;
  const sort = q.get('sort') === 'top' ? 'top' : 'new';
  const offset = clampInt(q.get('offset') || 0, 0, MAX_LIST_OFFSET);
  const term = text(q.get('q') || '', { max: 80 }).toLowerCase();
  const args = [];
  let where = "b.visibility = 'public' AND b.status = 'ok'";
  if (term) {
    args.push('%' + term.replace(/[\\%_]/g, (m) => '\\' + m) + '%');
    where += ` AND b.search LIKE ?${args.length} ESCAPE '\\'`;
  }
  const order = sort === 'top' ? 'b.likes DESC, b.downloads DESC, b.created DESC' : 'b.created DESC';
  args.push(31, offset);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE ${where} ORDER BY ${order} LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  return out(c, { books: rows.slice(0, 30).map(bookOut), next: rows.length > 30 && offset + 30 <= MAX_LIST_OFFSET ? offset + 30 : null });
}

async function uploadBook(c) {
  requireUser(c);
  await limit(c, 'up:' + c.user.id, 60, DAY);
  let meta;
  try { meta = JSON.parse(new TextDecoder().decode(b64u.dec(c.request.headers.get('X-Fixa-Meta') || ''))); } catch { throw new HttpError(400, 'bad_meta'); }
  if (!meta || typeof meta !== 'object') throw new HttpError(400, 'bad_meta');
  const title = text(meta.title, { min: 1, max: 200 });
  const author = text(meta.author, { max: 120 });
  const description = text(meta.description, { max: 2000, multiline: true });
  const lang = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(meta.lang || '') ? meta.lang.toLowerCase() : '';
  const words = clampInt(meta.words, 0, 5e7);
  const visibility = meta.visibility === 'public' ? 'public' : 'private';
  if (Number(c.request.headers.get('Content-Length') || 0) > MAX_BOOK) throw new HttpError(413, 'too_large');
  const data = new Uint8Array(await c.request.arrayBuffer());
  if (data.length > MAX_BOOK) throw new HttpError(413, 'too_large');
  // Только сжатый gzip текст книги в нашем формате — сервер не принимает произвольные файлы
  if (!isGzip(data) || !/^\{"v":\d+,"title":"/.test(await gzipStart(data))) throw new HttpError(400, 'bad_content');
  if (c.user.storage + data.length > quota(c.env)) throw new HttpError(413, 'quota');
  await limit(c, 'upb:' + c.ip, MAX_IP_UPLOAD, DAY, false, data.length);
  await checkCapacity(c, data.length);
  const id = rid(9), t = now();
  const chunks = Math.ceil(data.length / CHUNK);
  const stmts = [c.db.prepare('INSERT INTO books (id, owner, title, author, description, lang, words, size, chunks, visibility, search, created, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)')
    .bind(id, c.user.id, title, author, description, lang, words, data.length, chunks, visibility, `${title} ${author}`.toLowerCase(), t)];
  for (let i = 0; i < chunks; i++) {
    stmts.push(c.db.prepare('INSERT INTO blobs (book_id, idx, data) VALUES (?1, ?2, ?3)').bind(id, i, data.slice(i * CHUNK, (i + 1) * CHUNK).buffer));
  }
  stmts.push(c.db.prepare('INSERT OR IGNORE INTO library (user_id, book_id, added) VALUES (?1, ?2, ?3)').bind(c.user.id, id, t));
  stmts.push(c.db.prepare('UPDATE users SET storage = storage + ?1 WHERE id = ?2').bind(data.length, c.user.id));
  await c.db.batch(stmts);
  return out(c, { book: bookOut(await bookRow(c, id)) }, 201);
}

async function getBook(c, id) {
  const b = await bookRow(c, id);
  if (!canRead(c, b)) throw new HttpError(404, 'not_found');
  let liked = false, saved = false;
  if (c.user) {
    liked = !!(await c.db.prepare('SELECT 1 FROM likes WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id).first());
    saved = !!(await c.db.prepare('SELECT 1 FROM library WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id).first());
  }
  const own = c.user?.id === b.owner;
  const book = bookOut(b);
  if (own || c.user?.is_admin) book.reports = b.reports;
  return out(c, { book, liked, saved, own, canModerate: !!c.user?.is_admin });
}

async function bookContent(c, id) {
  const b = await c.db.prepare('SELECT id, owner, visibility, status, chunks FROM books WHERE id = ?1').bind(id).first();
  if (!canRead(c, b)) throw new HttpError(404, 'not_found');
  const rows = (await c.db.prepare('SELECT data FROM blobs WHERE book_id = ?1 ORDER BY idx').bind(id).all()).results;
  if (rows.length !== b.chunks) throw new HttpError(500, 'broken_book');
  const data = concatBytes(rows.map((r) => bytesOf(r.data)));
  // Скачивания считаем не чаще раза в 6 часов с одного адреса
  if (b.visibility === 'public' && c.user?.id !== b.owner && await limit(c, `dl:${c.ip}:${id}`, 1, 6 * 3600, true)) {
    await background(c, c.db.prepare('UPDATE books SET downloads = downloads + 1 WHERE id = ?1').bind(id).run());
  }
  const headers = { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename="book.json.gz"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (c.setCookie) headers['Set-Cookie'] = c.setCookie;
  return new Response(data, { headers });
}

async function patchBook(c, id) {
  requireUser(c);
  const b = await bookRow(c, id);
  if (!b || b.status === 'removed' || (b.owner !== c.user.id && !c.user.is_admin)) throw new HttpError(404, 'not_found');
  const body = await readBody(c, 8192);
  const title = 'title' in body ? text(body.title, { min: 1, max: 200 }) : b.title;
  const author = 'author' in body ? text(body.author, { max: 120 }) : b.author;
  const description = 'description' in body ? text(body.description, { max: 2000, multiline: true }) : b.description;
  const visibility = 'visibility' in body ? (body.visibility === 'public' ? 'public' : 'private') : b.visibility;
  await c.db.prepare('UPDATE books SET title = ?1, author = ?2, description = ?3, visibility = ?4, search = ?5, updated = ?6 WHERE id = ?7')
    .bind(title, author, description, visibility, `${title} ${author}`.toLowerCase(), now(), id).run();
  return out(c, { book: bookOut(await bookRow(c, id)) });
}

async function deleteBook(c, id) {
  requireUser(c);
  const b = await c.db.prepare('SELECT id, owner, size FROM books WHERE id = ?1').bind(id).first();
  if (!b || (b.owner !== c.user.id && !c.user.is_admin)) throw new HttpError(404, 'not_found');
  await c.db.batch([...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(b.size, b.owner)]);
  return out(c, { ok: true });
}

async function likeBook(c, id) {
  requireUser(c);
  await limit(c, 'like:' + c.user.id, 500, DAY);
  if (!canRead(c, await bookRow(c, id))) throw new HttpError(404, 'not_found');
  const on = !!(await readBody(c)).on;
  const r = on
    ? await c.db.prepare('INSERT OR IGNORE INTO likes (user_id, book_id, created) VALUES (?1, ?2, ?3)').bind(c.user.id, id, now()).run()
    : await c.db.prepare('DELETE FROM likes WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id).run();
  if (r.meta?.changes) await c.db.prepare(`UPDATE books SET likes = MAX(0, likes ${on ? '+' : '-'} 1) WHERE id = ?1`).bind(id).run();
  const row = await c.db.prepare('SELECT likes FROM books WHERE id = ?1').bind(id).first();
  return out(c, { liked: on, likes: row?.likes ?? 0 });
}

async function reportBook(c, id) {
  await limit(c, 'rep:' + c.ip, 20, DAY);
  const b = await c.db.prepare('SELECT id, status FROM books WHERE id = ?1').bind(id).first();
  if (!b || b.status === 'removed') throw new HttpError(404, 'not_found');
  const body = await readBody(c, 8192);
  const reason = REASONS.includes(body.reason) ? body.reason : 'other';
  const details = text(body.details, { max: 1000, multiline: true });
  const reporter = c.user ? 'u:' + c.user.id : 'ip:' + c.ip;
  const r = await c.db.prepare('INSERT OR IGNORE INTO reports (book_id, reporter, reason, details, created) VALUES (?1, ?2, ?3, ?4, ?5)').bind(id, reporter, reason, details, now()).run();
  if (r.meta?.changes) {
    await c.db.prepare("UPDATE books SET reports = reports + 1, status = CASE WHEN status = 'ok' AND reports + 1 >= ?2 THEN 'hidden' ELSE status END WHERE id = ?1").bind(id, REPORTS_TO_HIDE).run();
  }
  return out(c, { ok: true });
}

async function saveToLibrary(c, id) {
  requireUser(c);
  if (!canRead(c, await bookRow(c, id))) throw new HttpError(404, 'not_found');
  await c.db.prepare('INSERT OR IGNORE INTO library (user_id, book_id, added) VALUES (?1, ?2, ?3)').bind(c.user.id, id, now()).run();
  return out(c, { ok: true });
}

// ---------------- Статистика и достижения профиля ----------------
// Хранится как есть (JSON), объединяет клиент: берёт большее по дням и все достижения
async function getStats(c) {
  requireUser(c);
  const row = await c.db.prepare('SELECT data, updated FROM user_stats WHERE user_id = ?1').bind(c.user.id).first();
  let stats = null;
  try { stats = row ? JSON.parse(row.data) : null; } catch {}
  return out(c, { stats, updated: row?.updated || 0 });
}

async function putStats(c) {
  requireUser(c);
  await limit(c, 'st:' + c.user.id, 300, DAY);
  const body = await readBody(c, 256 * 1024);
  const s = body.stats;
  if (!s || typeof s !== 'object' || Array.isArray(s) || !s.days || typeof s.days !== 'object') throw new HttpError(400, 'bad_input');
  const data = JSON.stringify(s);
  if (data.length > 256 * 1024) throw new HttpError(413, 'too_large');
  const t = now();
  await c.db.prepare('INSERT INTO user_stats (user_id, data, updated) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET data = ?2, updated = ?3').bind(c.user.id, data, t).run();
  return out(c, { ok: true, updated: t });
}

// ---------------- Облачная библиотека ----------------
async function myLibrary(c) {
  requireUser(c);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS}, l.added, p.pos AS p_pos, p.pct AS p_pct, p.updated AS p_updated FROM library l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = b.owner LEFT JOIN progress p ON p.user_id = l.user_id AND p.book_id = l.book_id WHERE l.user_id = ?1 AND b.status != 'removed' AND (b.owner = ?1 OR (b.visibility = 'public' AND b.status = 'ok')) ORDER BY l.added DESC LIMIT 3000`).bind(c.user.id).all()).results;
  const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
  return out(c, {
    books: rows.map((r) => ({ ...bookOut(r), added: r.added, progress: r.p_updated ? { pos: parse(r.p_pos), pct: r.p_pct, updated: r.p_updated } : null })),
    storage: c.user.storage, quota: quota(c.env),
  });
}

async function removeFromLibrary(c, id) {
  requireUser(c);
  await c.db.batch([
    c.db.prepare('DELETE FROM library WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id),
    c.db.prepare('DELETE FROM progress WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id),
  ]);
  // Своя личная копия больше нигде не нужна — освобождаем место
  const b = await c.db.prepare('SELECT owner, visibility, size FROM books WHERE id = ?1').bind(id).first();
  if (b && b.owner === c.user.id && b.visibility === 'private') {
    await c.db.batch([...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(b.size, c.user.id)]);
  }
  return out(c, { ok: true });
}

async function putProgress(c) {
  requireUser(c);
  await limit(c, 'prog:' + c.user.id, 600, 3600);
  const b = await readBody(c, 64 * 1024);
  const items = Array.isArray(b.items) ? b.items.slice(0, 100) : [];
  const stmts = [];
  for (const it of items) {
    if (typeof it?.id !== 'string' || !/^[\w-]{6,32}$/.test(it.id)) continue;
    const pos = JSON.stringify({ ch: clampInt(it.pos?.ch, 0, 1e6), p: clampInt(it.pos?.p, 0, 1e7) });
    const pct = Math.max(0, Math.min(1, Number(it.pct) || 0));
    stmts.push(c.db.prepare('INSERT INTO progress (user_id, book_id, pos, pct, updated) SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM library WHERE user_id = ?1 AND book_id = ?2) ON CONFLICT(user_id, book_id) DO UPDATE SET pos = excluded.pos, pct = excluded.pct, updated = excluded.updated WHERE excluded.updated > progress.updated')
      .bind(c.user.id, it.id, pos, pct, clampInt(it.updated, 0, 1e13)));
  }
  if (stmts.length) {
    await limit(c, 'progw:' + c.user.id, 3000, DAY, false, stmts.length); // строки записи в день
    await c.db.batch(stmts);
  }
  return out(c, { ok: true, count: stmts.length });
}

// ---------------- Модерация ----------------
async function adminClaim(c) {
  requireUser(c);
  await limit(c, 'adm:' + c.ip, 10, 3600);
  await limit(c, 'admu:' + c.user.id, 10, DAY);
  const { token } = await readBody(c);
  if (!c.env.ADMIN_TOKEN || typeof token !== 'string') throw new HttpError(403, 'forbidden');
  const [a, b] = await Promise.all([sha256(token), sha256(String(c.env.ADMIN_TOKEN))]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  if (d) throw new HttpError(403, 'forbidden');
  await c.db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?1').bind(c.user.id).run();
  return out(c, { user: meUser({ ...c.user, is_admin: 1 }, c.env) });
}

async function adminQueue(c) {
  requireAdmin(c);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS}, (SELECT group_concat(reason) FROM reports r WHERE r.book_id = b.id) AS reasons FROM books b JOIN users u ON u.id = b.owner WHERE b.status != 'removed' AND (b.reports > 0 OR b.status = 'hidden') ORDER BY (b.status = 'hidden') DESC, b.reports DESC LIMIT 200`).all()).results;
  return out(c, { books: rows.map((r) => ({ ...bookOut(r), reports: r.reports, reasons: [...new Set((r.reasons || '').split(',').filter(Boolean))] })) });
}

async function adminAction(c, id) {
  requireAdmin(c);
  const { action } = await readBody(c);
  const b = await c.db.prepare('SELECT id, owner, size FROM books WHERE id = ?1').bind(id).first();
  if (!b) throw new HttpError(404, 'not_found');
  if (action === 'restore') {
    await c.db.batch([
      c.db.prepare("UPDATE books SET status = 'ok', reports = 0 WHERE id = ?1").bind(id),
      c.db.prepare('DELETE FROM reports WHERE book_id = ?1').bind(id),
    ]);
  } else if (action === 'remove') {
    await c.db.batch([...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(b.size, b.owner)]);
  } else throw new HttpError(400, 'bad_action');
  return out(c, { ok: true });
}

const status = (c) => out(c, { ok: true, user: c.user ? meUser(c.user, c.env) : null });

// ---------------- Перенос библиотеки на новый адрес сайта ----------------
// Старый адрес загружает резервную копию и получает код; новый адрес по коду скачивает её
// и (если человек был в профиле) получает вход в тот же профиль. Код живёт 24 часа.
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => CODE_ABC[b % 32]).join('');
const cleanCode = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function createTransfer(c) {
  // Перенос нужен только со старых адресов на основной
  if (c.url.hostname === (c.env.HOME_HOST || 'fixareading.com')) throw new HttpError(403, 'forbidden');
  await limit(c, 'tr:' + c.ip, 4, 3600);
  if (Number(c.request.headers.get('Content-Length') || 0) > MAX_TRANSFER) throw new HttpError(413, 'too_large');
  const data = new Uint8Array(await c.request.arrayBuffer());
  if (data.length > MAX_TRANSFER) throw new HttpError(413, 'too_large');
  if (!isGzip(data) || !(await gzipStart(data, 16)).startsWith('{"app":"fixa"')) throw new HttpError(400, 'bad_content');
  await limit(c, 'upb:' + c.ip, MAX_IP_UPLOAD, DAY, false, data.length);
  await cleanup(c.db);
  await checkCapacity(c, data.length);
  const code = newCode(), id = await hashHex('transfer:' + code), t = now();
  const chunks = Math.ceil(data.length / CHUNK);
  await c.db.prepare('INSERT INTO transfers (id, user_id, size, chunks, created, expires) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, c.user?.id || null, data.length, chunks, t, t + TRANSFER_HOURS * 3600).run();
  for (let i = 0; i < chunks; i += 8) {
    const stmts = [];
    for (let j = i; j < Math.min(chunks, i + 8); j++) {
      stmts.push(c.db.prepare('INSERT INTO transfer_blobs (tid, idx, data) VALUES (?1, ?2, ?3)').bind(id, j, data.slice(j * CHUNK, (j + 1) * CHUNK).buffer));
    }
    await c.db.batch(stmts);
  }
  return out(c, { code, expires: t + TRANSFER_HOURS * 3600, withProfile: !!c.user }, 201);
}

async function findTransfer(c) {
  const body = await readBody(c, 1024);
  const code = cleanCode(body.code);
  if (code.length !== 10) throw new HttpError(400, 'bad_code');
  const id = await hashHex('transfer:' + code);
  const tr = await c.db.prepare('SELECT * FROM transfers WHERE id = ?1 AND expires > ?2').bind(id, now()).first();
  if (!tr) {
    await limit(c, 'trc:' + c.ip, 20, 3600); // перебор кодов
    throw new HttpError(404, 'bad_code');
  }
  return tr;
}

async function claimTransfer(c) {
  const tr = await findTransfer(c);
  const rows = (await c.db.prepare('SELECT data FROM transfer_blobs WHERE tid = ?1 ORDER BY idx').bind(tr.id).all()).results;
  if (rows.length !== tr.chunks) throw new HttpError(500, 'broken_transfer');
  const headers = { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  // Вход в тот же профиль выдаётся один раз
  if (tr.user_id && await c.db.prepare('SELECT 1 FROM users WHERE id = ?1').bind(tr.user_id).first()) {
    const token = rid(32);
    await c.db.batch([
      c.db.prepare('INSERT INTO sessions (id, user_id, created, expires) VALUES (?1, ?2, ?3, ?4)').bind(await hashHex(token), tr.user_id, now(), now() + SESSION_DAYS * DAY),
      c.db.prepare('UPDATE transfers SET user_id = NULL WHERE id = ?1').bind(tr.id),
    ]);
    headers['Set-Cookie'] = sessionCookie(token, SESSION_DAYS * DAY);
    headers['X-Fixa-Session'] = '1';
  } else if (c.setCookie) headers['Set-Cookie'] = c.setCookie;
  return new Response(concatBytes(rows.map((r) => bytesOf(r.data))), { headers });
}

async function finishTransfer(c) {
  const tr = await findTransfer(c);
  await c.db.batch([
    c.db.prepare('DELETE FROM transfer_blobs WHERE tid = ?1').bind(tr.id),
    c.db.prepare('DELETE FROM transfers WHERE id = ?1').bind(tr.id),
  ]);
  return out(c, { ok: true });
}

async function cleanup(db) {
  const t = now();
  await db.batch(['challenges', 'sessions'].map((tbl) => db.prepare(`DELETE FROM ${tbl} WHERE expires < ?1`).bind(t))
    .concat(db.prepare('DELETE FROM rl WHERE reset < ?1').bind(t))
    .concat(db.prepare('DELETE FROM transfer_blobs WHERE tid IN (SELECT id FROM transfers WHERE expires < ?1)').bind(t))
    .concat(db.prepare('DELETE FROM transfers WHERE expires < ?1').bind(t)));
}

const ID = '([\\w-]{6,32})';
const ROUTES = [
  ['GET', /^\/api\/portal\/status$/, status],
  ['POST', /^\/api\/auth\/options$/, authOptions],
  ['POST', /^\/api\/auth\/verify$/, authVerify],
  ['POST', /^\/api\/auth\/logout$/, logout],
  ['GET', /^\/api\/me$/, getMe],
  ['PATCH', /^\/api\/me$/, updateMe],
  ['DELETE', /^\/api\/me$/, deleteMe],
  ['GET', /^\/api\/me\/library$/, myLibrary],
  ['DELETE', new RegExp(`^/api/me/library/${ID}$`), removeFromLibrary],
  ['PUT', /^\/api\/me\/progress$/, putProgress],
  ['GET', /^\/api\/me\/stats$/, getStats],
  ['PUT', /^\/api\/me\/stats$/, putStats],
  ['GET', /^\/api\/users\/([A-Za-z0-9_]{3,20})$/, getUser],
  ['GET', /^\/api\/books$/, listBooks],
  ['POST', /^\/api\/books$/, uploadBook],
  ['GET', new RegExp(`^/api/books/${ID}$`), getBook],
  ['PATCH', new RegExp(`^/api/books/${ID}$`), patchBook],
  ['DELETE', new RegExp(`^/api/books/${ID}$`), deleteBook],
  ['GET', new RegExp(`^/api/books/${ID}/content$`), bookContent],
  ['POST', new RegExp(`^/api/books/${ID}/like$`), likeBook],
  ['POST', new RegExp(`^/api/books/${ID}/report$`), reportBook],
  ['POST', new RegExp(`^/api/books/${ID}/save$`), saveToLibrary],
  ['POST', /^\/api\/transfer$/, createTransfer],
  ['POST', /^\/api\/transfer\/claim$/, claimTransfer],
  ['POST', /^\/api\/transfer\/done$/, finishTransfer],
  ['POST', /^\/api\/admin\/claim$/, adminClaim],
  ['GET', /^\/api\/admin\/queue$/, adminQueue],
  ['POST', new RegExp(`^/api/admin/books/${ID}$`), adminAction],
];

// Соль для хэшей IP: из секрета IP_SALT или случайная, созданная один раз и сохранённая в базе
const salts = new WeakMap();
function ipSalt(env) {
  if (env.IP_SALT) return Promise.resolve(env.IP_SALT);
  let p = salts.get(env.DB);
  if (!p) {
    p = (async () => {
      await env.DB.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?1, ?2)').bind('ip_salt', rid(24)).run();
      return (await env.DB.prepare('SELECT v FROM meta WHERE k = ?1').bind('ip_salt').first()).v;
    })();
    p.catch(() => salts.delete(env.DB));
    salts.set(env.DB, p);
  }
  return p;
}
const ipHash = async (env, request) => (await hashHex((await ipSalt(env)) + (request.headers.get('CF-Connecting-IP') || 'local'))).slice(0, 24);

// Грубая защита от потока запросов с одного адреса — до обращения к базе (в пределах одного инстанса)
const floods = new Map();
function flooded(request, max = 240) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const t = Date.now();
  let f = floods.get(ip);
  if (!f || t - f.t > 60000) { f = { n: 0, t }; floods.set(ip, f); }
  if (floods.size > 20000) floods.clear();
  return ++f.n > max;
}

/** Лимит для импорта по ссылке (functions/api/fetch.js): 60 страниц в час с одного адреса */
export async function guardFetch(request, env) {
  if (flooded(request, 30)) throw new HttpError(429, 'rate_limited');
  if (!env.DB) return;
  await ensureSchema(env.DB);
  await limit({ db: env.DB }, 'fetch:' + await ipHash(env, request), 60, 3600);
}

export async function handlePortal(request, env, ctx) {
  const url = new URL(request.url);
  let route = null, args = [];
  for (const [method, re, fn] of ROUTES) {
    const m = re.exec(url.pathname);
    if (m && method === request.method) { route = fn; args = m.slice(1); break; }
  }
  const c = { request, env, url, ctx, db: env.DB, user: null, sid: null, setCookie: null };
  try {
    if (!route) throw new HttpError(404, 'not_found');
    if (flooded(request)) throw new HttpError(429, 'rate_limited');
    if (!env.DB) throw new HttpError(503, 'portal_unavailable');
    await ensureSchema(env.DB);
    c.origin = env.ORIGIN || url.origin;
    c.rpId = env.RP_ID || url.hostname;
    c.ip = await ipHash(env, request);
    if (request.method !== 'GET') {
      // Защита от CSRF: свой заголовок (чужой сайт не может его поставить без CORS) и тот же Origin
      if (request.headers.get('X-Fixa') !== '1') throw new HttpError(403, 'csrf');
      const origin = request.headers.get('Origin');
      if (origin && origin !== c.origin) throw new HttpError(403, 'origin');
    }
    const token = getCookie(request, 'fx_s');
    if (token && /^[\w-]{30,60}$/.test(token)) {
      const sid = await hashHex(token);
      const row = await env.DB.prepare('SELECT u.*, s.expires AS s_exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?1 AND s.expires > ?2').bind(sid, now()).first();
      if (row) {
        c.user = row; c.sid = sid;
        if (row.s_exp - now() < (SESSION_DAYS - 180) * DAY) {
          await env.DB.prepare('UPDATE sessions SET expires = ?1 WHERE id = ?2').bind(now() + SESSION_DAYS * DAY, sid).run();
          c.setCookie = sessionCookie(token, SESSION_DAYS * DAY);
        }
      }
    }
    const res = await route(c, ...args);
    if (Math.random() < 0.02) await background(c, cleanup(env.DB));
    return res;
  } catch (e) {
    if (e instanceof HttpError) return out(c, { error: e.code }, e.status);
    if (e instanceof AuthError) return out(c, { error: 'auth_failed', detail: e.message }, 400);
    console.error('portal error', e);
    return out(c, { error: 'server_error' }, 500);
  }
}
