// Пять вариантов оформления библиотеки
import { h, icon, sheet, haptic } from './ui.js';
import { t, nf } from './i18n.js';
import { settings, setSetting } from './settings.js';
import { coverEl } from './covers.js';

export const VIEWS = ['list', 'shelf', 'grid', 'carousel', 'compact'];
const VIEW_ICONS = { list: 'rows', shelf: 'shelf', grid: 'grid', carousel: 'carousel', compact: 'list' };

const minutesLeft = (d) => Math.max(1, Math.ceil((d.wordCount * (1 - (d.progress || 0))) / settings.wpm));
const pct = (d) => Math.round((d.progress || 0) * 100);
const statusText = (d) => (d.finishedAt || d.progress >= 0.99 ? t('finished') : d.lastOpenedAt && d.progress > 0 ? pct(d) + '%' : t('newBook'));

/** Тап — открыть, долгое нажатие (или правый клик) — меню книги */
export function pressable(el, onTap, onLong) {
  let timer = null, long = false, x0 = 0, y0 = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    long = false; x0 = e.clientX; y0 = e.clientY;
    timer = setTimeout(() => { long = true; haptic(12); onLong(); }, 520);
  });
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('click', (e) => { if (long) { e.preventDefault(); e.stopPropagation(); long = false; return; } onTap(); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); onLong(); });
  return el;
}

function progressRing(d, size = 34) {
  const p = Math.min(1, d.progress || 0);
  const r = 15, c = 2 * Math.PI * r;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36'); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.setAttribute('class', 'ring-svg');
  const bg = document.createElementNS(NS, 'circle');
  bg.setAttribute('cx', 18); bg.setAttribute('cy', 18); bg.setAttribute('r', r); bg.setAttribute('class', 'ring-bg');
  const fg = document.createElementNS(NS, 'circle');
  fg.setAttribute('cx', 18); fg.setAttribute('cy', 18); fg.setAttribute('r', r); fg.setAttribute('class', 'ring-fg');
  fg.setAttribute('stroke-dasharray', `${c * p} ${c}`);
  svg.append(bg, fg);
  return h('span', { class: 'ring-wrap' }, svg, h('small', { text: d.finishedAt ? '✓' : pct(d) + '%' }));
}

// 1. Список (исходный вариант, теперь с обложками)
function listView(docs, api) {
  const cont = api.continueDoc;
  return h('div', { class: 'view-list' },
    cont ? h('button', { class: 'continue', onClick: () => api.open(cont) },
      h('span', { class: 'continue-text' },
        h('span', { class: 'eyebrow light' }, t('continueReading')),
        h('strong', { text: cont.title }),
        h('span', { class: 'continue-progress' }, h('span', { class: 'bar' }, h('span', { style: { transform: `scaleX(${cont.progress})` } })), h('span', { text: pct(cont) + '%' })),
        h('small', { text: t('aboutMinLeft', { n: nf(minutesLeft(cont)) }) })),
      coverEl(cont, 'cover-sm continue-cover')) : null,
    api.banner,
    h('div', { class: 'doc-list' }, docs.map((d) => h('div', { class: 'doc-row' },
      pressable(h('button', { class: 'doc-open' },
        coverEl(d, 'cover-xs'),
        h('span', { class: 'doc-meta' },
          h('strong', { class: 'doc-title' }, d.title, d.favorite ? h('span', { class: 'fav' }, icon('star', 12)) : null),
          h('small', { class: 'doc-sub', text: d.author || d.preview }),
          h('span', { class: 'doc-foot' }, t('minLeft', { n: nf(minutesLeft(d)) }),
            d.progress > 0 ? h('span', { class: 'mini-progress' }, h('span', { style: { transform: `scaleX(${d.progress})` } })) : null))),
      () => api.open(d), () => api.actions(d)),
      h('button', { class: 'icon-btn doc-more', 'aria-label': t('more'), onClick: () => api.actions(d) }, icon('dots', 18))))));
}

// 2. Книжная полка
function shelfView(docs, api) {
  const width = Math.min(window.innerWidth, 760) - 32;
  const perRow = Math.max(3, Math.min(6, Math.floor((width + 18) / 118)));
  const rows = [];
  for (let i = 0; i < docs.length; i += perRow) rows.push(docs.slice(i, i + perRow));
  return h('div', { class: 'view-shelf' }, api.banner,
    rows.map((row) => h('div', { class: 'shelf-row', style: { '--per': perRow } },
      h('div', { class: 'shelf-books' }, row.map((d) => pressable(h('button', { class: 'shelf-book', 'aria-label': d.title },
        coverEl(d, 'cover-shelf'),
        d.lastOpenedAt && d.progress > 0 && d.progress < 0.99 ? h('span', { class: 'shelf-badge', text: pct(d) + '%' }) : null,
        d.finishedAt ? h('span', { class: 'shelf-badge done' }, icon('check', 12)) : null), () => api.open(d), () => api.actions(d)))),
      h('div', { class: 'shelf-plank' }))));
}

