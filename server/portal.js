// API портала Fixa: профили по passkey, публикация и скачивание книг, облачная библиотека,
// лайки, жалобы и модерация. Хранилище — Cloudflare D1 (книги лежат сжатыми кусками в таблице blobs).
import { ensureSchema } from './schema.js';
import { b64u, sha256, verifyRegistration, verifyAssertion, AuthError } from './webauthn.js';
import {
  DAY, SESSION_DAYS, MAX_BOOK, CHUNK, REPORTS_TO_HIDE, MAX_TRANSFER, TRANSFER_HOURS, CODE_ABC, REASONS, RESERVED, AVATARS, HttpError, now, rid, hex, hashHex, quota, storageCap, MAX_IP_UPLOAD, MAX_LIST_OFFSET, clampInt, randomOf, bytesOf, concatBytes, out, CTRL, text, cleanHandle, getCookie, sessionCookie, readBody, limit, checkCapacity, gzipStart, isGzip, requireUser, requireAdmin, background, pubUser, meUser, BOOK_COLS, bookOut, bookRow, canRead, deleteBookStmts, isUnique, FOREVER, isStaff, requireMod, requireActive, deleteUserStmts, getSite, publicSite, isBlocked, logEvent, bump, visit, flushMeters, uaLabel, countryOf, dayOf, cleanup, GENRES, likePattern, bookBytes, imageInfo, coverOk, MAX_COVER_S, MAX_COVER_L,
} from './core.js';
export { HttpError, AVATARS };
import { socialRoutes, unreadNotes } from './social.js';
import { adminRoutes } from './admin.js';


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
    if (!c.site.signups || c.site.readonly) throw new HttpError(403, 'signups_closed');
    await limit(c, 'reg:' + c.ip, 10, 3600);
    // Общий потолок регистраций в час (настройка модератора) — против волн ботов
    if (c.site.signupCap > 0 && !(await limit(c, 'regall', c.site.signupCap, 3600, true))) throw new HttpError(403, 'signups_closed');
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
      return out(c, { user: meUser(c.user, c), added: true });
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
    bump(c.db, 'reg');
  }
  const ses = await newSession(c, user.id);
  await c.db.batch([ses.stmt, c.db.prepare('UPDATE users SET last_seen = ?1 WHERE id = ?2').bind(now(), user.id)]);
  c.setCookie = sessionCookie(ses.token, SESSION_DAYS * DAY);
  await logEvent(c, ch.kind === 'login' ? 'login' : 'signup', { actor: user.id, info: '@' + user.handle });
  return out(c, { user: meUser(user, c) });
}

/** Новая сессия: в базе — только хэш токена, грубая метка устройства, страна и хэш адреса */
async function newSession(c, userId) {
  const token = rid(32), t = now();
  const stmt = c.db.prepare('INSERT INTO sessions (id, user_id, created, expires, last_seen, ua, country, ip) VALUES (?1, ?2, ?3, ?4, ?3, ?5, ?6, ?7)')
    .bind(await hashHex(token), userId, t, t + SESSION_DAYS * DAY, uaLabel(c.request), countryOf(c.request), c.ip);
  return { token, stmt };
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
  return out(c, { user: { ...meUser(c.user, c), passkeys: keys?.n || 0 } });
}

async function updateMe(c) {
  requireActive(c);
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
  return out(c, { user: meUser(u, c) });
}

/** Удаление профиля вместе с книгами, лайками, облаком и ключами */
async function deleteMe(c) {
  requireUser(c);
  await c.db.batch(deleteUserStmts(c.db, c.user.id));
  await logEvent(c, 'account_delete', { actor: '', info: '@' + c.user.handle });
  c.setCookie = sessionCookie('', 0);
  return out(c, { ok: true });
}

