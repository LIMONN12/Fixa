// «Прочитанное»: все дочитанные книги — корешками на полках, обложками или списком;
// разделы по жанрам, авторам, годам, сериям, свои полки, перечитанные и «вернулись и дочитали».
import { h, icon, sheet, haptic, stagger, fill, confirmSheet, debounce } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { coverPalette } from './covers.js';
import { GENRES } from './journey-rules.js';
import { books, onJourney, state, setShelfView, shelves, addShelf, renameShelf, removeShelf } from './journey.js';
import { bookCard, bookCover } from './journey-ui.js';
import { look, setLook, itemsOf, isUnlocked, condText, isNew, markSeen, byId, PLACES, takeNew } from './cosmetics.js';
import { itemIcon } from './decor.js';
import { condVars } from './world.js';

const SECTIONS = ['all', 'fav', 'genres', 'authors', 'years', 'series', 'shelves', 'reread', 'comeback'];
const SEC_LABEL = { all: 'shAll', fav: 'shFav', genres: 'shGenres', authors: 'shAuthors', years: 'shYears', series: 'shSeries', shelves: 'shShelves', reread: 'shReread', comeback: 'shComeback' };
const VIEWS = ['spines', 'covers', 'list'];
const VIEW_ICON = { spines: 'shelf', covers: 'grid', list: 'rows' };
const AUTHOR_MARKS = [5, 10, 20];
let lastSection = 'all';

const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
// Новое для Витрины, показанное при входе: точки гаснут сразу, метка «Новое» держится, пока человек здесь
let fresh = new Set();
const freshIn = (cat) => [...fresh].some((id) => byId(id)?.cat === cat);
const newTag = () => h('span', { class: 'pick-new', text: t('newItem') });
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

