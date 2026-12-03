// Книга без файла на экране: карточка (прогресс, статус, «Отметить», таймер, прикрепить файл),
// отметка прочитанного и «Книга прочитана». Данные и правила — в tracks.js и track-rules.js.
import { h, icon, sheet, toast, haptic, fill, confirmSheet, toastAction } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { coverEl } from './covers.js';
import { GENRES } from './journey-rules.js';
import { FORMATS } from './track-rules.js';
import {
  getTrack, logProgress, setStatus, finishTrack, removeTrack, editTrack, timer, startTimer, stopTimer, timerMs, coverDoc, trackShare, onTracks, fetchCover,
} from './tracks.js';

export const FORMAT_ICON = { paper: 'paper', audio: 'headphones', app: 'device' };
export const STATUS_ORDER = ['reading', 'want', 'done', 'paused'];

/** Значок формата: «Бумажная», «Аудио», «В другом приложении» */
export const formatBadge = (tr) => h('span', { class: 'lb-badge f-' + tr.format }, icon(FORMAT_ICON[tr.format] || 'paper', 13), t('fmt_' + tr.format));

/** «46 / 112» или «30%» */
export function progressLabel(tr) {
  if (tr.pages) return `${nf(tr.page || 0)} / ${nf(tr.pages)}`;
  return `${nf(tr.pct || 0)}%`;
}

export const trackCover = (tr, cls) => {
  const el = coverEl(coverDoc(tr), cls);
  if (tr.cover && !tr.hasCover) fetchCover(tr);
  return el;
};

