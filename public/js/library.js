// Библиотека Fixa 2.0: книги с файлом (читаются в Fixa — страницы и минуты считаются сами) и книги
// без файла (бумажные, аудио, в другом приложении — отмечаю сам). Вид — списком или на полках.
import { h, icon, sheet, toast, toastAction, haptic, fill, stagger, confirmSheet } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { settings, setSetting } from './settings.js';
import { coverEl } from './covers.js';
import { bookKey } from './journey-rules.js';
import { totals, onStats } from './stats.js';
import { goalCard } from './statsui.js';
import { pressable } from './views.js';
import { state as jstate, touch, onJourney, saveLocal } from './journey.js';
import { initTracks, allTracks, onTracks, trackShare } from './tracks.js';
import { trackSheet, logSheet, formatBadge, progressLabel, trackCover, timerBar } from './tracker.js';
import { addBookSheet } from './addbook.js';
import { startState, setLibraryCount, look, itemsOf, isUnlocked, condText, byId, onStart } from './cosmetics.js';
import { itemIcon } from './decor.js';
import { SHELF_ICONS, SHELF_BY, cleanLibShelf } from './items.js';
import { GENRES } from './journey-rules.js';

export const STATUS_ORDER = ['reading', 'want', 'paused', 'done'];
const SHELF_ICON = { heart: 'heart', star: 'star', snow: 'snowflake', leaf: 'leaf', moon: 'moon', sun: 'sun', crown: 'crown', key: 'key', cup: 'cup', feather: 'feather', flame: 'flame', gem: 'gem', check: 'check' };
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

/** Статус книги с файлом: что выбрал человек (отложено, хочу) — пока он её снова не открыл; иначе по чтению */
export function docStatus(d) {
  const at = d.statusAt || 0;
  if ((d.status === 'paused' || d.status === 'want') && !((d.lastOpenedAt || 0) > at)) return d.status;
  if (d.finishedAt || (d.progress || 0) >= 0.98) return 'done';
  if (d.lastOpenedAt) return 'reading';
  return 'want';
}

/** Книги с файлом и без файла — в одном виде */
export function libraryItems(docs, tracks = allTracks()) {
  const out = [];
  for (const d of docs) {
    out.push({ kind: 'doc', id: d.id, key: bookKey(d.title, d.author, d.wordCount), title: d.title || '', author: d.author || '', status: docStatus(d),
      share: Math.min(1, d.progress || 0), at: Math.max(d.lastOpenedAt || 0, d.createdAt || 0, d.statusAt || 0), genre: d.genre || '', series: d.series || '', doc: d });
  }
  for (const tr of tracks) {
    out.push({ kind: 'track', id: tr.id, key: tr.key, title: tr.title, author: tr.author, status: tr.status,
      share: trackShare(tr), at: Math.max(tr.updated || 0, tr.added || 0), genre: tr.genre || '', series: tr.series || '', tr });
  }
  return out.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.at - a.at);
}

const wpm = () => totals().wpm || settings.wpm || 230;
function leftText(d) {
  const min = Math.max(1, Math.ceil(((d.wordCount || 0) * (1 - (d.progress || 0))) / wpm()));
  return min >= 90 ? t('lbLeftH', { n: nf(Math.round(min / 60)) }) : t('lbLeftM', { n: nf(min) });
}
const docPages = (d) => Math.max(1, Math.round((d.wordCount || 0) / 275));
const bar = (share, cls) => h('span', { class: 'lb-bar ' + cls }, h('span', { style: { transform: `scaleX(${Math.max(0, Math.min(1, share)).toFixed(4)})` } }));
const fixaBadge = () => h('span', { class: 'lb-badge f-fixa' }, icon('book', 13), t('lbInFixa'));
const statusBadge = (st) => h('span', { class: 'lb-badge s-' + st }, st === 'done' ? icon('check', 13) : null, t('lbSt_' + st));