export function renderShelf(root, ctx, { animate = false } = {}) {
  let section = lastSection, query = '', editing = false;
  const main = h('main', { class: 'lib-main sh-main' });
  const viewBtn = h('button', { class: 'icon-btn tinted', 'aria-label': t('shView'), onClick: () => {
    const v = VIEWS[(VIEWS.indexOf(view()) + 1) % VIEWS.length];
    setShelfView(v);
    haptic();
    paint();
  } });
  const page = h('div', { class: 'page shelf-page' },
    h('header', { class: 'lib-bar' },
      h('button', { class: 'icon-btn tinted', 'aria-label': t('back'), onClick: () => ctx.go('#/world') }, icon('back')),
      h('h1', { class: 'small-title', text: t('showcase') }),
      viewBtn,
      h('button', { class: 'pill vit-edit', onClick: () => {
        if (!editing) { startEditing(); return; }
        editing = false;
        haptic();
        paint();
      } })),
    main, ctx.tabBar('world'));
  fill(root, page);
  let alive = true;
  fresh = takeNew(PLACES.showcase);
  const startEditing = () => {
    editing = true;
    if (view() !== 'spines') setShelfView('spines');
    section = lastSection = 'all';
    haptic();
    paint();
  };
  // Что нового и где это найти — вместо точки без объяснений
  const newCard = fresh.size ? h('section', { class: 'jr-card vit-new' },
    h('div', { class: 'vit-new-head' }, h('span', { class: 'vit-new-ic', 'aria-hidden': 'true' }, icon('gift', 20)),
      h('span', {}, h('strong', { text: t('vitNewTitle') }), h('small', { class: 'muted', text: t('vitNewText') }))),
    h('div', { class: 'vit-new-items' }, [...fresh].map((id) => h('span', { class: 'vit-new-item' }, itemIcon(id, 40), h('small', { text: t('it_' + id) })))),
    h('button', { class: 'btn small primary', onClick: startEditing }, icon('sparkle', 16), t('decorate'))) : null;
  const view = () => (VIEWS.includes(state.shelfView) ? state.shelfView : 'spines');
  const search = h('label', { class: 'search' }, icon('search', 18),
    h('input', { type: 'search', placeholder: t('shSearch'), 'aria-label': t('shSearch'), onInput: debounce((e) => { query = e.target.value; paintContent(); }, 120) }));
  const chips = h('div', { class: 'gchips sh-sections', role: 'tablist' });
  const content = h('div', { class: 'sh-content' });

  function paint() {
    const eb = page.querySelector('.vit-edit');
    if (eb) fill(eb, editing ? t('done') : [icon('sparkle', 16), t('decorate')]);
    fill(viewBtn, icon(VIEW_ICON[view()], 22));
    viewBtn.title = t('shView_' + view());
    const all = books();
    const count = { all: all.length, fav: all.filter((b) => b.fav).length, reread: all.filter((b) => b.times > 1).length, comeback: all.filter((b) => b.comeback).length, shelves: shelves().length };
    fill(chips, SECTIONS.map((sec) => h('button', {
      class: 'gchip', role: 'tab', 'aria-selected': String(sec === section), 'aria-pressed': String(sec === section), dataset: { sec },
      onClick: () => { section = lastSection = sec; haptic(); paint(); },
    }, t(SEC_LABEL[sec]), sec in count && count[sec] ? h('span', { class: 'gchip-n', text: ' ' + nf(count[sec]) }) : null)));
    if (!main.contains(content)) fill(main, newCard, all.length > 6 ? search : null, chips, content);
    if (newCard) newCard.hidden = editing;
    paintContent();
  }

  function paintContent() {
    const q = norm(query).trim();
    const list = books().filter((b) => !q || norm(b.title).includes(q) || norm(b.author).includes(q)).sort((a, b) => b.finished - a.finished);
    const v = view();
    const open = (b) => bookCard(b.key, ctx);
    const empty = (key) => h('div', { class: 'jr-card jr-empty sh-empty' }, h('span', { class: 'jr-empty-ic', 'aria-hidden': 'true', text: '📚' }), h('p', { class: 'muted', text: t(key) }));
    let body;
    if (section === 'all') body = list.length || editing ? (v === 'spines' ? vitrina(list, open, { editing, repaint: paintContent }) : renderBooks(list, v, open)) : empty('shEmpty');
    else if (section === 'fav') { const f = list.filter((b) => b.fav); body = f.length ? renderBooks(f, v, open) : empty('shEmptyFav'); }
    else if (section === 'reread') { const f = list.filter((b) => b.times > 1); body = f.length ? renderBooks(f, v, open) : empty('shEmptyReread'); }
    else if (section === 'comeback') { const f = list.filter((b) => b.comeback); body = f.length ? renderBooks(f, v, open) : empty('shEmptyComeback'); }
    else if (section === 'genres') body = groups(list, (b) => (GENRES.includes(b.genre) ? b.genre : 'other'), (g) => t('g_' + g), v, open, (a, b) => GENRES.indexOf(a) - GENRES.indexOf(b));
    // Добавленные «уже прочитанными» — без года (когда их читали, неизвестно)
    else if (section === 'years') body = groups(list, (b) => (b.last?.kind === 2 ? '0' : String(new Date(b.finished).getFullYear())), (y) => (y === '0' ? t('shEarlier') : y), v, open, (a, b) => b.localeCompare(a));
    else if (section === 'authors') body = authorGroups(list, v, open);
    else if (section === 'series') body = seriesList(list, open) || empty('shEmptySeries');
    else if (section === 'shelves') body = shelvesSection(list, v, open, paint);
    fill(content, body);
  }

  paint();
  if (animate) stagger(main.children, 8);
  const off = onJourney((type) => { if (alive && (type === 'reads' || type === 'shelves')) paint(); });
  return { cleanup: () => { alive = false; off(); } };
}

