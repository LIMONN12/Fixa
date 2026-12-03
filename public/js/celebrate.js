// Праздничные эффекты: конфетти и всплывающие достижения
import { h, overlayHost } from './ui.js';
import { t } from './i18n.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = ['#ff614a', '#ff8a5c', '#7c3aed', '#f5b400', '#34c759', '#36a3ff', '#ff5f6d'];

export function confetti(count = 90) {
  if (reduced() || !Element.prototype.animate) return;
  const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  overlayHost().append(layer);
  const W = window.innerWidth, H = window.innerHeight;
  let left = count;
  for (let i = 0; i < count; i++) {
    const p = h('i');
    const size = 6 + Math.random() * 7;
    p.style.width = size + 'px';
    p.style.height = size * (0.4 + Math.random() * 0.8) + 'px';
    p.style.background = COLORS[i % COLORS.length];
    p.style.left = Math.random() * W + 'px';
    p.style.borderRadius = Math.random() > 0.6 ? '50%' : '2px';
    layer.append(p);
    const drift = (Math.random() - 0.5) * 220;
    const spin = (Math.random() - 0.5) * 1440;
    const anim = p.animate([
      { transform: 'translate3d(0, -30px, 0) rotate(0deg)', opacity: 1 },
      { transform: `translate3d(${drift * 0.6}px, ${H * 0.55}px, 0) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate3d(${drift}px, ${H + 40}px, 0) rotate(${spin}deg)`, opacity: 0.6 },
    ], { duration: 1700 + Math.random() * 1500, delay: Math.random() * 350, easing: 'cubic-bezier(.2,.65,.4,1)', fill: 'forwards' });
    anim.onfinish = () => { p.remove(); if (--left === 0) layer.remove(); };
  }
  setTimeout(() => layer.remove(), 4500);
}

// Очередь всплывающих достижений сверху экрана
const queue = [];
let showing = false;

export function badgeToast(badge) {
  queue.push(badge);
  if (!showing) next();
}

function next() {
  const b = queue.shift();
  if (!b) { showing = false; return; }
  showing = true;
  const el = h('div', { class: 'badge-toast', role: 'status', 'aria-live': 'polite' },
    b.node ? h('span', { class: 'badge-toast-ic' }, b.node) : h('span', { class: 'badge-toast-ic', text: b.icon }),
    h('span', { class: 'badge-toast-text' }, h('small', { text: b.label || t('badgeUnlocked') }), h('strong', { text: b.name || t('b_' + b.id) })));
  overlayHost().append(el);
  try { navigator.vibrate?.([10, 40, 10]); } catch {}
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  // Если в очереди ещё достижения — показываем каждое чуть короче
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => { el.remove(); next(); }, 350); }, queue.length ? 1900 : 2600);
}