const fmtClock = (ms) => {
  const s = Math.floor(ms / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
};

function bar(share, cls = '') {
  return h('span', { class: 'lb-bar ' + cls }, h('span', { style: { transform: `scaleX(${Math.max(0, Math.min(1, share)).toFixed(4)})` } }));
}

// ---------------- Карточка книги ----------------
export function trackSheet(id, ctx) {
  const tr0 = getTrack(id);
  if (!tr0) return null;
  const body = h('div', { class: 'tk' });
  let tick = 0;
  const paint = () => {
    const tr = getTrack(id);
    if (!tr || tr.deleted) { s.close(); return; }
    const running = timer()?.id === id;
    const share = trackShare(tr);
    const meta = [tr.pages ? t('tkPagesN', { n: nf(tr.pages), p: pl(tr.pages, 'pages') }) : '', tr.year ? String(tr.year) : '', tr.genre ? t('g_' + tr.genre) : ''].filter(Boolean).join(' · ');
    const statusSeg = h('div', { class: 'segmented tk-status', role: 'radiogroup', 'aria-label': t('tkStatus') },
      STATUS_ORDER.map((st) => h('button', { role: 'radio', 'aria-checked': String(tr.status === st), onClick: () => changeStatus(st) }, t('ts_' + st))));
    const actions = tr.status === 'done'
      ? h('div', { class: 'tk-done' }, h('span', { class: 'tk-done-ic', 'aria-hidden': 'true' }, icon('check', 18)),
        h('span', {}, h('strong', { text: t('tkDoneTitle') }), h('small', { class: 'muted', text: tr.finished ? new Date(tr.finished).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }) : '' })))
      : h('div', { class: 'tk-acts' },
        h('button', { class: 'btn primary', onClick: () => { s.close(); setTimeout(() => logSheet(id, ctx), 200); } }, icon('pencil', 18), tr.status === 'want' ? t('tkStart') : t('tkLogShort')),
        running
          ? h('button', { class: 'btn tk-timer on', onClick: () => { const m = stopTimer(); s.close(); setTimeout(() => logSheet(id, ctx, { minutes: m }), 200); } }, icon('pause', 16), h('span', { class: 'tk-clock', text: fmtClock(timerMs()) }))
          : h('button', { class: 'btn tk-timer', onClick: () => {
            const other = timer();
            if (other && other.id !== id) { toast(t('tkTimerBusy')); return; }
            startTimer(id);
            haptic(12);
            toast(t('tkTimerOn'), 3600);
            paint();
          } }, icon('timer', 18), t('tkTimer')));
    fill(body,
      h('div', { class: 'tk-head' }, trackCover(tr, 'cover-md'),
        h('div', { class: 'tk-head-text' },
          h('h3', { class: 'sheet-title', text: tr.title }),
          h('p', { class: 'muted', text: tr.author || t('shUnknownAuthor') }),
          h('div', { class: 'row tk-badges' }, formatBadge(tr), meta ? h('small', { class: 'muted', text: meta }) : null))),
      tr.status !== 'want' || share > 0 ? h('div', { class: 'tk-prog' }, bar(share, 'sage'),
        h('small', { class: 'muted', text: tr.pages ? t('tkProgPages', { a: nf(tr.page || 0), b: nf(tr.pages), p: Math.round(share * 100) }) : t('tkProgPct', { p: Math.round(share * 100) }) })) : null,
      actions,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('tkStatus') }), statusSeg),
      h('div', { class: 'tk-note' }, icon('sparkle', 16), h('p', { class: 'small', text: t('tkHow') })),
      h('div', { class: 'tk-more' },
        attachBtn(),
        h('div', { class: 'row tk-small' },
          h('button', { class: 'btn small', onClick: () => { s.close(); setTimeout(() => editSheet(id), 200); } }, icon('pen', 16), t('tkEdit')),
          ctx.shelfMenu ? h('button', { class: 'btn small', onClick: () => { s.close(); setTimeout(() => ctx.shelfMenu({ kind: 'track', tr }), 200); } }, icon('shelves', 16), t('lsPutOn')) : null,
          h('button', { class: 'btn small danger-text', onClick: async () => {
            s.close();
            await removeTrack(id);
            toastAction(t('tkRemoved'), t('undo'), () => removeTrack(id, false));
          } }, icon('trash', 16), t('tkRemove')))));
  };
  // Выбор файла открывается только синхронно по нажатию (Safari) — поэтому input внутри подписи
  function attachBtn() {
    const input = h('input', { type: 'file', class: 'visually-hidden', tabindex: '-1', accept: ctx.fileAccept || null,
      onChange: (e) => { const f = e.target.files?.[0]; s.close(); if (f) ctx.attachFile?.(id, f); } });
    return h('label', { class: 'btn tk-attach', role: 'button', tabindex: '0', onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } },
      icon('book', 18), h('span', {}, h('strong', { text: t('tkAttach') }), h('small', { class: 'block muted', text: t('tkAttachText') })), input);
  }
  async function changeStatus(st) {
    const tr = getTrack(id);
    if (!tr || tr.status === st) return;
    haptic();
    if (st === 'done') { s.close(); setTimeout(() => finishFlow(id, ctx), 200); return; }
    if (tr.status === 'done') {
      const choice = await rereadAsk(tr);
      if (!choice) { paint(); return; }
      await setStatus(id, st, { reread: choice === 'reread' });
    } else await setStatus(id, st);
    paint();
  }
  const s = sheet(body, { tall: true, label: tr0.title, onClose: () => { clearInterval(tick); off(); } });
  const off = onTracks(() => { if (body.isConnected) paint(); });
  tick = setInterval(() => { const c = body.querySelector('.tk-clock'); if (c) c.textContent = fmtClock(timerMs()); }, 1000);
  paint();
  return s;
}

/** Книгу из «Прочитано» вернули: перечитываю (прочтение остаётся) или отметил по ошибке (убрать) */
function rereadAsk(tr) {
  return new Promise((resolve) => {
    let done = false;
    const pick = (v) => { if (done) return; done = true; resolve(v); s.close(); };
    const s = sheet(h('div', { class: 'menu' },
      h('h3', { class: 'sheet-title', text: tr.title }),
      h('p', { class: 'muted small', text: t('tkUndoAsk') }),
      h('button', { class: 'menu-item', onClick: () => pick('reread') }, icon('refresh'), h('span', {}, t('tkReread'), h('small', { text: t('tkRereadText') }))),
      h('button', { class: 'menu-item danger', onClick: () => pick('undo') }, icon('undo'), h('span', {}, t('tkMistake'), h('small', { text: t('tkMistakeText') })))),
    { onClose: () => { if (!done) { done = true; resolve(null); } } });
  });
}

