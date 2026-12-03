// Книги без файла (бумажные, аудио, в другом приложении): что хранится и как проверяется.
// Общее для приложения и сервера. Страницы человек отмечает сам — поэтому опыт за них вдвое меньше
// и с дневным лимитом (journey-rules.js), а здесь только данные.
import { GENRES, bookKey } from './journey-rules.js';

export const FORMATS = ['paper', 'audio', 'app'];
export const STATUSES = ['reading', 'want', 'done', 'paused'];
export const MAX_TRACKS = 3000;
export const MAX_PAGES = 20000;
/** Минут аудио на «страницу» (для поручений и опыта): примерно столько звучит страница текста */
export const AUDIO_MIN_PER_PAGE = 2;

const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]/g;
const str = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(CTRL, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const DAY = 864e5;
const MIN_TS = Date.UTC(2015, 0, 1);
const ts = (v, t) => { const n = int(v, 0, t + DAY); return n >= MIN_TS ? n : 0; };

/** Ключ книги без файла: только название и автор (число страниц у изданий разное) */
export const trackKey = (title, author) => bookKey(title, author, 0);

/** Откуда книга: Open Library (работа OL…W), Клуб Fixa или вручную */
export const CAT_RE = /^(ol:OL\d{1,10}W|fx:[\w-]{6,32})$/;

/**
 * Книга без файла из запроса или из базы → чистая запись (или null).
 * t — «сейчас» (мс): время из будущего не принимается.
 */
export function cleanTrack(x, t = Date.now()) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const id = typeof x.id === 'string' && /^[\w-]{8,64}$/.test(x.id) ? x.id : null;
  const title = str(x.title, 200);
  if (!id || !title) return null;
  const author = str(x.author, 200);
  const pages = int(x.pages, 0, MAX_PAGES);
  const status = STATUSES.includes(x.status) ? x.status : 'want';
  const started = ts(x.started, t);
  const finished = status === 'done' ? ts(x.finished, t) : 0;
  return {
    id, key: trackKey(title, author), title, author,
    format: FORMATS.includes(x.format) ? x.format : 'paper',
    status,
    pages,
    page: pages ? int(x.page, 0, pages) : 0,
    // Без числа страниц (аудио, другое приложение) прогресс — в процентах
    pct: int(x.pct, 0, 100),
    genre: GENRES.includes(x.genre) ? x.genre : '',
    lang: typeof x.lang === 'string' && /^[a-z]{2}$/.test(x.lang) ? x.lang : '',
    year: int(x.year, 0, 2100),
    series: str(x.series, 200),
    seriesNo: Math.min(9999, Math.max(0, Number(x.seriesNo) || 0)),
    cat: typeof x.cat === 'string' && CAT_RE.test(x.cat) ? x.cat : '',
    cover: int(x.cover, 0, 2e9),
    ms: int(x.ms, 0, 1e10),
    added: ts(x.added, t) || t,
    started,
    finished: finished && started ? Math.max(finished, started) : finished,
    statusAt: ts(x.statusAt, t),
    readId: typeof x.readId === 'string' && /^[\w-]{8,64}$/.test(x.readId) ? x.readId : '',
    deleted: !!x.deleted,
    updated: int(x.updated, 0, t + DAY),
  };
}

/** Доля прочитанного (0–1): по страницам, а без них — по процентам */
export function trackShare(tr) {
  if (!tr) return 0;
  if (tr.status === 'done') return 1;
  if (tr.pages > 0) return Math.min(1, (tr.page || 0) / tr.pages);
  return Math.min(1, (tr.pct || 0) / 100);
}
