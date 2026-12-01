// Панель модератора: обзор, очередь жалоб, люди, сессии, книги, комментарии, журнал,
// блокировки адресов и настройки сайта. Модератор (is_admin = 2) работает с контентом и людьми,
// администратор (is_admin = 1) — ещё и с ролями, настройками и удалением профилей.
import {
  DAY, FOREVER, HttpError, now, clampInt, out, text, readBody, requireMod, requireAdmin, isStaff, quota, storageCap,
  BOOK_COLS, bookOut, bookBytes, deleteBookStmts, deleteUserStmts, getSite, saveSite, SITE_DEFAULTS, forgetBlocks, logEvent,
  flushMeters, dayOf, cleanup, likePattern,
} from './core.js';
import { removeCommentStmts } from './social.js';

const PAGE = 30;
const roleOf = (u) => (u.is_admin === 1 ? 'admin' : u.is_admin === 2 ? 'mod' : 'user');
const until = (days) => { const d = clampInt(days, 0, 3650); return d ? now() + d * DAY : FOREVER; };
const like = likePattern;
// LIKE в SQLite не различает регистр только для латиницы — для кириллицы ищем сразу три написания
const cases = (s) => [...new Set([s, s.toLowerCase(), s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()])].map(like);
function anyCase(args, cols, term) {
  const parts = [];
  for (const v of cases(term)) { args.push(v); for (const col of cols) parts.push(`${col} LIKE ?${args.length} ESCAPE '\\'`); }
  return ' AND (' + parts.join(' OR ') + ')';
}
const offsetOf = (c) => clampInt(c.url.searchParams.get('offset') || 0, 0, 100000);
const page = (rows, offset, fn) => ({ items: rows.slice(0, PAGE).map(fn), next: rows.length > PAGE ? offset + PAGE : null });

const userOut = (u, t = now()) => ({
  id: u.id, handle: u.handle, name: u.name, avatar: u.avatar, color: u.color, bio: u.bio, created: u.created, lastSeen: u.last_seen || 0,
  role: roleOf(u), storage: u.storage, quotaMb: u.quota_mb || 0, followers: u.followers || 0,
  banned: u.banned > t ? u.banned : 0, banReason: u.banned > t ? u.ban_reason : '', muted: u.muted > t ? u.muted : 0, note: u.note || '',
  books: u.n_books, sessions: u.n_sessions,
});
const sessionOut = (s, c) => ({ sid: s.id.slice(0, 16), created: s.created, lastSeen: s.last_seen || s.created, device: s.ua || '', country: s.country || '', ip: s.ip || '', current: s.id === c.sid || undefined, yours: (s.ip && s.ip === c.ip) || undefined,
  user: s.handle ? { id: s.user_id, handle: s.handle, name: s.name, avatar: s.avatar, color: s.color } : undefined });
const modBook = (b) => ({ ...bookOut(b), reports: b.reports, ownerId: b.owner });

