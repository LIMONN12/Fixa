// Обложки книг: миниатюры из файлов книг и сгенерированные «обложки-заглушки».
import { h } from './ui.js';
import { getCover } from './db.js';

const MAX_W = 420;

/** Картинка (байты/Blob) → JPEG-миниатюра. Повторное кодирование заодно «очищает» файл. */
export async function makeThumb(cover, maxW = MAX_W, quality = 0.86) {
  if (!cover) return null;
  try {
    const blob = cover.blob || new Blob([cover.bytes], { type: cover.type || 'image/jpeg' });
    if (blob.size > 15 * 1024 * 1024 || blob.size < 64) return null;
    const img = await decode(blob);
    const w = img.width, hgt = img.height;
    if (!w || !hgt || w < 40 || hgt < 40) return null;
    // Высота тоже ограничена: очень длинная картинка уменьшается сильнее
    const scale = Math.min(1, maxW / w, (maxW * 2) / hgt);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(hgt * scale);
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close?.();
    return await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
  } catch { return null; }
}

/** Две версии обложки для портала: маленькая для списков и большая для страницы книги */
export async function coverPair(blob) {
  if (!blob) return null;
  const small = await makeThumb({ blob }, 180, 0.8);
  let large = await makeThumb({ blob }, MAX_W, 0.85);
  if (large && large.size > 240 * 1024) large = await makeThumb({ blob }, 360, 0.75);
  return small && large && small.size <= 60 * 1024 && large.size <= 240 * 1024 ? { small, large } : null;
}

/** Ссылка на обложку книги из портала (у b.cover — номер версии) */
export const coverSrc = (b, small = true) => (b?.cover > 0 ? `/api/books/${encodeURIComponent(b.id)}/cover?${small ? 's=1&' : ''}v=${b.cover}` : null);

async function decode(blob) {
  if (blob.type !== 'image/svg+xml' && 'createImageBitmap' in window) {
    try { return await createImageBitmap(blob); } catch {}
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// Кэш object-URL для обложек в библиотеке
const urls = new Map();
export async function coverUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await getCover(id).catch(() => null);
  const url = blob ? URL.createObjectURL(blob) : null;
  urls.set(id, url);
  return url;
}
export function forgetCover(id) {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
}

// Палитры для обложек-заглушек: [фон, акцент, текст]
const PALETTES = [
  ['#1f3a5f', '#e8c26a', '#f6efe1'], ['#6b2737', '#f2c6a0', '#fbeee6'], ['#24423a', '#d9b26f', '#f2ecdf'],
  ['#3b2f5c', '#f0a6ca', '#f6f0fa'], ['#7a4b2a', '#f3d9a4', '#fff6e8'], ['#14213d', '#fca311', '#f5f5f5'],
  ['#2f4858', '#86bbd8', '#f1f7fa'], ['#5b1f1f', '#e0a96d', '#fbf1e6'], ['#2d3142', '#ef8354', '#f4f4f6'],
  ['#e9dfcc', '#8c2f39', '#2b2118'], ['#dfe7e2', '#2f5d50', '#1c2b26'], ['#f3e2e6', '#9b2c4b', '#2e1a20'],
];

function hash(s) {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
}

/** Цвета сгенерированной обложки книги: [фон, акцент, текст] — те же и для карточки с цитатой */
export const coverPalette = (title, author) => PALETTES[hash((title || '') + '|' + (author || '')) % PALETTES.length];

/** Обложка книги: настоящая (если есть) или сгенерированная с названием и автором */
export function coverEl(doc, cls = '') {
  const el = h('div', { class: 'cover ' + cls, 'aria-hidden': 'true', dataset: { doc: doc.id || '' } });
  const hv = hash((doc.title || '') + '|' + (doc.author || ''));
  const [bg, accent, fg] = PALETTES[hv % PALETTES.length];
  const style = ['plain', 'frame', 'band'][(hv >> 8) % 3];
  const title = (doc.title || '').trim();
  const ph = h('div', { class: `cover-ph ph-${style}`, style: { '--c-bg': bg, '--c-ac': accent, '--c-fg': fg } },
    doc.author ? h('div', { class: 'ph-author', text: doc.author }) : null,
    h('div', { class: 'ph-title' + (title.length > 38 ? ' long' : title.length > 18 ? ' mid' : ''), text: title }),
    h('div', { class: 'ph-orn' }));
  el.append(ph);
  const put = (url, lazy) => {
    if (!url) return;
    const img = h('img', { alt: '', src: url, decoding: 'async', draggable: 'false', loading: lazy ? 'lazy' : 'eager' });
    img.onload = () => el.classList.add('has-img');
    // Не загрузилась — остаётся сгенерированная обложка
    img.onerror = () => img.remove();
    el.append(img);
  };
  if (doc.src) put(doc.src, true);
  else if (doc.cover) coverUrl(doc.id).then((url) => put(url, false));
  return el;
}
