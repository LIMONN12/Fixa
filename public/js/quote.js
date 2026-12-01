// Карточка с цитатой из книги: картинка 1080×1350 (подходит для Threads, Instagram и сторис).
// Начала слов выделены, как в самом приложении. Рисуется на устройстве — текст никуда не отправляется.
import { h, icon, sheet, haptic } from './ui.js';
import { t } from './i18n.js';
import { settings } from './settings.js';
import { tokenize, boldCount, INVISIBLE } from './bionic.js';
import { coverPalette } from './covers.js';
import { prepare, shareFile } from './share.js';
import { CONFIG } from './config.js';

const W = 1080, H = 1350, PAD = 96;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = 'ui-serif, "New York", Georgia, serif';
export const MAX_QUOTE = 700;

/** Текст цитаты: без невидимых символов и лишних пробелов, не длиннее MAX_QUOTE (обрезка по слову) */
export function trimQuote(text) {
  let s = String(text || '').replace(INVISIBLE, '').replace(/[ \t ]+/g, ' ').replace(/ *\n[\s]*/g, '\n').trim();
  if (s.length > MAX_QUOTE) s = s.slice(0, MAX_QUOTE).replace(/\s+\S*$/, '') + '…';
  return s;
}

// Слова для переноса строк: [{ runs: [[текст, жирный]], w, glue }]. Слово шире строки (длинная ссылка)
// режется на куски по буквам; glue — продолжение того же слова, без пробела перед ним
function chunksOf(ctx, text, size, bionic, maxW) {
  const fonts = [`400 ${size}px ${FONT}`, `700 ${size}px ${FONT}`];
  const width = (s, b) => { ctx.font = fonts[b ? 1 : 0]; return ctx.measureText(s).width; };
  const out = [];
  for (const part of text.split(' ')) {
    if (!part) continue;
    const runs = [];
    for (const tok of tokenize(part)) {
      if (!tok.word || !bionic) { runs.push([tok.text, false]); continue; }
      const chars = Array.from(tok.text);
      const n = boldCount(chars.length, settings.fixation);
      runs.push([chars.slice(0, n).join(''), true]);
      if (n < chars.length) runs.push([chars.slice(n).join(''), false]);
    }
    const w = runs.reduce((s, [txt, b]) => s + width(txt, b), 0);
    if (w <= maxW) { out.push({ runs, w }); continue; }
    let cur = [], cw = 0, glue = false;
    const flush = () => { if (cur.length) { out.push({ runs: cur, w: cw, glue }); glue = true; cur = []; cw = 0; } };
    for (const [txt, b] of runs) {
      for (const chr of Array.from(txt)) {
        const d = width(chr, b);
        if (cw + d > maxW && cur.length) flush();
        const last = cur[cur.length - 1];
        if (last && last[1] === b) last[0] += chr; else cur.push([chr, b]);
        cw += d;
      }
    }
    flush();
  }
  return out;
}

// Раскладка текста при заданном размере шрифта; null в списке строк — промежуток между абзацами
function layout(ctx, text, size, maxW, bionic) {
  ctx.font = `400 ${size}px ${FONT}`;
  const space = ctx.measureText(' ').width;
  const lines = [];
  for (const para of text.split('\n')) {
    let line = [], w = 0;
    for (const ch of chunksOf(ctx, para, size, bionic, maxW)) {
      const gap = line.length && !ch.glue ? space : 0;
      if (line.length && w + gap + ch.w > maxW) { lines.push(line); line = []; w = 0; }
      w += (line.length && !ch.glue ? space : 0) + ch.w;
      line.push(ch);
    }
    if (line.length) lines.push(line);
    lines.push(null);
  }
  lines.pop();
  const lh = size * 1.42;
  const height = lines.reduce((s, l) => s + (l ? lh : lh * 0.45), 0);
  return { lines, space, size, lh, height };
}

// Самый крупный размер, при котором цитата помещается; если не помещается и самым мелким — укорачиваем
function fit(ctx, text, maxW, maxH, bionic) {
  for (let tries = 0; tries < 12; tries++) {
    for (let size = 64; size >= 34; size -= 2) {
      const lay = layout(ctx, text, size, maxW, bionic);
      if (lay.height <= maxH) return lay;
    }
    const cut = text.slice(0, Math.floor(text.length * 0.85)).replace(/\s+\S*$/, '');
    if (!cut || cut.length >= text.length) break;
    text = cut.replace(/[…\s.,;:—-]+$/, '') + '…';
  }
  return layout(ctx, text, 34, maxW, bionic);
}

// Строка с многоточием, если не влезает
function clip(ctx, s, maxW) {
  if (ctx.measureText(s).width <= maxW) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ctx.measureText(s.slice(0, m) + '…').width <= maxW) lo = m; else hi = m - 1; }
  return s.slice(0, lo).trimEnd() + '…';
}
// Перенос короткого текста (название книги) не больше чем на n строк
function wrap(ctx, s, maxW, n) {
  const words = s.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > n) { lines.length = n; lines[n - 1] = clip(ctx, lines[n - 1] + '…', maxW); }
  return lines.map((l) => clip(ctx, l, maxW));
}

function bar(ctx, x, y, w, hgt) {
  const r = hgt / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hgt, r); ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
  ctx.arcTo(x, y + hgt, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
}