// ---------------- Виды ----------------
function renderBooks(list, view, open) {
  if (view === 'covers') {
    return h('div', { class: 'sh-covers' }, list.map((b) => h('button', { class: 'sh-cover', onClick: () => open(b) },
      bookCover(b, 'jr-cover sh-cover-img'),
      b.fav ? h('span', { class: 'sh-fav', 'aria-hidden': 'true' }, icon('heart', 12)) : null,
      h('span', { class: 'jr-book-title', text: b.title }),
      b.rating ? h('small', { class: 'jr-book-stars', text: '★'.repeat(b.rating) }) : h('small', { class: 'muted', text: b.author || ' ' }))));
  }
  if (view === 'list') {
    return h('div', { class: 'sh-list' }, list.map((b) => h('button', { class: 'sh-row', onClick: () => open(b) },
      bookCover(b, 'jr-cover sh-row-cover'),
      h('span', { class: 'sh-row-text' },
        h('strong', {}, b.title, b.fav ? h('span', { class: 'sh-row-fav', 'aria-hidden': 'true' }, icon('heart', 12)) : null),
        h('small', { class: 'muted', text: [b.author, new Date(b.finished).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ') }),
        b.rating || b.times > 1 ? h('small', {}, b.rating ? h('span', { class: 'jr-book-stars', text: '★'.repeat(b.rating) + ' ' }) : null, b.times > 1 ? h('span', { class: 'muted', text: '×' + b.times }) : null) : null))));
  }
  return spines(list, open);
}

/** Корешки на полках: толщина — по числу страниц, цвета — как у сгенерированной обложки */
function spines(list, open, deco = null) {
  const width = Math.min(window.innerWidth, 760) - 40 - (deco ? 22 : 0);
  // В Витрине в конце каждого ряда — место для украшения (если оно там стоит или идёт правка)
  const reserve = (i) => (deco && (deco.items[i] || deco.editing) ? 62 : 0);
  const rows = [];
  let row = [], used = 0;
  for (const b of list) {
    const w = Math.round(Math.max(24, Math.min(54, 14 + Math.sqrt(b.pages) * 1.6)));
    if (row.length && used + w + 3 > width - reserve(rows.length)) { rows.push(row); row = []; used = 0; }
    row.push([b, w]);
    used += w + 3;
  }
  if (row.length || deco?.editing) rows.push(row);
  // Правка: ещё одна пустая полка, если на последней есть украшение
  if (deco?.editing && deco.items[rows.length - 1]) rows.push([]);
  // По-русски и по-украински надпись на корешке идёт снизу вверх, по-английски — сверху вниз
  const up = lang !== 'en';
  return h('div', { class: 'sh-spines' }, rows.map((r) => h('div', { class: 'sp-row' },
    h('div', { class: 'sp-books' }, r.map(([b, w]) => {
      const hv = hash(b.key);
      const [bg, ac, fg] = coverPalette(b.title, b.author);
      const height = 150 + (hv % 5) * 8 + (b.pages > 600 ? 10 : 0);
      return h('button', { class: 'spine' + (up ? ' up' : '') + (b.fav ? ' fav' : ''), 'aria-label': [b.title, b.author].filter(Boolean).join(' — '),
        style: { '--w': w + 'px', '--h': height + 'px', '--bg': bg, '--ac': ac, '--fg': fg }, onClick: () => open(b) },
        h('span', { class: 'spine-band', 'aria-hidden': 'true' }),
        h('span', { class: 'spine-title', text: b.title }),
        b.times > 1 ? h('b', { class: 'spine-times', text: '×' + b.times }) : null);
    }), deco ? decoSlot(deco, rows.indexOf(r)) : null),
    h('div', { class: 'shelf-plank' }))));
}

// ---------------- Витрина: стена, дерево, гирлянда и украшения ----------------
const GARLAND = { 'l-warm': ['#FFD27A', '#FFB36B'], 'l-color': ['#FF8FB1', '#9BE0C0', '#FFD95A', '#8FB8FF'] };
function garland(lights) {
  const cols = GARLAND[lights];
  if (!cols) return null;
  const n = 9;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 360 34');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'vit-garland fx-anim');
  svg.setAttribute('aria-hidden', 'true');
  const wire = document.createElementNS(NS, 'path');
  wire.setAttribute('d', 'M0 4Q90 30 180 14Q270 30 360 4');
  wire.setAttribute('fill', 'none'); wire.setAttribute('stroke', '#5A4A38'); wire.setAttribute('stroke-width', '1.4');
  svg.append(wire);
  for (let i = 0; i < n; i++) {
    const x = 20 + i * 40, y = 4 + Math.sin((x / 360) * Math.PI * 2 - Math.PI / 2) * -8 + 12;
    const c = cols[i % cols.length];
    const glow = document.createElementNS(NS, 'circle');
    glow.setAttribute('cx', x); glow.setAttribute('cy', y); glow.setAttribute('r', 8); glow.setAttribute('fill', c); glow.setAttribute('opacity', '.3');
    glow.setAttribute('class', 'fx-tw fx-d' + ((i % 4) + 1));
    const bulb = document.createElementNS(NS, 'circle');
    bulb.setAttribute('cx', x); bulb.setAttribute('cy', y); bulb.setAttribute('r', 3.4); bulb.setAttribute('fill', c);
    svg.append(glow, bulb);
  }
  return svg;
}
/** Витрина только для просмотра (в профиле — своём или чужом): стена, дерево, гирлянда и украшения из vit */
export function bookcase(list, vit, open) {
  const v = vit && typeof vit === 'object' ? vit : {};
  return h('div', { class: 'vit', dataset: { wall: v.wall || 'w-stars', wood: v.wood || 'oak' } },
    garland(v.lights || 'l-warm'), spines(list, open, { items: v.deco && typeof v.deco === 'object' ? v.deco : {}, editing: false }));
}
function vitrina(list, open, { editing, repaint }) {
  const l = look();
  const deco = { items: l.vit.deco || {}, editing, repaint, onPick: (i) => decoPicker(i, repaint) };
  const box = h('div', { class: 'vit' + (editing ? ' editing' : ''), dataset: { wall: l.vit.wall, wood: l.vit.wood } },
    garland(l.vit.lights), spines(list, open, deco));
  if (!editing) return box;
  const opt = (cat, label, cur, key) => h('button', { class: 'vit-opt', onClick: () => optionSheet(cat, label, cur, (id) => { setLook({ vit: { [key]: id } }); repaint(); }) },
    itemIcon(cur, 30), h('span', {}, h('small', { class: 'muted', text: label }), h('strong', { text: t('it_' + cur) })),
    freshIn(cat) ? h('i', { class: 'opt-dot', 'aria-hidden': 'true' }) : null);
  return h('div', { class: 'vit-wrap' },
    h('div', { class: 'jr-card vit-help' },
      h('p', { class: 'muted small', text: t('vitHelp') }),
      h('div', { class: 'vit-opts' }, opt('wall', t('vitWall'), l.vit.wall, 'wall'), opt('wood', t('vitWood'), l.vit.wood, 'wood'), opt('lights', t('vitLights'), l.vit.lights, 'lights'))),
    box);
}
function decoSlot(deco, i) {
  const id = deco.items[i];
  if (!id && !deco.editing) return null;
  if (!id) return h('button', { class: 'sp-slot', 'aria-label': t('vitAdd'), onClick: () => deco.onPick(i) }, icon('plus', 20), freshIn('deco') ? h('i', { class: 'opt-dot', 'aria-hidden': 'true' }) : null);
  return h('span', { class: 'sp-deco' + (deco.editing ? ' edit' : '') },
    deco.editing ? h('button', { class: 'sp-deco-pick', 'aria-label': t('vitChange'), onClick: () => deco.onPick(i) }, itemIcon(id, 54)) : itemIcon(id, 54),
    deco.editing ? h('button', { class: 'sp-deco-x', 'aria-label': t('vitRemove'), onClick: () => {
      const d = { ...look().vit.deco };
      delete d[i];
      setLook({ vit: { deco: d } });
      haptic();
      deco.repaint();
    } }, icon('close', 12)) : null);
}
function decoPicker(row, repaint) {
  const cur = look().vit.deco[row] || '';
  const grid = h('div', { class: 'pick-grid' }, itemsOf('deco').map((it) => {
    const open = isUnlocked(it.id);
    const c = open ? null : condText(it);
    return h('button', { class: 'pick' + (cur === it.id ? ' on' : '') + (open ? '' : ' locked'), 'aria-disabled': open ? null : 'true', onClick: () => {
      if (!open) return;
      markSeen(it.id);
      setLook({ vit: { deco: { ...look().vit.deco, [row]: it.id } } });
      haptic();
      s.close();
      repaint();
    } }, open && (isNew(it.id) || fresh.has(it.id)) ? newTag() : null, open ? null : h('span', { class: 'pick-lock', 'aria-hidden': 'true' }, icon('lock', 13)),
      itemIcon(it.id, 40), h('span', { class: 'pick-name', text: t('it_' + it.id) }), c ? h('small', { class: 'pick-cond', text: t(c.key, condVars(c)) }) : null);
  }));
  const s = sheet(h('div', {}, h('h3', { class: 'sheet-title', text: t('vitPick') }), h('p', { class: 'muted small', text: t('vitPickText') }), grid), { tall: true, label: t('vitPick') });
}
function optionSheet(cat, label, cur, onPick) {
  const grid = h('div', { class: 'pick-grid' }, itemsOf(cat).map((it) => {
    const open = isUnlocked(it.id);
    const c = open ? null : condText(it);
    return h('button', { class: 'pick' + (cur === it.id ? ' on' : '') + (open ? '' : ' locked'), 'aria-disabled': open ? null : 'true', onClick: () => {
      if (!open) return;
      markSeen(it.id); haptic(); s.close(); onPick(it.id);
    } }, open && (isNew(it.id) || fresh.has(it.id)) ? newTag() : null, open ? null : h('span', { class: 'pick-lock', 'aria-hidden': 'true' }, icon('lock', 13)), itemIcon(it.id, 40),
      h('span', { class: 'pick-name', text: t('it_' + it.id) }), c ? h('small', { class: 'pick-cond', text: t(c.key, condVars(c)) }) : null);
  }));
  const s = sheet(h('div', {}, h('h3', { class: 'sheet-title', text: label }), grid), { label });
}

function groups(list, keyOf, labelOf, view, open, order) {
  const by = new Map();
  for (const b of list) { const k = keyOf(b); if (!by.has(k)) by.set(k, []); by.get(k).push(b); }
  return h('div', { class: 'sh-groups' }, [...by.keys()].sort(order).map((k) => h('section', { class: 'sh-group' },
    h('h4', { class: 'ap-title', text: `${labelOf(k)} · ${nf(by.get(k).length)}` }),
    renderBooks(by.get(k), view, open))));
}

/** Авторы: книги одного автора — коллекция; до «знака автора» на карте — 5, 10 и 20 книг */
function authorGroups(list, view, open) {
  const by = new Map();
  for (const b of list) { const k = (b.author || '').trim() || '—'; if (!by.has(k)) by.set(k, []); by.get(k).push(b); }
  const keys = [...by.keys()].sort((a, b) => by.get(b).length - by.get(a).length || a.localeCompare(b, lang));
  return h('div', { class: 'sh-groups' }, keys.map((k) => {
    const n = by.get(k).length;
    const next = AUTHOR_MARKS.find((m) => m > n);
    return h('section', { class: 'sh-group' },
      h('div', { class: 'sh-group-head' },
        h('h4', { class: 'ap-title', text: `${k === '—' ? t('shUnknownAuthor') : k} · ${t('shBooksN', { n: nf(n), w: pl(n, 'books') })}` }),
        next && n > 1 ? h('div', { class: 'jr-prog' },
          h('div', { class: 'jr-bar small' }, h('span', { style: { transform: `scaleX(${(n / next).toFixed(4)})` } })),
          h('small', { class: 'muted', text: t('shAuthorNext', { a: nf(n), b: nf(next) }) })) : null),
      renderBooks(by.get(k), view, open));
  }));
}

/** Серии: какие номера прочитаны и какой следующий */
function seriesList(list, open) {
  const by = new Map();
  for (const b of list) {
    if (!b.series) continue;
    const k = `${norm(b.series)}|${norm(b.author)}`;
    if (!by.has(k)) by.set(k, { name: b.series, author: b.author, items: [] });
    by.get(k).items.push(b);
  }
  if (!by.size) return null;
  return h('div', { class: 'sh-series' }, [...by.values()].sort((a, b) => b.items.length - a.items.length).map((sr) => {
    const nums = sr.items.map((b) => b.seriesNo).filter((n) => n > 0).sort((a, b) => a - b);
    const max = nums.length ? Math.max(...nums) : 0;
    const next = max ? Math.floor(max) + 1 : 0;
    return h('section', { class: 'jr-card sh-serie' },
      h('div', { class: 'sh-serie-head' }, h('strong', { text: sr.name }), sr.author ? h('small', { class: 'muted', text: sr.author }) : null),
      nums.length ? h('div', { class: 'sh-serie-steps' },
        Array.from({ length: Math.min(next, 30) }, (_, i) => i + 1).map((n) => h('span', { class: 'sh-step' + (nums.includes(n) ? ' done' : n === next ? ' next' : ''), text: nums.includes(n) ? '✓ ' + n : String(n) })),
        h('small', { class: 'muted', text: t('shSeriesNext', { n: next }) })) : null,
      h('div', { class: 'sh-serie-books' }, sr.items.sort((a, b) => (a.seriesNo || 999) - (b.seriesNo || 999)).map((b) => h('button', { class: 'sh-mini', onClick: () => open(b) },
        bookCover(b, 'jr-cover sh-mini-cover'), h('small', { text: (b.seriesNo ? `№${b.seriesNo} · ` : '') + b.title })))));
  }));
}

function shelvesSection(list, view, open, repaint) {
  const byKey = new Map(list.map((b) => [b.key, b]));
  const add = h('button', { class: 'btn small primary sh-add', onClick: async () => {
    const name = await askShelfName();
    if (name && addShelf(name)) repaint();
  } }, icon('plus', 16), t('shNewShelf'));
  const all = shelves();
  if (!all.length) return h('div', { class: 'jr-card jr-empty sh-empty' }, h('span', { class: 'jr-empty-ic', 'aria-hidden': 'true', text: '🗂️' }), h('p', { class: 'muted', text: t('shNoShelves') }), add);
  return h('div', { class: 'sh-groups' }, add, all.map((sh) => {
    const items = sh.keys.map((k) => byKey.get(k)).filter(Boolean);
    return h('section', { class: 'sh-group' },
      h('div', { class: 'sh-group-head row' },
        h('h4', { class: 'ap-title', text: `${sh.name} · ${nf(items.length)}` }),
        h('span', { class: 'spacer' }),
        h('button', { class: 'icon-btn', 'aria-label': t('more'), onClick: () => shelfMenu(sh, repaint) }, icon('dots', 18))),
      items.length ? renderBooks(items, view, open) : h('p', { class: 'muted small', text: t('shShelfEmpty') }));
  }));
}

function shelfMenu(sh, repaint) {
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: sh.name }),
    h('button', { class: 'menu-item', onClick: async () => { s.close(); const name = await askShelfName(sh.name); if (name) { renameShelf(sh.id, name); repaint(); } } }, icon('pen'), t('shRename')),
    h('button', { class: 'menu-item danger', onClick: async () => {
      s.close();
      if (await confirmSheet({ title: t('shDeleteShelf'), text: t('shDeleteShelfText'), ok: t('delete'), cancel: t('cancel'), danger: true })) { removeShelf(sh.id); repaint(); }
    } }, icon('trash'), t('shDeleteShelf'))));
}

/** Спросить название полки (новой или для переименования) */
export function askShelfName(value = '') {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input', maxlength: 40, placeholder: t('shShelfPlaceholder'), 'aria-label': t('shShelfName'), value });
    const finish = (v) => { if (done) return; done = true; resolve(v); s.close(); };
    const ok = h('button', { class: 'btn primary', onClick: () => finish(input.value.trim()) }, t('save'));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(input.value.trim()); } });
    const s = sheet(h('div', { class: 'compose' }, h('h3', { class: 'sheet-title', text: value ? t('shRename') : t('shNewShelf') }), input, h('div', { class: 'row' }, h('span', { class: 'spacer' }), ok)),
      { label: t('shShelfName'), onClose: () => { if (!done) { done = true; resolve(''); } } });
    setTimeout(() => input.focus(), 250);
  });
}
