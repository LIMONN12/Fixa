// Клуб → «Все книги»: любые книги, а не только с файлом в Клубе. Поиск по названию (Клуб Fixa и
// Open Library — двумя разделами), «Сейчас читают в Fixa», подборки Open Library по темам, книги Клуба с файлами. «Добавить к себе» — книга без файла
// (отмечаешь страницы сам), «Читать в Fixa» — если у книги есть файл в Клубе.
import { h, icon, toast, haptic, fill, debounce } from './ui.js';
import './social-i18n.js';
import { t, nf, pl, lang } from './i18n.js';
import { api } from './api.js';
import { coverEl, coverSrc } from './covers.js';
import { findTrack } from './tracks.js';
import { trackForm } from './addbook.js';
import { trackSheet } from './tracker.js';

const HINT = 'fixa.clubHint';
// Подборки Open Library — по темам; ответ сервера помнится до перезагрузки страницы
const SHELVES = ['classics', 'fantasy', 'scifi', 'detective', 'adventure', 'romance', 'kids', 'historical', 'poetry'];
const shelfCache = new Map();
const coverOf = (x) => (x.src === 'ol' ? (x.cover ? `/api/catalog/cover/${x.cover}` : null) : coverSrc({ id: x.bookId, cover: x.cover }));
const metaOf = (x) => [x.author, x.year ? String(x.year) : '', x.pages ? t('tkPagesN', { n: nf(x.pages), p: pl(x.pages, 'pages') }) : ''].filter(Boolean).join(' · ');
const fromBook = (b) => ({ src: 'fx', id: 'fx:' + b.id, bookId: b.id, title: b.title, author: b.author, lang: b.lang, genre: b.genre, cover: b.cover || 0, likes: b.likes, comments: b.comments });

/** Кнопки книги: «Добавить к себе» (или «Уже у тебя») и «Читать в Fixa», если у книги есть файл в Клубе */
function actions(x, ctx) {
  const have = findTrack(x.title, x.author, x.id);
  return h('div', { class: 'cb-acts' },
    have
      ? h('button', { class: 'btn small', onClick: () => trackSheet(have.id, ctx) }, icon('check', 15), t('abHave'))
      : h('button', { class: 'btn small sage-outline', onClick: () => trackForm(x, ctx) }, icon('plus', 15), t('cbAdd')),
    x.src === 'fx'
      ? h('button', { class: 'btn small cb-read', onClick: () => ctx.go('#/portal/b/' + x.bookId) }, icon('book', 15), t('abReadTitle'))
      : h('small', { class: 'muted cb-nofile', text: t('cbNoFile') }));
}

/** Нажали на обложку: книга Клуба — её страница; уже есть у меня — её карточка; иначе — «Добавить к себе» */
function openItem(x, ctx) {
  if (x.src === 'fx') { ctx.go('#/portal/b/' + x.bookId); return; }
  const have = findTrack(x.title, x.author, x.id);
  if (have) trackSheet(have.id, ctx); else trackForm(x, ctx);
}
const tile = (x, ctx, sub) => h('button', { class: 'cb-tile', onClick: () => openItem(x, ctx) },
  coverEl({ id: '', title: x.title, author: x.author, src: coverOf(x) }, 'cover-sm'),
  h('strong', { text: x.title }), h('small', { class: 'muted', text: sub ?? x.author ?? '' }));

/** Подборка по теме: грузится, когда до неё долистали; книги, уже показанные выше, не повторяются */
function shelfSection(id, ctx, shown) {
  const title = () => h('h3', { class: 'cb-h', text: t('cbShelf_' + id) });
  const sec = h('section', { class: 'cb-shelf', dataset: { shelf: id } }, title(),
    h('div', { class: 'cb-shelf-skel', 'aria-hidden': 'true' }, Array.from({ length: 5 }, () => h('span'))));
  sec.load = async () => {
    const key = lang + ':' + id;
    let items = shelfCache.get(key);
    if (!items) {
      try {
        const d = await api(`/api/catalog/browse?shelf=${id}&lang=${lang}`);
        items = Array.isArray(d.items) ? d.items : [];
        if (d.ok !== false && items.length) shelfCache.set(key, items);
      } catch { items = []; }
    }
    // Новые для этой страницы — вперёд; уже показанные выше остаются, только если новых мало
    const fresh = items.filter((x) => !shown.has(x.id));
    const list = fresh.length >= 6 ? fresh : [...fresh, ...items.filter((x) => shown.has(x.id))];
    list.forEach((x) => shown.add(x.id));
    if (!list.length) { sec.hidden = true; return; }
    fill(sec, title(), h('div', { class: 'cb-strip' }, list.map((x) => tile(x, ctx))));
  };
  return sec;
}

