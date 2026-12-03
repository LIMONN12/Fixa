// «Добавить книгу»: читать в Fixa (файл книги) или отмечать (книга без файла — бумажная, аудио,
// в другом приложении). Поиск по названию — в Клубе Fixa и в Open Library (через наш сервер).
import { h, icon, sheet, toast, toastAction, haptic, fill, debounce } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { api } from './api.js';
import { coverEl, coverSrc } from './covers.js';
import { FORMATS } from './track-rules.js';
import { addTrack, findTrack } from './tracks.js';
import { FORMAT_ICON, trackSheet, logSheet, finishFlow } from './tracker.js';
import { markStart } from './cosmetics.js';
import { IS_IOS, IS_ANDROID } from './install.js';
import { ACCEPT } from './importers/index.js';

const coverOf = (x) => (x.src === 'ol' ? (x.cover ? `/api/catalog/cover/${x.cover}` : null) : coverSrc({ id: x.bookId, cover: x.cover }));
const metaOf = (x) => [x.author, x.year ? String(x.year) : '', x.pages ? t('tkPagesN', { n: nf(x.pages), p: pl(x.pages, 'pages') }) : ''].filter(Boolean).join(' · ');

/**
 * Лист «Добавить книгу». ctx: { importFile(file), compose(), link(), go(hash) }.
 * search — сразу открыть поиск по названию (например, из «С чего начать»).
 */