/** Картинка с цитатой (canvas) */
export function quoteCard({ text, title = '', author = '' }, bionic = true) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const [bg, ac, fg] = coverPalette(title, author);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,255,255,.08)');
  g.addColorStop(1, 'rgba(0,0,0,.14)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  const maxW = W - PAD * 2;

  // Подпись снизу вверх: адрес приложения, автор, название, черта
  let y = H - 80;
  ctx.fillStyle = ac;
  [[0, 0.62], [1, 0.48], [2, 0.7]].forEach(([i, f]) => {
    bar(ctx, PAD, y - 34 + i * 13, 26, 8);
    ctx.globalAlpha = 0.5; bar(ctx, PAD + 31, y - 32 + i * 13, 58 * f, 5); ctx.globalAlpha = 1;
  });
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText('Fixa', PAD + 104, y);
  const fixaW = ctx.measureText('Fixa').width;
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = fg;
  ctx.font = `500 28px ${FONT}`;
  ctx.fillText('·  ' + CONFIG.homeHost, PAD + 104 + fixaW + 14, y);
  ctx.globalAlpha = 1;
  y -= 112;
  if (author) {
    ctx.fillStyle = ac;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(clip(ctx, author, maxW), PAD, y);
    y -= 60;
  }
  ctx.fillStyle = fg;
  ctx.font = `700 46px ${SERIF}`;
  const tl = title ? wrap(ctx, title, maxW, 2) : [];
  for (let i = tl.length - 1; i >= 0; i--) { ctx.fillText(tl[i], PAD, y); y -= 58; }
  ctx.fillStyle = ac;
  bar(ctx, PAD, y - 8, 110, 7);
  const textBottom = y - 70;

  // Кавычка и сама цитата — по центру свободного места
  ctx.font = `700 250px ${SERIF}`;
  ctx.fillText('“', PAD - 12, 290);
  const top = 320;
  const lay = fit(ctx, trimQuote(text), maxW, textBottom - top, bionic);
  let ty = top + Math.max(0, (textBottom - top - lay.height) / 2);
  const reg = `400 ${lay.size}px ${FONT}`, bold = `700 ${lay.size}px ${FONT}`;
  for (const line of lay.lines) {
    if (!line) { ty += lay.lh * 0.45; continue; }
    const base = ty + lay.size * 1.02;
    let x = PAD;
    for (const [i, ch] of line.entries()) {
      if (i && !ch.glue) x += lay.space;
      for (const [s, b] of ch.runs) {
        ctx.font = b ? bold : reg;
        ctx.fillStyle = fg;
        ctx.globalAlpha = b || !bionic ? 1 : 0.86;
        ctx.fillText(s, x, base);
        x += ctx.measureText(s).width;
      }
    }
    ctx.globalAlpha = 1;
    ty += lay.lh;
  }
  return c;
}

/** Предпросмотр карточки и «Поделиться» */
export function quoteSheet({ text, title, author }) {
  let bionic = settings.bionic !== false, file = null, url = '', seq = 0;
  const img = h('img', { class: 'quote-img', alt: t('quoteTitle') });
  const render = async () => {
    const my = ++seq;
    const f = await prepare(quoteCard({ text, title, author }, bionic), 'fixa-quote.png');
    if (my !== seq) return;
    file = f;
    if (url) URL.revokeObjectURL(url);
    url = f ? URL.createObjectURL(f) : '';
    img.src = url;
    share.disabled = !f;
  };
  const boldBtn = h('button', { class: 'pill-btn', 'aria-pressed': String(bionic), onClick: () => {
    bionic = !bionic; boldBtn.setAttribute('aria-pressed', String(bionic)); haptic(); render();
  } }, icon('bold', 18), h('span', { text: t('quoteBold') }));
  // Файл готовится заранее: Safari разрешает «Поделиться» только сразу после нажатия
  const share = h('button', { class: 'btn primary big', disabled: true, onClick: () => { haptic(12); shareFile(file); } }, icon('share', 20), h('span', { text: t('share') }));
  sheet(h('div', { class: 'quote' },
    h('h3', { class: 'sheet-title', text: t('quoteTitle') }),
    h('div', { class: 'quote-frame' }, img),
    h('div', { class: 'quote-tools' }, boldBtn),
    share,
    h('p', { class: 'muted small center', text: t('quotePrivate') })), { tall: true, label: t('quoteTitle'), onClose: () => { seq++; if (url) URL.revokeObjectURL(url); } });
  render();
}

/** Выбор абзаца со страницы (в режиме страниц выделять текст нельзя) */
export function pickQuote({ paras, title, author }) {
  const s = sheet(h('div', { class: 'quote' },
    h('h3', { class: 'sheet-title', text: t('quotePick') }),
    h('p', { class: 'muted small', text: t('quotePickHint') }),
    h('div', { class: 'quote-pick' }, paras.map((p) => h('button', { class: 'quote-para', onClick: () => { s.close(); setTimeout(() => quoteSheet({ text: p, title, author }), 220); } },
      h('span', { text: p.length > 280 ? p.slice(0, 280).replace(/\s+\S*$/, '') + '…' : p }))))), { tall: true, label: t('quotePick') });
}