// 3. Сетка обложек
function gridView(docs, api) {
  return h('div', { class: 'view-grid' }, api.banner,
    h('div', { class: 'cover-grid' }, docs.map((d) => pressable(h('button', { class: 'grid-item' },
      coverEl(d, 'cover-grid'),
      h('strong', { class: 'grid-title', text: d.title }),
      h('small', { class: 'grid-author', text: d.author || ' ' }),
      h('span', { class: 'grid-status' + (d.lastOpenedAt && !d.finishedAt ? ' reading' : '') }, statusText(d), h('span', { class: 'grid-more', onClick: (e) => { e.stopPropagation(); api.actions(d); } }, icon('dots', 16)))),
    () => api.open(d), () => api.actions(d)))));
}

// 4. Карусель
function carouselView(docs, api) {
  const ordered = [...docs].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
  const title = h('h2', { class: 'car-title' });
  const author = h('p', { class: 'car-author' });
  const bar = h('span', { class: 'car-bar' }, h('span'));
  const meta = h('small', { class: 'car-meta' });
  const read = h('button', { class: 'btn primary car-read' }, icon('book', 18), t('read'));
  let active = ordered[0];
  const items = ordered.map((d) => pressable(h('button', { class: 'car-item', 'aria-label': d.title }, coverEl(d, 'cover-car')), () => {
    if (d === active) api.open(d); else items[ordered.indexOf(d)].scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, () => api.actions(d)));
  const track = h('div', { class: 'car-track' }, items);
  const show = (d) => {
    active = d;
    title.textContent = d.title;
    author.textContent = d.author || '';
    bar.firstChild.style.transform = `scaleX(${d.progress || 0})`;
    meta.textContent = statusText(d) + ' · ' + t('minLeft', { n: nf(minutesLeft(d)) });
    items.forEach((el, i) => el.classList.toggle('active', ordered[i] === d));
  };
  read.addEventListener('click', () => api.open(active));
  let raf = 0;
  track.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const mid = track.scrollLeft + track.clientWidth / 2;
      let best = 0, bestD = Infinity;
      items.forEach((el, i) => { const c = el.offsetLeft + el.offsetWidth / 2; const dd = Math.abs(c - mid); if (dd < bestD) { bestD = dd; best = i; } });
      if (ordered[best] !== active) { show(ordered[best]); haptic(4); }
    });
  }, { passive: true });
  if (active) show(active);
  return h('div', { class: 'view-carousel' }, track,
    active ? h('div', { class: 'car-info' }, title, author, h('div', { class: 'car-progress' }, bar), meta,
      h('div', { class: 'car-actions' }, read, h('button', { class: 'icon-btn round', 'aria-label': t('more'), onClick: () => api.actions(active) }, icon('dots', 18)))) : null,
    api.banner);
}

// 5. Компактный список
function compactView(docs, api) {
  return h('div', { class: 'view-compact' }, api.banner,
    h('div', { class: 'compact-list' }, docs.map((d) => pressable(h('button', { class: 'compact-row' },
      coverEl(d, 'cover-mini'),
      h('span', { class: 'compact-meta' }, h('strong', { text: d.title }), h('small', { text: [d.author, t('minLeft', { n: nf(minutesLeft(d)) })].filter(Boolean).join(' · ') })),
      progressRing(d)), () => api.open(d), () => api.actions(d)))));
}

const RENDER = { list: listView, shelf: shelfView, grid: gridView, carousel: carouselView, compact: compactView };

export function renderView(docs, api) {
  const v = RENDER[settings.libraryView] ? settings.libraryView : 'list';
  return RENDER[v](docs, api);
}

/** Выбор вида библиотеки */
export function viewPicker(onChange) {
  const s = sheet(h('div', { class: 'menu view-picker' },
    h('h3', { class: 'sheet-title', text: t('libraryView') }),
    VIEWS.map((v) => h('button', { class: 'menu-item' + (settings.libraryView === v ? ' selected' : ''), onClick: () => { setSetting('libraryView', v); haptic(); s.close(); onChange?.(); } },
      h('span', { class: 'vp-ic' }, icon(VIEW_ICONS[v], 22)),
      h('span', {}, t('view_' + v), h('small', { text: t('viewHint_' + v) })),
      settings.libraryView === v ? h('span', { class: 'vp-check' }, icon('check', 18)) : null))));
}
