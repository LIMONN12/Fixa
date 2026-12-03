// Вкладка «Путь» и экран «Книга прочитана». Данные и правила — journey.js / journey-rules.js.
import { h, icon, sheet, haptic, stagger, fill, toast, confirmSheet } from './ui.js';
import { t, nf, pl, lang, fmtDuration } from './i18n.js';
import { stats, today, dayKey } from './stats.js';
import { cachedMe } from './api.js';
import { coverEl } from './covers.js';
import { getDoc } from './db.js';
import { confetti } from './celebrate.js';
import { ACHIEVEMENTS, TITLES, GENRES, RULES, momentum, nearest, readXP, pagesOf } from './journey-rules.js';
import { journey, shownTitle, setTitle, allReads, updateRead, onJourney, markVisited, books, updateBook, shelves, addShelf, toggleShelf } from './journey.js';

const CATS = ['books', 'habit', 'time', 'genres', 'feats', 'fixa'];
const titleOf = (id) => TITLES.find((x) => x.id === id) || TITLES[0];
const fmtDate = (ms) => new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
const isGot = (a, j) => !!stats.unlocked[a.id] || j.unlocked.includes(a.id);

// ---------------- Вкладка «Путь» ----------------
export function renderJourney(root, ctx, { animate = false } = {}) {
  markVisited();
  const main = h('main', { class: 'lib-main jr-main' });
  const page = h('div', { class: 'page journey' },
    h('header', { class: 'lib-bar' },
      h('button', { class: 'icon-btn tinted', 'aria-label': t('back'), onClick: () => ctx.go('#/world') }, icon('back')),
      h('h1', { class: 'small-title', text: t('path') }),
      h('button', { class: 'icon-btn tinted', 'aria-label': t('statsTitle'), onClick: () => import('./statsui.js').then((m) => m.statsSheet(ctx)) }, icon('chart'))),
    main, ctx.tabBar('world'));
  fill(root, page);
  let alive = true;
  let timer = 0;

  function paint() {
    const j = journey();
    const list = books().sort((a, b) => b.finished - a.finished);
    fill(main,
      hero(j),
      momentumCard(),
      recentSection(list, ctx),
      nearestSection(j),
      achievementsSection(j),
      h('p', { class: 'muted small center jr-note', text: t('jPrivacy') }));
  }
  paint();
  if (animate) stagger(main.children, 8);
  // Опыт растёт и во время чтения в другой вкладке — перерисовываем, но не чаще раза в секунду
  const off = onJourney((type) => {
    if (!alive || (type !== 'change' && type !== 'reads')) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (alive) paint(); }, 600);
  });
  return { cleanup: () => { alive = false; clearTimeout(timer); off(); } };
}

function hero(j) {
  const id = shownTitle(j);
  const ti = titleOf(id);
  const span = j.next - j.cur;
  const pct = span > 0 ? Math.min(1, (j.xp - j.cur) / span) : 1;
  const me = cachedMe();
  return h('section', { class: 'jr-hero' },
    h('button', { class: 'jr-hero-top', onClick: () => titlesSheet(), 'aria-label': t('jTitles') },
      h('span', { class: 'jr-emblem', 'aria-hidden': 'true', text: ti.icon }),
      h('span', { class: 'jr-hero-text' },
        me ? h('small', { text: me.name }) : null,
        h('strong', { text: t('ti_' + id) }),
        h('span', { class: 'jr-lvl', text: t('jLevel', { n: nf(j.level) }) })),
      h('span', { class: 'chev', text: '›' })),
    h('div', { class: 'jr-bar', role: 'progressbar', 'aria-label': t('jLevel', { n: j.level }), 'aria-valuemin': '0', 'aria-valuemax': String(span), 'aria-valuenow': String(j.xp - j.cur) },
      h('span', { style: { transform: `scaleX(${pct.toFixed(4)})` } })),
    h('div', { class: 'jr-bar-legend' },
      h('small', { text: t('jXpN', { n: nf(j.xp) }) }),
      h('small', { text: j.level >= RULES.maxLevel ? t('jMaxLevel') : t('jToNext', { n: nf(j.next - j.xp), l: j.level + 1 }) })),
    h('button', { class: 'jr-link', onClick: () => xpSheet() }, t('jHowXp')));
}