// ---------------- Строка списка ----------------
function docRow(it, api) {
  const d = it.doc;
  const st = it.status;
  const foot = st === 'reading'
    ? h('span', { class: 'lb-prog' }, bar(d.progress || 0, 'amber'), h('small', { class: 'muted', text: `${Math.round((d.progress || 0) * 100)}% · ${leftText(d)}` }))
    : st === 'done' ? h('small', { class: 'muted', text: d.finishedAt ? t('lbFinishedOn', { d: new Date(d.finishedAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('lbSt_done') })
      : h('small', { class: 'muted', text: [d.sample ? t('lbSample') : '', t('tkPagesN', { n: nf(docPages(d)), p: pl(docPages(d), 'pages') })].filter(Boolean).join(' · ') });
  return h('div', { class: 'lb-row', dataset: { id: d.id } },
    pressable(h('button', { class: 'lb-open', 'aria-label': [d.title, d.author].filter(Boolean).join(' — ') },
      coverEl(d, 'cover-lb'),
      h('span', { class: 'lb-text' },
        h('strong', { class: 'lb-title' }, d.title, d.favorite ? h('span', { class: 'fav' }, icon('star', 12)) : null),
        h('small', { class: 'lb-author', text: d.author || d.preview || '' }),
        h('span', { class: 'lb-badges' }, fixaBadge(), st !== 'reading' ? statusBadge(st) : null),
        foot)),
    () => api.openDoc(d), () => api.docMenu(d)),
    h('button', { class: 'icon-btn lb-more', 'aria-label': t('more'), onClick: () => api.docMenu(d) }, icon('dots', 18)));
}

function trackRow(it, api) {
  const tr = it.tr;
  const st = tr.status;
  const from = tr.cat.startsWith('fx:') ? t('lbFromClub') : '';
  const foot = st === 'reading' || (st === 'paused' && it.share > 0)
    ? h('span', { class: 'lb-prog' }, bar(it.share, 'sage'), h('small', { class: 'muted', text: progressLabel(tr) }))
    : st === 'done' ? h('small', { class: 'muted', text: tr.finished ? t('lbFinishedOn', { d: new Date(tr.finished).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('lbSt_done') })
      : h('small', { class: 'muted', text: [from, tr.pages ? t('tkPagesN', { n: nf(tr.pages), p: pl(tr.pages, 'pages') }) : ''].filter(Boolean).join(' · ') || t('fmt_' + tr.format) });
  return h('div', { class: 'lb-row track', dataset: { id: tr.id } },
    h('button', { class: 'lb-open', 'aria-label': [tr.title, tr.author].filter(Boolean).join(' — '), onClick: () => trackSheet(tr.id, api.ctx) },
      trackCover(tr, 'cover-lb'),
      h('span', { class: 'lb-text' },
        h('strong', { class: 'lb-title', text: tr.title }),
        h('small', { class: 'lb-author', text: tr.author || '' }),
        h('span', { class: 'lb-badges' }, st === 'want' ? statusBadge('want') : formatBadge(tr), st === 'done' || st === 'paused' ? statusBadge(st) : null),
        foot)),
    st === 'reading' ? h('button', { class: 'btn small sage-outline lb-log', onClick: () => logSheet(tr.id, api.ctx) }, t('tkLogShort')) : null);
}

// ---------------- «С чего начать» ----------------
const START = [
  ['name', 'candle'], ['goal', 'cocoa'], ['book', 'globe'], ['read', 'fern'], ['nick', 'cat'],
];
function startCard(api) {
  const st = startState();
  const done = START.filter(([k]) => st[k]).length;
  if (jstate.start?.hidden) return null;
  if (done === START.length && jstate.start?.doneSeen) return null;
  const step = ([k, gift]) => h('button', { class: 'sc-step' + (st[k] ? ' done' : ''), onClick: () => api.startStep(k) },
    h('span', { class: 'sc-check', 'aria-hidden': 'true' }, st[k] ? icon('check', 15) : null),
    h('span', { class: 'sc-text' }, h('strong', { text: t('st1_' + k) }), st[k] ? null : h('small', { text: t('st2_' + k) })),
    st[k] ? h('span', { class: 'sc-gift', title: t('it_' + gift) }, itemIcon(gift, 26)) : h('span', { class: 'chev', text: '›' }));
  const all = done === START.length;
  return h('section', { class: 'sc-card' + (all ? ' all' : '') },
    h('div', { class: 'sc-head' }, h('h3', { text: all ? t('stAllDone') : t('stTitle') }), h('small', { class: 'muted', text: t('stNofM', { a: done, b: START.length }) }),
      h('button', { class: 'icon-btn sc-x', 'aria-label': t('stHide'), onClick: () => { jstate.start = { ...(jstate.start || {}), hidden: Date.now() }; saveLocal(); api.repaint(); } }, icon('close', 16))),
    bar(done / START.length, 'amber sc-bar'),
    all ? h('p', { class: 'small', text: t('stAllText') }) : h('div', { class: 'sc-steps' }, START.map(step)),
    h('p', { class: 'sc-foot' }, icon('gift', 15), all ? h('button', { class: 'link', onClick: () => { jstate.start = { ...(jstate.start || {}), doneSeen: Date.now() }; saveLocal(); api.ctx.go('#/world/showcase'); } }, t('stAllGo')) : t('stGifts')));
}

// ---------------- Список ----------------
function listMode(list, api, ui) {
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, list.filter((x) => x.status === s).length]));
  const chip = (key, label, n) => h('button', { class: 'chip' + (ui.filter === key ? ' on' : ''), 'aria-pressed': String(ui.filter === key), onClick: () => { ui.filter = key; haptic(); api.repaint(); } },
    label, n !== undefined ? h('span', { class: 'chip-n', text: ' · ' + nf(n) }) : null);
  const chips = h('div', { class: 'chips lb-chips', role: 'group', 'aria-label': t('lbFilter') },
    chip('all', t('lbAll')),
    ...['reading', 'want', 'done', 'paused'].filter((s) => counts[s] || ui.filter === s).map((s) => chip(s, t('lbChip_' + s), counts[s])));
  const q = norm(ui.query);
  const shown = list.filter((x) => (ui.filter === 'all' || x.status === ui.filter) && (!q || norm(x.title).includes(q) || norm(x.author).includes(q)));
  const rows = shown.length
    ? h('div', { class: 'lb-list' }, shown.map((it) => (it.kind === 'doc' ? docRow(it, api) : trackRow(it, api))))
    : h('p', { class: 'muted center lb-none', text: q ? t('lbNothing') : t('lbEmptyFilter') });
  return [chips, rows];
}

// ---------------- Полки ----------------
const DEFAULT_SHELVES = () => [
  { id: 'reading', name: '', icon: 'flame', mode: 'auto', by: 'status', value: 'reading', keys: [], wood: 'oak', deco: [] },
  { id: 'want', name: '', icon: 'star', mode: 'auto', by: 'status', value: 'want', keys: [], wood: 'oak', deco: [] },
  { id: 'done', name: '', icon: 'check', mode: 'auto', by: 'status', value: 'done', keys: [], wood: 'oak', deco: [] },
  { id: 'paused', name: '', icon: 'moon', mode: 'auto', by: 'status', value: 'paused', keys: [], wood: 'oak', deco: [] },
];
export const libShelves = () => (Array.isArray(jstate.lib) && jstate.lib.length ? jstate.lib : DEFAULT_SHELVES());
const builtIn = (sh) => sh.mode === 'auto' && sh.by === 'status' && sh.id === sh.value;
export const shelfName = (sh) => sh.name || (builtIn(sh) ? t('lsName_' + sh.value) : sh.by === 'genre' ? t('g_' + sh.value) : sh.value || t('lsUntitled'));
function saveShelves(list) {
  jstate.lib = list.map(cleanLibShelf).filter(Boolean);
  touch('lib');
}
export function shelfItems(sh, list) {
  if (sh.mode !== 'auto') {
    const keys = new Set(sh.keys);
    return list.filter((x) => keys.has(x.key));
  }
  if (sh.by === 'status') return list.filter((x) => x.status === sh.value);
  if (sh.by === 'genre') return list.filter((x) => x.genre === sh.value);
  if (sh.by === 'author') return sh.value ? list.filter((x) => norm(x.author).includes(norm(sh.value))) : [];
  if (sh.by === 'series') return sh.value ? list.filter((x) => norm(x.series) === norm(sh.value)) : [];
  return [];
}

function continueCard(list, api) {
  const it = list.filter((x) => x.status === 'reading').sort((a, b) => b.at - a.at)[0];
  if (!it) return null;
  const doc = it.kind === 'doc';
  const sub = doc ? `${t('lbInFixa')} · ${Math.round(it.share * 100)}% · ${leftText(it.doc)}` : `${t('fmt_' + it.tr.format)} · ${progressLabel(it.tr)}`;
  const go = () => (doc ? api.openDoc(it.doc) : logSheet(it.id, api.ctx));
  return h('section', { class: 'ls-cont' },
    h('button', { class: 'ls-cont-open', onClick: go },
      doc ? coverEl(it.doc, 'cover-xs') : trackCover(it.tr, 'cover-xs'),
      h('span', { class: 'ls-cont-text' }, h('small', { class: 'ls-kicker', text: t('lsContinue') }), h('strong', { text: it.title }), h('small', { class: 'muted', text: sub }),
        bar(it.share, doc ? 'amber' : 'sage'))),
    h('button', { class: 'ls-play' + (doc ? ' play' : ''), 'aria-label': doc ? t('read') : t('tkLog'), onClick: go }, icon(doc ? 'play' : 'pencil', 22)));
}

function bookOnShelf(it, api) {
  const doc = it.kind === 'doc';
  const el = h('button', { class: 'ls-book', 'aria-label': it.title },
    doc ? coverEl(it.doc, 'cover-ls') : trackCover(it.tr, 'cover-ls'),
    h('span', { class: 'ls-mark ' + (doc ? 'fixa' : 'paper'), 'aria-hidden': 'true' }, icon(doc ? 'book' : 'bookmark', 11)),
    it.status === 'reading' ? bar(it.share, doc ? 'amber ls-p' : 'sage ls-p') : null);
  // Нажатие — открыть, долгое нажатие — меню книги (с «На полку»)
  return pressable(el, () => (doc ? api.openDoc(it.doc) : trackSheet(it.id, api.ctx)), () => (doc ? api.docMenu(it.doc) : putOnShelf(it, api)));
}

function shelfRow(sh, list, api, idx, total) {
  const books = shelfItems(sh, list);
  if (builtIn(sh) && !books.length && (sh.value === 'paused' || sh.value === 'done')) return null;
  const decos = (sh.deco || []).filter((d) => byId(d));
  const scroller = h('div', { class: 'ls-books' },
    books.length ? books.map((it) => bookOnShelf(it, api))
      : h('span', { class: 'ls-empty', text: sh.mode === 'auto' ? t('lsEmptyAuto') : t('lsEmptyManual') }),
    decos.map((d) => h('span', { class: 'ls-deco', 'aria-hidden': 'true' }, itemIcon(d, 46))));
  const more = h('button', { class: 'ls-all', hidden: true, onClick: () => fullShelf(sh, books, api) });
  const row = h('section', { class: 'ls-shelf', dataset: { wood: sh.wood || 'oak' } },
    scroller, h('div', { class: 'ls-plank' }),
    h('div', { class: 'ls-plaque' }, icon(SHELF_ICON[sh.icon] || 'star', 13), h('span', { text: `${shelfName(sh)} · ${nf(books.length)}` })),
    h('button', { class: 'ls-menu icon-btn', 'aria-label': t('lsMenu', { name: shelfName(sh) }), onClick: () => shelfMenu(sh, idx, total, api) }, icon('dots', 16)),
    more);
  // «Ещё N» — когда книги не помещаются в ширину полки
  requestAnimationFrame(() => {
    if (!scroller.isConnected) return;
    const per = Math.max(1, Math.floor(scroller.clientWidth / 74));
    if (books.length > per) {
      fill(more, t('lsMore', { n: nf(books.length - per + 1) }), h('span', { class: 'chev', text: '›' }));
      more.hidden = false;
    }
  });
  return row;
}

function garland(lights) {
  const cols = lights === 'l-color' ? ['#FF8FB1', '#9BE0C0', '#FFD95A', '#8FB8FF'] : lights === 'l-warm' ? ['#FFD27A', '#FFB36B'] : null;
  if (!cols) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 360 30'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'ls-garland fx-anim'); svg.setAttribute('aria-hidden', 'true');
  const wire = document.createElementNS(NS, 'path');
  wire.setAttribute('d', 'M0 3Q90 26 180 12Q270 26 360 3'); wire.setAttribute('fill', 'none'); wire.setAttribute('stroke', '#6A5540'); wire.setAttribute('stroke-width', '1.3');
  svg.append(wire);
  for (let i = 0; i < 9; i++) {
    const x = 20 + i * 40, y = 14 + Math.sin((x / 360) * Math.PI * 2 - Math.PI / 2) * -7;
    const c = cols[i % cols.length];
    const g = document.createElementNS(NS, 'circle');
    g.setAttribute('cx', x); g.setAttribute('cy', y); g.setAttribute('r', 7); g.setAttribute('fill', c); g.setAttribute('opacity', '.3'); g.setAttribute('class', 'fx-tw fx-d' + ((i % 4) + 1));
    const b = document.createElementNS(NS, 'circle');
    b.setAttribute('cx', x); b.setAttribute('cy', y); b.setAttribute('r', 3.2); b.setAttribute('fill', c);
    svg.append(g, b);
  }
  return svg;
}

function shelvesMode(list, api) {
  const shelves = libShelves();
  return [
    continueCard(list, api),
    h('div', { class: 'ls-wall', dataset: { bg: settings.libBg || 'paper' } },
      garland(look().libl || 'l-warm'),
      shelves.map((sh, i) => shelfRow(sh, list, api, i, shelves.length)),
      h('button', { class: 'ls-new', onClick: () => shelfEditor(null, api) }, icon('plus', 18), t('lsNew')),
      h('p', { class: 'ls-hint', text: t('lsHint') })),
  ];
}

/** Вся полка целиком (когда книги не помещаются) */
function fullShelf(sh, books, api) {
  const s = sheet(h('div', { class: 'ls-full' },
    h('h3', { class: 'sheet-title', text: `${shelfName(sh)} · ${nf(books.length)}` }),
    h('div', { class: 'ls-grid' }, books.map((it) => h('button', { class: 'ls-gitem', onClick: () => { s.close(); setTimeout(() => (it.kind === 'doc' ? api.openDoc(it.doc) : trackSheet(it.id, api.ctx)), 200); } },
      it.kind === 'doc' ? coverEl(it.doc, 'cover-grid') : trackCover(it.tr, 'cover-grid'),
      h('small', { text: it.title }))))), { tall: true, label: shelfName(sh) });
}

function shelfMenu(sh, idx, total, api) {
  const list = libShelves().map((x) => ({ ...x }));
  const move = (d) => {
    const j = idx + d;
    if (j < 0 || j >= list.length) return;
    [list[idx], list[j]] = [list[j], list[idx]];
    saveShelves(list);
    api.repaint();
  };
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: shelfName(sh) }),
    h('button', { class: 'menu-item', onClick: () => { s.close(); setTimeout(() => shelfEditor(sh, api), 200); } }, icon('sparkle'), t('lsEdit')),
    idx > 0 ? h('button', { class: 'menu-item', onClick: () => { s.close(); move(-1); } }, icon('upload'), t('lsUp')) : null,
    idx < total - 1 ? h('button', { class: 'menu-item', onClick: () => { s.close(); move(1); } }, icon('download'), t('lsDown')) : null,
    h('button', { class: 'menu-item danger', onClick: async () => {
      s.close();
      if (!(await confirmSheet({ title: builtIn(sh) ? t('lsHide') : t('lsDelete'), text: builtIn(sh) ? t('lsHideText') : t('lsDeleteText'), ok: builtIn(sh) ? t('lsHideOk') : t('delete'), cancel: t('cancel'), danger: true }))) return;
      saveShelves(list.filter((x) => x.id !== sh.id));
      api.repaint();
    } }, icon('trash'), builtIn(sh) ? t('lsHide') : t('lsDelete'))));
}