// ---------------- Отметить прочитанное ----------------
export function logSheet(id, ctx, { minutes = null } = {}) {
  const tr = getTrack(id);
  if (!tr) return null;
  const pagesMode = tr.pages > 0 && tr.format !== 'audio';
  let page = tr.page || 0, pct = tr.pct || 0;
  let mins = minutes ?? 0, minsTouched = minutes !== null;
  const pageInput = h('input', { class: 'input tk-num', type: 'number', inputmode: 'numeric', min: 0, max: tr.pages || 0, value: String(page), 'aria-label': t('tkWhere') });
  const minInput = h('input', { class: 'input tk-num', type: 'number', inputmode: 'numeric', min: 0, max: 720, value: mins ? String(mins) : '', placeholder: '0', 'aria-label': t('tkMinutes') });
  const pctOut = h('strong', { class: 'tk-pct', text: pct + '%' });
  const pctRange = h('input', { type: 'range', min: 0, max: 100, step: 1, value: pct, 'aria-label': t('tkHowMuch'), onInput: (e) => { pct = +e.target.value; pctOut.textContent = pct + '%'; } });
  const hint = h('small', { class: 'muted tk-delta', 'aria-live': 'polite' });
  const setPage = (v) => {
    page = Math.max(0, Math.min(tr.pages, Math.round(+v || 0)));
    pageInput.value = String(page);
    const delta = Math.max(0, page - (tr.page || 0));
    hint.textContent = delta ? t('tkPlusPages', { n: nf(delta), p: pl(delta, 'pages') }) : '';
    // Минуты ещё не трогали — подскажем примерно (1,5 минуты на страницу)
    if (!minsTouched) { mins = delta ? Math.max(1, Math.round(delta * 1.5)) : 0; minInput.value = mins ? String(mins) : ''; }
  };
  pageInput.addEventListener('input', () => setPage(pageInput.value));
  minInput.addEventListener('input', () => { minsTouched = true; mins = Math.max(0, Math.min(720, Math.round(+minInput.value || 0))); });
  const step = (d) => h('button', { class: 'icon-btn tk-step', 'aria-label': (d > 0 ? '+' : '−') + Math.abs(d), onClick: () => { setPage(page + d); haptic(6); } }, icon(d > 0 ? 'plus' : 'minus', 18));
  const minChips = h('div', { class: 'tk-chips' }, [10, 20, 30, 60].map((m) => h('button', { class: 'gchip', onClick: () => { minsTouched = true; mins = m; minInput.value = String(m); haptic(6); } }, t('tkMin', { n: m }))));
  const save = h('button', { class: 'btn primary big', onClick: async () => {
    save.disabled = true;
    const res = await logProgress(id, pagesMode ? { page, minutes: mins } : { pct, minutes: mins });
    s.close();
    if (!res) return;
    const parts = [];
    if (res.credit > 0 && pagesMode) parts.push(t('tkPlusPages', { n: nf(res.credit), p: pl(res.credit, 'pages') }));
    if (res.ms > 0) parts.push(t('tkMin', { n: nf(Math.round(res.ms / 60000)) }));
    toast(parts.length ? t('tkSaved', { what: parts.join(' · ') }) : t('tkSavedPlain'));
    if (res.done) {
      setTimeout(async () => {
        if (await confirmSheet({ title: t('tkFinishedAsk', { title: tr.title }), text: t('tkFinishedAskText'), ok: t('tkMarkDone'), cancel: t('tkNotYet') })) finishFlow(id, ctx);
      }, 350);
    }
  } }, t('save'));
  setPage(page);
  if (minutes !== null) { minInput.value = String(minutes); }
  const s = sheet(h('div', { class: 'tk-log' },
    h('h3', { class: 'sheet-title', text: t('tkLogTitle') }),
    h('p', { class: 'muted', text: `«${tr.title}»` }),
    pagesMode
      ? h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('tkWhere') }),
        h('div', { class: 'tk-pager' }, step(-1), pageInput, step(1), h('span', { class: 'muted', text: t('tkOf', { n: nf(tr.pages) }) })),
        h('div', { class: 'tk-chips' }, [5, 10, 20, 50].map((n) => h('button', { class: 'gchip', onClick: () => { setPage(page + n); haptic(6); } }, '+' + n))),
        hint)
      : h('div', { class: 'field' }, h('span', { class: 'field-label', text: tr.format === 'audio' ? t('tkHowMuchAudio') : t('tkHowMuch') }), h('div', { class: 'tk-range' }, pctRange, pctOut)),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: tr.format === 'audio' ? t('tkMinutesAudio') : t('tkMinutes') }),
      h('div', { class: 'tk-minrow' }, minInput, h('span', { class: 'muted', text: t('tkMinShort') })), minChips),
    h('p', { class: 'small muted', text: tr.format === 'audio' ? t('tkLogNoteAudio') : t('tkLogNote') }),
    save), { label: t('tkLogTitle') });
  setTimeout(() => { if (pagesMode) pageInput.select?.(); }, 250);
  return s;
}