export function addBookSheet(ctx, { search = false, query = '' } = {}) {
  haptic();
  // Выбор файла открывается только синхронно по нажатию (Safari) — поэтому input внутри подписи
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: IS_IOS || IS_ANDROID ? null : ACCEPT, tabindex: '-1',
    onChange: (e) => { const f = e.target.files?.[0]; s.close(); if (f) ctx.importFile(f); } });
  const readCard = h('label', { class: 'ab-path ab-read', role: 'button', tabindex: '0',
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
    h('span', { class: 'ab-ic', 'aria-hidden': 'true' }, icon('book', 24)),
    h('span', { class: 'ab-text' }, h('strong', { text: t('abReadTitle') }), h('span', { text: t('abReadText') }), h('b', { text: t('abReadNote') })),
    fileInput);
  const trackCard = h('button', { class: 'ab-path ab-track', onClick: () => { haptic(); openSearch(); } },
    h('span', { class: 'ab-ic', 'aria-hidden': 'true' }, icon('paper', 24)),
    h('span', { class: 'ab-text' }, h('strong', { text: t('abTrackTitle') }), h('span', { text: t('abTrackText') }), h('b', { text: t('abTrackNote') })));
  const small = h('div', { class: 'ab-small' },
    h('button', { class: 'pill', onClick: () => { s.close(); setTimeout(() => ctx.compose(), 200); } }, icon('clipboard', 16), t('addPaste')),
    h('button', { class: 'pill', onClick: () => { s.close(); setTimeout(() => ctx.link(), 200); } }, icon('link', 16), t('addLink')),
    h('button', { class: 'pill', onClick: () => { s.close(); setTimeout(() => ctx.go('#/portal'), 200); } }, icon('campfire', 16), t('abFromClub')));

  // Поиск
  const input = h('input', { type: 'search', class: 'ab-input', placeholder: t('abSearchPh'), 'aria-label': t('abSearch'), enterkeyhint: 'search', autocomplete: 'off' });
  const clear = h('button', { class: 'icon-btn ab-clear', 'aria-label': t('cancel'), hidden: true, onClick: () => { input.value = ''; run(); input.focus(); } }, icon('close', 16));
  const results = h('div', { class: 'ab-results', 'aria-live': 'polite' });
  const manual = h('button', { class: 'ab-manual', onClick: () => { s.close(); setTimeout(() => trackForm({ title: input.value.trim() }, ctx), 200); } }, t('abManual'));
  const searchBox = h('section', { class: 'ab-search' },
    h('h4', { class: 'ap-title', text: t('abSearch') }),
    h('label', { class: 'ab-field' }, icon('search', 18), input, clear),
    results, manual,
    h('p', { class: 'ab-attr muted', text: t('abAttribution') }));

  let seq = 0;
  const run = debounce(async () => {
    const q = input.value.trim();
    clear.hidden = !q;
    const my = ++seq;
    if (q.length < 2) { fill(results); return; }
    if (navigator.onLine === false) { fill(results, h('p', { class: 'muted small', text: t('abOffline') })); return; }
    fill(results, h('div', { class: 'ab-loading' }, h('span', { class: 'spinner small' }), h('small', { class: 'muted', text: t('abSearching') })));
    let data = null;
    try { data = await api(`/api/catalog/search?q=${encodeURIComponent(q)}&lang=${lang}`); } catch (e) { data = { error: e.code || 'offline' }; }
    if (my !== seq || !results.isConnected) return;
    if (data.error) { fill(results, h('p', { class: 'muted small', text: data.error === 'rate_limited' ? t('abLimited') : t('abOffline') })); return; }
    const list = [...(data.fixa || []), ...(data.ol || [])];
    if (!list.length) {
      fill(results, h('p', { class: 'muted small', text: data.olOk === false ? t('abOlDown') : t('abNothing') }));
      return;
    }
    fill(results, h('small', { class: 'muted ab-found', text: t('abFound') }), list.map((x) => resultRow(x)));
  }, 380);
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });

  function resultRow(x) {
    const have = findTrack(x.title, x.author, x.id);
    return h('div', { class: 'ab-row' },
      coverEl({ id: '', title: x.title, author: x.author, src: coverOf(x) }, 'cover-xs'),
      h('div', { class: 'ab-row-text' },
        h('strong', { text: x.title }),
        h('small', { class: 'muted', text: metaOf(x) }),
        x.src === 'fx' ? h('button', { class: 'ab-tag', onClick: () => { s.close(); setTimeout(() => ctx.go('#/portal/b/' + x.bookId), 200); } }, icon('book', 12), t('abInClub')) : null),
      have
        ? h('button', { class: 'btn small', onClick: () => { s.close(); setTimeout(() => trackSheet(have.id, ctx), 200); } }, t('abHave'))
        : h('button', { class: 'btn small sage', onClick: () => { s.close(); setTimeout(() => trackForm(x, ctx), 200); } }, t('abAdd')));
  }

  function openSearch() {
    searchBox.hidden = false;
    trackCard.classList.add('on');
    setTimeout(() => { input.focus(); searchBox.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
  }

  const s = sheet(h('div', { class: 'ab' },
    h('div', { class: 'ab-head' }, h('div', {}, h('h3', { class: 'sheet-title', text: t('abTitle') }), h('p', { class: 'muted', text: t('abAsk') })),
      h('button', { class: 'icon-btn tinted', 'aria-label': t('cancel'), onClick: () => s.close() }, icon('close', 18))),
    readCard, trackCard, small, searchBox), { tall: true, label: t('abTitle') });
  if (search || query) { input.value = query; openSearch(); if (query) run(); }
  return s;
}

/**
 * Подтверждение перед добавлением книги без файла: как читаешь, статус, страницы.
 * x — найденная книга ({ src, id, title, author, year, pages, cover, lang, bookId }) или {} для «вручную».
 */
export function trackForm(x = {}, ctx) {
  const manual = !x.src;
  let format = 'paper', status = 'want';
  const title = h('input', { class: 'input', maxlength: 200, value: x.title || '', placeholder: t('tkTitlePh'), 'aria-label': t('tkTitle') });
  const author = h('input', { class: 'input', maxlength: 200, value: x.author || '', placeholder: t('tkAuthorPh'), 'aria-label': t('tkAuthor') });
  const pages = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 0, max: 20000, value: x.pages ? String(x.pages) : '', placeholder: '0', 'aria-label': t('tkPages') });
  const fmt = h('div', { class: 'segmented ab-seg', role: 'radiogroup', 'aria-label': t('tkFormat') });
  const paintFmt = () => fill(fmt, FORMATS.map((f) => h('button', { role: 'radio', 'aria-checked': String(f === format), onClick: () => { format = f; haptic(6); paintFmt(); } }, icon(FORMAT_ICON[f], 15), t('fmtShort_' + f))));
  paintFmt();
  const st = h('div', { class: 'segmented ab-seg', role: 'radiogroup', 'aria-label': t('tkStatus') });
  const STS = ['want', 'reading', 'done'];
  const paintSt = () => fill(st, STS.map((v) => h('button', { role: 'radio', 'aria-checked': String(v === status), onClick: () => { status = v; haptic(6); paintSt(); note.textContent = v === 'done' ? t('abDoneNote') : ''; } }, t('abSt_' + v))));
  paintSt();
  const note = h('small', { class: 'muted ab-note', 'aria-live': 'polite' });
  const head = manual
    ? h('div', {}, h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkTitle') }), title),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkAuthor') }), author))
    : h('div', { class: 'tk-head' }, coverEl({ id: '', title: x.title, author: x.author, src: coverOf(x) }, 'cover-md'),
      h('div', { class: 'tk-head-text' }, h('h3', { class: 'sheet-title', text: x.title }), h('p', { class: 'muted', text: metaOf(x) })));
  const add = h('button', { class: 'btn primary big', onClick: async () => {
    const tt = (manual ? title.value : x.title || '').trim();
    if (!tt) { title.focus(); return; }
    const au = (manual ? author.value : x.author || '').trim();
    const dup = findTrack(tt, au, x.id && /^(ol|fx):/.test(x.id) ? x.id : '');
    if (dup) { s.close(); setTimeout(() => trackSheet(dup.id, ctx), 200); toast(t('abHaveToast')); return; }
    add.disabled = true;
    const tr = await addTrack({
      title: tt, author: au, pages: +pages.value || 0, format, status,
      lang: x.lang || '', year: x.year || 0, genre: x.genre || '',
      cat: x.id && /^(ol|fx):/.test(x.id) ? x.id : '', cover: x.cover || 0, src: x.src ? coverOf(x) : null,
    });
    s.close();
    if (!tr) { toast(t('importFailed')); return; }
    markStart('book');
    ctx.refresh?.();
    if (status === 'done') { setTimeout(() => finishFlow(tr.id, ctx), 250); return; }
    if (status === 'reading') toastAction(t('abAdded', { title: tr.title }), t('tkLog'), () => logSheet(tr.id, ctx));
    else toast(t('abAddedWant', { title: tr.title }));
  } }, t('abAddBtn'));
  const s = sheet(h('div', { class: 'ab-form' },
    h('h3', { class: 'sheet-title', text: manual ? t('abManualTitle') : t('abFormTitle') }),
    head,
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('abHowRead') }), fmt),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('tkStatus') }), st, note),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkPages') }), pages, h('small', { class: 'muted', text: t('abPagesNote') })),
    add), { tall: true, label: t('abFormTitle') });
  if (manual) setTimeout(() => (title.value ? author : title).focus(), 250);
  return s;
}