/** Новая полка или настройка существующей: название, значок, что на полке, дерево, украшения */
export function shelfEditor(sh, api) {
  const isNew = !sh;
  const cur = sh ? { ...sh, deco: [...(sh.deco || [])], keys: [...(sh.keys || [])] } : { id: 'l' + Math.random().toString(36).slice(2, 9), name: '', icon: 'heart', mode: 'manual', by: 'status', value: 'reading', keys: [], wood: 'oak', deco: [] };
  const fixedName = builtIn(cur) && !cur.name;
  const name = h('input', { class: 'input', maxlength: 24, value: cur.name || (fixedName ? shelfName(cur) : ''), placeholder: t('lsNamePh'), 'aria-label': t('lsName') });
  const count = h('small', { class: 'muted ls-count' });
  const preview = h('div', { class: 'ls-preview' });
  const icons = h('div', { class: 'ls-icons', role: 'radiogroup', 'aria-label': t('lsIcon') });
  const modes = h('div', { class: 'ls-modes', role: 'radiogroup', 'aria-label': t('lsWhat') });
  const rule = h('div', { class: 'ls-rule' });
  const woods = h('div', { class: 'ls-woods', role: 'radiogroup', 'aria-label': t('lsWood') });
  const decos = h('div', { class: 'ls-decos' });
  const paintPreview = () => fill(preview, h('div', { class: 'ls-pv', dataset: { wood: cur.wood } },
    h('div', { class: 'ls-pv-books' }, [0, 1].map(() => h('span', { class: 'ls-pv-slot' }, icon('plus', 16))), cur.deco.map((d) => h('span', { class: 'ls-deco' }, itemIcon(d, 40)))),
    h('div', { class: 'ls-plank' }),
    h('div', { class: 'ls-plaque' }, icon(SHELF_ICON[cur.icon] || 'star', 13), h('span', { text: name.value.trim() || t('lsNamePh') }))));
  const paintCount = () => { count.textContent = `${name.value.length}/24`; paintPreview(); };
  name.addEventListener('input', paintCount);
  const paintIcons = () => fill(icons, SHELF_ICONS.map((k) => h('button', { class: 'ls-icon' + (cur.icon === k ? ' on' : ''), role: 'radio', 'aria-checked': String(cur.icon === k), 'aria-label': t('lsIcon_' + k), onClick: () => { cur.icon = k; haptic(6); paintIcons(); paintPreview(); } }, icon(SHELF_ICON[k], 18))));
  const valueSelect = () => {
    if (cur.by === 'status') return h('select', { class: 'input', 'aria-label': t('lsBy_status'), onChange: (e) => { cur.value = e.target.value; } }, ['reading', 'want', 'done', 'paused'].map((v) => h('option', { value: v, selected: cur.value === v }, t('lbSt_' + v))));
    if (cur.by === 'genre') { if (!GENRES.includes(cur.value)) cur.value = GENRES[0]; return h('select', { class: 'input', 'aria-label': t('lsBy_genre'), onChange: (e) => { cur.value = e.target.value; } }, GENRES.map((g) => h('option', { value: g, selected: cur.value === g }, t('g_' + g)))); }
    const inp = h('input', { class: 'input', maxlength: 200, value: ['reading', 'want', 'done', 'paused'].includes(cur.value) || GENRES.includes(cur.value) ? '' : cur.value, placeholder: t('lsByPh_' + cur.by), 'aria-label': t('lsBy_' + cur.by) });
    inp.addEventListener('input', () => { cur.value = inp.value; });
    cur.value = inp.value;
    return inp;
  };
  const paintRule = () => fill(rule, cur.mode === 'auto' ? [
    h('div', { class: 'segmented ls-by', role: 'radiogroup' }, SHELF_BY.map((b) => h('button', { role: 'radio', 'aria-checked': String(cur.by === b), onClick: () => { cur.by = b; if (b === 'status') cur.value = 'reading'; paintRule(); } }, t('lsBy_' + b)))),
    valueSelect()] : []);
  const paintModes = () => fill(modes, ['manual', 'auto'].map((m) => h('button', { class: 'ls-mode' + (cur.mode === m ? ' on' : ''), role: 'radio', 'aria-checked': String(cur.mode === m), disabled: builtIn(cur) && m === 'manual' ? true : null, onClick: () => { cur.mode = m; haptic(6); paintModes(); paintRule(); } },
    h('span', { class: 'ls-radio', 'aria-hidden': 'true' }), h('span', {}, h('strong', { text: t('lsMode_' + m) }), h('small', { text: t('lsModeText_' + m) })))));
  const paintWoods = () => fill(woods, itemsOf('wood').map((it) => {
    const open = isUnlocked(it.id);
    return h('button', { class: 'ls-wood' + (cur.wood === it.id ? ' on' : '') + (open ? '' : ' locked'), role: 'radio', 'aria-checked': String(cur.wood === it.id), 'aria-disabled': open ? null : 'true',
      onClick: () => { if (!open) { const c = condText(it); toast(c ? t(c.key, c.vars) : t('itemLocked')); return; } cur.wood = it.id; haptic(6); paintWoods(); paintPreview(); } },
    h('span', { class: 'ls-wood-dot', dataset: { wood: it.id } }, open ? null : icon('lock', 12)), h('small', { text: t('it_' + it.id) }));
  }));
  const paintDecos = () => fill(decos, itemsOf('deco').map((it) => {
    const open = isUnlocked(it.id);
    const on = cur.deco.includes(it.id);
    return h('button', { class: 'pick small' + (on ? ' on' : '') + (open ? '' : ' locked'), 'aria-pressed': String(on), 'aria-disabled': open ? null : 'true', onClick: () => {
      if (!open) { const c = condText(it); toast(c ? t(c.key, c.vars) : t('itemLocked')); return; }
      if (on) cur.deco = cur.deco.filter((x) => x !== it.id);
      else if (cur.deco.length >= 3) { toast(t('lsDecoMax')); return; } else cur.deco.push(it.id);
      haptic(6); paintDecos(); paintPreview();
    } }, open ? null : h('span', { class: 'pick-lock', 'aria-hidden': 'true' }, icon('lock', 12)), itemIcon(it.id, 32), h('span', { class: 'pick-name', text: t('it_' + it.id) }));
  }));
  paintIcons(); paintModes(); paintRule(); paintWoods(); paintDecos(); paintCount();
  const save = h('button', { class: 'btn primary big', onClick: () => {
    const nm = name.value.trim();
    if (!nm && !fixedName) { name.focus(); toast(t('lsNameAsk')); return; }
    cur.name = fixedName && nm === shelfName({ ...cur, name: '' }) ? '' : nm;
    if (cur.mode === 'auto' && !String(cur.value || '').trim()) { toast(t('lsValueAsk')); return; }
    const list = libShelves().map((x) => ({ ...x }));
    const i = list.findIndex((x) => x.id === cur.id);
    if (i >= 0) list[i] = cur; else list.push(cur);
    saveShelves(list);
    s.close();
    if (!settings.libMode || settings.libMode !== 'shelves') setSetting('libMode', 'shelves');
    api.repaint();
    toast(isNew ? t('lsCreated', { name: shelfName(cur) }) : t('saved'));
  } }, isNew ? t('lsCreate') : t('save'));
  const s = sheet(h('div', { class: 'ls-editor' },
    h('h3', { class: 'sheet-title', text: isNew ? t('lsNew') : t('lsEdit') }),
    preview,
    h('label', { class: 'field' }, h('span', { class: 'field-label row' }, h('span', { text: t('lsName') }), count), name),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('lsIcon') }), icons),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('lsWhat') }), modes, rule),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('lsWood') }), woods),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('lsDecos') }), decos, h('small', { class: 'muted', text: t('lsDecosNote') })),
    save), { tall: true, label: isNew ? t('lsNew') : t('lsEdit') });
}