// ---------------- Книга прочитана ----------------
export async function finishFlow(id, ctx) {
  const tr = getTrack(id);
  if (!tr) return;
  if (timer()?.id === id) {
    const m = stopTimer();
    if (m > 0) await logProgress(id, { minutes: m });
  }
  const res = await finishTrack(id);
  if (!res) { toast(t('tkDoneToast')); return; }
  const m = await import('./journey-ui.js');
  m.completionSheet(res, ctx, () => ctx.supportReminder?.('finish'));
}

// ---------------- Изменить ----------------
export function editSheet(id) {
  const tr = getTrack(id);
  if (!tr) return;
  let format = tr.format, genre = tr.genre;
  const title = h('input', { class: 'input', maxlength: 200, value: tr.title, 'aria-label': t('tkTitle') });
  const author = h('input', { class: 'input', maxlength: 200, value: tr.author, 'aria-label': t('tkAuthor') });
  const pages = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 0, max: 20000, value: tr.pages ? String(tr.pages) : '', 'aria-label': t('tkPages') });
  const fmt = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('tkFormat') });
  const paintFmt = () => fill(fmt, FORMATS.map((f) => h('button', { role: 'radio', 'aria-checked': String(f === format), onClick: () => { format = f; paintFmt(); } }, icon(FORMAT_ICON[f], 15), t('fmt_' + f))));
  paintFmt();
  const genres = h('div', { class: 'jr-genres' });
  const paintG = () => fill(genres, GENRES.map((g) => h('button', { class: 'gchip', 'aria-pressed': String(g === genre), onClick: () => { genre = g === genre ? '' : g; paintG(); } }, t('g_' + g))));
  paintG();
  const s = sheet(h('div', { class: 'compose' },
    h('h3', { class: 'sheet-title', text: t('tkEdit') }),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkTitle') }), title),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkAuthor') }), author),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('tkPages') }), pages),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('tkFormat') }), fmt),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('jGenre') }), genres),
    h('button', { class: 'btn primary', onClick: async () => {
      if (!title.value.trim()) { title.focus(); return; }
      await editTrack(id, { title: title.value, author: author.value, pages: +pages.value || 0, format, genre });
      s.close();
      toast(t('saved'));
    } }, t('save'))), { tall: true, label: t('tkEdit') });
}

// ---------------- Таймер в библиотеке ----------------
/** Полоска «Читаю сейчас» над списком, пока идёт таймер (или null) */
export function timerBar(ctx) {
  const v = timer();
  const tr = v && getTrack(v.id);
  if (!tr || tr.deleted) return null;
  const clock = h('span', { class: 'tb-clock', text: fmtClock(timerMs()) });
  const el = h('div', { class: 'timer-bar', role: 'status' },
    h('span', { class: 'tb-ic', 'aria-hidden': 'true' }, icon('timer', 18)),
    h('button', { class: 'tb-text', onClick: () => trackSheet(tr.id, ctx) }, h('small', { text: t('tkReadingNow') }), h('strong', { text: tr.title })),
    clock,
    h('button', { class: 'btn small primary', onClick: () => { const m = stopTimer(); el.remove(); logSheet(tr.id, ctx, { minutes: m }); } }, icon('pause', 14), t('tkStop')));
  const iv = setInterval(() => { if (!el.isConnected) clearInterval(iv); else clock.textContent = fmtClock(timerMs()); }, 1000);
  return el;
}
