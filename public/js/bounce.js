// «Резинка» на краях прокрутки, как на iPhone: потянули дальше края — содержимое тянется
// с нарастающим сопротивлением и пружиной возвращается; долистали по инерции — мягко отскакивает.
// Работает для страницы целиком, нижних листов, списков внутри них и горизонтальных лент.
// Заодно — «потянуть, чтобы обновить» для экранов, которые это поддерживают.
//
// Все обработчики пассивные: прокрутку браузера мы не задерживаем. Родная «резинка» у этих
// контейнеров выключена в CSS (overscroll-behavior: none), чтобы эффекты не складывались.
import { haptic } from './ui.js';

const STIFF = 15;          // жёсткость пружины, 1/с (критическое затухание — без болтанки)
const MAX_KICK = 3400;     // предел скорости отскока, px/с (пик ≈ 85 px)
const PTR_AT = 64;         // на сколько пикселей нужно оттянуть экран, чтобы обновить
const PTR_HOLD = 54;       // где экран держится, пока идёт обновление
// Постраничная читалка листается своими жестами; «Лента» — обычная прокрутка, ей резинка положена
const SKIP = 'input[type=range], textarea, .pg-stage, .rd-bar, .as-pill, .find-pill, .back-pill, .rd-foot, .flow, .onboarding, [data-nobounce]';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const bouncers = new WeakMap();  // прокручиваемый элемент (или document) → состояние
const refreshers = new WeakMap(); // <main> экрана → функция обновления

/** Экран поддерживает «потянуть, чтобы обновить». fn может вернуть Promise */
export function setRefresh(main, fn) { if (main) refreshers.set(main, fn); }

const pageMain = () => document.querySelector('.page > main.lib-main, .library > main.lib-main');

function metrics(sc, axis) {
  const el = sc === document ? document.scrollingElement : sc;
  return axis === 'x'
    ? { pos: el.scrollLeft, max: el.scrollWidth - el.clientWidth, dim: el.clientWidth }
    : { pos: el.scrollTop, max: el.scrollHeight - (sc === document ? innerHeight : el.clientHeight), dim: sc === document ? innerHeight : el.clientHeight };
}
function pin(sc, axis, value) {
  const el = sc === document ? document.scrollingElement : sc;
  if (axis === 'x') el.scrollLeft = value; else el.scrollTop = value;
}

// Пока содержимое оттянуто пальцем, обычная прокрутка должна стоять: иначе при движении пальца
// обратно страница поедет вдвое быстрее. Временно делаем контейнер непрокручиваемым.
const locked = new Set();
function lock(b, on) {
  if (on === locked.has(b)) return;
  const el = b.sc === document ? document.documentElement : b.sc;
  const prop = b.axis === 'x' ? 'overflowX' : 'overflowY';
  if (on) { locked.add(b); el.style[prop] = 'hidden'; } else { locked.delete(b); el.style[prop] = ''; }
}
const unlockAll = () => { for (const b of [...locked]) lock(b, false); };

// Сопротивление как в iOS: чем дальше тянем, тем меньше сдвиг; предел — около половины экрана
const rubber = (d, dim) => Math.sign(d) * (1 - 1 / ((Math.abs(d) * 0.55) / dim + 1)) * dim;
const unrubber = (x, dim) => { const a = Math.min(Math.abs(x), dim * 0.98); return Math.sign(x) * ((1 / (1 - a / dim) - 1) * dim) / 0.55; };

function bouncer(sc, axis) {
  let b = bouncers.get(sc);
  if (!b) { b = { sc, axis, off: 0, rest: 0, raf: 0, el: null, ptr: null }; bouncers.set(sc, b); }
  if (b.axis !== axis && Math.abs(b.off) < 0.5) b.axis = axis;
  if (sc === document && (!b.el || !b.el.isConnected)) { b.el = pageMain(); b.off = 0; b.rest = 0; b.ptr = null; }
  return b;
}

