// Друзья, поиск людей и то, что видно в чужом профиле.
// Друзья — как во ВКонтакте: заявка в друзья — это подписка с friend = 1 (новые книги человека приходят
// в «Подписки» сразу). Принять — подписаться в ответ. Отклонить — человек остаётся в подписчиках
// (declined = 1), и заявка больше не висит. Друзья — когда оба хотят дружить.
// Старые подписки (до друзей) — friend = 0: это просто подписка на книги, а не заявка.
import {
  DAY, HttpError, now, out, readBody, limit, requireUser, requireActive, clampInt, text, likePattern,
  privacyOf, PRIVACY_KEYS, PRIVACY_LEVELS, userSearch,
} from './core.js';
import { TITLES } from '../public/js/journey-rules.js';
import { cleanLook, LOOK_DEFAULT } from '../public/js/items.js';

const PAGE = 20;
const titleId = (x) => (TITLES.some((t) => t.id === x) ? x : TITLES[0].id);

/** Изменения приватности из запроса → поля таблицы users */
export function mergePrivacy(u, x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new HttpError(400, 'bad_input');
  const cur = privacyOf(u);
  for (const k of PRIVACY_KEYS) {
    if (!(k in x)) continue;
    if (!PRIVACY_LEVELS.includes(x[k])) throw new HttpError(400, 'bad_input');
    cur[k] = x[k];
  }
  if ('find' in x) cur.find = !!x.find;
  const { find, ...rest } = cur;
  return { privacy: JSON.stringify(rest), findable: find ? 1 : 0 };
}

/** Видно ли то, что человек открыл уровню level, тому, кто с ним в отношении rel */
export const canSee = (level, rel) => rel === 'self' || level === 'all' || (level === 'friends' && rel === 'friend');

/**
 * Отношение «я → он» по двум подпискам: mine (я на него) и theirs (он на меня).
 * friend — друзья; incoming — он зовёт в друзья; outgoing — я позвал, ждём ответа;
 * following — я в подписчиках (мою заявку отклонили или убрали из друзей); subscribed — старая подписка
 * на книги (до друзей), её можно превратить в заявку; none — ничего.
 */
export function relationOf(mine, theirs) {
  if (mine?.friend && theirs?.friend) return 'friend';
  if (theirs?.friend && !theirs.declined) return 'incoming';
  if (mine?.friend && !mine.declined) return 'outgoing';
  if (mine) return mine.friend ? 'following' : 'subscribed';
  return 'none';
}

const ph = (n, from = 1) => Array.from({ length: n }, (_, i) => '?' + (i + from)).join(',');

/** Отношения текущего человека к списку людей: Map(id → relation) */
async function relations(c, ids) {
  const res = new Map();
  if (!c.user || !ids.length) return res;
  const rows = (await c.db.prepare(`SELECT user_id, target, friend, declined FROM follows WHERE (user_id = ?1 AND target IN (${ph(ids.length, 2)})) OR (target = ?1 AND user_id IN (${ph(ids.length, 2)}))`)
    .bind(c.user.id, ...ids).all()).results;
  for (const id of ids) {
    if (id === c.user.id) { res.set(id, 'self'); continue; }
    const mine = rows.find((r) => r.user_id === c.user.id && r.target === id);
    const theirs = rows.find((r) => r.user_id === id && r.target === c.user.id);
    res.set(id, relationOf(mine, theirs));
  }
  return res;
}
async function relationTo(c, id) {
  if (!c.user) return 'none';
  if (c.user.id === id) return 'self';
  return (await relations(c, [id])).get(id) || 'none';
}

export async function friendCount(c, userId) {
  const r = await c.db.prepare('SELECT COUNT(*) AS n FROM follows a JOIN follows b ON b.user_id = a.target AND b.target = a.user_id JOIN users u ON u.id = a.target WHERE a.user_id = ?1 AND a.friend = 1 AND b.friend = 1 AND u.banned < ?2').bind(userId, now()).first();
  return r?.n || 0;
}