async function getUser(c, handle) {
  const u = await c.db.prepare('SELECT * FROM users WHERE handle = ?1').bind(handle.toLowerCase()).first();
  if (!u) throw new HttpError(404, 'not_found');
  const own = c.user?.id === u.id;
  // Книги заблокированного профиля видит только он сам и модераторы
  const hidden = u.banned > now() && !own && !isStaff(c.user);
  const rows = hidden ? [] : (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.owner = ?1 AND b.visibility = 'public' AND b.status = 'ok' ORDER BY b.created DESC LIMIT 300`).bind(u.id).all()).results;
  const stats = rows.reduce((s, r) => ({ books: s.books + 1, likes: s.likes + r.likes, downloads: s.downloads + r.downloads }), { books: 0, likes: 0, downloads: 0 });
  stats.followers = u.followers || 0;
  const following = c.user && !own ? !!(await c.db.prepare('SELECT 1 FROM follows WHERE user_id = ?1 AND target = ?2').bind(c.user.id, u.id).first()) : false;
  return out(c, { user: { ...pubUser(u), id: isStaff(c.user) ? u.id : undefined }, books: rows.map(bookOut), stats, own, following, canModerate: isStaff(c.user) || undefined });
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

const LIST_FROM = 'FROM books b JOIN users u ON u.id = b.owner';
async function listBooksFresh(c) {
  const q = c.url.searchParams;
  const sort = ['top', 'trend', 'feed'].includes(q.get('sort')) ? q.get('sort') : 'new';
  const offset = clampInt(q.get('offset') || 0, 0, MAX_LIST_OFFSET);
  const term = text(q.get('q') || '', { max: 80 }).toLowerCase();
  const genre = GENRES.includes(q.get('genre')) ? q.get('genre') : '';
  const lang = /^[a-z]{2,3}$/.test(q.get('lang') || '') ? q.get('lang') : '';
  const t = now();
  const args = [t];
  let where = "b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?1";
  const add = (sql, v) => { args.push(v); where += sql.replaceAll('?', '?' + args.length); };
  if (term) add(" AND b.search LIKE ? ESCAPE '\\'", likePattern(term));
  if (genre) add(' AND b.genre = ?', genre);
  if (lang) add(" AND (b.lang = ? OR b.lang LIKE ? || '-%')", lang);
  let from = LIST_FROM, order = 'b.created DESC';
  if (sort === 'top') order = 'b.likes DESC, b.downloads DESC, b.created DESC';
  else if (sort === 'feed') {
    requireUser(c); // подписки — книги авторов, на которых подписан
    add(' AND b.owner IN (SELECT target FROM follows WHERE user_id = ?)', c.user.id);
  } else if (sort === 'trend') {
    // «В тренде»: лайки (×3), комментарии (×2) и добавления в библиотеку (×1) за последние 7 дней
    args.push(t - 7 * DAY);
    const n = args.length;
    from = `FROM (SELECT book_id, SUM(w) AS hot FROM (SELECT book_id, 3 AS w FROM likes WHERE created > ?${n} UNION ALL SELECT book_id, 2 FROM comments WHERE created > ?${n} AND status = 'ok' UNION ALL SELECT book_id, 1 FROM library WHERE added > ?${n}) GROUP BY book_id ORDER BY hot DESC LIMIT 400) hh JOIN books b ON b.id = hh.book_id JOIN users u ON u.id = b.owner`;
    order = 'hh.hot DESC, b.likes DESC, b.created DESC';
  }
  args.push(31, offset);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} ${from} WHERE ${where} ORDER BY ${order} LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  const res = { books: rows.slice(0, 30).map(bookOut), next: rows.length > 30 && offset + 30 <= MAX_LIST_OFFSET ? offset + 30 : null };
  if (!offset) {
    res.site = publicSite(c.site);
    // Первая страница без поиска — с подборкой «Выбор Fixa»
    if (!term && !genre && sort !== 'feed') {
      res.featured = (await c.db.prepare(`SELECT ${BOOK_COLS} ${LIST_FROM} WHERE b.featured > 0 AND b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?1 ${lang ? "AND (b.lang = ?2 OR b.lang LIKE ?2 || '-%')" : ''} ORDER BY b.featured DESC LIMIT 12`).bind(...(lang ? [t, lang] : [t])).all()).results.map(bookOut);
    }
  }
  return out(c, res);
}

/**
 * «Приложение открыто»: раз в сутки с каждого устройства. Хранится только хэш адреса за день
 * (уникальные посетители) и обезличенные счётчики: новое устройство, установлено ли приложение,
 * тип устройства и язык интерфейса — без связи с профилем.
 */
const HELLO_OS = ['ios', 'android', 'desktop'], HELLO_LANG = ['ru', 'uk', 'en'];
async function hello(c) {
  const b = await readBody(c, 512);
  // Сам адрес уже учтён в обработчике запросов (visit); счётчики — не чаще 5 раз в сутки с адреса
  if (await limit(c, 'hi:' + c.ip, 5, DAY, true)) {
    bump(c.db, 'hello');
    if (b.first === true) bump(c.db, 'new');
    if (b.app === true) bump(c.db, 'app');
    if (HELLO_OS.includes(b.os)) bump(c.db, 'os_' + b.os);
    if (HELLO_LANG.includes(b.lang)) bump(c.db, 'lg_' + b.lang);
  }
  return out(c, { ok: true });
}

/** Случайная книга из каталога */
async function randomBook(c) {
  await limit(c, 'rnd:' + c.ip, 120, 3600);
  const lang = /^[a-z]{2,3}$/.test(c.url.searchParams.get('lang') || '') ? c.url.searchParams.get('lang') : '';
  const row = await c.db.prepare(`SELECT b.id ${LIST_FROM} WHERE b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?1 ${lang ? "AND (b.lang = ?2 OR b.lang LIKE ?2 || '-%')" : ''} ORDER BY RANDOM() LIMIT 1`).bind(...(lang ? [now(), lang] : [now()])).first();
  if (!row) throw new HttpError(404, 'not_found');
  return out(c, { id: row.id });
}

/** Публикация в общий каталог: закрыта, открыта или с проверкой модератором */
function publicStatus(c) {
  if (isStaff(c.user)) return 'ok';
  if (c.site.publishing === 'closed') throw new HttpError(403, 'publishing_closed');
  return c.site.publishing === 'review' ? 'pending' : 'ok';
}

async function uploadBook(c) {
  requireActive(c);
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
  const genre = GENRES.includes(meta.genre) ? meta.genre : '';
  const status = visibility === 'public' ? publicStatus(c) : 'ok';
  if (Number(c.request.headers.get('Content-Length') || 0) > MAX_BOOK) throw new HttpError(413, 'too_large');
  const data = new Uint8Array(await c.request.arrayBuffer());
  if (data.length > MAX_BOOK) throw new HttpError(413, 'too_large');
  // Только сжатый gzip текст книги в нашем формате — сервер не принимает произвольные файлы
  if (!isGzip(data) || !/^\{"v":\d+,"title":"/.test(await gzipStart(data))) throw new HttpError(400, 'bad_content');
  if (c.user.storage + data.length > quota(c.env, c.site, c.user)) throw new HttpError(413, 'quota');
  await limit(c, 'upb:' + c.ip, MAX_IP_UPLOAD, DAY, false, data.length);
  await checkCapacity(c, data.length);
  const id = rid(9), t = now();
  const chunks = Math.ceil(data.length / CHUNK);
  const stmts = [c.db.prepare('INSERT INTO books (id, owner, title, author, description, lang, words, size, chunks, visibility, search, created, updated, genre, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13, ?14)')
    .bind(id, c.user.id, title, author, description, lang, words, data.length, chunks, visibility, `${title} ${author}`.toLowerCase(), t, genre, status)];
  for (let i = 0; i < chunks; i++) {
    stmts.push(c.db.prepare('INSERT INTO blobs (book_id, idx, data) VALUES (?1, ?2, ?3)').bind(id, i, data.slice(i * CHUNK, (i + 1) * CHUNK).buffer));
  }
  stmts.push(c.db.prepare('INSERT OR IGNORE INTO library (user_id, book_id, added) VALUES (?1, ?2, ?3)').bind(c.user.id, id, t));
  stmts.push(c.db.prepare('UPDATE users SET storage = storage + ?1 WHERE id = ?2').bind(data.length, c.user.id));
  await c.db.batch(stmts);
  if (visibility === 'public') { bump(c.db, 'pub'); await logEvent(c, 'publish', { target: id, info: title.slice(0, 80) }); }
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
  if (isStaff(c.user)) book.ownerId = b.owner;
  // Ещё книги того же автора публикации
  const more = b.visibility === 'public' ? (await c.db.prepare(`SELECT ${BOOK_COLS} ${LIST_FROM} WHERE b.owner = ?1 AND b.id != ?2 AND b.visibility = 'public' AND b.status = 'ok' ORDER BY b.likes DESC, b.created DESC LIMIT 6`).bind(b.owner, id).all()).results.map(bookOut) : [];
  // Похожие: тот же автор у других людей, затем тот же жанр. Два коротких запроса по индексам, без перебора всего каталога
  const similar = [];
  if (b.visibility === 'public') {
    const pick = (where, arg, order) => c.db.prepare(`SELECT ${BOOK_COLS} ${LIST_FROM} WHERE ${where} AND b.id != ?2 AND b.owner != ?3 AND b.visibility = 'public' AND b.status = 'ok' AND u.banned < ?4 ORDER BY ${order} LIMIT 8`).bind(arg, id, b.owner, now()).all();
    const parts = await Promise.all([
      b.author ? pick('b.author = ?1', b.author, 'b.likes DESC, b.created DESC') : null,
      b.genre ? pick('b.genre = ?1', b.genre, 'b.likes DESC, b.downloads DESC') : null,
    ]);
    const seen = new Set();
    for (const r of parts) for (const x of r?.results || []) if (!seen.has(x.id) && similar.length < 8) { seen.add(x.id); similar.push(bookOut(x)); }
  }
  return out(c, { book, liked, saved, own, more, similar, canModerate: isStaff(c.user), commentsOpen: publicSite(c.site).comments });
}

async function bookContent(c, id) {
  const b = await c.db.prepare('SELECT id, owner, visibility, status, chunks, (SELECT banned FROM users WHERE id = books.owner) AS o_banned FROM books WHERE id = ?1').bind(id).first();
  if (!canRead(c, b)) throw new HttpError(404, 'not_found');
  // Текст личной книги отдаётся только владельцу: модераторам видны лишь название и размер
  if (b.visibility === 'private' && c.user?.id !== b.owner) throw new HttpError(404, 'not_found');
  const rows = (await c.db.prepare('SELECT data FROM blobs WHERE book_id = ?1 ORDER BY idx').bind(id).all()).results;
  if (rows.length !== b.chunks) throw new HttpError(500, 'broken_book');
  const data = concatBytes(rows.map((r) => bytesOf(r.data)));
  // Скачивания считаем не чаще раза в 6 часов с одного адреса
  if (b.visibility === 'public' && c.user?.id !== b.owner && await limit(c, `dl:${c.ip}:${id}`, 1, 6 * 3600, true)) {
    await background(c, c.db.prepare('UPDATE books SET downloads = downloads + 1 WHERE id = ?1').bind(id).run());
    bump(c.db, 'dl');
  }
  const headers = { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename="book.json.gz"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (c.setCookie) headers['Set-Cookie'] = c.setCookie;
  return new Response(data, { headers });
}

// ---------------- Обложки ----------------
// Приложение само уменьшает обложку из файла книги до двух JPEG: маленькой для списков и большой для страницы книги.
// Сервер проверяет формат и размеры по заголовку файла. В ссылке есть версия, поэтому открытую обложку браузер
// хранит в кэше и больше не спрашивает. books.cover: >0 — версия, 0 — нет, -1 — убрал владелец, -2 — убрал модератор.
async function getCover(c, id) {
  const b = await c.db.prepare('SELECT id, owner, visibility, status, cover, (SELECT banned FROM users WHERE id = books.owner) AS o_banned FROM books WHERE id = ?1').bind(id).first();
  if (!(b?.cover > 0) || !canRead(c, b) || (b.visibility === 'private' && c.user?.id !== b.owner)) throw new HttpError(404, 'not_found');
  const small = c.url.searchParams.get('s') === '1';
  const row = await c.db.prepare(`SELECT ${small ? 'small' : 'large'} AS data FROM covers WHERE book_id = ?1`).bind(id).first();
  const data = row ? bytesOf(row.data) : null;
  const info = data && imageInfo(data);
  if (!info) throw new HttpError(404, 'not_found');
  const open = b.visibility === 'public' && b.status === 'ok' && c.url.searchParams.get('v') === String(b.cover);
  return new Response(data, { headers: {
    'Content-Type': info.type,
    'Cache-Control': open ? 'public, max-age=31536000, immutable' : 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    // Только для самого приложения: чужие сайты не могут вставлять обложки к себе и тратить наши запросы
    'Cross-Origin-Resource-Policy': 'same-origin',
  } });
}

async function putCover(c, id) {
  requireActive(c);
  await limit(c, 'cov:' + c.user.id, 200, DAY);
  const b = await c.db.prepare('SELECT id, owner, status, cover, cover_size FROM books WHERE id = ?1').bind(id).first();
  if (!b || b.status === 'removed' || b.owner !== c.user.id) throw new HttpError(404, 'not_found');
  if (b.cover === -2 && !isStaff(c.user)) throw new HttpError(403, 'cover_blocked');
  const max = MAX_COVER_S + MAX_COVER_L;
  if (Number(c.request.headers.get('Content-Length') || 0) > max) throw new HttpError(413, 'too_large');
  const data = new Uint8Array(await c.request.arrayBuffer());
  // Тело — две картинки подряд; X-Fixa-Split — длина первой (маленькой)
  const split = Number(c.request.headers.get('X-Fixa-Split'));
  if (data.length > max) throw new HttpError(413, 'too_large');
  if (!Number.isInteger(split) || split < 32 || data.length - split < 32) throw new HttpError(400, 'bad_image');
  if (split > MAX_COVER_S || data.length - split > MAX_COVER_L) throw new HttpError(413, 'too_large');
  const small = data.slice(0, split), large = data.slice(split);
  if (!coverOk(imageInfo(small)) || !coverOk(imageInfo(large))) throw new HttpError(400, 'bad_image');
  const delta = data.length - (b.cover_size || 0);
  if (delta > 0 && c.user.storage + delta > quota(c.env, c.site, c.user)) throw new HttpError(413, 'quota');
  await limit(c, 'upb:' + c.ip, MAX_IP_UPLOAD, DAY, false, data.length);
  if (delta > 0) await checkCapacity(c, delta);
  const t = now();
  await c.db.batch([
    c.db.prepare('INSERT INTO covers (book_id, small, large, updated) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(book_id) DO UPDATE SET small = ?2, large = ?3, updated = ?4').bind(id, small.buffer, large.buffer, t),
    c.db.prepare('UPDATE books SET cover = MAX(cover + 1, ?2), cover_size = ?3 WHERE id = ?1').bind(id, t, data.length),
    c.db.prepare('UPDATE users SET storage = MAX(0, storage + ?1) WHERE id = ?2').bind(delta, c.user.id),
  ]);
  const row = await c.db.prepare('SELECT cover FROM books WHERE id = ?1').bind(id).first();
  return out(c, { cover: row.cover });
}

async function deleteCover(c, id) {
  requireActive(c);
  const b = await c.db.prepare('SELECT id, owner, title, cover, cover_size FROM books WHERE id = ?1').bind(id).first();
  const mod = !!b && b.owner !== c.user.id && isStaff(c.user);
  if (!b || (b.owner !== c.user.id && !mod)) throw new HttpError(404, 'not_found');
  await c.db.batch([
    c.db.prepare('DELETE FROM covers WHERE book_id = ?1').bind(id),
    c.db.prepare('UPDATE books SET cover = ?2, cover_size = 0 WHERE id = ?1').bind(id, mod ? -2 : -1),
    c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(b.cover_size || 0, b.owner),
  ]);
  if (mod) await logEvent(c, 'mod.cover_remove', { target: b.owner, info: b.title.slice(0, 80) });
  return out(c, { ok: true });
}

async function patchBook(c, id) {
  requireActive(c);
  const b = await bookRow(c, id);
  if (!b || b.status === 'removed' || (b.owner !== c.user.id && !c.user.is_admin)) throw new HttpError(404, 'not_found');
  const body = await readBody(c, 8192);
  const title = 'title' in body ? text(body.title, { min: 1, max: 200 }) : b.title;
  const author = 'author' in body ? text(body.author, { max: 120 }) : b.author;
  const description = 'description' in body ? text(body.description, { max: 2000, multiline: true }) : b.description;
  const visibility = 'visibility' in body ? (body.visibility === 'public' ? 'public' : 'private') : b.visibility;
  const genre = 'genre' in body ? (GENRES.includes(body.genre) ? body.genre : '') : b.genre;
  // Личная книга становится общей — по тем же правилам, что и новая публикация
  const status = visibility === 'public' && b.visibility !== 'public' && b.status === 'ok' ? publicStatus(c) : b.status;
  await c.db.prepare('UPDATE books SET title = ?1, author = ?2, description = ?3, visibility = ?4, search = ?5, updated = ?6, genre = ?8, status = ?9 WHERE id = ?7')
    .bind(title, author, description, visibility, `${title} ${author}`.toLowerCase(), now(), id, genre, status).run();
  if (visibility === 'public' && b.visibility !== 'public') { bump(c.db, 'pub'); await logEvent(c, 'publish', { target: id, info: title.slice(0, 80) }); }
  return out(c, { book: bookOut(await bookRow(c, id)) });
}

async function deleteBook(c, id) {
  requireUser(c);
  const b = await c.db.prepare('SELECT id, owner, size, cover_size, title FROM books WHERE id = ?1').bind(id).first();
  if (!b || (b.owner !== c.user.id && !c.user.is_admin)) throw new HttpError(404, 'not_found');
  const stmts = [...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(bookBytes(b), b.owner)];
  if (b.owner !== c.user.id) stmts.push(c.db.prepare("INSERT INTO notes (user_id, kind, actor, info, created) VALUES (?1, 'removed', '', ?2, ?3)").bind(b.owner, b.title.slice(0, 120), now()));
  await c.db.batch(stmts);
  if (b.owner !== c.user.id) await logEvent(c, 'mod.book_remove', { target: b.owner, info: b.title.slice(0, 80) });
  return out(c, { ok: true });
}

async function likeBook(c, id) {
  requireActive(c);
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
  if (c.user) requireActive(c);
  await limit(c, 'rep:' + c.ip, 20, DAY);
  const b = await c.db.prepare('SELECT id, status FROM books WHERE id = ?1').bind(id).first();
  if (!b || b.status === 'removed') throw new HttpError(404, 'not_found');
  const body = await readBody(c, 8192);
  const reason = REASONS.includes(body.reason) ? body.reason : 'other';
  const details = text(body.details, { max: 1000, multiline: true });
  const reporter = c.user ? 'u:' + c.user.id : 'ip:' + c.ip;
  const r = await c.db.prepare('INSERT OR IGNORE INTO reports (book_id, reporter, reason, details, created, ip) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, reporter, reason, details, now(), c.ip).run();
  if (r.meta?.changes) {
    bump(c.db, 'rep');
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
    storage: c.user.storage, quota: quota(c.env, c.site, c.user),
  });
}

async function removeFromLibrary(c, id) {
  requireUser(c);
  await c.db.batch([
    c.db.prepare('DELETE FROM library WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id),
    c.db.prepare('DELETE FROM progress WHERE user_id = ?1 AND book_id = ?2').bind(c.user.id, id),
  ]);
  // Своя личная копия больше нигде не нужна — освобождаем место
  const b = await c.db.prepare('SELECT owner, visibility, size, cover_size FROM books WHERE id = ?1').bind(id).first();
  if (b && b.owner === c.user.id && b.visibility === 'private') {
    await c.db.batch([...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(bookBytes(b), c.user.id)]);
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
  if (d) { await logEvent(c, 'admin_key_fail'); throw new HttpError(403, 'forbidden'); }
  await c.db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?1').bind(c.user.id).run();
  await logEvent(c, 'mod.role', { target: c.user.id, info: 'admin (key)' });
  return out(c, { user: meUser({ ...c.user, is_admin: 1 }, c) });
}

async function status(c) {
  return out(c, { ok: true, user: c.user ? { ...meUser(c.user, c), unread: await unreadNotes(c) } : null, site: publicSite(c.site) });
}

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
    const ses = await newSession(c, tr.user_id);
    await c.db.batch([ses.stmt, c.db.prepare('UPDATE transfers SET user_id = NULL WHERE id = ?1').bind(tr.id)]);
    headers['Set-Cookie'] = sessionCookie(ses.token, SESSION_DAYS * DAY);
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
  ['GET', /^\/api\/books\/random$/, randomBook],
  ['POST', /^\/api\/hello$/, hello],
  ['POST', /^\/api\/books$/, uploadBook],
  ['GET', new RegExp(`^/api/books/${ID}$`), getBook],
  ['PATCH', new RegExp(`^/api/books/${ID}$`), patchBook],
  ['DELETE', new RegExp(`^/api/books/${ID}$`), deleteBook],
  ['GET', new RegExp(`^/api/books/${ID}/content$`), bookContent],
  ['GET', new RegExp(`^/api/books/${ID}/cover$`), getCover],
  ['PUT', new RegExp(`^/api/books/${ID}/cover$`), putCover],
  ['DELETE', new RegExp(`^/api/books/${ID}/cover$`), deleteCover],
  ['POST', new RegExp(`^/api/books/${ID}/like$`), likeBook],
  ['POST', new RegExp(`^/api/books/${ID}/report$`), reportBook],
  ['POST', new RegExp(`^/api/books/${ID}/save$`), saveToLibrary],
  ['POST', /^\/api\/transfer$/, createTransfer],
  ['POST', /^\/api\/transfer\/claim$/, claimTransfer],
  ['POST', /^\/api\/transfer\/done$/, finishTransfer],
  ['POST', /^\/api\/admin\/claim$/, adminClaim],
  ...socialRoutes,
  ...adminRoutes,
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

// В режиме «только чтение» остаются вход/выход и панель модератора
const READONLY_OK = /^\/api\/(auth\/|admin\/|hello$)/;
const limitLogged = new Map();

export async function handlePortal(request, env, ctx) {
  const url = new URL(request.url);
  let route = null, args = [];
  for (const [method, re, fn] of ROUTES) {
    const m = re.exec(url.pathname);
    if (m && method === request.method) { route = fn; args = m.slice(1); break; }
  }
  const c = { request, env, url, ctx, db: env.DB, user: null, sid: null, setCookie: null, site: null };
  let ready = false;
  try {
    if (!route) throw new HttpError(404, 'not_found');
    if (flooded(request)) throw new HttpError(429, 'rate_limited');
    if (!env.DB) throw new HttpError(503, 'portal_unavailable');
    await ensureSchema(env.DB);
    ready = true;
    c.origin = env.ORIGIN || url.origin;
    c.rpId = env.RP_ID || url.hostname;
    c.ip = await ipHash(env, request);
    c.site = await getSite(env.DB);
    bump(env.DB, 'req');
    visit(env.DB, c.ip); // уникальные адреса за день — «посетители портала»
    if (request.method !== 'GET') {
      // Защита от CSRF: свой заголовок (чужой сайт не может его поставить без CORS) и тот же Origin
      if (request.headers.get('X-Fixa') !== '1') throw new HttpError(403, 'csrf');
      const origin = request.headers.get('Origin');
      if (origin && origin !== c.origin) throw new HttpError(403, 'origin');
    }
    const token = getCookie(request, 'fx_s');
    if (token && /^[\w-]{30,60}$/.test(token)) {
      const sid = await hashHex(token);
      const t = now();
      const row = await env.DB.prepare('SELECT u.*, s.expires AS s_exp, s.last_seen AS s_seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?1 AND s.expires > ?2').bind(sid, t).first();
      if (row) {
        c.user = row; c.sid = sid;
        if (row.s_exp - t < (SESSION_DAYS - 180) * DAY) {
          await env.DB.prepare('UPDATE sessions SET expires = ?1 WHERE id = ?2').bind(t + SESSION_DAYS * DAY, sid).run();
          c.setCookie = sessionCookie(token, SESSION_DAYS * DAY);
        }
        // «Был в сети» обновляется не чаще раза в час — две записи в базу на активного человека в час
        if (t - row.s_seen > 3600) {
          await background(c, env.DB.batch([
            env.DB.prepare('UPDATE sessions SET last_seen = ?1, ip = ?2, country = ?3, ua = ?4 WHERE id = ?5').bind(t, c.ip, countryOf(request), uaLabel(request), sid),
            env.DB.prepare('UPDATE users SET last_seen = ?1 WHERE id = ?2').bind(t, row.id),
          ]));
        }
      }
    }
    if (request.method !== 'GET' && !isStaff(c.user) && url.pathname !== '/api/auth/logout') {
      if (await isBlocked(env.DB, c.ip)) throw new HttpError(403, 'blocked');
      if (c.site.readonly && !READONLY_OK.test(url.pathname)) throw new HttpError(503, 'readonly');
    }
    const res = await route(c, ...args);
    if (Math.random() < 0.02) await background(c, cleanup(env.DB));
    return res;
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.status === 429 && ready) {
        bump(env.DB, 'rl');
        // В журнал — не чаще раза в 10 минут с одного адреса
        if (c.ip && Date.now() - (limitLogged.get(c.ip) || 0) > 600000) {
          if (limitLogged.size > 5000) limitLogged.clear();
          limitLogged.set(c.ip, Date.now());
          await logEvent(c, 'limit', { info: url.pathname.slice(0, 80) });
        }
      }
      return out(c, { error: e.code }, e.status);
    }
    if (e instanceof AuthError) return out(c, { error: 'auth_failed', detail: e.message }, 400);
    console.error('portal error', e);
    if (ready) bump(env.DB, 'err');
    return out(c, { error: 'server_error' }, 500);
  } finally {
    if (ready) await background(c, flushMeters(env.DB));
  }
}