function apply(b) {
  const v = Math.abs(b.off) < 0.3 ? 0 : b.off;
  if (b.sc === document) {
    const m = b.el;
    if (!m) return;
    m.style.translate = v ? `0 ${v.toFixed(1)}px` : '';
    m.style.willChange = v ? 'translate' : '';
    paintPtr(b, v);
  } else if (v) {
    b.sc.classList.add('fx-bounce');
    b.sc.style.setProperty(b.axis === 'x' ? '--bx' : '--by', v.toFixed(1) + 'px');
  } else {
    b.sc.classList.remove('fx-bounce');
    b.sc.style.removeProperty('--bx');
    b.sc.style.removeProperty('--by');
  }
}

/** Пружина к точке покоя; v0 — начальная скорость, px/с (отскок после инерции) */
function spring(b, v0 = 0) {
  cancelAnimationFrame(b.raf);
  const x0 = b.off - b.rest, t0 = performance.now();
  const step = (t) => {
    const s = Math.max(0, t - t0) / 1000;
    const x = (x0 + (v0 + STIFF * x0) * s) * Math.exp(-STIFF * s);
    b.off = b.rest + x;
    if (s > 0.09 && Math.abs(x) < 0.4) { b.off = b.rest; b.raf = 0; apply(b); return; }
    apply(b);
    b.raf = requestAnimationFrame(step);
  };
  b.raf = requestAnimationFrame(step);
}

// ---------------- Потянуть, чтобы обновить ----------------
function paintPtr(b, off) {
  const fn = b.el && refreshers.get(b.el);
  if (!fn || b.axis !== 'y') return;
  if (off <= 0 && !b.busy) { b.ptr?.remove(); b.ptr = null; b.ready = false; return; }
  if (!b.ptr) {
    b.ptr = document.createElement('div');
    b.ptr.className = 'ptr';
    b.ptr.setAttribute('aria-hidden', 'true');
    b.ptr.append(document.createElement('span'));
    b.el.prepend(b.ptr);
  }
  const p = Math.min(1, off / PTR_AT);
  b.ptr.style.setProperty('--p', p.toFixed(3));
  const ready = !b.busy && p >= 1;
  if (ready && !b.ready && b.touch) haptic(10);
  b.ready = ready;
  b.ptr.classList.toggle('ready', ready || !!b.busy);
  b.ptr.classList.toggle('busy', !!b.busy);
}

async function refresh(b) {
  const fn = refreshers.get(b.el);
  b.busy = true; b.rest = PTR_HOLD;
  spring(b);
  const started = performance.now();
  try { await fn(); } catch {}
  // Индикатор виден хотя бы полсекунды — иначе непонятно, что что-то произошло
  await new Promise((r) => setTimeout(r, Math.max(0, 550 - (performance.now() - started))));
  b.busy = false; b.rest = 0; b.ready = false;
  spring(b);
}

// ---------------- Касания ----------------
let g = null;          // текущий жест
let touching = false;
let flingUntil = 0;    // до какого времени прокрутка считается инерцией после жеста

function findScroller(target, axis) {
  if (!(target instanceof Element) || target.closest(SKIP)) return null;
  for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.tagName === 'DIALOG') return null;
    const cs = getComputedStyle(el);
    const ov = axis === 'x' ? cs.overflowX : cs.overflowY;
    if (ov !== 'auto' && ov !== 'scroll') continue;
    const m = metrics(el, axis);
    // Лист тянется, даже если его содержимое короче экрана; остальное — только если есть что прокручивать
    if (m.max > 1 || (axis === 'y' && el.classList.contains('sheet-panel'))) return el;
  }
  return axis === 'y' && pageMain() ? document : null;
}

function onStart(e) {
  touching = true;
  unlockAll();
  if (e.touches.length !== 1 || reduced.matches) { g = null; return; }
  const t = e.touches[0];
  g = { target: e.target, x0: t.clientX, y0: t.clientY, last: 0, axis: null, b: null, raw: 0, moved: false };
}