/** «На полку»: свои полки, куда книгу кладут вручную */
export function putOnShelf(item, api) {
  const key = item.key;
  const wrap = h('div', { class: 'ls-put' });
  const paint = () => {
    const manual = libShelves().filter((x) => x.mode !== 'auto');
    fill(wrap,
      manual.length ? manual.map((sh) => {
        const on = sh.keys.includes(key);
        return h('button', { class: 'menu-item ls-put-row' + (on ? ' on' : ''), 'aria-pressed': String(on), onClick: () => {
          const list = libShelves().map((x) => ({ ...x, keys: [...(x.keys || [])] }));
          const tgt = list.find((x) => x.id === sh.id);
          tgt.keys = on ? tgt.keys.filter((k) => k !== key) : [...tgt.keys, key];
          saveShelves(list);
          haptic(8);
          paint();
          api.repaint?.();
        } }, icon(SHELF_ICON[sh.icon] || 'star'), h('span', { text: shelfName(sh) }), h('span', { class: 'ls-tick', 'aria-hidden': 'true' }, on ? icon('check', 16) : null));
      }) : h('p', { class: 'muted small', text: t('lsPutNone') }),
      h('button', { class: 'menu-item', onClick: () => { s.close(); setTimeout(() => shelfEditor(null, api), 200); } }, icon('plus'), t('lsNew')));
  };
  paint();
  const s = sheet(h('div', { class: 'menu' }, h('h3', { class: 'sheet-title', text: t('lsPutOn') }), h('p', { class: 'muted small', text: item.title }), wrap), { label: t('lsPutOn') });
}