/** Сколько заявок в друзья ждут ответа (для значка в профиле) */
export async function incomingCount(c) {
  if (!c.user) return 0;
  const r = await c.db.prepare(`SELECT COUNT(*) AS n FROM follows a JOIN users u ON u.id = a.user_id LEFT JOIN follows b ON b.user_id = ?1 AND b.target = a.user_id
    WHERE a.target = ?1 AND a.friend = 1 AND a.declined = 0 AND (b.user_id IS NULL OR b.friend = 0) AND u.banned < ?2`).bind(c.user.id, now()).first();
  return r?.n || 0;
}

const PERSON_COLS = 'u.id, u.handle, u.name, u.avatar, u.color, u.is_admin, jl.level AS j_level, jl.title AS j_title';
const person = (r, relation) => ({
  handle: r.handle, name: r.name, avatar: r.avatar, color: r.color, staff: r.is_admin > 0 || undefined,
  level: r.j_level || 1, title: titleId(r.j_title), relation,
});

async function friendsOf(c, userId, max = 500) {
  return (await c.db.prepare(`SELECT ${PERSON_COLS}, MAX(a.created, b.created) AS f_at FROM follows a JOIN follows b ON b.user_id = a.target AND b.target = a.user_id
    JOIN users u ON u.id = a.target LEFT JOIN journey jl ON jl.user_id = u.id
    WHERE a.user_id = ?1 AND a.friend = 1 AND b.friend = 1 AND u.banned < ?2 ORDER BY f_at DESC LIMIT ${max}`).bind(userId, now()).all()).results;
}
async function withRelations(c, rows) {
  const rel = await relations(c, rows.map((r) => r.id));
  return rows.map((r) => person(r, rel.get(r.id) || 'none'));
}

// ---------------- Заявки, друзья, подписки ----------------
/**
 * POST /api/users/:ник/friend { action }
 * add — позвать в друзья (или принять заявку, если он уже зовёт); decline — отклонить заявку (он остаётся
 * в подписчиках); remove — отменить заявку, убрать из друзей или отписаться.
 */
