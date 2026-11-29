// Постраничный режим как в Apple Books.
// Глава раскладывается в колонки шириной в экран (CSS multi-column), страница = колонка.
// «Сдвиг» — страницы едут за пальцем; «Страница» — 3D-перелистывание с тенью.
import { h } from './ui.js';

const DUR = { slide: 300, curl: 520 };
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const CURL_DEG = 118;

export function createPager(body, { doc, chapters, renderPara, setPos, toggleChrome, start, mode, docLang }) {
  const pages = h('div', { class: 'pg-pages rd-text', lang: docLang || null });
  const frame = h('div', { class: 'pg-frame' }, pages);
  const stage = h('div', { class: 'pg-stage', role: 'document', 'aria-roledescription': 'book' }, frame);
  body.append(stage);

  let ch = -1, page = 0, pageCount = 1, stride = 1, lefts = [];
  let busy = false;

  // ---------- Раскладка ----------
  function build(ci) {
    const c = chapters[ci];
    const frag = document.createDocumentFragment();
    frag.append(h(ci === 0 ? 'h1' : 'h2', { class: 'pg-title', text: chapters.length === 1 ? doc.title : c.title }));
    if (ci === 0 && doc.author) frag.append(h('p', { class: 'rd-author', text: doc.author }));
    c.paras.forEach((p, pi) => { const el = h('p', { dataset: { p: pi } }); el.append(renderPara(p)); frag.append(el); });
    frag.append(h('div', { class: 'pg-end' }));
    pages.replaceChildren(frag);
    ch = ci;
    measure();
  }

  function measure() {
    const cs = getComputedStyle(frame);
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
    const W = frame.clientWidth;
    stride = Math.max(1, W);
    pages.style.columnWidth = Math.max(50, W - pl - pr) + 'px';
    pages.style.columnGap = (pl + pr) + 'px';
    const end = pages.lastElementChild;
    pageCount = Math.max(1, Math.floor((end.offsetLeft + 2) / stride) + 1);
    lefts = [...pages.querySelectorAll('p[data-p]')].map((el) => el.offsetLeft);
  }

  const pageOfPara = (p) => (lefts.length ? Math.min(pageCount - 1, Math.floor(((lefts[Math.min(p, lefts.length - 1)] || 0) + 2) / stride)) : 0);

  /** Абзац, с которого начинается видимая страница */
  function paraAtPage(pg) {
    const limit = pg * stride + 2;
    let lo = 0, hi = lefts.length - 1, ans = 0;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (lefts[mid] <= limit) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }

  const place = (dx = 0) => { pages.style.transform = `translate3d(${-page * stride + dx}px,0,0)`; };

  function report() {
    setPos(ch, paraAtPage(page), { page, pages: pageCount, atEnd: page === pageCount - 1 && ch === chapters.length - 1 });
  }

  function apply(st) {
    if (st.ch !== ch) build(st.ch);
    page = st.page === 'last' ? pageCount - 1 : Math.max(0, Math.min(st.page, pageCount - 1));
    place();
  }

  // ---------- Перелистывание ----------
  const canGo = (dir) => (dir > 0 ? page < pageCount - 1 || ch < chapters.length - 1 : page > 0 || ch > 0);
  const targetOf = (dir) => (dir > 0
    ? (page < pageCount - 1 ? { ch, page: page + 1 } : { ch: ch + 1, page: 0 })
    : (page > 0 ? { ch, page: page - 1 } : { ch: ch - 1, page: 'last' }));

  function snapshot() {
    const snap = frame.cloneNode(true);
    snap.classList.add('pg-snap');
    snap.removeAttribute('id');
    snap.append(h('div', { class: 'pg-shade' }));
    stage.append(snap);
    return snap;
  }

  /** Начинает перелистывание; возвращает {set(p 0..1), end(commit)} */
  function beginTurn(dir) {
    if (busy || !canGo(dir)) return null;
    busy = true;
    const m = mode() === 'curl' ? 'curl' : 'slide';
    const from = { ch, page };
    const to = targetOf(dir);
    const W = stride;

    // Сдвиг внутри главы: двигаем сами колонки — соседняя страница видна под пальцем
    if (m === 'slide' && to.ch === ch) {
      return {
        set(p) { pages.style.transition = ''; place(-dir * p * W); },
        end(commit) {
          pages.style.transition = `transform ${DUR.slide}ms ${EASE}`;
          place(commit ? -dir * W : 0);
          done(pages, DUR.slide, () => {
            pages.style.transition = '';
            if (commit) { page = to.page; place(); report(); haptic(); }
            busy = false;
          });
        },
      };
    }

    // Остальное — через «снимок» страницы поверх
    let snap;
    if (dir > 0) { snap = snapshot(); apply(to); }          // уходящая страница сверху, новая — под ней
    else { apply(to); snap = snapshot(); apply(from); }     // приходящая страница сверху, текущая — под ней
    const shade = snap.lastChild;
    const set = (p) => {
      p = Math.max(0, Math.min(1, p));
      const k = dir > 0 ? p : 1 - p; // 0 — страница лежит, 1 — перевёрнута/уехала
      if (m === 'curl') {
        snap.style.transform = `rotateY(${-k * CURL_DEG}deg)`;
        shade.style.opacity = String(Math.min(1, k * 1.6));
        snap.style.boxShadow = `${-20 * k}px 0 ${40 * k}px rgb(0 0 0 / ${0.25 * (1 - k * 0.5)})`;
        snap.style.opacity = k > 0.85 ? String(1 - (k - 0.85) / 0.15) : '1';
      } else {
        snap.style.transform = `translate3d(${-k * W}px,0,0)`;
        shade.style.opacity = String(k * 0.6);
        snap.style.boxShadow = `0 0 ${30 * (1 - k)}px rgb(0 0 0 / .18)`;
      }
    };
    set(0);
    return {
      set(p) { snap.style.transition = ''; set(p); },
      end(commit) {
        const d = DUR[m];
        snap.style.transition = `transform ${d}ms ${EASE}, box-shadow ${d}ms ${EASE}, opacity ${d}ms ${EASE}`;
        shade.style.transition = `opacity ${d}ms ${EASE}`;
        set(commit ? 1 : 0);
        done(snap, d, () => {
          snap.remove();
          if (dir > 0 && !commit) apply(from);
          if (dir < 0 && commit) apply(to);
          if (commit) haptic();
          report();
          busy = false;
        });
      },
    };
  }

  function done(el, ms, fn) {
    let called = false;
    const finish = () => { if (called) return; called = true; el.removeEventListener('transitionend', onEnd); fn(); };
    const onEnd = (e) => { if (e.target === el && e.propertyName === 'transform') finish(); };
    el.addEventListener('transitionend', onEnd);
    setTimeout(finish, ms + 80);
  }

  function haptic() { try { navigator.vibrate?.(4); } catch {} }

  function go(dir) {
    const turn = beginTurn(dir);
    if (!turn) { if (!busy) bump(dir); return; }
    requestAnimationFrame(() => turn.end(true));
  }

  /** Лёгкий «отскок» на первой/последней странице книги */
  function bump(dir) {
    pages.style.transition = `transform 120ms ease-out`;
    place(-dir * 18);
    setTimeout(() => { pages.style.transition = `transform 200ms ${EASE}`; place(); }, 120);
    setTimeout(() => { pages.style.transition = ''; }, 340);
  }

  // ---------- Жесты ----------
  let g = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || busy) return;
    g = { x0: e.clientX, y0: e.clientY, t0: performance.now(), drag: false, turn: null, dir: 0, rubber: false, id: e.pointerId, lastX: e.clientX, lastT: performance.now(), v: 0 };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    const now = performance.now();
    g.v = (e.clientX - g.lastX) / Math.max(1, now - g.lastT);
    g.lastX = e.clientX; g.lastT = now;
    if (!g.drag) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      g.drag = true;
      g.dir = dx < 0 ? 1 : -1;
      try { stage.setPointerCapture(e.pointerId); } catch {}
      g.turn = beginTurn(g.dir);
      if (!g.turn) g.rubber = true;
    }
    if (g.turn) g.turn.set((-g.dir * dx) / stride);
    else if (g.rubber) place(dx * 0.2);
  });
  const up = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0;
    if (g.drag) {
      if (g.turn) {
        const p = (-g.dir * dx) / stride;
        const fling = -g.dir * g.v > 0.35;
        const back = -g.dir * g.v < -0.3;
        g.turn.end(!back && (p > 0.2 || fling));
      } else if (g.rubber) { pages.style.transition = `transform 220ms ${EASE}`; place(); setTimeout(() => { pages.style.transition = ''; }, 240); }
    } else if (e.type === 'pointerup' && performance.now() - g.t0 < 500) {
      // Тап: края — листать, центр — показать/скрыть панели
      const rect = stage.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      if (x < 0.28) go(-1);
      else if (x > 0.72) go(1);
      else toggleChrome();
    }
    g = null;
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  // Колёсико/тачпад на компьютере
  let wheelAcc = 0, wheelLock = 0;
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    wheelAcc += d;
    const now = performance.now();
    if (now < wheelLock) return;
    if (Math.abs(wheelAcc) > 40) { go(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; wheelLock = now + 420; }
  }, { passive: false });

  // Перераскладка при повороте экрана / изменении окна
  let lastW = 0, lastH = 0;
  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, hh = stage.clientHeight;
    if (Math.abs(w - lastW) < 2 && Math.abs(hh - lastH) < 2) return;
    lastW = w; lastH = hh;
    if (ch >= 0) relayout();
  });

  function relayout() {
    const p = ch >= 0 ? paraAtPage(page) : start.p;
    const c = ch >= 0 ? ch : start.ch;
    ch = -1;
    build(c);
    page = pageOfPara(p);
    place();
    report();
  }

  function jumpTo(ci, p = 0) {
    busy = false;
    stage.querySelectorAll('.pg-snap').forEach((s) => s.remove());
    pages.style.transition = '';
    ch = -1;
    build(Math.max(0, Math.min(ci, chapters.length - 1)));
    page = p > 0 ? pageOfPara(p) : 0;
    place();
    report();
  }

  // Старт после того, как элементы получили размеры
  requestAnimationFrame(() => {
    lastW = stage.clientWidth; lastH = stage.clientHeight;
    jumpTo(start.ch, start.p);
    ro.observe(stage);
    document.fonts?.ready?.then(() => { if (stage.isConnected) relayout(); });
  });

  return {
    kind: 'paged',
    jumpTo,
    relayout,
    next: () => go(1),
    prev: () => go(-1),
    onKey(e) {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key) && !(e.key === ' ' && e.shiftKey)) { e.preventDefault(); go(1); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key) || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); go(-1); }
    },
    destroy() { ro.disconnect(); },
  };
}