// ---------------- Страница ----------------
const ui = { filter: 'all', query: '' };

/**
 * api: { ctx, root, docs, openDoc(d), docMenu(d), importFile(f), compose(), link(), installCta(), banner() }
 * Возвращает функцию очистки.
 */
export async function renderLibraryPage(api) {
  const { root, ctx } = api;
  await initTracks();
  let docs = api.docs;
  const page = h('div', { class: 'library v2' });
  const main = h('main', { class: 'lib-main' });
  api.repaint = () => paint();
  api.putOnShelf = (it) => putOnShelf(it, api);
  // Шаги «С чего начать»
  api.startStep = async (k) => {
    haptic();
    if (k === 'name') { const m = await import('./world.js'); m.renameSheet(() => paint()); return; }
    if (k === 'goal') { ctx.go('#/stats'); return; }
    if (k === 'book') { addBookSheet(api.addCtx); return; }
    if (k === 'nick') { ctx.go('#/me'); return; }
    if (k === 'read') {
      const list = libraryItems(docs);
      const it = list.find((x) => x.status === 'reading') || list.find((x) => x.status === 'want');
      if (!it) addBookSheet(api.addCtx);
      else if (it.kind === 'doc') api.openDoc(it.doc);
      else trackSheet(it.id, ctx);
    }
  };

  const toggle = (mode, ic, label) => h('button', { class: 'lm-btn' + ((settings.libMode || 'list') === mode ? ' on' : ''), 'aria-pressed': String((settings.libMode || 'list') === mode), 'aria-label': label,
    onClick: () => { if ((settings.libMode || 'list') !== mode) { setSetting('libMode', mode); haptic(); paint(true); } } }, icon(ic, 20));

  function paint(anim = false) {
    const list = libraryItems(docs);
    // Пример «Добро пожаловать» не считается своей книгой (шаг «Добавить первую книгу»)
    setLibraryCount(list.filter((x) => !(x.kind === 'doc' && x.doc.sample)).length);
    const nFixa = list.filter((x) => x.kind === 'doc').length, nTrack = list.length - nFixa;
    const mode = settings.libMode === 'shelves' ? 'shelves' : 'list';
    const sub = mode === 'shelves'
      ? `${nf(list.length)} ${pl(list.length, 'books')} · ${nf(libShelves().length)} ${pl(libShelves().length, 'shelves')}`
      : nTrack ? t('lbSub', { n: nf(list.length), b: pl(list.length, 'books'), a: nf(nFixa), c: nf(nTrack) }) : `${nf(list.length)} ${pl(list.length, 'books')}`;
    const header = h('header', { class: 'lib-bar lb-head' },
      h('div', { class: 'lb-titles' }, h('h1', { text: t('library') }), h('small', { class: 'muted', text: sub })),
      h('div', { class: 'lm-toggle', role: 'group', 'aria-label': t('lbView') }, toggle('list', 'list', t('lbViewList')), toggle('shelves', 'shelves', t('lbViewShelves'))),
      h('button', { class: 'lb-add', 'aria-label': t('abTitle'), onClick: () => addBookSheet(api.addCtx) }, icon('plus', 26)));
    const search = mode === 'list' && list.length > 6 ? h('label', { class: 'search' }, icon('search', 18),
      h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: ui.query, onInput: (e) => { ui.query = e.target.value; paintList(); } })) : null;
    const tb = timerBar(ctx);
    const empty = !list.length ? h('section', { class: 'lb-empty' },
      h('div', { class: 'empty-ic' }, icon('books', 36)), h('h2', { text: t('emptyTitle') }), h('p', { class: 'muted', text: t('lbEmptyText') }),
      h('div', { class: 'row center-row' },
        h('button', { class: 'btn primary', onClick: () => addBookSheet(api.addCtx) }, icon('book', 18), t('lbOpenFile')),
        h('button', { class: 'btn sage', onClick: () => addBookSheet(api.addCtx, { search: true }) }, icon('search', 18), t('lbFindTitle')))) : null;
    const listBox = h('div', { class: 'lb-box' });
    const paintList = () => fill(listBox, ...(mode === 'list' ? listMode(list, api, ui) : shelvesMode(list, api)));
    fill(main, api.installCta?.(), startCard(api), tb, goalCard(() => ctx.go('#/stats')), search, empty || listBox, api.banner?.());
    if (!empty) paintList();
    fill(page, header, main, h('div', { class: 'drop-hint', text: t('addFile') }), ctx.tabBar('library'));
    if (anim) stagger(main.querySelectorAll(':scope > *, .lb-row, .ls-shelf'), 14);
  }

  root.replaceChildren(page);
  paint(api.animate);

  const refreshDocs = async () => { docs = (await api.loadDocs()).filter((d) => !d.deletedAt); paint(); };
  const offT = onTracks((type) => { if (type === 'change' || type === 'timer') paint(); });
  const offS = onStats((type) => { if (type === 'change' && page.isConnected) { const g = main.querySelector('.goal-card'); if (g) g.replaceWith(goalCard(() => ctx.go('#/stats'))); } });
  const offJ = onJourney((type) => { if ((type === 'lib' || type === 'look' || type === 'reads') && page.isConnected) paint(); });
  const offStart = onStart(() => { if (page.isConnected) paint(); });

  // Перетаскивание файлов на компьютере
  const onDrag = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); page.classList.add('dragging'); } };
  const onLeave = (e) => { if (e.target === page || e.relatedTarget === null) page.classList.remove('dragging'); };
  const onDrop = async (e) => { e.preventDefault(); page.classList.remove('dragging'); const f = e.dataTransfer?.files?.[0]; if (f) api.importFile(f); };
  page.addEventListener('dragover', onDrag);
  page.addEventListener('dragleave', onLeave);
  page.addEventListener('drop', onDrop);
  // Полки считают «ещё N» по ширине — перерисовываем при повороте
  let rt = 0, lastW = window.innerWidth;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) > 40) { lastW = window.innerWidth; paint(); } }, 200); };
  window.addEventListener('resize', onResize);
  api.refreshDocs = refreshDocs;
  return () => { window.removeEventListener('resize', onResize); clearTimeout(rt); offT(); offS(); offJ(); offStart(); };
}