async function friendAction(c, handle) {
  requireActive(c);
  const body = await readBody(c);
  const action = ['add', 'decline', 'remove'].includes(body.action) ? body.action : null;
  if (!action) throw new HttpError(400, 'bad_input');
  const target = await c.db.prepare('SELECT id, followers FROM users WHERE handle = ?1').bind(handle.toLowerCase()).first();
  if (!target) throw new HttpError(404, 'not_found');
  if (target.id === c.user.id) throw new HttpError(400, 'bad_input');
  const me = c.user.id, t = now();
  const rows = (await c.db.prepare('SELECT user_id, target, friend, declined FROM follows WHERE (user_id = ?1 AND target = ?2) OR (user_id = ?2 AND target = ?1)').bind(me, target.id).all()).results;
  const mine = rows.find((r) => r.user_id === me) || null;
  const theirs = rows.find((r) => r.user_id === target.id) || null;
  const stmts = [];
  const note = (kind) => stmts.push(c.db.prepare('INSERT INTO notes (user_id, kind, actor, created) VALUES (?1, ?2, ?3, ?4)').bind(target.id, kind, me, t));
  if (action === 'add') {
    await limit(c, 'fr:' + me, 100, DAY);
    if (!mine) {
      stmts.push(c.db.prepare('INSERT OR IGNORE INTO follows (user_id, target, created, friend, declined) VALUES (?1, ?2, ?3, 1, 0)').bind(me, target.id, t));
      stmts.push(c.db.prepare('UPDATE users SET followers = followers + 1 WHERE id = ?1').bind(target.id));
    } else if (!mine.friend) {
      stmts.push(c.db.prepare('UPDATE follows SET friend = 1, declined = 0 WHERE user_id = ?1 AND target = ?2').bind(me, target.id));
    }
    if (theirs?.friend) {
      // Он уже звал — теперь друзья
      if (theirs.declined) stmts.push(c.db.prepare('UPDATE follows SET declined = 0 WHERE user_id = ?1 AND target = ?2').bind(target.id, me));
      if (!mine?.friend || mine.declined) stmts.push(c.db.prepare('UPDATE follows SET declined = 0 WHERE user_id = ?1 AND target = ?2').bind(me, target.id));
      stmts.push(c.db.prepare("UPDATE notes SET seen = 1 WHERE user_id = ?1 AND actor = ?2 AND kind = 'friend_req'").bind(me, target.id));
      if (!(await c.db.prepare("SELECT 1 FROM notes WHERE user_id = ?1 AND actor = ?2 AND kind = 'friend_ok' AND created > ?3").bind(target.id, me, t - 7 * DAY).first())) note('friend_ok');
    } else if (!mine?.friend) {
      // Одна заявка от одного человека за неделю — повторные «позвать/отменить» не шумят
      if (!(await c.db.prepare("SELECT 1 FROM notes WHERE user_id = ?1 AND actor = ?2 AND kind = 'friend_req' AND created > ?3").bind(target.id, me, t - 7 * DAY).first())) note('friend_req');
    }
  } else if (action === 'decline') {
    if (theirs?.friend && !theirs.declined && !mine?.friend) stmts.push(c.db.prepare('UPDATE follows SET declined = 1 WHERE user_id = ?1 AND target = ?2').bind(target.id, me));
    stmts.push(c.db.prepare("UPDATE notes SET seen = 1 WHERE user_id = ?1 AND actor = ?2 AND kind = 'friend_req'").bind(me, target.id));
  } else {
    if (mine) {
      stmts.push(c.db.prepare('DELETE FROM follows WHERE user_id = ?1 AND target = ?2').bind(me, target.id));
      stmts.push(c.db.prepare('UPDATE users SET followers = MAX(0, followers - 1) WHERE id = ?1').bind(target.id));
      // Непрочитанная заявка исчезает у него вместе с отменой
      stmts.push(c.db.prepare("DELETE FROM notes WHERE user_id = ?1 AND actor = ?2 AND kind IN ('friend_req', 'friend_ok') AND seen = 0").bind(target.id, me));
    }
    // Был другом или звал — остаётся подписчиком, без повторной заявки
    if (theirs?.friend && !theirs.declined) stmts.push(c.db.prepare('UPDATE follows SET declined = 1 WHERE user_id = ?1 AND target = ?2').bind(target.id, me));
  }
  if (stmts.length) await c.db.batch(stmts);
  const fresh = (await c.db.prepare('SELECT user_id, friend, declined FROM follows WHERE (user_id = ?1 AND target = ?2) OR (user_id = ?2 AND target = ?1)').bind(me, target.id).all()).results;
  const followers = (await c.db.prepare('SELECT followers FROM users WHERE id = ?1').bind(target.id).first())?.followers || 0;
  const friends = await friendCount(c, target.id);
  return out(c, {
    relation: relationOf(fresh.find((r) => r.user_id === me), fresh.find((r) => r.user_id === target.id)),
    friends, followers, subscribers: Math.max(0, followers - friends),
  });
}