function momentumCard() {
  const key = dayKey();
  const m = momentum(stats.days, key);
  const diff = m.days - m.prev;
  const wd = new Intl.DateTimeFormat(lang, { weekday: 'short' });
  const d = today();
  return h('section', { class: 'jr-card jr-momentum' },
    h('div', { class: 'jr-card-head' },
      h('h3', { text: t('jMomentum') }),
      h('small', { class: 'muted', text: t('jGoalToday', { a: nf(Math.floor(((d.ms || 0) + (d.pm || 0)) / 60000)), b: nf(stats.goalMin) }) })),
    h('div', { class: 'jr-week' }, m.week.map((x) => {
      const [y, mo, da] = x.key.split('-').map(Number);
      return h('span', { class: 'jr-day' + (x.on ? ' on' : '') + (x.met ? ' met' : '') + (x.key === key ? ' today' : '') },
        h('i', { 'aria-hidden': 'true' }), h('small', { text: wd.format(new Date(y, mo - 1, da)).replace('.', '') }));
    })),
    h('p', { class: 'jr-mtext' },
      h('strong', { text: m.days ? t('jMomentumText', { n: m.days }) : t('jMomentumZero') }),
      m.days ? h('small', { class: 'muted block', text: diff > 0 ? t('jMomentumUp', { n: diff }) : diff < 0 ? t('jMomentumDown', { n: -diff }) : t('jMomentumSame') }) : null));
}

export function bookCover(r, cls = 'jr-cover') {
  // Обложка — у книги в библиотеке (если она ещё там); иначе сгенерированная с названием
  // Книга без файла — её обложка лежит под ключом «t:id» (если её скачали)
  if (!r.docId && r.trackId) return coverEl({ id: 't:' + r.trackId, title: r.title, author: r.author, cover: true }, cls);
  return coverEl({ id: r.docId || '', title: r.title, author: r.author, cover: !!r.docId }, cls);
}

function recentSection(reads, ctx) {
  const head = h('div', { class: 'jr-sec-head' },
    h('h4', { class: 'ap-title', text: reads.length ? `${t('jRecent')} · ${nf(reads.length)}` : t('jRecent') }),
    reads.length ? h('button', { class: 'jr-more', onClick: () => ctx.go('#/world/showcase') }, t('jSeeAll'), h('span', { class: 'chev', text: '›' })) : null);
  if (!reads.length) {
    return h('section', { class: 'jr-sec' }, head,
      h('div', { class: 'jr-card jr-empty' },
        h('span', { class: 'jr-empty-ic', 'aria-hidden': 'true', text: '🧭' }),
        h('strong', { text: t('jWelcomeTitle') }),
        h('p', { class: 'muted', text: t('jRecentEmpty') }),
        h('button', { class: 'btn small primary', onClick: () => ctx.go('#/') }, icon('book', 16), t('jOpenLibrary'))));
  }
  return h('section', { class: 'jr-sec' }, head,
    h('div', { class: 'jr-shelf' }, reads.slice(0, 20).map((r) => h('button', { class: 'jr-book', onClick: () => bookCard(r.key, ctx) },
      bookCover(r),
      h('span', { class: 'jr-book-title', text: r.title }),
      r.rating ? h('small', { class: 'jr-book-stars', 'aria-label': t('jStars', { n: r.rating }), text: '★'.repeat(r.rating) })
        : h('small', { class: 'muted', text: new Date(r.finished).toLocaleDateString(lang, { day: 'numeric', month: 'short' }) })))));
}

function progressRow(a, value) {
  const p = Math.min(1, value / a.goal);
  return h('div', { class: 'jr-prog' },
    h('div', { class: 'jr-bar small' }, h('span', { style: { transform: `scaleX(${p.toFixed(4)})` } })),
    h('small', { class: 'muted', text: t('jProgressOf', { a: nf(Math.min(value, a.goal)), b: nf(a.goal) }) }));
}

