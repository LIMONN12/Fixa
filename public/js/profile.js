// Виджеты профиля (Fixa 2.1): Огонёк, «Сейчас читаю», Витрина, цифры, достижения, друзья.
// Свой профиль собирается из того, что на устройстве (сразу и без сети), чужой — из ответа сервера:
// там только то, что человек открыл смотрящему (Витрину, «Сейчас читаю» и друзей — по его выбору).
import { h, icon, sheet, fill } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { cachedMe } from './api.js';
import { ogonyok, stageOf, STAGES } from './ogonyok.js';
import { ACHIEVEMENTS, pagesOf } from './journey-rules.js';
import { coverEl } from './covers.js';
import { bookcase } from './shelf.js';
import { avatarEl } from './auth.js';
import { journey, books as myBooks, initJourney } from './journey.js';
import { look } from './cosmetics.js';
import { lastReadAgo } from './world.js';
import { stats } from './stats.js';
import { nowReading, getTrack, findTrack } from './tracks.js';
import { trackCover, trackSheet, formatBadge } from './tracker.js';
import { trackForm } from './addbook.js';
import { bookCard } from './journey-ui.js';
import { friendsSheet, userFriendsSheet, privacySheet } from './people.js';
import './social-i18n.js';

const SHELF_MAX = 40;
const RARITY = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
const fmtDate = (ms) => new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
const moodOf = (ago) => (ago === 0 ? 'joy' : ago == null || ago <= 2 ? 'happy' : 'sleepy');

/** Прочтения с сервера → книги Витрины (одна книга — один корешок, перечитанные — «×2») */
function groupReads(reads) {
  const by = new Map();
  for (const r of reads || []) {
    let b = by.get(r.key);
    if (!b) by.set(r.key, (b = { key: r.key, title: r.title, author: r.author, words: r.words, finished: 0, rating: 0, fav: false, times: 0 }));
    b.times++;
    b.fav ||= !!r.fav;
    if (r.finished >= b.finished) { b.finished = r.finished; b.title = r.title || b.title; b.author = r.author || b.author; b.words = r.words || b.words; }
    if (r.rating && (!b.rating || r.finished >= b.ratedAt)) { b.rating = r.rating; b.ratedAt = r.finished; }
  }
  return [...by.values()].map((b) => ({ ...b, pages: pagesOf(b.words) })).sort((a, b) => b.finished - a.finished);
}

/** Виджеты чужого (или своего, глазами других) профиля из ответа /api/users/:ник */
export function fromServer(d) {
  const w = d?.widgets;
  if (!w) return null;
  return {
    own: false, user: d.user,
    og: { ...w.og },
    counts: w.counts || {}, ach: w.ach || [],
    shelf: w.shelf?.locked ? { locked: w.shelf.locked } : { books: groupReads(w.shelf?.reads), vit: w.shelf?.vit || {} },
    reading: w.reading?.locked ? { locked: w.reading.locked } : { list: (w.reading?.list || []).map((x) => ({ ...x, img: x.cover ? `/api/catalog/cover/${x.cover}` : null })) },
    friends: w.friends || null,
  };
}

