// Картинки «поделиться»: статистика и результат теста скорости (рисуются на canvas, без сервера)
import { t, nf, pl, fmtDuration } from './i18n.js';
import { toast } from './ui.js';

const W = 1080, H = 1350;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = 'ui-serif, "New York", Georgia, serif';

function base(ctx) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#ff614a');
  g.addColorStop(0.5, '#ff7f5c');
  g.addColorStop(1, '#7c3aed');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // мягкие круги для глубины
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(W * 0.9, H * 0.12, 260, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(W * 0.05, H * 0.85, 320, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  // логотип: «строки» с выделенным началом
  const x = 90, y = 110;
  ctx.fillStyle = '#fff';
  [[0, 0.62], [1, 0.48], [2, 0.7]].forEach(([i, f]) => {
    roundRect(ctx, x, y + i * 34, 70, 22, 11); ctx.fill();
    ctx.globalAlpha = 0.55; roundRect(ctx, x + 82, y + i * 34 + 4, 150 * f, 14, 7); ctx.fill(); ctx.globalAlpha = 1;
  });
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText('Fixa', x + 222, y + 70);
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function footer(ctx) {
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.font = `600 40px ${FONT}`;
  ctx.fillText(t('cardTagline'), 90, H - 150);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  ctx.font = `500 34px ${FONT}`;
  ctx.fillText(location.host, 90, H - 95);
}

/** Карточка статистики */
export function statsCard({ streak, totals, week = [] }) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  base(ctx);
  ctx.fillStyle = '#fff';
  ctx.font = `800 220px ${SERIF}`;
  ctx.fillText(nf(streak), 90, 520);
  const sw = ctx.measureText(nf(streak)).width;
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText('🔥', 110 + sw, 500);
  ctx.font = `600 52px ${FONT}`;
  ctx.fillText(`${pl(streak, 'days')} ${t('inARow')}`, 90, 600);
  const rows = [
    [fmtDuration(totals.ms), t('cardReading')],
    [nf(Math.round(totals.words)), t('cardWords')],
    [nf(totals.books), t('cardBooks')],
  ];
  if (totals.wpm) rows.push([nf(totals.wpm), t('wpmShort')]);
  let y = 760, right = 0;
  for (const [big, small] of rows) {
    ctx.font = `800 70px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(big, 90, y);
    const bw = ctx.measureText(big).width;
    ctx.font = `500 44px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText(small, 110 + bw, y);
    right = Math.max(right, 110 + bw + ctx.measureText(small).width);
    y += 100;
  }
  // Мини-график недели справа, если есть место
  const cw = 340, cx = W - 90 - cw, top = 700, bottom = 1060;
  if (week.length === 7 && right < cx - 30) {
    const max = Math.max(1, ...week.map((d) => d.ms));
    const bw = 34, gap = (cw - bw * 7) / 6;
    week.forEach((d, i) => {
      const hgt = d.ms ? Math.max(14, ((bottom - top - 40) * d.ms) / max) : 8;
      ctx.fillStyle = d.met ? '#fff' : 'rgba(255,255,255,.42)';
      roundRect(ctx, cx + i * (bw + gap), bottom - hgt, bw, hgt, 12); ctx.fill();
    });
    ctx.font = `600 30px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillText(t('thisWeek'), cx, top - 14);
  }
  footer(ctx);
  return c;
}

/** Карточка результата теста скорости */
export function testCard({ normal, fixa }) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  base(ctx);
  ctx.fillStyle = '#fff';
  ctx.font = `700 58px ${FONT}`;
  ctx.fillText(t('cardSpeed'), 90, 400);
  const max = Math.max(normal, fixa, 1);
  const bars = [[t('stNormal'), normal, 'rgba(255,255,255,.55)'], [t('stWithFixa'), fixa, '#fff']];
  let y = 500;
  for (const [label, v, color] of bars) {
    ctx.font = `600 44px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillText(label, 90, y);
    ctx.fillStyle = color;
    roundRect(ctx, 90, y + 30, Math.max(60, (W - 180) * (v / max)), 70, 35); ctx.fill();
    ctx.font = `800 56px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(t('stOf', { a: nf(v) }), 90, y + 180);
    y += 280;
  }
  const delta = normal > 0 ? Math.round(((fixa - normal) / normal) * 100) : 0;
  if (delta > 2) {
    ctx.font = `800 64px ${FONT}`;
    ctx.fillText(t('stFaster', { n: delta }), 90, y + 20);
  }
  footer(ctx);
  return c;
}

/** Готовит файл заранее: Safari разрешает «Поделиться» только сразу после нажатия */
export async function prepare(canvas, name) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return blob ? new File([blob], name, { type: 'image/png' }) : null;
}

export async function shareFile(file) {
  if (!file) return;
  const text = t('shareText', { url: location.origin });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text, title: 'Fixa' });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  // Запасной путь: скачать картинку
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(t('shareSaved'));
}