function nearestSection(j) {
  const list = nearest(j, new Set(Object.keys(stats.unlocked)), 3);
  if (!list.length) return null;
  return h('section', { class: 'jr-sec' },
    h('h4', { class: 'ap-title', text: t('jNearest') }),
    h('div', { class: 'jr-card jr-near' }, list.map(({ a, value }) => h('button', { class: 'jr-near-row', onClick: () => achievementSheet(a) },
      h('span', { class: 'jr-near-ic', 'aria-hidden': 'true', text: a.icon }),
      h('span', { class: 'jr-near-text' }, h('strong', { text: t('b_' + a.id) }), h('small', { class: 'muted', text: t('bd_' + a.id) }), progressRow(a, value))))));
}

function achievementsSection(j) {
  const got = ACHIEVEMENTS.filter((a) => isGot(a, j)).length;
  return h('section', { class: 'jr-sec' },
    h('h4', { class: 'ap-title', text: `${t('jAchievements')} · ${t('jAchCount', { a: nf(got), b: nf(ACHIEVEMENTS.length) })}` }),
    CATS.map((cat) => h('div', { class: 'jr-cat' },
      h('small', { class: 'jr-cat-title', text: t('jc_' + cat) }),
      h('div', { class: 'badges' }, ACHIEVEMENTS.filter((a) => a.cat === cat).map((a) => {
        const on = isGot(a, j);
        const secret = a.hidden && !on;
        return h('button', { class: 'badge-tile' + (on ? ' got' : '') + (secret ? ' secret' : ''), onClick: () => achievementSheet(a) },
          h('span', { class: 'badge-ic', text: secret ? '❓' : a.icon }), h('small', { text: secret ? '???' : t('b_' + a.id) }));
      })))));
}

// ---------------- Листы ----------------
function achievementSheet(a) {
  const j = journey();
  const at = stats.unlocked[a.id];
  const on = isGot(a, j);
  const secret = a.hidden && !on;
  const s = sheet(h('div', { class: 'jr-ach-sheet' },
    h('div', { class: 'jr-ach-big' + (on ? ' got' : ''), 'aria-hidden': 'true', text: secret ? '❓' : a.icon }),
    h('h3', { class: 'sheet-title', text: secret ? t('jHidden') : t('b_' + a.id) }),
    h('p', { class: 'muted', text: secret ? t('jHiddenText') : t('bd_' + a.id) }),
    h('div', { class: 'jr-ach-meta' },
      h('span', { class: 'jr-rarity r-' + a.rarity, text: t('r_' + a.rarity) }),
      h('span', { class: 'jr-xp-pill', text: t('jPlusXp', { n: nf(RULES.rarityXp[a.rarity]) }) })),
    on ? h('p', { class: 'small muted', text: at ? t('jUnlockedOn', { d: fmtDate(at) }) : '' })
      : secret ? null : progressRow(a, j.progress[a.id] || 0),
    h('button', { class: 'btn primary', onClick: () => s.close() }, t('ok'))), { label: secret ? t('jHidden') : t('b_' + a.id) });
}

function titlesSheet() {
  const list = h('div', { class: 'jr-titles' });
  const paint = () => {
    const j = journey();
    const shown = shownTitle(j);
    fill(list, TITLES.map((ti) => {
      const open = j.level >= ti.level;
      return h('button', { class: 'jr-title-row' + (ti.id === shown ? ' on' : ''), disabled: !open, 'aria-pressed': String(ti.id === shown),
        onClick: () => { setTitle(ti.id); haptic(); paint(); } },
        h('span', { class: 'jr-title-ic', 'aria-hidden': 'true', text: open ? ti.icon : '🔒' }),
        h('span', {}, h('strong', { text: t('ti_' + ti.id) }), h('small', { class: 'block muted', text: ti.id === shown ? t('jTitleShown') : t('jTitleLocked', { n: ti.level }) })),
        ti.id === shown ? icon('check', 20) : null);
    }));
  };
  paint();
  sheet(h('div', {}, h('h3', { class: 'sheet-title', text: t('jTitles') }), h('p', { class: 'muted small', text: t('jTitleChoose') }), list), { tall: true, label: t('jTitles') });
}

