// «Прочитанное»: все дочитанные книги — корешками на полках, обложками или списком;
// разделы по жанрам, авторам, годам, сериям, свои полки, перечитанные и «вернулись и дочитали».
import { h, icon, sheet, haptic, stagger, fill, confirmSheet, debounce } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { coverPalette } from './covers.js';
import { GENRES } from './journey-rules.js';
import { books, onJourney, state, setShelfView, shelves, addShelf, renameShelf, removeShelf } from './journey.js';
import { bookCard, bookCover } from './journey-ui.js';

const SECTIONS = ['all', 'fav', 'genres', 'authors', 'years', 'series', 'shelves', 'reread', 'comeback'];
const SEC_LABEL = { all: 'shAll', fav: 'shFav', genres: 'shGenres', authors: 'shAuthors', years: 'shYears', series: 'shSeries', shelves: 'shShelves', reread: 'shReread', comeback: 'shComeback' };
const VIEWS = ['spines', 'covers', 'list'];
const VIEW_ICON = { spines: 'shelf', covers: 'grid', list: 'rows' };
const AUTHOR_MARKS = [5, 10, 20];
let lastSection = 'all';

const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

export function renderShelf(root, ctx, { animate = false } = {}) {
  let section = lastSection, query = '';
  const main = h('main', { class: 'lib-main sh-main' });
  const viewBtn = h('button', { class: 'icon-btn tinted', 'aria-label': t('shView'), onClick: () => {
    const v = VIEWS[(VIEWS.indexOf(view()) + 1) % VIEWS.length];
    setShelfView(v);
    haptic();
    paint();
  } });
  const page = h('div', { class: 'page shelf-page' },
    h('header', { class: 'lib-bar' },
      h('button', { class: 'icon-btn tinted', 'aria-label': t('back'), onClick: () => ctx.go('#/journey') }, icon('back')),
      h('h1', { class: 'small-title', text: t('jRecent') }),
      viewBtn),
    main, ctx.tabBar('journey'));
  fill(root, page);
  let alive = true;
  const view = () => (VIEWS.includes(state.shelfView) ? state.shelfView : 'spines');
  const search = h('label', { class: 'search' }, icon('search', 18),
    h('input', { type: 'search', placeholder: t('shSearch'), 'aria-label': t('shSearch'), onInput: debounce((e) => { query = e.target.value; paintContent(); }, 120) }));
  const chips = h('div', { class: 'gchips sh-sections', role: 'tablist' });
  const content = h('div', { class: 'sh-content' });

  function paint() {
    fill(viewBtn, icon(VIEW_ICON[view()], 22));
    viewBtn.title = t('shView_' + view());
    const all = books();
    const count = { all: all.length, fav: all.filter((b) => b.fav).length, reread: all.filter((b) => b.times > 1).length, comeback: all.filter((b) => b.comeback).length, shelves: shelves().length };
    fill(chips, SECTIONS.map((sec) => h('button', {
      class: 'gchip', role: 'tab', 'aria-selected': String(sec === section), 'aria-pressed': String(sec === section), dataset: { sec },
      onClick: () => { section = lastSection = sec; haptic(); paint(); },
    }, t(SEC_LABEL[sec]), sec in count && count[sec] ? h('span', { class: 'gchip-n', text: ' ' + nf(count[sec]) }) : null)));
    if (!main.contains(content)) fill(main, all.length > 6 ? search : null, chips, content);
    paintContent();
  }

  function paintContent() {
    const q = norm(query).trim();
    const list = books().filter((b) => !q || norm(b.title).includes(q) || norm(b.author).includes(q)).sort((a, b) => b.finished - a.finished);
    const v = view();
    const open = (b) => bookCard(b.key, ctx);
    const empty = (key) => h('div', { class: 'jr-card jr-empty sh-empty' }, h('span', { class: 'jr-empty-ic', 'aria-hidden': 'true', text: '📚' }), h('p', { class: 'muted', text: t(key) }));
    let body;
    if (section === 'all') body = list.length ? renderBooks(list, v, open) : empty('shEmpty');
    else if (section === 'fav') { const f = list.filter((b) => b.fav); body = f.length ? renderBooks(f, v, open) : empty('shEmptyFav'); }
    else if (section === 'reread') { const f = list.filter((b) => b.times > 1); body = f.length ? renderBooks(f, v, open) : empty('shEmptyReread'); }
    else if (section === 'comeback') { const f = list.filter((b) => b.comeback); body = f.length ? renderBooks(f, v, open) : empty('shEmptyComeback'); }
    else if (section === 'genres') body = groups(list, (b) => (GENRES.includes(b.genre) ? b.genre : 'other'), (g) => t('g_' + g), v, open, (a, b) => GENRES.indexOf(a) - GENRES.indexOf(b));
    else if (section === 'years') body = groups(list, (b) => String(new Date(b.finished).getFullYear()), (y) => y, v, open, (a, b) => b.localeCompare(a));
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
function spines(list, open) {
  const width = Math.min(window.innerWidth, 760) - 40;
  const rows = [];
  let row = [], used = 0;
  for (const b of list) {
    const w = Math.round(Math.max(24, Math.min(54, 14 + Math.sqrt(b.pages) * 1.6)));
    if (row.length && used + w + 3 > width) { rows.push(row); row = []; used = 0; }
    row.push([b, w]);
    used += w + 3;
  }
  if (row.length) rows.push(row);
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
    })),
    h('div', { class: 'shelf-plank' }))));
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