/** GET /api/me/friends — друзья, заявки ко мне и мои подписки (кто не в друзьях) */
async function myFriends(c) {
  requireUser(c);
  const me = c.user.id, t = now();
  const [inc, sub] = await c.db.batch([
    c.db.prepare(`SELECT ${PERSON_COLS}, a.created AS f_at FROM follows a JOIN users u ON u.id = a.user_id LEFT JOIN journey jl ON jl.user_id = u.id
      LEFT JOIN follows b ON b.user_id = ?1 AND b.target = a.user_id
      WHERE a.target = ?1 AND a.friend = 1 AND a.declined = 0 AND (b.user_id IS NULL OR b.friend = 0) AND u.banned < ?2 ORDER BY a.created DESC LIMIT 200`).bind(me, t),
    c.db.prepare(`SELECT ${PERSON_COLS}, a.created AS f_at, a.friend AS m_friend, a.declined AS m_declined, b.user_id AS t_id, b.friend AS t_friend, b.declined AS t_declined FROM follows a JOIN users u ON u.id = a.target LEFT JOIN journey jl ON jl.user_id = u.id
      LEFT JOIN follows b ON b.user_id = a.target AND b.target = ?1
      WHERE a.user_id = ?1 AND NOT (a.friend = 1 AND b.friend = 1 AND b.user_id IS NOT NULL) ORDER BY a.created DESC LIMIT 300`).bind(me),
  ]);
  const friends = await friendsOf(c, me);
  return out(c, {
    friends: friends.map((r) => person(r, 'friend')),
    incoming: inc.results.map((r) => person(r, 'incoming')),
    following: sub.results.map((r) => person(r, relationOf({ friend: r.m_friend, declined: r.m_declined }, r.t_id ? { friend: r.t_friend, declined: r.t_declined } : null))),
  });
}

/** GET /api/users/:ник/friends — друзья человека, если он их показывает */
async function userFriends(c, handle) {
  const u = await c.db.prepare('SELECT id, privacy, findable, banned FROM users WHERE handle = ?1').bind(handle.toLowerCase()).first();
  if (!u || (u.banned > now() && c.user?.id !== u.id)) throw new HttpError(404, 'not_found');
  const rel = await relationTo(c, u.id);
  if (!canSee(privacyOf(u).friends, rel)) throw new HttpError(403, 'private');
  return out(c, { users: await withRelations(c, await friendsOf(c, u.id)) });
}

// ---------------- Поиск людей ----------------
let searchFilled = false;
/** Строка поиска у старых профилей (до 2.1) заполняется при первых поисках */
async function backfillSearch(c) {
  if (searchFilled) return;
  const rows = (await c.db.prepare("SELECT id, handle, name FROM users WHERE search = '' LIMIT 400").all()).results;
  for (let i = 0; i < rows.length; i += 50) {
    await c.db.batch(rows.slice(i, i + 50).map((r) => c.db.prepare('UPDATE users SET search = ?1 WHERE id = ?2').bind(userSearch(r.handle, r.name), r.id)));
  }
  if (rows.length < 400) searchFilled = true;
}

/**
 * GET /api/people?q=…&offset=… — люди Fixa: по имени или @нику, а без запроса — читатели
 * с самым высоким уровнем. Кто выключил «Находить меня в поиске», здесь не появляется.
 */
async function people(c) {
  const q = text((c.url.searchParams.get('q') || '').slice(0, 40), { max: 40 }).replace(/^@+/, '').normalize('NFC').toLowerCase().replace(/ё/g, 'е').trim();
  const offset = clampInt(c.url.searchParams.get('offset') || 0, 0, 400);
  await limit(c, 'ppl:' + (c.user?.id || c.ip), 600, 3600);
  const t = now();
  const args = [t];
  let where = 'u.findable = 1 AND u.banned < ?1';
  if (c.user) { args.push(c.user.id); where += ` AND u.id != ?${args.length}`; }
  let order = 'COALESCE(jl.level, 0) DESC, u.last_seen DESC';
  if (q.length >= 2) {
    await backfillSearch(c);
    args.push(likePattern(q));
    where += ` AND u.search LIKE ?${args.length} ESCAPE '\\'`;
    args.push(q);
    order = `(u.handle = ?${args.length}) DESC, ` + order;
  } else if (q) return out(c, { users: [], next: null });
  args.push(PAGE + 1, offset);
  const rows = (await c.db.prepare(`SELECT ${PERSON_COLS} FROM users u LEFT JOIN journey jl ON jl.user_id = u.id WHERE ${where} ORDER BY ${order} LIMIT ?${args.length - 1} OFFSET ?${args.length}`)
    .bind(...args).all()).results;
  const page = rows.slice(0, PAGE);
  return out(c, { users: await withRelations(c, page), next: rows.length > PAGE ? offset + PAGE : null });
}

