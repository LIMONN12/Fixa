// Клуб → «Все книги»: любые книги, а не только с файлом в Клубе. Поиск по названию (Клуб Fixa и
// Open Library), «Сейчас читают в Fixa», книги Клуба с файлами. «Добавить к себе» — книга без файла
// (отмечаешь страницы сам), «Читать в Fixa» — если у книги есть файл в Клубе.
import { h, icon, toast, haptic, fill, debounce } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { api } from './api.js';
import { coverEl, coverSrc } from './covers.js';
import { findTrack } from './tracks.js';
import { trackForm } from './addbook.js';
import { trackSheet } from './tracker.js';

const HINT = 'fixa.clubHint';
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

function row(x, ctx) {
  return h('article', { class: 'cb-row' },
    h('div', { class: 'cb-row-top' },
      h('button', { class: 'cb-cover', 'aria-label': x.title, onClick: () => (x.src === 'fx' ? ctx.go('#/portal/b/' + x.bookId) : trackForm(x, ctx)) },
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
  let hintOff = false;
  try { hintOff = !!localStorage.getItem(HINT); } catch {}
  const hint = hintOff ? null : h('div', { class: 'cb-hint' },
    h('span', { class: 'cb-hint-ic', 'aria-hidden': 'true' }, icon('sparkle', 20)),
    h('p', { text: t('cbHint') }),
    h('button', { class: 'btn small', onClick: () => { try { localStorage.setItem(HINT, '1'); } catch {} hint.remove(); } }, t('cbGotIt')));
  const pane = h('div', { class: 'cb-pane' },
    h('label', { class: 'search' }, icon('search', 18), input),
    hint, results, popular, club,
    h('p', { class: 'ab-attr muted', text: t('abAttribution') }));

  let seq = 0;
  const run = debounce(async () => {
    const q = input.value.trim();
    const my = ++seq;
    const browsing = q.length < 2;
    popular.hidden = !browsing || !popular.childElementCount;
    club.hidden = !browsing || !club.childElementCount;
    if (browsing) { fill(results); return; }
    fill(results, h('div', { class: 'ab-loading' }, h('span', { class: 'spinner small' }), h('small', { class: 'muted', text: t('abSearching') })));
    let data;
    try { data = await api(`/api/catalog/search?q=${encodeURIComponent(q)}&lang=${lang}`); } catch (e) { data = { error: e.code || 'offline' }; }
    if (my !== seq || !results.isConnected) return;
    if (data.error) { fill(results, h('p', { class: 'muted small', text: data.error === 'rate_limited' ? t('abLimited') : t('abOffline') })); return; }
    const list = [...(data.fixa || []), ...(data.ol || [])];
    fill(results, list.length
      ? [h('small', { class: 'muted ab-found', text: t('abFound') }), ...list.map((x) => row(x, ctx))]
      : h('p', { class: 'muted small', text: data.olOk === false ? t('abOlDown') : t('abNothing') }),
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
        h('div', { class: 'cb-strip' }, items.map((x) => h('button', { class: 'cb-tile', onClick: () => (x.src === 'fx' ? ctx.go('#/portal/b/' + x.bookId) : (findTrack(x.title, x.author, x.id) ? trackSheet(findTrack(x.title, x.author, x.id).id, ctx) : trackForm(x, ctx))) },
          coverEl({ id: '', title: x.title, author: x.author, src: coverOf(x) }, 'cover-sm'),
          h('strong', { text: x.title }), h('small', { class: 'muted', text: t('cbReaders', { n: nf(x.readers) }) })))));
    }
    const books = (top.books || []).slice(0, 8).map(fromBook);
    if (books.length) fill(club, h('h3', { class: 'cb-h', text: t('cbInClub') }), h('div', { class: 'cb-list' }, books.map((x) => row(x, ctx))));
    run();
  }
  loadBrowse();
  pane.refresh = () => loadBrowse();
  return pane;
}
