// Общение в портале: комментарии к книгам, жалобы на них, подписки на авторов и уведомления.
import {
  DAY, HttpError, now, rid, clampInt, out, text, readBody, limit, requireUser, requireActive, isStaff,
  pubUser, bookRow, canRead, publicSite, logEvent, bump, REASONS,
} from './core.js';

const COMMENT_MAX = 1000;
const COMMENT_REPORTS_TO_HIDE = 3;
const PAGE = 20;

const COMMENT_COLS = `m.rowid AS n, m.id, m.book_id, m.user_id, m.parent, m.body, m.status, m.reports, m.created,
  u.handle AS u_handle, u.name AS u_name, u.avatar AS u_avatar, u.color AS u_color, u.is_admin AS u_staff`;
const author = (r) => ({ handle: r.u_handle, name: r.u_name, avatar: r.u_avatar, color: r.u_color, staff: r.u_staff > 0 || undefined });
export const commentOut = (r, c, bookOwner) => ({
  id: r.id, body: r.body, created: r.created, user: author(r),
  replyTo: r.p_handle ? { handle: r.p_handle, name: r.p_name } : null,
  own: c.user?.id === r.user_id || undefined,
  canDelete: (c.user && (c.user.id === r.user_id || c.user.id === bookOwner || isStaff(c.user))) || undefined,
});

/** Книга, к которой можно писать и читать комментарии: общая и видимая */
async function openBook(c, bookId) {
  const b = await bookRow(c, bookId);
  if (!canRead(c, b) || b.visibility !== 'public') throw new HttpError(404, 'not_found');
  return b;
}

async function listComments(c, bookId) {
  const b = await openBook(c, bookId);
  const before = clampInt(c.url.searchParams.get('before') || 0, 0, 1e15);
  const rows = (await c.db.prepare(`SELECT ${COMMENT_COLS}, pu.handle AS p_handle, pu.name AS p_name
    FROM comments m JOIN users u ON u.id = m.user_id
    LEFT JOIN comments pm ON pm.id = m.parent AND pm.status = 'ok' LEFT JOIN users pu ON pu.id = pm.user_id
    WHERE m.book_id = ?1 AND m.status = 'ok' AND u.banned < ?2 ${before ? 'AND m.rowid < ?3' : ''}
    ORDER BY m.rowid DESC LIMIT ${PAGE + 1}`).bind(...(before ? [bookId, now(), before] : [bookId, now()])).all()).results;
  const page = rows.slice(0, PAGE);
  return out(c, {
    comments: page.map((r) => commentOut(r, c, b.owner)),
    next: rows.length > PAGE ? page[page.length - 1].n : null,
    total: b.comments || 0,
    open: publicSite(c.site).comments,
  });
}