function xpSheet() {
  const j = journey();
  const b = j.breakdown;
  const s = sheet(h('div', { class: 'jr-rules' },
    h('h3', { class: 'sheet-title', text: t('jHowXp') }),
    h('ul', { class: 'jr-rule-list' },
      [['📖', 'jRuleReading'], ['🎯', 'jRuleGoal'], ['📗', 'jRuleBook'], ['✂️', 'jRuleShort'], ['🔎', 'jRuleShare'], ['🔁', 'jRuleReread'], ['📜', 'jRuleComeback'], ['🏅', 'jRuleAch'], ['⚖️', 'jRuleFair']]
        .map(([ic, k]) => h('li', {}, h('span', { 'aria-hidden': 'true', text: ic }), h('span', { text: t(k) })))),
    h('div', { class: 'jr-breakdown' },
      [['jbReading', b.reading], ['jbGoals', b.goals], ['jbBooks', b.books], ['jbAch', b.achievements]]
        .map(([k, v]) => h('div', {}, h('small', { class: 'muted', text: t(k) }), h('strong', { text: nf(Math.round(v)) })))),
    h('button', { class: 'btn primary', onClick: () => s.close() }, t('ok'))), { tall: true, label: t('jHowXp') });
}

export function stars(value, onPick) {
  const wrap = h('div', { class: 'jr-stars', role: 'radiogroup', 'aria-label': t('jRate') });
  const paint = (v) => fill(wrap, [1, 2, 3, 4, 5].map((n) => h('button', {
    class: 'jr-star' + (n <= v ? ' on' : ''), role: 'radio', 'aria-checked': String(n === v), 'aria-label': t('jStars', { n }),
    onClick: () => { const next = n === v ? 0 : n; paint(next); haptic(10); onPick(next); },
  }, icon('star', 30))));
  paint(value || 0);
  return wrap;
}

/** Выбор жанра. collapsed — показать только выбранный и «изменить» (в карточке книги, где жанр уже есть) */
export function genrePicker(current, onPick, { collapsed = false } = {}) {
  const wrap = h('div', { class: 'jr-genres' });
  let open = !collapsed || !current;
  const paint = (g) => fill(wrap, open
    ? GENRES.map((id) => h('button', { class: 'gchip', 'aria-pressed': String(id === g), onClick: () => { paint(id); haptic(); onPick(id); } }, t('g_' + id)))
    : [h('button', { class: 'gchip', 'aria-pressed': 'true', onClick: () => { open = true; paint(g); } }, t('g_' + g)),
      h('button', { class: 'gchip add', onClick: () => { open = true; paint(g); } }, icon('pen', 13), ' ', t('jEdit'))]);
  paint(current);
  return wrap;
}

/** «У костра»: короткое личное воспоминание о книге (сохраняется само, пока печатают) */
export function campfire(value, onSave) {
  const status = h('small', { class: 'muted mm-status', 'aria-live': 'polite' });
  const area = h('textarea', { class: 'input mm-area', rows: 3, maxlength: 1000, placeholder: t('mmPlaceholder'), 'aria-label': t('mmAsk') });
  area.value = value || '';
  let timer = 0, last = area.value;
  const save = () => {
    clearTimeout(timer);
    const v = area.value.trim();
    if (v === last.trim()) return;
    last = area.value;
    Promise.resolve(onSave(v)).then(() => { status.textContent = t('mmSaved'); });
  };
  area.addEventListener('input', () => { status.textContent = ''; clearTimeout(timer); timer = setTimeout(save, 900); });
  area.addEventListener('blur', save);
  return h('div', { class: 'field mm' },
    h('span', { class: 'field-label' }, h('span', { 'aria-hidden': 'true', text: '🔥 ' }), t('mmAsk')),
    area,
    h('div', { class: 'mm-foot' }, h('small', { class: 'muted' }, icon('lock', 12), ' ', t('mmPrivate')), status));
}