// ---------------- Что видно в профиле ----------------
const int = (v, hi = 1e9) => clampInt(v || 0, 0, hi);
/** Настроение Огонька по последнему дню чтения: сияет (сегодня), спокоен (1–2 дня), дремлет (дольше) */
function moodOf(last) {
  if (typeof last !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(last)) return 'happy';
  const [y, m, d] = last.split('-').map(Number);
  const ago = Math.round((Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) - Date.UTC(y, m - 1, d)) / 864e5);
  return ago <= 0 ? 'joy' : ago <= 2 ? 'happy' : 'sleepy';
}
const readPub = (r) => ({
  key: r.key, n: r.n, title: r.title, author: r.author, genre: r.genre, year: r.year, words: r.words,
  finished: r.finished, rating: r.rating, fav: !!r.fav, kind: r.kind || 0,
});

/**
 * Виджеты профиля для того, кто смотрит: Огонёк, цифры и достижения — всем; Витрина, «Сейчас читаю»
 * и друзья — по выбору человека (по умолчанию — друзьям). Воспоминания и время чтения не показываются никому.
 */
export async function profileExtra(c, u, own, hidden) {
  // ?as=guest — свой профиль глазами того, кто не в друзьях («Публичная страница»)
  const asGuest = own && c.url.searchParams.get('as') === 'guest';
  const relation = own ? (asGuest ? 'none' : 'self') : await relationTo(c, u.id);
  const friends = await friendCount(c, u.id);
  if (hidden) return { relation, friends, widgets: null };
  const priv = privacyOf(u);
  const jr = await c.db.prepare('SELECT level, title, data FROM journey WHERE user_id = ?1').bind(u.id).first();
  let data = {};
  try { data = JSON.parse(jr?.data || '{}') || {}; } catch {}
  const look = data.look && typeof data.look === 'object' ? cleanLook(data.look) : { ...LOOK_DEFAULT };
  const pub = data.pub && typeof data.pub === 'object' ? data.pub : {};
  const ach = Array.isArray(data.unlocked) ? data.unlocked.filter((x) => typeof x === 'string' && x.length < 40).slice(0, 100) : [];
  const widgets = {
    og: { name: look.name || '', hat: look.hat, neck: look.neck, glasses: !!look.glasses, skin: look.skin, level: jr?.level || 1, mood: moodOf(pub.last) },
    counts: { books: int(pub.books), days: int(pub.days), streak: int(pub.streak), ach: ach.length },
    ach,
  };
  if (canSee(priv.shelf, relation)) {
    const reads = (await c.db.prepare('SELECT key, n, title, author, genre, year, words, finished, rating, fav, kind FROM reads WHERE user_id = ?1 AND deleted = 0 ORDER BY finished DESC LIMIT 400').bind(u.id).all()).results;
    widgets.shelf = { reads: reads.map(readPub), vit: look.vit };
  } else widgets.shelf = { locked: priv.shelf };
  widgets.reading = canSee(priv.reading, relation)
    ? { list: Array.isArray(data.now?.list) ? data.now.list.slice(0, 4) : [] }
    : { locked: priv.reading };
  widgets.friends = canSee(priv.friends, relation)
    ? { n: friends, list: await withRelations(c, await friendsOf(c, u.id, 12)) }
    : { n: friends, locked: priv.friends };
  return { relation, friends, widgets, privacy: own ? priv : undefined };
}

export const friendsRoutes = [
  ['POST', /^\/api\/users\/([A-Za-z0-9_]{3,20})\/friend$/, friendAction],
  ['GET', /^\/api\/users\/([A-Za-z0-9_]{3,20})\/friends$/, userFriends],
  ['GET', /^\/api\/me\/friends$/, myFriends],
  ['GET', /^\/api\/people$/, people],
];