// ---------------- Обзор ----------------
async function overview(c) {
  requireMod(c);
  await flushMeters(c.db, true).catch(() => {});
  const t = now(), d1 = t - DAY, d7 = t - 7 * DAY, today = dayOf(t), from = today - 13;
  const q = (sql, ...a) => c.db.prepare(sql).bind(...a);
  const [users, books, comments, sessions, transfers, daily, visitors, topBooks, topStorage, blocks] = (await c.db.batch([
    q('SELECT COUNT(*) AS total, COALESCE(SUM(created > ?1), 0) AS d1, COALESCE(SUM(created > ?2), 0) AS d7, COALESCE(SUM(last_seen > ?3), 0) AS h1, COALESCE(SUM(last_seen > ?1), 0) AS a1, COALESCE(SUM(last_seen > ?2), 0) AS a7, COALESCE(SUM(banned > ?4), 0) AS banned, COALESCE(SUM(is_admin > 0), 0) AS staff FROM users', d1, d7, t - 3600, t),
    q("SELECT COUNT(*) AS total, COALESCE(SUM(visibility = 'public'), 0) AS pub, COALESCE(SUM(status = 'hidden'), 0) AS hidden, COALESCE(SUM(status = 'pending'), 0) AS pending, COALESCE(SUM(reports > 0), 0) AS reported, COALESCE(SUM(size + cover_size), 0) AS bytes, COALESCE(SUM(cover > 0), 0) AS covers, COALESCE(SUM(downloads), 0) AS downloads, COALESCE(SUM(likes), 0) AS likes, COALESCE(SUM(created > ?1), 0) AS d1, COALESCE(SUM(featured > 0), 0) AS featured FROM books", d1),
    q("SELECT COUNT(*) AS total, COALESCE(SUM(created > ?1), 0) AS d1, COALESCE(SUM(reports > 0 OR status = 'hidden'), 0) AS flagged FROM comments", d1),
    q('SELECT COUNT(*) AS total FROM sessions WHERE expires > ?1', t),
    q('SELECT COALESCE(SUM(size), 0) AS bytes FROM transfers'),
    q('SELECT day, k, n FROM daily WHERE day >= ?1', from),
    q('SELECT COALESCE(SUM(day = ?1), 0) AS d1, COUNT(DISTINCT CASE WHEN day > ?1 - 7 THEN ip END) AS d7, COUNT(DISTINCT ip) AS d30, (SELECT COUNT(*) FROM visits v WHERE v.day = ?1 - 1) AS prev FROM visits WHERE day > ?1 - 30', today),
    q(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.visibility = 'public' ORDER BY b.downloads DESC, b.likes DESC LIMIT 5`),
    q('SELECT id, handle, name, avatar, color, storage FROM users WHERE storage > 0 ORDER BY storage DESC LIMIT 5'),
    q('SELECT COUNT(*) AS n FROM blocks WHERE expires > ?1', t),
  ])).map((r) => r.results);
  // Ряды по дням за две недели: посетители портала, регистрации, публикации, комментарии, скачивания, запросы, отказы по лимитам
  const KEYS = ['uv', 'reg', 'pub', 'cmt', 'dl', 'req', 'rl', 'err', 'new'];
  const series = Array.from({ length: 14 }, (_, i) => ({ day: from + i, ...Object.fromEntries(KEYS.map((k) => [k, 0])) }));
  for (const r of daily) { const row = series[r.day - from]; if (row && KEYS.includes(r.k)) row[r.k] += r.n; }
  // Уникальные посетители — по хэшам адресов за 31 день; старше — из сводки по дням
  const uvDays = (await c.db.prepare('SELECT day, COUNT(*) AS n FROM visits WHERE day >= ?1 GROUP BY day').bind(from).all()).results;
  for (const r of uvDays) { const row = series[r.day - from]; if (row) row.uv = r.n; }
  // Чем пользуются за 30 дней: доли по дням использования (одно устройство в один день — один раз)
  const mix = Object.fromEntries((await c.db.prepare("SELECT k, SUM(n) AS n FROM daily WHERE day > ?1 - 30 AND (k = 'hello' OR k = 'app' OR k = 'new' OR k LIKE 'os\\_%' ESCAPE '\\' OR k LIKE 'lg\\_%' ESCAPE '\\') GROUP BY k").bind(today).all()).results.map((r) => [r.k, r.n]));
  const used = (books[0]?.bytes || 0) + (transfers[0]?.bytes || 0);
  return out(c, {
    users: users[0], books: books[0], comments: comments[0], sessions: sessions[0]?.total || 0, blocks: blocks[0]?.n || 0,
    people: { today: visitors[0]?.d1 || 0, yesterday: visitors[0]?.prev || 0, week: visitors[0]?.d7 || 0, month: visitors[0]?.d30 || 0 },
    mix,
    queue: (books[0]?.reported || 0) + (books[0]?.hidden || 0) + (books[0]?.pending || 0) + (comments[0]?.flagged || 0),
    storage: { used, cap: storageCap(c.env), quota: quota(c.env, c.site) },
    series,
    topBooks: topBooks.map(bookOut),
    topStorage,
    site: await getSite(c.db, true),
    role: roleOf(c.user),
  });
}

// ---------------- Очередь: жалобы, скрытое, ждёт проверки ----------------
async function queue(c) {
  requireMod(c);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.status != 'removed' AND (b.reports > 0 OR b.status IN ('hidden', 'pending')) ORDER BY (b.status = 'pending') DESC, (b.status = 'hidden') DESC, b.reports DESC, b.created DESC LIMIT 90`).all()).results;
  const reports = rows.length ? (await c.db.prepare(`SELECT r.book_id, r.reason, r.details, r.created, r.ip, ru.handle AS r_handle FROM reports r LEFT JOIN users ru ON ru.id = substr(r.reporter, 3) AND r.reporter LIKE 'u:%' WHERE r.book_id IN (${rows.map((_, i) => '?' + (i + 1)).join(',')}) ORDER BY r.created DESC LIMIT 600`).bind(...rows.map((r) => r.id)).all()).results : [];
  const byBook = new Map();
  for (const r of reports) {
    if (!byBook.has(r.book_id)) byBook.set(r.book_id, []);
    byBook.get(r.book_id).push({ reason: r.reason, details: r.details, created: r.created, by: r.r_handle || null, ip: r.ip || '' });
  }
  const comments = (await c.db.prepare(`SELECT ${MOD_COMMENT_COLS} ${MOD_COMMENT_FROM} WHERE m.reports > 0 OR m.status = 'hidden' ORDER BY m.reports DESC, m.created DESC LIMIT 100`).all()).results;
  return out(c, {
    books: rows.map((b) => ({ ...modBook(b), reportList: byBook.get(b.id) || [], reasons: [...new Set((byBook.get(b.id) || []).map((r) => r.reason))] })),
    comments: comments.map(modComment),
  });
}

// ---------------- Книги ----------------
async function booksList(c) {
  requireMod(c);
  const p = c.url.searchParams, offset = offsetOf(c);
  const term = text(p.get('q') || '', { max: 80 }).toLowerCase();
  const args = [];
  let where = "b.status != 'removed'";
  const filter = { public: "b.visibility = 'public'", private: "b.visibility = 'private'", hidden: "b.status = 'hidden'", pending: "b.status = 'pending'", reported: 'b.reports > 0', featured: 'b.featured > 0' }[p.get('filter')];
  if (filter) where += ' AND ' + filter;
  if (term) { args.push(like(term)); where += ` AND b.search LIKE ?${args.length} ESCAPE '\\'`; }
  if (/^[\w-]{6,32}$/.test(p.get('owner') || '')) { args.push(p.get('owner')); where += ` AND b.owner = ?${args.length}`; }
  const order = { size: 'b.size DESC', downloads: 'b.downloads DESC', likes: 'b.likes DESC' }[p.get('sort')] || 'b.created DESC';
  args.push(PAGE + 1, offset);
  const rows = (await c.db.prepare(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE ${where} ORDER BY ${order} LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  return out(c, page(rows, offset, modBook));
}

const noteStmt = (c, userId, kind, bookId, info) => c.db.prepare('INSERT INTO notes (user_id, kind, actor, book_id, info, created) VALUES (?1, ?2, \'\', ?3, ?4, ?5)').bind(userId, kind, bookId || '', String(info || '').slice(0, 120), now());

async function bookAction(c, id) {
  requireMod(c);
  const { action } = await readBody(c);
  const b = await c.db.prepare('SELECT id, owner, size, cover_size, title, status, featured FROM books WHERE id = ?1').bind(id).first();
  if (!b) throw new HttpError(404, 'not_found');
  const mine = b.owner === c.user.id;
  if (action === 'restore') {
    // Вернуть в каталог (или одобрить после проверки) и снять жалобы
    const stmts = [
      c.db.prepare("UPDATE books SET status = 'ok', reports = 0 WHERE id = ?1").bind(id),
      c.db.prepare('DELETE FROM reports WHERE book_id = ?1').bind(id),
    ];
    if (b.status === 'pending' && !mine) stmts.push(noteStmt(c, b.owner, 'approved', id, b.title));
    await c.db.batch(stmts);
  } else if (action === 'hide') {
    await c.db.prepare("UPDATE books SET status = 'hidden' WHERE id = ?1").bind(id).run();
  } else if (action === 'remove') {
    const stmts = [...deleteBookStmts(c.db, id), c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(bookBytes(b), b.owner)];
    if (!mine) stmts.push(noteStmt(c, b.owner, 'removed', '', b.title));
    await c.db.batch(stmts);
  } else if (action === 'uncover') {
    // Убрать обложку; владелец не сможет загрузить её снова
    await c.db.batch([
      c.db.prepare('DELETE FROM covers WHERE book_id = ?1').bind(id),
      c.db.prepare('UPDATE books SET cover = -2, cover_size = 0 WHERE id = ?1').bind(id),
      c.db.prepare('UPDATE users SET storage = MAX(0, storage - ?1) WHERE id = ?2').bind(b.cover_size || 0, b.owner),
    ]);
  } else if (action === 'feature' || action === 'unfeature') {
    const on = action === 'feature';
    const stmts = [c.db.prepare('UPDATE books SET featured = ?1 WHERE id = ?2').bind(on ? now() : 0, id)];
    if (on && !b.featured && !mine) stmts.push(noteStmt(c, b.owner, 'featured', id, b.title));
    await c.db.batch(stmts);
  } else throw new HttpError(400, 'bad_action');
  await logEvent(c, 'mod.book_' + action, { target: b.owner, info: b.title.slice(0, 80) });
  return out(c, { ok: true });
}

// ---------------- Комментарии ----------------
const MOD_COMMENT_COLS = 'm.id, m.book_id, m.user_id, m.body, m.status, m.reports, m.created, u.handle AS u_handle, u.name AS u_name, u.avatar AS u_avatar, u.color AS u_color, b.title AS b_title';
const MOD_COMMENT_FROM = 'FROM comments m JOIN users u ON u.id = m.user_id JOIN books b ON b.id = m.book_id';
const modComment = (m) => ({ id: m.id, body: m.body, status: m.status, reports: m.reports, created: m.created,
  user: { id: m.user_id, handle: m.u_handle, name: m.u_name, avatar: m.u_avatar, color: m.u_color }, book: { id: m.book_id, title: m.b_title } });

async function commentsList(c) {
  requireMod(c);
  const p = c.url.searchParams, offset = offsetOf(c);
  const term = text(p.get('q') || '', { max: 80 });
  const args = [];
  let where = '1 = 1';
  if (p.get('filter') === 'flagged') where += " AND (m.reports > 0 OR m.status = 'hidden')";
  if (term) where += anyCase(args, ['m.body'], term);
  if (/^[\w-]{6,32}$/.test(p.get('user') || '')) { args.push(p.get('user')); where += ` AND m.user_id = ?${args.length}`; }
  args.push(PAGE + 1, offset);
  const rows = (await c.db.prepare(`SELECT ${MOD_COMMENT_COLS} ${MOD_COMMENT_FROM} WHERE ${where} ORDER BY m.created DESC, m.rowid DESC LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  return out(c, page(rows, offset, modComment));
}

async function commentAction(c, id) {
  requireMod(c);
  const { action } = await readBody(c);
  const m = await c.db.prepare('SELECT id, book_id, user_id, status, body FROM comments WHERE id = ?1').bind(id).first();
  if (!m) throw new HttpError(404, 'not_found');
  if (action === 'restore') {
    const stmts = [
      c.db.prepare("UPDATE comments SET status = 'ok', reports = 0 WHERE id = ?1").bind(id),
      c.db.prepare('DELETE FROM comment_reports WHERE comment_id = ?1').bind(id),
    ];
    if (m.status !== 'ok') stmts.push(c.db.prepare('UPDATE books SET comments = comments + 1 WHERE id = ?1').bind(m.book_id));
    await c.db.batch(stmts);
  } else if (action === 'remove') {
    await c.db.batch(removeCommentStmts(c.db, m));
  } else throw new HttpError(400, 'bad_action');
  await logEvent(c, 'mod.comment_' + action, { target: m.user_id, info: m.body.slice(0, 80) });
  return out(c, { ok: true });
}

// ---------------- Люди ----------------
const USER_COUNTS = '(SELECT COUNT(*) FROM books b WHERE b.owner = u.id) AS n_books, (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires > ?1) AS n_sessions';

async function usersList(c) {
  requireMod(c);
  const p = c.url.searchParams, offset = offsetOf(c), t = now();
  const term = text(p.get('q') || '', { max: 40 }).replace(/^@/, '');
  const args = [t];
  let where = '1 = 1';
  const filter = { new: `u.created > ${t - DAY}`, active: `u.last_seen > ${t - DAY}`, banned: `u.banned > ${t}`, muted: `u.muted > ${t}`, staff: 'u.is_admin > 0' }[p.get('filter')];
  if (filter) where += ' AND ' + filter;
  if (term) where += anyCase(args, ['u.handle', 'u.name'], term);
  // Профили, входившие с того же адреса (по хэшу)
  if (/^[0-9a-f]{24}$/.test(p.get('ip') || '')) { args.push(p.get('ip')); where += ` AND u.id IN (SELECT user_id FROM sessions WHERE ip = ?${args.length})`; }
  const order = { seen: 'u.last_seen DESC', storage: 'u.storage DESC', followers: 'u.followers DESC' }[p.get('sort')] || 'u.created DESC';
  args.push(PAGE + 1, offset);
  const rows = (await c.db.prepare(`SELECT u.*, ${USER_COUNTS} FROM users u WHERE ${where} ORDER BY ${order} LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  return out(c, page(rows, offset, (u) => userOut(u, t)));
}

async function findUser(c, id) {
  const u = await c.db.prepare(`SELECT u.*, ${USER_COUNTS} FROM users u WHERE u.id = ?2`).bind(now(), id).first();
  if (!u) throw new HttpError(404, 'not_found');
  return u;
}

async function userDetail(c, id) {
  requireMod(c);
  const u = await findUser(c, id);
  const t = now();
  const q = (sql, ...a) => c.db.prepare(sql).bind(...a);
  const [sessions, keys, books, counts, log, same] = (await c.db.batch([
    q('SELECT * FROM sessions WHERE user_id = ?1 AND expires > ?2 ORDER BY last_seen DESC LIMIT 30', id, t),
    q('SELECT created, last_used FROM credentials WHERE user_id = ?1 ORDER BY created', id),
    q(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.owner WHERE b.owner = ?1 AND b.status != 'removed' ORDER BY b.created DESC LIMIT 40`, id),
    q('SELECT (SELECT COUNT(*) FROM comments WHERE user_id = ?1) AS comments, (SELECT COUNT(*) FROM likes WHERE user_id = ?1) AS likes, (SELECT COUNT(*) FROM follows WHERE user_id = ?1) AS following, (SELECT COALESCE(SUM(reports), 0) FROM books WHERE owner = ?1) AS reports, (SELECT COUNT(*) FROM library WHERE user_id = ?1) AS library', id),
    q(`SELECT l.id, l.t, l.kind, l.actor, l.target, l.info, a.handle AS a_handle FROM log l LEFT JOIN users a ON a.id = l.actor WHERE l.actor = ?1 OR l.target = ?1 ORDER BY l.id DESC LIMIT 30`, id),
    // Другие профили, входившие с тех же адресов
    q(`SELECT DISTINCT o.id, o.handle, o.name, o.avatar, o.color FROM sessions s1 JOIN sessions s2 ON s2.ip = s1.ip AND s2.user_id != s1.user_id JOIN users o ON o.id = s2.user_id WHERE s1.user_id = ?1 AND s1.ip != '' LIMIT 12`, id),
  ])).map((r) => r.results);
  return out(c, {
    user: userOut(u, t),
    quota: quota(c.env, c.site, u),
    counts: counts[0],
    sessions: sessions.map((s) => sessionOut(s, c)),
    passkeys: keys.map((k) => ({ created: k.created, lastUsed: k.last_used })),
    books: books.map(modBook),
    log: log.map(logOut),
    sameAddress: same,
    self: u.id === c.user.id || undefined,
  });
}

async function userAction(c, id) {
  requireMod(c);
  const body = await readBody(c);
  const action = String(body.action || '');
  const u = await findUser(c, id);
  const self = u.id === c.user.id;
  const run = (sql, ...a) => c.db.prepare(sql).bind(...a).run();
  let info = '';
  // Блокировать, отключать комментарии и удалять можно только обычные профили: с модератора сначала снимают роль
  const plain = () => { if (self || isStaff(u)) throw new HttpError(403, 'forbidden'); };
  if (action === 'ban') {
    plain();
    const reason = text(body.reason, { max: 200 });
    const exp = until(body.days);
    await c.db.batch([
      c.db.prepare('UPDATE users SET banned = ?1, ban_reason = ?2 WHERE id = ?3').bind(exp, reason, id),
      noteStmt(c, id, 'banned', '', reason),
    ]);
    info = (exp === FOREVER ? 'forever' : clampInt(body.days, 0, 3650) + 'd') + (reason ? ': ' + reason : '');
  } else if (action === 'unban') {
    await run("UPDATE users SET banned = 0, ban_reason = '' WHERE id = ?1", id);
  } else if (action === 'mute') {
    plain();
    await run('UPDATE users SET muted = ?1 WHERE id = ?2', until(body.days), id);
    info = clampInt(body.days, 0, 3650) ? clampInt(body.days, 0, 3650) + 'd' : 'forever';
  } else if (action === 'unmute') {
    await run('UPDATE users SET muted = 0 WHERE id = ?1', id);
  } else if (action === 'logout') {
    // Завершить все сессии; свою текущую — оставить
    if (isStaff(u) && !self) requireAdmin(c);
    await run('DELETE FROM sessions WHERE user_id = ?1 AND id != ?2', id, self ? c.sid : '');
  } else if (action === 'note') {
    await run('UPDATE users SET note = ?1 WHERE id = ?2', text(body.note, { max: 500, multiline: true }), id);
  } else if (action === 'role') {
    requireAdmin(c);
    if (self || u.is_admin === 1) throw new HttpError(403, 'forbidden');
    const role = body.role === 'mod' ? 2 : 0;
    await run('UPDATE users SET is_admin = ?1 WHERE id = ?2', role, id);
    info = role ? 'mod' : 'user';
  } else if (action === 'quota') {
    requireAdmin(c);
    const mb = clampInt(body.mb, 0, 2000);
    await run('UPDATE users SET quota_mb = ?1 WHERE id = ?2', mb, id);
    info = mb ? mb + ' MB' : 'default';
  } else if (action === 'delete') {
    requireAdmin(c);
    plain();
    await c.db.batch(deleteUserStmts(c.db, id));
    info = '@' + u.handle;
  } else throw new HttpError(400, 'bad_action');
  await logEvent(c, 'mod.' + action, { target: action === 'delete' ? '' : id, info: info || '@' + u.handle });
  return out(c, { ok: true });
}

// ---------------- Сессии ----------------
async function sessionsList(c) {
  requireMod(c);
  const p = c.url.searchParams, offset = offsetOf(c);
  const args = [now()];
  let where = 's.expires > ?1';
  if (/^[0-9a-f]{24}$/.test(p.get('ip') || '')) { args.push(p.get('ip')); where += ` AND s.ip = ?${args.length}`; }
  if (/^[A-Z]{2}$/.test(p.get('country') || '')) { args.push(p.get('country')); where += ` AND s.country = ?${args.length}`; }
  args.push(PAGE + 1, offset);
  const rows = (await c.db.prepare(`SELECT s.*, u.handle, u.name, u.avatar, u.color FROM sessions s JOIN users u ON u.id = s.user_id WHERE ${where} ORDER BY s.last_seen DESC, s.created DESC LIMIT ?${args.length - 1} OFFSET ?${args.length}`).bind(...args).all()).results;
  return out(c, page(rows, offset, (s) => sessionOut(s, c)));
}

async function sessionDelete(c, sid) {
  requireMod(c);
  const s = await c.db.prepare('SELECT s.id, s.user_id, u.is_admin, u.handle FROM sessions s JOIN users u ON u.id = s.user_id WHERE substr(s.id, 1, 16) = ?1').bind(sid).first();
  if (!s) throw new HttpError(404, 'not_found');
  if (s.id === c.sid) throw new HttpError(400, 'bad_input'); // из своей сессии выходят обычной кнопкой
  if (s.is_admin > 0 && s.user_id !== c.user.id) requireAdmin(c);
  await c.db.prepare('DELETE FROM sessions WHERE id = ?1').bind(s.id).run();
  await logEvent(c, 'mod.session_end', { target: s.user_id, info: '@' + s.handle });
  return out(c, { ok: true });
}

// ---------------- Блокировки адресов ----------------
async function blocksList(c) {
  requireMod(c);
  const rows = (await c.db.prepare('SELECT k.key, k.reason, k.created, k.expires, u.handle AS by_handle, (SELECT COUNT(DISTINCT user_id) FROM sessions s WHERE s.ip = k.key) AS profiles FROM blocks k LEFT JOIN users u ON u.id = k.by WHERE k.expires > ?1 ORDER BY k.created DESC LIMIT 200').bind(now()).all()).results;
  return out(c, { items: rows.map((r) => ({ ip: r.key, reason: r.reason, created: r.created, expires: r.expires >= FOREVER ? 0 : r.expires, by: r.by_handle || null, profiles: r.profiles })) });
}

async function blockAdd(c) {
  requireMod(c);
  const body = await readBody(c);
  const ip = String(body.ip || '');
  if (!/^[0-9a-f]{24}$/.test(ip)) throw new HttpError(400, 'bad_input');
  if (ip === c.ip) throw new HttpError(400, 'own_address'); // свой адрес заблокировать нельзя
  const reason = text(body.reason, { max: 200 });
  await c.db.prepare('INSERT INTO blocks (key, reason, by, created, expires) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(key) DO UPDATE SET reason = ?2, by = ?3, created = ?4, expires = ?5')
    .bind(ip, reason, c.user.id, now(), until(body.days)).run();
  forgetBlocks(c.db);
  await logEvent(c, 'mod.block', { info: ip.slice(0, 8) + (reason ? ': ' + reason : '') });
  return out(c, { ok: true });
}

async function blockRemove(c, ip) {
  requireMod(c);
  await c.db.prepare('DELETE FROM blocks WHERE key = ?1').bind(ip).run();
  forgetBlocks(c.db);
  await logEvent(c, 'mod.unblock', { info: ip.slice(0, 8) });
  return out(c, { ok: true });
}

// ---------------- Журнал ----------------
const logOut = (l) => ({ id: l.id, t: l.t, kind: l.kind, actor: l.a_handle || null, actorId: l.a_handle ? l.actor : undefined, target: l.t_handle || null, targetId: l.t_handle ? l.target : undefined, info: l.info, ip: l.ip || undefined });

async function logList(c) {
  requireMod(c);
  const p = c.url.searchParams;
  const before = clampInt(p.get('before') || 0, 0, 1e15);
  const args = [];
  let where = '1 = 1';
  const group = { mod: "l.kind LIKE 'mod.%'", auth: "l.kind IN ('signup', 'login', 'account_delete', 'admin_key_fail')", content: "l.kind = 'publish'", limits: "l.kind = 'limit'" }[p.get('group')];
  if (group) where += ' AND ' + group;
  if (before) { args.push(before); where += ` AND l.id < ?${args.length}`; }
  if (/^[0-9a-f]{24}$/.test(p.get('ip') || '')) { args.push(p.get('ip')); where += ` AND l.ip = ?${args.length}`; }
  const rows = (await c.db.prepare(`SELECT l.*, a.handle AS a_handle, tu.handle AS t_handle FROM log l LEFT JOIN users a ON a.id = l.actor LEFT JOIN users tu ON tu.id = l.target WHERE ${where} ORDER BY l.id DESC LIMIT 51`).bind(...args).all()).results;
  const items = rows.slice(0, 50);
  return out(c, { items: items.map(logOut), next: rows.length > 50 ? items[items.length - 1].id : null });
}

// ---------------- Настройки сайта ----------------
async function settingsPut(c) {
  requireAdmin(c);
  const b = await readBody(c);
  const cur = await getSite(c.db, true);
  const next = { ...SITE_DEFAULTS, ...cur };
  for (const k of ['signups', 'comments', 'readonly']) if (k in b) next[k] = !!b[k];
  if ('publishing' in b) { if (!['open', 'review', 'closed'].includes(b.publishing)) throw new HttpError(400, 'bad_input'); next.publishing = b.publishing; }
  if ('signupCap' in b) next.signupCap = clampInt(b.signupCap, 0, 100000);
  if ('quotaMb' in b) next.quotaMb = clampInt(b.quotaMb, 0, 2000);
  if ('notice' in b) {
    const notice = text(b.notice, { max: 300, multiline: true });
    if (notice !== cur.notice) { next.notice = notice; next.noticeId = notice ? now() : 0; }
  }
  const changed = Object.keys(next).filter((k) => k !== 'noticeId' && next[k] !== cur[k]);
  await saveSite(c.db, next);
  if (changed.length) await logEvent(c, 'mod.settings', { info: changed.map((k) => `${k}=${String(next[k]).slice(0, 30)}`).join(', ') });
  return out(c, { site: next });
}

async function maintenance(c) {
  requireAdmin(c);
  const { action } = await readBody(c);
  if (action === 'cleanup') await cleanup(c.db);
  else if (action === 'recount') {
    // Пересчитать счётчики по настоящим данным — если что-то разошлось
    await c.db.batch([
      c.db.prepare('UPDATE users SET storage = (SELECT COALESCE(SUM(size + cover_size), 0) FROM books WHERE owner = users.id), followers = (SELECT COUNT(*) FROM follows WHERE target = users.id)'),
      c.db.prepare("UPDATE books SET likes = (SELECT COUNT(*) FROM likes WHERE book_id = books.id), comments = (SELECT COUNT(*) FROM comments WHERE book_id = books.id AND status = 'ok'), reports = (SELECT COUNT(*) FROM reports WHERE book_id = books.id)"),
    ]);
  } else throw new HttpError(400, 'bad_action');
  await logEvent(c, 'mod.' + action);
  return out(c, { ok: true });
}

const ID = '([\\w-]{6,32})';
export const adminRoutes = [
  ['GET', /^\/api\/admin\/overview$/, overview],
  ['GET', /^\/api\/admin\/queue$/, queue],
  ['GET', /^\/api\/admin\/books$/, booksList],
  ['POST', new RegExp(`^/api/admin/books/${ID}$`), bookAction],
  ['GET', /^\/api\/admin\/comments$/, commentsList],
  ['POST', new RegExp(`^/api/admin/comments/${ID}$`), commentAction],
  ['GET', /^\/api\/admin\/users$/, usersList],
  ['GET', new RegExp(`^/api/admin/users/${ID}$`), userDetail],
  ['POST', new RegExp(`^/api/admin/users/${ID}$`), userAction],
  ['GET', /^\/api\/admin\/sessions$/, sessionsList],
  ['DELETE', /^\/api\/admin\/sessions\/([0-9a-f]{16})$/, sessionDelete],
  ['GET', /^\/api\/admin\/blocks$/, blocksList],
  ['POST', /^\/api\/admin\/blocks$/, blockAdd],
  ['DELETE', /^\/api\/admin\/blocks\/([0-9a-f]{24})$/, blockRemove],
  ['GET', /^\/api\/admin\/log$/, logList],
  ['PUT', /^\/api\/admin\/settings$/, settingsPut],
  ['POST', /^\/api\/admin\/maintenance$/, maintenance],
];