/** Свой профиль — из данных на устройстве; друзья приходят с сервера (setFriends) */
export async function fromLocal(me) {
  await initJourney();
  const j = journey();
  const l = look();
  const list = myBooks().sort((a, b) => b.finished - a.finished);
  const now = await nowReading().catch(() => []);
  const days = Object.entries(stats.days || {}).filter(([k, d]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && (+d?.ms || 0) + (+d?.pm || 0) >= 60000).length;
  const got = new Set([...(j.unlocked || []), ...Object.keys(stats.unlocked || {})]);
  const ach = ACHIEVEMENTS.filter((a) => got.has(a.id)).map((a) => a.id);
  const ago = lastReadAgo();
  return {
    own: true, user: me,
    og: { name: l.name, hat: l.hat, neck: l.neck, glasses: l.glasses, skin: l.skin, level: j.level || 1, mood: moodOf(ago) },
    counts: { books: list.length, days, streak: j.summary?.bestStreak || 0, ach: ach.length },
    ach,
    shelf: { books: list, vit: l.vit },
    reading: { list: now },
    friends: null,
  };
}

// ---------------- Общие кусочки ----------------
const head = (title, extra, sub = null) => h('div', { class: 'pw-head' + (sub ? ' has-sub' : '') },
  h('div', { class: 'pw-head-main' }, h('h3', { class: 'pw-h', text: title }), sub), extra || null);
const linkBtn = (label, onClick, cls = '') => h('button', { class: 'link-btn ' + cls, onClick }, label, h('span', { class: 'chev', 'aria-hidden': 'true', text: '›' }));
/** У себя: кто видит этот виджет (нажать — открыть «Приватность») */
function seePill(level) {
  if (!level) return null;
  const [ic, label] = level === 'all' ? ['globe', t('pwSeeAll')] : level === 'me' ? ['lock', t('pwSeeMe')] : ['users', t('pwSeeFriends')];
  return h('button', { class: 'pw-see', onClick: () => privacySheet() }, icon(ic, 13), label);
}
function lockedCard(title, text) {
  return h('section', { class: 'pw pw-locked' },
    h('span', { class: 'pw-lock-ic', 'aria-hidden': 'true' }, icon('lock', 18)),
    h('span', { class: 'pw-lock-text' }, h('strong', { text: title }), h('small', { class: 'muted', text })));
}

// ---------------- Огонёк ----------------
function ogCard(P, ctx) {
  const og = P.og || {};
  const level = og.level || 1;
  const stage = stageOf(level);
  const name = (og.name || '').trim() || t('ogName');
  const mood = og.mood === 'joy' ? 'pwMoodJoy' : og.mood === 'sleepy' ? 'pwMoodSleepy' : 'pwMoodHappy';
  const box = h(P.own ? 'button' : 'div', { class: 'pw-og-box', onClick: P.own ? () => ctx.go('#/world') : null },
    h('span', { class: 'pw-og-art' }, ogonyok({ stage, mood: og.mood || 'happy', hat: og.hat, neck: og.neck, glasses: og.glasses, skin: og.skin, size: 82, label: name })),
    h('span', { class: 'pw-og-text' },
      h('strong', { class: 'pw-og-name', text: name }),
      h('span', { class: 'pw-og-stage', text: `${t('st_' + STAGES[stage - 1].id)} · ${t('jLevel', { n: nf(level) })}` }),
      h('small', { class: 'pw-og-mood' }, icon(og.mood === 'joy' ? 'sun' : og.mood === 'sleepy' ? 'moon' : 'sparkle', 14), t(mood))),
    P.own ? h('span', { class: 'chev', 'aria-hidden': 'true', text: '›' }) : null);
  return h('section', { class: 'pw pw-og' }, box);
}

// ---------------- Сейчас читаю ----------------
function readingRow(x, P, ctx) {
  const tr = P.own && x.trackId ? getTrack(x.trackId) : null;
  const cover = tr ? trackCover(tr, 'cover-sm') : coverEl({ id: x.docId || '', title: x.title, author: x.author, src: x.img || null }, 'cover-sm');
  const fmt = x.fmt === 'fixa' ? h('span', { class: 'lb-badge f-fixa' }, icon('book', 13), t('lbInFixa')) : formatBadge({ format: x.fmt });
  const onClick = () => {
    if (P.own) {
      if (x.docId) ctx.go('#/read/' + x.docId);
      else if (x.trackId) trackSheet(x.trackId, ctx);
      return;
    }
    // Чужая книга: «Добавить к себе» (или открыть свою, если она уже есть)
    const have = findTrack(x.title, x.author, x.cat || '');
    if (have) trackSheet(have.id, ctx);
    else trackForm(x.cat && x.cat.startsWith('ol:') ? { src: 'ol', id: x.cat, title: x.title, author: x.author, cover: x.cover || 0 } : { title: x.title, author: x.author }, ctx);
  };
  return h('button', { class: 'pw-book', onClick }, cover,
    h('span', { class: 'pw-book-text' },
      h('strong', { text: x.title }),
      x.author ? h('small', { class: 'muted', text: x.author }) : null,
      fmt,
      h('span', { class: 'pw-prog' }, h('span', { class: 'lb-bar' }, h('span', { style: { transform: `scaleX(${Math.max(0, Math.min(1, (x.pct || 0) / 100)).toFixed(3)})` } })),
        h('small', { text: `${nf(x.pct || 0)}%` }))));
}
function readingCard(P, ctx, priv) {
  const r = P.reading || { list: [] };
  const title = P.own ? t('pwReadingMe') : t('pwReading');
  if (r.locked) return r.locked === 'me' ? null : lockedCard(title, t('pwLockReading'));
  return h('section', { class: 'pw pw-reading' }, head(title, null, P.own ? seePill(priv?.reading) : null),
    r.list.length ? h('div', { class: 'pw-books' }, r.list.map((x) => readingRow(x, P, ctx)))
      : h('p', { class: 'muted small pw-empty', text: P.own ? t('pwReadingEmptyMe') : t('pwReadingEmpty') }));
}

// ---------------- Витрина ----------------
function bookInfo(b, ctx) {
  const have = findTrack(b.title, b.author);
  const s = sheet(h('div', { class: 'pw-binfo' },
    h('div', { class: 'tk-head' }, coverEl({ id: '', title: b.title, author: b.author }, 'cover-md'),
      h('div', { class: 'tk-head-text' },
        h('h3', { class: 'sheet-title', text: b.title }),
        b.author ? h('p', { class: 'muted', text: b.author }) : null,
        b.rating ? h('p', { class: 'jr-book-stars', 'aria-label': `${b.rating}/5`, text: '★'.repeat(b.rating) + '☆'.repeat(5 - b.rating) }) : null,
        h('small', { class: 'muted', text: t('pwFinished', { d: fmtDate(b.finished) }) + (b.times > 1 ? ` · ×${b.times}` : '') }))),
    have
      ? h('button', { class: 'btn big', onClick: () => { s.close(); setTimeout(() => trackSheet(have.id, ctx), 200); } }, icon('check', 18), t('abHave'))
      : h('button', { class: 'btn big primary', onClick: () => { s.close(); setTimeout(() => trackForm({ title: b.title, author: b.author }, ctx), 200); } }, icon('plus', 18), t('cbAdd'))), { label: b.title });
}
function allBooksSheet(P, ctx) {
  const list = P.shelf.books;
  const title = `${t('showcase')} · ${P.user?.name || ''}`;
  const s = sheet(h('div', { class: 'menu' }, h('h3', { class: 'sheet-title', text: title }),
    h('div', { class: 'sh-list' }, list.map((b) => h('button', { class: 'sh-row', onClick: () => { s.close(); setTimeout(() => bookInfo(b, ctx), 200); } },
      coverEl({ id: '', title: b.title, author: b.author }, 'jr-cover sh-row-cover'),
      h('span', { class: 'sh-row-text' },
        h('strong', {}, b.title, b.fav ? h('span', { class: 'sh-row-fav', 'aria-hidden': 'true' }, icon('heart', 12)) : null),
        h('small', { class: 'muted', text: [b.author, new Date(b.finished).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ') }),
        b.rating ? h('small', { class: 'jr-book-stars', text: '★'.repeat(b.rating) }) : null))))), { tall: true, label: title });
}
function shelfCard(P, ctx, priv) {
  const s = P.shelf || { books: [] };
  // Закрыто — замок; но если на Витрине пусто, и показывать нечего
  if (s.locked) return s.locked === 'me' || !P.counts?.books ? null : lockedCard(t('showcase'), t('pwLockShelf'));
  const list = s.books || [];
  const n = list.length;
  const extra = P.own ? linkBtn(t('decorate'), () => ctx.go('#/world/showcase')) : n > 8 ? linkBtn(t('pwAll'), () => allBooksSheet(P, ctx)) : null;
  const open = P.own ? (b) => bookCard(b.key, ctx) : (b) => bookInfo(b, ctx);
  return h('section', { class: 'pw pw-shelf' }, head(`${t('showcase')} · ${nf(n)} ${pl(n, 'books')}`, extra, P.own ? seePill(priv?.shelf) : null),
    n ? bookcase(list.slice(0, SHELF_MAX), s.vit, open) : h('div', { class: 'pw-shelf-empty' }, bookcase([], s.vit, open), h('p', { class: 'muted small', text: t('pwShelfEmpty') })));
}

// ---------------- В цифрах и достижения ----------------
function countsCard(P) {
  const c = P.counts || {};
  const tile = (ic, n, label, unit) => h('div', { class: 'pw-num' },
    h('span', { class: 'pw-num-ic', 'aria-hidden': 'true' }, icon(ic, 16)),
    h('strong', {}, nf(n || 0), unit ? h('span', { class: 'pw-unit', text: ' ' + unit }) : null),
    h('small', { text: label }));
  return h('section', { class: 'pw pw-counts' }, head(t('pwNumbers')),
    h('div', { class: 'pw-nums' },
      tile('books', c.books, t('pwNBooks')),
      tile('sun', c.days, t('pwNDays')),
      tile('flame', c.streak, t('pwNStreak'), pl(c.streak || 0, 'days')),
      tile('trophy', c.ach, t('pwNAch'))));
}
function achInfo(a) {
  const s = sheet(h('div', { class: 'jr-ach-sheet' },
    h('div', { class: 'jr-ach-big got', 'aria-hidden': 'true', text: a.icon }),
    h('h3', { class: 'sheet-title', text: t('b_' + a.id) }),
    h('p', { class: 'muted', text: t('bd_' + a.id) }),
    h('div', { class: 'jr-ach-meta' }, h('span', { class: 'jr-rarity r-' + a.rarity, text: t('r_' + a.rarity) })),
    h('button', { class: 'btn primary', onClick: () => s.close() }, t('ok'))), { label: t('b_' + a.id) });
}
function achAllSheet(got) {
  const s = sheet(h('div', {}, h('h3', { class: 'sheet-title', text: t('jAchievements') }),
    h('div', { class: 'badges' }, got.map((a) => h('button', { class: 'badge-tile got', onClick: () => { s.close(); setTimeout(() => achInfo(a), 200); } }, h('span', { class: 'badge-ic', text: a.icon }), h('small', { text: t('b_' + a.id) }))))), { tall: true, label: t('jAchievements') });
}
function achCard(P, ctx) {
  const ids = new Set(P.ach || []);
  const got = ACHIEVEMENTS.filter((a) => ids.has(a.id)).sort((a, b) => RARITY.indexOf(a.rarity) - RARITY.indexOf(b.rarity));
  const extra = P.own ? linkBtn(t('pwAll'), () => ctx.go('#/journey')) : got.length > 8 ? linkBtn(t('pwAll'), () => achAllSheet(got)) : null;
  return h('section', { class: 'pw pw-ach' }, head(`${t('jAchievements')} · ${t('jAchCount', { a: nf(got.length), b: nf(ACHIEVEMENTS.length) })}`, extra),
    got.length ? h('div', { class: 'pw-badges' }, got.slice(0, 8).map((a) => h('button', { class: 'badge-tile got', onClick: () => achInfo(a) }, h('span', { class: 'badge-ic', text: a.icon }), h('small', { text: t('b_' + a.id) }))))
      : h('p', { class: 'muted small pw-empty', text: t('pwAchEmpty') }));
}

// ---------------- Друзья ----------------
function friendsCard(P, ctx, priv) {
  const f = P.friends;
  if (!f) return null;
  const title = `${t('frFriends')} · ${nf(f.n || 0)}`;
  if (f.locked) return f.locked === 'me' || !f.n ? null : lockedCard(title, t('pwLockFriends'));
  const list = f.list || [];
  const requests = P.own ? cachedMe()?.requests || 0 : 0;
  const extra = P.own ? linkBtn(t('pwAll'), () => friendsSheet(ctx)) : f.n > list.length ? linkBtn(t('pwAll'), () => userFriendsSheet(P.user, ctx)) : null;
  return h('section', { class: 'pw pw-friends' }, head(title, extra, P.own ? seePill(priv?.friends) : null),
    requests ? h('button', { class: 'pw-requests', onClick: () => friendsSheet(ctx, { tab: 'incoming' }) }, icon('userPlus', 18), t('pwRequestsN', { n: nf(requests) }), h('span', { class: 'chev', 'aria-hidden': 'true', text: '›' })) : null,
    list.length ? h('div', { class: 'pp-strip' }, list.map((u) => h('button', { class: 'pp-face', onClick: () => ctx.go('#/u/' + u.handle) }, avatarEl(u, 52), h('small', { text: u.name }))))
      : h('p', { class: 'muted small pw-empty', text: P.own ? t('fsNoFriendsText') : t('fsNoFriends') }));
}

/**
 * Все виджеты профиля. P — fromServer() или fromLocal(); priv — приватность (у своего профиля — подсказки
 * «кто видит»). Возвращает блок с методом setFriends(f) — друзья своего профиля приходят позже.
 */
export function profileWidgets(P, ctx, { priv = null } = {}) {
  const friendsSlot = h('div', { class: 'pw-slot' }, friendsCard(P, ctx, priv));
  const box = h('div', { class: 'pw-list' },
    ogCard(P, ctx), readingCard(P, ctx, priv), shelfCard(P, ctx, priv), countsCard(P), achCard(P, ctx), friendsSlot);
  box.setFriends = (f, p = priv) => { P.friends = f; fill(friendsSlot, friendsCard(P, ctx, p)); };
  return box;
}