function row(x, ctx) {
  return h('article', { class: 'cb-row' },
    h('div', { class: 'cb-row-top' },
      h('button', { class: 'cb-cover', 'aria-label': x.title, onClick: () => openItem(x, ctx) },
        coverEl({ id: '', title: x.title, author: x.author, src: coverOf(x) }, 'cover-sm')),
      h('div', { class: 'cb-row-text' },
        h('strong', { text: x.title }),
        h('small', { class: 'muted', text: metaOf(x) }),
        x.readers ? h('small', { class: 'cb-readers' }, icon('users', 13), t('cbReaders', { n: nf(x.readers) })) : null,
        x.src === 'fx' && (x.likes || x.comments) ? h('small', { class: 'muted' }, [x.likes ? `♥ ${nf(x.likes)}` : '', x.comments ? `💬 ${nf(x.comments)}` : ''].filter(Boolean).join(' · ')) : null)),
    actions(x, ctx));
}

export function allBooksPane(ctx) {
  const input = h('input', { type: 'search', placeholder: t('cbSearchPh'), 'aria-label': t('abSearch'), enterkeyhint: 'search', autocomplete: 'off' });
  const results = h('div', { class: 'cb-results', 'aria-live': 'polite' });
  const popular = h('section', { class: 'cb-sec', hidden: true });
  const club = h('section', { class: 'cb-sec', hidden: true });
  // Подборки Open Library: по очереди, когда до них долистали
  const shown = new Set();
  const shelfEls = SHELVES.map((id) => shelfSection(id, ctx, shown));
  const shelves = h('div', { class: 'cb-shelves cb-sec' }, shelfEls);
  let chain = Promise.resolve();
  const queue = (sec) => { chain = chain.then(() => sec.load()).catch(() => {}); };
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); queue(e.target); }
  }, { rootMargin: '500px 0px' }) : null;
  if (io) shelfEls.forEach((el) => io.observe(el)); else shelfEls.forEach(queue);
  let hintOff = false;
  try { hintOff = !!localStorage.getItem(HINT); } catch {}
  const hint = hintOff ? null : h('div', { class: 'cb-hint' },
    h('span', { class: 'cb-hint-ic', 'aria-hidden': 'true' }, icon('sparkle', 20)),
    h('p', { text: t('cbHint') }),
    h('button', { class: 'btn small', onClick: () => { try { localStorage.setItem(HINT, '1'); } catch {} hint.remove(); } }, t('cbGotIt')));
  const pane = h('div', { class: 'cb-pane' },
    h('label', { class: 'search' }, icon('search', 18), input),
    hint, results, popular, shelves, club,
    h('p', { class: 'ab-attr muted', text: t('abAttribution') }));

  let seq = 0;
  const run = debounce(async () => {
    const q = input.value.trim();
    const my = ++seq;
    const browsing = q.length < 2;
    popular.hidden = !browsing || !popular.childElementCount;
    club.hidden = !browsing || !club.childElementCount;
    shelves.hidden = !browsing;
    if (browsing) { fill(results); return; }
    fill(results, h('div', { class: 'ab-loading' }, h('span', { class: 'spinner small' }), h('small', { class: 'muted', text: t('abSearching') })));
    let data;
    try { data = await api(`/api/catalog/search?q=${encodeURIComponent(q)}&lang=${lang}`); } catch (e) { data = { error: e.code || 'offline' }; }
    if (my !== seq || !results.isConnected) return;
    if (data.error) { fill(results, h('p', { class: 'muted small', text: data.error === 'rate_limited' ? t('abLimited') : t('abOffline') })); return; }
    // Два раздела: книги Клуба с файлом (читать в Fixa) и Open Library (без файла — отмечать самому)
    const fx = data.fixa || [], ol = data.ol || [];
    const group = (cls, title, sub, items) => h('div', { class: 'cb-res ' + cls }, h('div', { class: 'cb-res-h' }, h('strong', { text: title }), h('small', { text: sub })), ...items.map((x) => row(x, ctx)));
    fill(results,
      fx.length ? group('cb-res-fixa', t('cbResFixa'), t('cbResFixaSub'), fx) : null,
      ol.length ? group('cb-res-ol', t('cbResOl'), t('cbResOlSub'), ol) : null,
      !ol.length && data.olOk === false ? h('p', { class: 'muted small', text: t('abOlDown') }) : !fx.length && !ol.length ? h('p', { class: 'muted small', text: t('abNothing') }) : null,
      h('button', { class: 'ab-manual', onClick: () => trackForm({ title: q }, ctx) }, t('abManual')));
  }, 380);
  input.addEventListener('input', run);

  async function loadBrowse() {
    const [pop, top] = await Promise.all([
      api('/api/catalog/popular').catch(() => ({ items: [] })),
      api('/api/books?sort=top&offset=0').catch(() => ({ books: [] })),
    ]);
    if (!pane.isConnected) return;
    const items = (pop.items || []).slice(0, 12);
    if (items.length) {
      fill(popular, h('h3', { class: 'cb-h', text: t('cbNow') }),
        h('div', { class: 'cb-strip' }, items.map((x) => tile(x, ctx, t('cbReaders', { n: nf(x.readers) })))));
    }
    const books = (top.books || []).slice(0, 8).map(fromBook);
    if (books.length) fill(club, h('h3', { class: 'cb-h', text: t('cbInClub') }), h('div', { class: 'cb-list' }, books.map((x) => row(x, ctx))));
    run();
  }
  loadBrowse();
  pane.refresh = () => loadBrowse();
  return pane;
}