async function postComment(c, bookId) {
  requireActive(c);
  if (c.user.muted > now()) throw new HttpError(403, 'muted');
  if (!publicSite(c.site).comments && !isStaff(c.user)) throw new HttpError(403, 'comments_closed');
  await limit(c, 'cm:' + c.user.id, 6, 60);
  await limit(c, 'cmd:' + c.user.id, 100, DAY);
  const b = await openBook(c, bookId);
  if (b.status !== 'ok') throw new HttpError(404, 'not_found');
  const body = await readBody(c, 8192);
  const msg = text(body.body, { min: 1, max: COMMENT_MAX, multiline: true });
  let parent = null;
  if (body.parent) {
    if (typeof body.parent !== 'string' || !/^[\w-]{6,32}$/.test(body.parent)) throw new HttpError(400, 'bad_input');
    parent = await c.db.prepare(`SELECT m.id, m.user_id, u.handle, u.name FROM comments m JOIN users u ON u.id = m.user_id WHERE m.id = ?1 AND m.book_id = ?2 AND m.status = 'ok'`).bind(body.parent, bookId).first();
    if (!parent) throw new HttpError(404, 'not_found');
  }
  const id = rid(9), t = now(), snippet = msg.replace(/\s+/g, ' ').slice(0, 120);
  const stmts = [
    c.db.prepare('INSERT INTO comments (id, book_id, user_id, parent, body, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, bookId, c.user.id, parent?.id || '', msg, t),
    c.db.prepare('UPDATE books SET comments = comments + 1 WHERE id = ?1').bind(bookId),
  ];
  // Уведомления: автору комментария, на который ответили, и тому, кто выложил книгу
  const note = (userId, kind) => stmts.push(c.db.prepare('INSERT INTO notes (user_id, kind, actor, book_id, comment_id, info, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(userId, kind, c.user.id, bookId, id, snippet, t));
  if (parent && parent.user_id !== c.user.id) note(parent.user_id, 'reply');
  if (b.owner !== c.user.id && b.owner !== parent?.user_id) note(b.owner, 'comment');
  await c.db.batch(stmts);
  bump(c.db, 'cmt');
  const row = { n: 0, id, book_id: bookId, user_id: c.user.id, parent: parent?.id || '', body: msg, created: t,
    u_handle: c.user.handle, u_name: c.user.name, u_avatar: c.user.avatar, u_color: c.user.color, u_staff: c.user.is_admin,
    p_handle: parent?.handle, p_name: parent?.name };
  return out(c, { comment: commentOut(row, c, b.owner), total: (b.comments || 0) + 1 }, 201);
}

/** Удаление: автор комментария, тот, кто выложил книгу, или модератор */
export function removeCommentStmts(db, m) {
  const stmts = [
    db.prepare('DELETE FROM comments WHERE id = ?1').bind(m.id),
    db.prepare('DELETE FROM comment_reports WHERE comment_id = ?1').bind(m.id),
    db.prepare('DELETE FROM notes WHERE comment_id = ?1').bind(m.id),
  ];
  if (m.status === 'ok') stmts.push(db.prepare('UPDATE books SET comments = MAX(0, comments - 1) WHERE id = ?1').bind(m.book_id));
  return stmts;
}

async function deleteComment(c, id) {
  requireUser(c);
  const m = await c.db.prepare('SELECT m.id, m.book_id, m.user_id, m.status, m.body, b.owner FROM comments m JOIN books b ON b.id = m.book_id WHERE m.id = ?1').bind(id).first();
  if (!m) throw new HttpError(404, 'not_found');
  const own = m.user_id === c.user.id;
  if (!own && m.owner !== c.user.id && !isStaff(c.user)) throw new HttpError(404, 'not_found');
  await c.db.batch(removeCommentStmts(c.db, m));
  if (!own && isStaff(c.user) && m.owner !== c.user.id) await logEvent(c, 'mod.comment_remove', { target: m.user_id, info: m.body.slice(0, 80) });
  return out(c, { ok: true });
}

async function reportComment(c, id) {
  requireActive(c);
  await limit(c, 'crep:' + c.user.id, 30, DAY);
  const m = await c.db.prepare('SELECT id, book_id, user_id, status FROM comments WHERE id = ?1').bind(id).first();
  if (!m) throw new HttpError(404, 'not_found');
  if (m.user_id === c.user.id) throw new HttpError(400, 'bad_input');
  const body = await readBody(c, 2048);
  const reason = REASONS.includes(body.reason) ? body.reason : 'other';
  const r = await c.db.prepare('INSERT OR IGNORE INTO comment_reports (comment_id, reporter, reason, created) VALUES (?1, ?2, ?3, ?4)').bind(id, c.user.id, reason, now()).run();
  if (r.meta?.changes) {
    bump(c.db, 'rep');
    const row = await c.db.prepare('UPDATE comments SET reports = reports + 1 WHERE id = ?1 RETURNING reports, status').bind(id).first();
    if (row && row.status === 'ok' && row.reports >= COMMENT_REPORTS_TO_HIDE) {
      await c.db.batch([
        c.db.prepare("UPDATE comments SET status = 'hidden' WHERE id = ?1").bind(id),
        c.db.prepare('UPDATE books SET comments = MAX(0, comments - 1) WHERE id = ?1').bind(m.book_id),
      ]);
    }
  }
  return out(c, { ok: true });
}

// ---------------- Подписки на авторов ----------------
async function follow(c, handle) {
  requireActive(c);
  await limit(c, 'fol:' + c.user.id, 200, DAY);
  const target = await c.db.prepare('SELECT id, followers FROM users WHERE handle = ?1').bind(handle.toLowerCase()).first();
  if (!target) throw new HttpError(404, 'not_found');
  if (target.id === c.user.id) throw new HttpError(400, 'bad_input');
  const on = !!(await readBody(c)).on;
  const r = on
    ? await c.db.prepare('INSERT OR IGNORE INTO follows (user_id, target, created) VALUES (?1, ?2, ?3)').bind(c.user.id, target.id, now()).run()
    : await c.db.prepare('DELETE FROM follows WHERE user_id = ?1 AND target = ?2').bind(c.user.id, target.id).run();
  let followers = target.followers || 0;
  if (r.meta?.changes) {
    followers = Math.max(0, followers + (on ? 1 : -1));
    const stmts = [c.db.prepare(`UPDATE users SET followers = MAX(0, followers ${on ? '+' : '-'} 1) WHERE id = ?1`).bind(target.id)];
    // Одно уведомление о подписке от одного человека — повторные «подписался/отписался» не шумят
    if (on && !(await c.db.prepare("SELECT 1 FROM notes WHERE user_id = ?1 AND actor = ?2 AND kind = 'follow'").bind(target.id, c.user.id).first())) {
      stmts.push(c.db.prepare("INSERT INTO notes (user_id, kind, actor, created) VALUES (?1, 'follow', ?2, ?3)").bind(target.id, c.user.id, now()));
    }
    await c.db.batch(stmts);
  }
  return out(c, { following: on, followers });
}

async function myFollowing(c) {
  requireUser(c);
  const rows = (await c.db.prepare('SELECT u.* FROM follows f JOIN users u ON u.id = f.target WHERE f.user_id = ?1 ORDER BY f.created DESC LIMIT 300').bind(c.user.id).all()).results;
  return out(c, { users: rows.map((u) => ({ ...pubUser(u), followers: u.followers || 0 })) });
}

// ---------------- Уведомления ----------------
export async function unreadNotes(c) {
  if (!c.user) return 0;
  const row = await c.db.prepare('SELECT COUNT(*) AS n FROM notes WHERE user_id = ?1 AND seen = 0').bind(c.user.id).first();
  return row?.n || 0;
}

async function listNotes(c) {
  requireUser(c);
  const rows = (await c.db.prepare(`SELECT n.id, n.kind, n.book_id, n.comment_id, n.info, n.seen, n.created,
    u.handle AS u_handle, u.name AS u_name, u.avatar AS u_avatar, u.color AS u_color, u.is_admin AS u_staff, b.title AS b_title
    FROM notes n LEFT JOIN users u ON u.id = n.actor LEFT JOIN books b ON b.id = n.book_id
    WHERE n.user_id = ?1 ORDER BY n.id DESC LIMIT 60`).bind(c.user.id).all()).results;
  return out(c, {
    notes: rows.map((r) => ({
      id: r.id, kind: r.kind, info: r.info, seen: !!r.seen, created: r.created,
      actor: r.u_handle ? author(r) : null,
      book: r.book_id && r.b_title ? { id: r.book_id, title: r.b_title } : null,
    })),
    unread: rows.filter((r) => !r.seen).length,
  });
}

async function seenNotes(c) {
  requireUser(c);
  await c.db.prepare('UPDATE notes SET seen = 1 WHERE user_id = ?1 AND seen = 0').bind(c.user.id).run();
  return out(c, { ok: true });
}

const ID = '([\\w-]{6,32})';
export const socialRoutes = [
  ['GET', new RegExp(`^/api/books/${ID}/comments$`), listComments],
  ['POST', new RegExp(`^/api/books/${ID}/comments$`), postComment],
  ['DELETE', new RegExp(`^/api/comments/${ID}$`), deleteComment],
  ['POST', new RegExp(`^/api/comments/${ID}/report$`), reportComment],
  ['POST', /^\/api\/users\/([A-Za-z0-9_]{3,20})\/follow$/, follow],
  ['GET', /^\/api\/me\/following$/, myFollowing],
  ['GET', /^\/api\/me\/notes$/, listNotes],
  ['POST', /^\/api\/me\/notes\/seen$/, seenNotes],
];