/** Свои полки книги: нажатие кладёт на полку или снимает с неё */
function shelfChips(key) {
  const wrap = h('div', { class: 'jr-genres sh-chips' });
  const paint = () => fill(wrap,
    shelves().map((sh) => h('button', { class: 'gchip', 'aria-pressed': String(sh.keys.includes(key)), onClick: () => { toggleShelf(sh.id, key); haptic(); paint(); } }, sh.name)),
    h('button', { class: 'gchip add', onClick: async () => {
      const m = await import('./shelf.js');
      const name = await m.askShelfName();
      if (!name) return;
      const sh = addShelf(name);
      if (sh) toggleShelf(sh.id, key);
      paint();
    } }, '+ ', t('shNewShelf')));
  paint();
  return wrap;
}

/** Карточка книги из «Прочитанного»: оценка, жанр, «любимая», воспоминание, полки */
export async function bookCard(key, ctx) {
  const b = books().find((x) => x.key === key);
  if (!b) return;
  const doc = b.docId ? await getDoc(b.docId).catch(() => null) : null;
  // Опыт за книгу — как в итоге: повторное прочтение раньше чем через 30 дней не в счёт
  let prevFin = 0;
  const xp = b.reads.reduce((t0, r) => { const x = (r.n | 0) > 1 && prevFin && r.finished - prevFin < RULES.rereadGapDays * 864e5 ? 0 : readXP(r); prevFin = r.finished; return t0 + x; }, 0);
  const when = b.times > 1
    ? `${t('shReadN', { n: nf(b.times), w: pl(b.times, 'times') })} · ${t('shFirstLast', { a: fmtDate(b.first.finished), b: fmtDate(b.last.finished) })}`
    : t('jFinishedOn', { d: fmtDate(b.finished) });
  const meta = [t('jPagesN', { n: nf(b.pages), p: pl(b.pages, 'pages') }), b.genre ? t('g_' + b.genre) : '', b.year ? String(b.year) : '', b.readMs > 60000 ? t('jReadTime', { t: fmtDuration(b.readMs) }) : ''].filter(Boolean).join(' · ');
  let fav = b.fav;
  const favBtn = h('button', { class: 'btn small fav-btn', 'aria-pressed': String(fav), onClick: () => {
    fav = !fav;
    favBtn.setAttribute('aria-pressed', String(fav));
    haptic(10);
    updateBook(key, { fav });
  } }, icon('heart', 16), t('shFav1'));
  const s = sheet(h('div', { class: 'jr-read' },
    h('div', { class: 'jr-read-head' }, bookCover(b),
      h('div', {},
        h('h3', { class: 'sheet-title', text: b.title }),
        h('p', { class: 'muted', text: b.author || t('shUnknownAuthor') }),
        h('p', { class: 'small muted', text: meta }),
        h('p', { class: 'small muted', text: when }))),
    h('div', { class: 'row jr-read-acts' }, favBtn, xp ? h('span', { class: 'jr-xp-pill', text: t('jPlusXp', { n: nf(xp) }) }) : null),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('jRate') }), stars(b.rating, (v) => updateBook(key, { rating: v }))),
    campfire(b.memory, (v) => updateBook(key, { memory: v })),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('jGenre') }), genrePicker(b.genre, (g) => updateBook(key, { genre: g }), { collapsed: true })),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('shAddToShelf') }), shelfChips(key)),
    doc && !doc.deletedAt ? h('button', { class: 'btn', onClick: () => { s.close(); ctx.go('#/read/' + doc.id); } }, icon('book', 18), t('shOpenBook')) : null,
    h('button', { class: 'btn primary', onClick: () => s.close() }, t('jDone')),
    h('button', { class: 'btn danger-text', onClick: async () => {
      if (!(await confirmSheet({ title: t('shRemove'), text: t('shRemoveText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
      await updateBook(key, { deleted: true });
      s.close();
      toast(t('shRemoved'));
    } }, t('shRemove'))), { tall: true, label: b.title });
  return s;
}

// ---------------- «Книга прочитана» ----------------
export function completionSheet(res, ctx, onDone) {
  const { read, before, after, fresh } = res;
  const gained = Math.max(0, after.xp - before.xp);
  const leveled = after.level > before.level;
  const titleChanged = after.title !== before.title;
  const span = after.next - after.cur;
  const fromP = leveled ? 0 : span > 0 ? Math.max(0, (before.xp - after.cur) / span) : 0;
  const toP = span > 0 ? Math.min(1, (after.xp - after.cur) / span) : 1;
  const fill0 = h('span', { style: { transform: `scaleX(${fromP.toFixed(4)})` } });
  const note = read.kind === 1 ? t('jPaperNote') : read.kind === 2 ? t('jShelfNote')
    : read.n > 1 ? (res.bookXp > 0 ? '' : t('jDoneRereadNote')) : res.bookXp <= 0 ? t('jDoneNoXp') : '';
  const ti = titleOf(after.title);
  const s = sheet(h('div', { class: 'jr-done' },
    h('div', { class: 'jr-done-head' }, bookCover(read),
      h('div', {},
        h('small', { class: 'jr-done-kicker', text: read.n > 1 ? t('jDoneReread') : t('jDoneTitle') }),
        h('h3', { class: 'sheet-title', text: read.title }),
        read.author ? h('p', { class: 'muted', text: read.author }) : null)),
    gained ? h('div', { class: 'jr-gain' }, h('strong', { text: t('jPlusXp', { n: nf(gained) }) }),
      h('small', { class: 'muted', text: [res.bookXp > 0 ? `${t('jBookXp')}: ${nf(res.bookXp)}` : '', res.achXp > 0 ? `${t('jAchXp')}: ${nf(res.achXp)}` : ''].filter(Boolean).join(' · ') })) : null,
    note ? h('p', { class: 'small muted', text: note }) : null,
    h('div', { class: 'jr-done-level' + (leveled ? ' up' : '') },
      h('div', { class: 'jr-done-lvl' }, h('span', { 'aria-hidden': 'true', text: ti.icon }),
        h('strong', { text: leveled ? t('jLevelUp', { n: nf(after.level) }) : t('jLevel', { n: nf(after.level) }) }),
        leveled && titleChanged ? h('small', { text: t('jNewTitle', { t: t('ti_' + after.title) }) }) : null),
      h('div', { class: 'jr-bar' }, fill0),
      h('small', { class: 'muted', text: t('jToNext', { n: nf(Math.max(0, after.next - after.xp)), l: after.level + 1 }) })),
    fresh.length ? h('div', { class: 'jr-done-ach' }, h('small', { class: 'ap-title', text: t('jNewAch') }),
      fresh.map((a) => h('div', { class: 'jr-done-ach-row' }, h('span', { 'aria-hidden': 'true', text: a.icon }), h('strong', { text: t('b_' + a.id) }), h('small', { class: 'muted', text: t('jPlusXp', { n: RULES.rarityXp[a.rarity] }) })))) : null,
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('jRate') }), stars(read.rating, (v) => updateRead(read.id, { rating: v }))),
    read.genre ? null : h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('jGenreAsk') }), genrePicker('', (g) => updateRead(read.id, { genre: g }))),
    campfire(read.memory, (v) => updateRead(read.id, { memory: v })),
    h('div', { class: 'row jr-done-actions' },
      h('button', { class: 'btn', onClick: () => { s.close(); setTimeout(() => ctx.go('#/journey'), 220); } }, icon('compass', 18), t('jToJourney')),
      h('button', { class: 'btn primary', onClick: () => s.close() }, t('jDone')))),
  { tall: true, label: t('jDoneTitle'), onClose: () => onDone?.() });
  // Полоска уровня доезжает до нового значения
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fill0.style.transition = 'transform 1.1s cubic-bezier(.2,.8,.2,1) .25s';
    fill0.style.transform = `scaleX(${toP.toFixed(4)})`;
  }));
  if (read.n === 1) confetti(leveled ? 140 : 90);
  haptic(14);
  return s;
}