function onMove(e) {
  if (!g) return;
  const t = e.touches[0];
  if (!g.axis) {
    const dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
    g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    g.moved = true;
    const sc = findScroller(g.target, g.axis);
    if (!sc) { g = null; return; }
    g.b = bouncer(sc, g.axis);
    if (g.b.axis !== g.axis || g.b.busy) { g = null; return; }
    // Внутри листа верхний край занят жестом «потянуть лист вниз, чтобы закрыть»
    g.noStart = g.axis === 'y' && sc !== document && !!sc.closest('dialog');
    cancelAnimationFrame(g.b.raf); g.b.raf = 0;
    g.raw = g.b.off ? unrubber(g.b.off, metrics(sc, g.axis).dim) : 0; // перехватили отскок на лету
    g.last = g.axis === 'x' ? t.clientX : t.clientY;
    return;
  }
  const b = g.b, cur = g.axis === 'x' ? t.clientX : t.clientY;
  const d = cur - g.last;
  g.last = cur;
  if (!d) return;
  const m = metrics(b.sc, g.axis);
  if (m.pos < -1 || m.pos > m.max + 1) return; // браузер тянет сам (старые iPhone) — не мешаем
  if (!g.raw) {
    if (d > 0 && m.pos <= 0 && !g.noStart) g.raw = d;
    else if (d < 0 && m.pos >= m.max - 1) g.raw = d;
    else return;
  } else {
    const next = g.raw + d;
    if (next === 0 || Math.sign(next) !== Math.sign(g.raw)) { g.raw = 0; b.off = 0; b.touch = false; lock(b, false); apply(b); return; }
    g.raw = next;
    // Страховка к блокировке: если прокрутка всё же сдвинулась — вернуть её на край
    if (g.raw > 0 && m.pos > 0) pin(b.sc, g.axis, 0);
    else if (g.raw < 0 && m.pos < m.max) pin(b.sc, g.axis, Math.max(0, m.max));
  }
  lock(b, true);
  b.touch = true;
  b.off = rubber(g.raw, m.dim);
  apply(b);
}

function onEnd(e) {
  if (e.touches.length) return;
  touching = false;
  unlockAll();
  const cur = g;
  g = null;
  if (cur?.moved) flingUntil = performance.now() + 2600;
  const b = cur?.b;
  if (!b) return;
  b.touch = false;
  if (!cur.raw && !b.off) return;
  if (b.sc === document && b.ready && refreshers.has(b.el)) { refresh(b); return; }
  spring(b);
}

// ---------------- Инерция: долистали до края — отскок ----------------
const tracks = new WeakMap();

function onScroll(e) {
  const sc = e.target === document || e.target === document.documentElement ? document : e.target;
  if (!(sc === document || sc instanceof Element)) return;
  const now = performance.now();
  let tr = tracks.get(sc);
  if (!tr) { tr = { t: 0, x: null, y: null }; tracks.set(sc, tr); }
  const dt = now - tr.t;
  for (const axis of sc === document ? ['y'] : ['y', 'x']) {
    const m = metrics(sc, axis);
    const prev = tr[axis];
    const v = prev && dt > 0 && dt < 140 ? ((m.pos - prev.pos) / dt) * 1000 : 0;
    tr[axis] = { pos: m.pos, v };
    if (!prev || touching || now > flingUntil || reduced.matches || m.max <= 1) continue;
    // Последний шаг перед краем обрезан самим краем — берём большую из двух последних скоростей
    const speed = Math.max(Math.abs(v), Math.abs(prev.v || 0));
    if (speed < 380) continue;
    const hitStart = m.pos <= 0 && prev.pos > 0, hitEnd = m.pos >= m.max - 0.5 && prev.pos < m.max - 0.5;
    if (!hitStart && !hitEnd) continue;
    if (sc !== document && sc.closest(SKIP)) continue;
    const b = bouncer(sc, axis);
    if (b.axis !== axis || b.busy || (sc === document && !b.el)) continue;
    spring(b, (hitStart ? 1 : -1) * Math.min(MAX_KICK, speed * 0.55));
  }
  tr.t = now;
}

let started = false;
export function initBounce() {
  if (started || !('ontouchstart' in window || navigator.maxTouchPoints > 0)) return;
  started = true;
  const opt = { passive: true, capture: true };
  document.addEventListener('touchstart', onStart, opt);
  document.addEventListener('touchmove', onMove, opt);
  document.addEventListener('touchend', onEnd, opt);
  document.addEventListener('touchcancel', onEnd, opt);
  document.addEventListener('scroll', onScroll, opt);
}
