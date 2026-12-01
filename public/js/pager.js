// Постраничный режим как в Apple Books.
// Глава раскладывается в колонки шириной в экран (CSS multi-column), страница = колонка.
// «Сдвиг» — страницы едут за пальцем.
// «Страница» — настоящий загиб листа: угол следует за пальцем, на обороте просвечивает зеркальный текст,
// по линии сгиба — блики и тени, лист пружинит при отпускании.
import { h, haptic as buzz } from './ui.js';

const SLIDE_MS = 300;
const EASE = 'cubic-bezier(.22,.8,.24,1)';

/**
 * Видимая кнопка панели читалки в точке касания. На iPhone после поворота экрана Safari иногда оставляет
 * панелям старую «область касаний»: кнопка видна, а касание уходит странице под ней (и та листается).
 * Страница проверяет это сама и нажимает кнопку. Скрытая панель (pointer-events: none) не считается.
 */
export function controlAt(from, x, y) {
  const view = from?.closest?.('.reader-view');
  if (!view) return null;
  // В приложении с экрана «Домой» после поворота касание может прийти сдвинутым на visualViewport.offsetTop
  // (высота строки состояния): проверяем и точку касания, и точку с поправкой на этот сдвиг
  const vv = window.visualViewport;
  const points = [[x, y]];
  if (vv && Math.abs(vv.scale - 1) < 0.01 && innerHeight - vv.height < 150 && (Math.abs(vv.offsetTop) >= 1 || Math.abs(vv.offsetLeft) >= 1)) points.push([x - vv.offsetLeft, y - vv.offsetTop]);
  for (const el of view.querySelectorAll('.rd-bar button, .rd-foot button, .find-pill button, .back-pill button, .as-pill button')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !points.some(([px, py]) => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom)) continue;
    if (el.disabled || el.closest('[hidden]') || getComputedStyle(el).pointerEvents === 'none') continue;
    return el;
  }
  return null;
}

export function createPager(body, { doc, chapters, renderPara, setPos, toggleChrome, start, mode, docLang, onTurned, onTurnStart, onRendered }) {
  const pages = h('div', { class: 'pg-pages rd-text', lang: docLang || null });
  const frame = h('div', { class: 'pg-frame' }, pages);
  const stage = h('div', { class: 'pg-stage', role: 'document', 'aria-roledescription': 'book' }, frame);
  body.append(stage);

  let ch = -1, page = 0, pageCount = 1, stride = 1, lefts = [];
  let busy = false;
  let gen = 0; // поколение: после прыжка по оглавлению незавершённые анимации ничего не трогают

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
    onRendered?.(); // новая глава на экране — читалка заново подсвечивает найденное
  }

  function measure() {
    const cs = getComputedStyle(frame);
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
    const W = frame.clientWidth;
    stride = Math.max(1, W);
    pages.style.columnWidth = Math.max(50, W - pl - pr) + 'px';
    pages.style.columnGap = (pl + pr) + 'px';
    // Последняя страница — по последнему фрагменту последнего абзаца (а не по пустому маркеру,
    // который мог «перескочить» на новую колонку и дать лишнюю пустую страницу)
    const end = pages.lastElementChild;
    let lastLeft = end.offsetLeft;
    const lastP = end.previousElementSibling;
    if (lastP) {
      const rects = lastP.getClientRects();
      const base = pages.getBoundingClientRect().left;
      lastLeft = rects.length ? rects[rects.length - 1].left - base : lastP.offsetLeft;
    }
    pageCount = Math.max(1, Math.floor((lastLeft + 2) / stride) + 1);
    lefts = [...pages.querySelectorAll('p[data-p]')].map((el) => el.offsetLeft);
  }

  const pageOfPara = (p) => (lefts.length ? Math.min(pageCount - 1, Math.floor(((lefts[Math.min(p, lefts.length - 1)] || 0) + 2) / stride)) : 0);

  // Место чтения на странице — первый абзац, который на ней начинается (или длинный абзац, занимающий её целиком).
  // Раньше бралось последнее начало на странице, и после смены шрифта или поворота экрана читатель
  // оказывался на абзац-другой дальше, чем читал.
  function paraAtPage(pg) {
    if (!lefts.length) return 0;
    const x0 = pg * stride - 2, x1 = (pg + 1) * stride - 2;
    let lo = 0, hi = lefts.length - 1, first = lefts.length;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (lefts[mid] >= x0) { first = mid; hi = mid - 1; } else lo = mid + 1; }
    if (first < lefts.length && lefts[first] < x1) return first;
    return Math.max(0, first - 1);
  }

  const place = (dx = 0) => { pages.style.transform = `translate3d(${-page * stride + dx}px,0,0)`; };

  // Абзац, на котором читатель, переживает перестройку страниц (шрифт, поворот экрана): иначе место
  // заново вычислялось бы по новой странице и с каждой сменой шрифта понемногу уезжало
  let anchor = -1;
  function report(keep = -1) {
    anchor = keep >= 0 ? Math.min(keep, Math.max(0, lefts.length - 1)) : paraAtPage(page);
    setPos(ch, anchor, { page, pages: pageCount, atEnd: page === pageCount - 1 && ch === chapters.length - 1 });
  }

  function apply(st) {
    if (st.ch !== ch) build(st.ch);
    page = st.page === 'last' ? pageCount - 1 : Math.max(0, Math.min(st.page, pageCount - 1));
    place();
  }

  const canGo = (dir) => (dir > 0 ? page < pageCount - 1 || ch < chapters.length - 1 : page > 0 || ch > 0);
  const targetOf = (dir) => (dir > 0
    ? (page < pageCount - 1 ? { ch, page: page + 1 } : { ch: ch + 1, page: 0 })
    : (page > 0 ? { ch, page: page - 1 } : { ch: ch - 1, page: 'last' }));

  /**
   * Снимок текущей страницы для анимации. Копируем не всю главу (тысячи узлов — заметные подтормаживания
   * на телефоне), а только видимые на странице блоки. Если первый абзац начался на прошлой странице,
   * сдвигаем его вверх на высоту уже показанных строк — разбивка на строки при той же ширине совпадает.
   */
  function cloneFrame(extraClass) {
    const c = frame.cloneNode(false);
    c.classList.add(extraClass);
    const cp = pages.cloneNode(false);
    cp.style.transform = 'none';
    c.append(cp);
    const kids = pages.children;
    if (!kids.length) return c;
    const base = pages.getBoundingClientRect().left;
    const x0 = page * stride, x1 = x0 + (parseFloat(pages.style.columnWidth) || stride);
    // Начинаем с последнего абзаца, начавшегося раньше этой страницы (он мог перейти на неё), —
    // без перебора всей главы
    let lo = 0, hi = lefts.length - 1, prev = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (lefts[mid] < x0 - 1) { prev = mid; lo = mid + 1; } else hi = mid - 1; }
    const anchor = prev >= 0 ? pages.querySelector(`p[data-p="${prev}"]`) : null;
    let i = anchor ? Math.max(0, Array.prototype.indexOf.call(kids, anchor)) : 0;
    let first = -1, last = -1, head = 0;
    for (; i < kids.length; i++) {
      let vis = false, before = 0, after = false;
      for (const r of kids[i].getClientRects()) {
        const l = r.left - base, rr = r.right - base;
        if (rr <= x0 + 1) before += r.height;
        else if (l >= x1 - 1) after = true;
        else vis = true;
      }
      if (vis) { if (first < 0) { first = i; head = before; } last = i; }
      else if (first >= 0 || after) break;
    }
    if (first < 0) return fullClone(extraClass); // не нашли видимое — надёжный, но тяжёлый путь
    if (head > 0) head = headLines(kids[first], base, x0);
    for (let j = first; j <= Math.min(kids.length - 1, last + 1); j++) cp.append(kids[j].cloneNode(true));
    cp.firstElementChild.style.marginTop = `${-head}px`;
    return c;
  }
  // Высота строк абзаца, уже показанных на прошлых страницах: число строк × высота строки
  // (у фрагмента колонки бывает пустой «хвост» из-за правил висячих строк — по нему считать нельзя)
  function headLines(el, base, x0) {
    const r = document.createRange();
    r.selectNodeContents(el);
    const lines = new Set();
    for (const q of r.getClientRects()) {
      if (q.width && q.right - base <= x0 + 1) lines.add(Math.floor((q.left - base) / stride) + ':' + Math.round(q.top));
    }
    return lines.size * (parseFloat(getComputedStyle(el).lineHeight) || 0);
  }
  function fullClone(extraClass) {
    const c = frame.cloneNode(true);
    c.classList.add(extraClass);
    return c;
  }

  const haptic = () => buzz(4);

  function waitTransition(el, ms, fn) {
    let called = false;
    const finish = () => { if (called) return; called = true; el.removeEventListener('transitionend', onEnd); fn(); };
    const onEnd = (e) => { if (e.target === el && e.propertyName === 'transform') finish(); };
    el.addEventListener('transitionend', onEnd);
    setTimeout(finish, ms + 80);
  }

  /**
   * Начинает перелистывание. grab — точка касания на экране (для загиба нужного угла).
   * Возвращает { move(dx, dy), release(vx), play() } или null.
   */
  function beginTurn(dir, grab) {
    if (busy || !canGo(dir)) return null;
    busy = true;
    onTurnStart?.();
    const from = { ch, page };
    const to = targetOf(dir);
    if (mode() === 'curl') return curlTurn(dir, grab, from, to);
    if (to.ch === ch) return slideTurn(dir, to);
    return coverSlideTurn(dir, from, to);
  }

  // ----- Сдвиг внутри главы: двигаем сами колонки, соседняя страница видна под пальцем
  function slideTurn(dir, to) {
    const W = stride;
    const my = gen;
    let p = 0;
    const end = (commit) => {
      pages.style.transition = `transform ${SLIDE_MS}ms ${EASE}`;
      place(commit ? -dir * W : 0);
      waitTransition(pages, SLIDE_MS, () => {
        if (my !== gen) return;
        pages.style.transition = '';
        if (commit) { page = to.page; place(); report(); haptic(); onTurned?.(1); }
        busy = false;
      });
    };
    return {
      move(dx) { p = Math.max(0, Math.min(1, (-dir * dx) / W)); pages.style.transition = ''; place(-dir * p * W); },
      release(v) { const fling = -dir * v > 0.35, back = -dir * v < -0.3; end(!back && (p > 0.2 || fling)); },
      play() { requestAnimationFrame(() => end(true)); },
    };
  }

  // ----- Сдвиг через границу главы: снимок страницы уезжает поверх новой
  function coverSlideTurn(dir, from, to) {
    const W = stride;
    const my = gen;
    let snap;
    if (dir > 0) { snap = cloneFrame('pg-snap'); stage.append(snap); apply(to); }
    else { apply(to); snap = cloneFrame('pg-snap'); stage.append(snap); apply(from); }
    let p = 0;
    const set = (q) => {
      p = Math.max(0, Math.min(1, q));
      const k = dir > 0 ? p : 1 - p;
      snap.style.transform = `translate3d(${-k * W}px,0,0)`;
      snap.style.boxShadow = `0 0 ${30 * (1 - k)}px rgb(0 0 0 / .18)`;
    };
    set(0);
    const end = (commit) => {
      snap.style.transition = `transform ${SLIDE_MS}ms ${EASE}, box-shadow ${SLIDE_MS}ms`;
      set(commit ? 1 : 0);
      waitTransition(snap, SLIDE_MS, () => {
        snap.remove();
        if (my !== gen) return;
        if (dir > 0 && !commit) apply(from);
        if (dir < 0 && commit) apply(to);
        if (commit) { haptic(); onTurned?.(dir); }
        report();
        busy = false;
      });
    };
    return {
      move(dx) { snap.style.transition = ''; set((-dir * dx) / W); },
      release(v) { const fling = -dir * v > 0.35, back = -dir * v < -0.3; end(!back && (p > 0.2 || fling)); },
      play() { requestAnimationFrame(() => end(true)); },
    };
  }

  // ----- Загиб страницы (геометрия сгиба листа)
  // Угол C листа тянется к точке P. Линия сгиба — серединный перпендикуляр к CP.
  // Часть листа за линией отражается (оборот), под ней открывается следующая страница.
  function curlTurn(dir, grab, from, to) {
    const W = stage.clientWidth, H = stage.clientHeight;
    // Перелистывание назад = то же движение в обратную сторону: сверху лежит предыдущая страница
    let front, flap;
    if (dir > 0) { front = cloneFrame('curl-page'); flap = cloneFrame('curl-page'); apply(to); }
    else { apply(to); front = cloneFrame('curl-page'); flap = cloneFrame('curl-page'); apply(from); }

    const frontShade = h('div', { class: 'curl-shade' });
    const flapPaper = h('div', { class: 'curl-paper' });
    const flapShade = h('div', { class: 'curl-shade' });
    const cast = h('div', { class: 'curl-cast' });
    front.append(frontShade);
    flap.append(flapPaper, flapShade);
    const flapWrap = h('div', { class: 'curl-flap-wrap' }, flap);
    const layer = h('div', { class: 'pg-curl' }, front, cast, flapWrap);
    stage.append(layer);

    // Какой угол берём: верх, низ или середину края — как в Apple Books
    const gy = grab ? grab.y : H * 0.9;
    const cy = gy < H * 0.32 ? 0 : gy > H * 0.68 ? H : gy;
    const isCorner = cy === 0 || cy === H;
    const C = { x: W, y: cy };
    const FLAT = { x: W, y: cy }, TURNED = { x: -W, y: cy };
    let P = dir > 0 ? { ...FLAT } : { ...TURNED };
    const P0 = { ...P };

    const dot = (a, b) => a.x * b.x + a.y * b.y;
    function constrain(q) {
      q = { ...q };
      if (!isCorner) q.y = cy;
      // Лист прикреплён к корешку: угол не может уйти дальше ширины страницы от корешка
      const S1 = { x: 0, y: cy };
      let d = Math.hypot(q.x - S1.x, q.y - S1.y);
      if (d > W) { q.x = S1.x + (q.x - S1.x) * W / d; q.y = S1.y + (q.y - S1.y) * W / d; }
      if (isCorner) {
        const S2 = { x: 0, y: H - cy }, D = Math.hypot(W, H);
        d = Math.hypot(q.x - S2.x, q.y - S2.y);
        if (d > D) { q.x = S2.x + (q.x - S2.x) * D / d; q.y = S2.y + (q.y - S2.y) * D / d; }
      }
      q.x = Math.max(-W, Math.min(W, q.x));
      return q;
    }

    // Отсечение прямоугольника страницы полуплоскостью side(q) <= 0 (Sutherland–Hodgman)
    function clip(side) {
      const rect = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
      const out = [];
      for (let i = 0; i < 4; i++) {
        const a = rect[i], b = rect[(i + 1) % 4];
        const fa = side(a), fb = side(b);
        if (fa <= 0) out.push(a);
        if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
          const t = fa / (fa - fb);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
      return out;
    }
    const poly = (pts) => (pts.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${pts.map((q) => `${q.x.toFixed(1)}px ${q.y.toFixed(1)}px`).join(', ')})`);

    // Линейный градиент вдоль нормали n, позиции стопов — в пикселях от линии сгиба
    function grad(n, k, stops) {
      const deg = Math.atan2(n.x, -n.y) * 180 / Math.PI;
      const th = deg * Math.PI / 180;
      const L = Math.abs(W * Math.sin(th)) + Math.abs(H * Math.cos(th));
      const pFold = k - (W / 2 * n.x + H / 2 * n.y) + L / 2;
      return `linear-gradient(${deg.toFixed(2)}deg, ${stops.map(([o, c]) => `${c} ${(pFold + o).toFixed(1)}px`).join(', ')})`;
    }

    const dark = document.documentElement.dataset.ui === 'dark';
    function render() {
      const dx = C.x - P.x, dy = C.y - P.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) {
        front.style.clipPath = 'none';
        flapWrap.style.visibility = 'hidden';
        cast.style.visibility = 'hidden';
        frontShade.style.background = 'none';
        return;
      }
      flapWrap.style.visibility = cast.style.visibility = 'visible';
      const n = { x: dx / dist, y: dy / dist };
      const M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
      const k = dot(M, n);
      const side = (q) => dot(q, n) - k;
      front.style.clipPath = poly(clip(side));
      const folded = poly(clip((q) => -side(q)));
      cast.style.clipPath = folded;
      flap.style.clipPath = folded;
      // Отражение относительно линии сгиба: X' = X − 2((X·n) − k)·n
      const a = 1 - 2 * n.x * n.x, b = -2 * n.x * n.y, d = 1 - 2 * n.y * n.y;
      flap.style.transform = `matrix(${a.toFixed(5)}, ${b.toFixed(5)}, ${b.toFixed(5)}, ${d.toFixed(5)}, ${(2 * k * n.x).toFixed(2)}, ${(2 * k * n.y).toFixed(2)})`;

      const depth = dist / 2;                       // ширина загнутой части
      const sw = Math.min(90, 16 + depth * 0.35);   // ширина тени
      const curve = Math.min(1, depth / 60);        // сила изгиба в самом начале
      // Тень от загнутого листа на следующей странице
      cast.style.background = grad(n, k, [[0, `rgb(0 0 0 / ${(0.42 * curve).toFixed(3)})`], [sw * 0.35, `rgb(0 0 0 / ${(0.16 * curve).toFixed(3)})`], [sw, 'rgb(0 0 0 / 0)']]);
      // Лицевая сторона у сгиба: блик и затемнение — лист «подминается»
      frontShade.style.background = grad(n, k, [
        [-Math.min(140, 30 + depth * 0.6), 'rgb(0 0 0 / 0)'],
        [-Math.min(40, 10 + depth * 0.15), `rgb(255 255 255 / ${dark ? 0.04 : (0.18 * curve).toFixed(3)})`],
        [-3, `rgb(0 0 0 / ${(0.22 * curve).toFixed(3)})`],
        [0, `rgb(0 0 0 / ${(0.3 * curve).toFixed(3)})`],
      ]);
      // Оборот листа: у сгиба тень, затем блик, к краю — ровная бумага
      flapShade.style.background = grad(n, k, [
        [0, `rgb(0 0 0 / ${dark ? 0.45 : 0.28})`],
        [Math.min(24, 6 + depth * 0.08), `rgb(255 255 255 / ${dark ? 0.06 : 0.35})`],
        [Math.min(90, 20 + depth * 0.3), `rgb(255 255 255 / ${dark ? 0.02 : 0.12})`],
        [Math.max(120, depth * 1.2), `rgb(0 0 0 / ${dark ? 0.15 : 0.06})`],
      ]);
      flapWrap.style.filter = `drop-shadow(0 0 ${Math.min(14, 4 + depth * 0.05).toFixed(1)}px rgb(0 0 0 / ${dark ? 0.6 : 0.3}))`;
    }

    let raf = 0;
    const my = gen;
    function animate(target, ms, ease, lift, done) {
      cancelAnimationFrame(raf);
      const s = { ...P }, t0 = performance.now();
      const step = (now) => {
        if (my !== gen) { layer.remove(); return; }
        const t = Math.min(1, (now - t0) / ms);
        const e = ease(t);
        P = constrain({ x: s.x + (target.x - s.x) * e, y: s.y + (target.y - s.y) * e + lift * Math.sin(Math.PI * Math.min(1, Math.max(0, e))) });
        render();
        if (t < 1) raf = requestAnimationFrame(step); else done();
      };
      raf = requestAnimationFrame(step);
    }
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const easeOutBack = (t) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
    const lift = isCorner ? (cy === H ? -1 : 1) * H * 0.09 : 0;

    function finish(commit) {
      layer.remove();
      if (my !== gen) return;
      if (dir > 0 && !commit) apply(from);
      if (dir < 0 && commit) apply(to);
      if (commit) { haptic(); onTurned?.(dir); }
      report();
      busy = false;
    }

    render();
    return {
      move(dx, dy) {
        cancelAnimationFrame(raf);
        P = constrain(dir > 0 ? { x: P0.x + dx, y: P0.y + dy } : { x: P0.x + dx * 2, y: P0.y + dy });
        render();
      },
      release(v) {
        const commit = dir > 0 ? (P.x < W * 0.64 || v < -0.3) && v < 0.25 : (P.x > -W * 0.6 || v > 0.3) && v > -0.25;
        const target = commit === (dir > 0) ? TURNED : FLAT;
        const dist = Math.hypot(target.x - P.x, target.y - P.y) / (2 * W);
        animate(target, 220 + 380 * Math.min(1, dist), commit ? easeOut : easeOutBack, 0, () => finish(commit));
      },
      play() {
        animate(dir > 0 ? TURNED : FLAT, 620, easeInOut, lift, () => finish(true));
      },
    };
  }

  function go(dir, grab) {
    const turn = beginTurn(dir, grab);
    if (!turn) { if (!busy) bump(dir); return; }
    turn.play();
  }

  /** Лёгкий «отскок» на первой/последней странице книги */
  function bump(dir) {
    pages.style.transition = 'transform 120ms ease-out';
    place(-dir * 18);
    setTimeout(() => { pages.style.transition = `transform 200ms ${EASE}`; place(); }, 120);
    setTimeout(() => { pages.style.transition = ''; }, 340);
  }

  // ---------- Жесты ----------
  let g = null;
  const local = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || busy) return;
    g = { x0: e.clientX, y0: e.clientY, at: local(e), t0: performance.now(), drag: false, turn: null, dir: 0, rubber: false, id: e.pointerId, lastX: e.clientX, lastT: performance.now(), v: 0 };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    const now = performance.now();
    if (now > g.lastT) { g.v = g.v * 0.4 + 0.6 * ((e.clientX - g.lastX) / (now - g.lastT)); g.lastX = e.clientX; g.lastT = now; }
    if (!g.drag) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      g.drag = true;
      g.dir = dx < 0 ? 1 : -1;
      try { stage.setPointerCapture(e.pointerId); } catch {}
      g.turn = beginTurn(g.dir, g.at);
      if (!g.turn) g.rubber = true;
    }
    if (g.turn) g.turn.move(dx, dy);
    else if (g.rubber) place(dx * 0.2);
  });
  const up = (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.drag) {
      if (g.turn) g.turn.release(g.v);
      else if (g.rubber) { pages.style.transition = `transform 220ms ${EASE}`; place(); setTimeout(() => { pages.style.transition = ''; }, 240); }
    } else if (e.type === 'pointerup' && performance.now() - g.t0 < 500) {
      // Тап: края — листать, центр — показать/скрыть панели. Но если под пальцем видна кнопка панели — это она
      const btn = controlAt(stage, e.clientX, e.clientY);
      const x = g.at.x / stage.clientWidth;
      if (btn) btn.click();
      else if (x < 0.28) go(-1, g.at);
      else if (x > 0.72) go(1, g.at);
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
    if (Math.abs(wheelAcc) > 40) { go(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; wheelLock = now + 480; }
  }, { passive: false });

  // Перераскладка при повороте экрана / изменении окна
  let lastW = 0, lastH = 0;
  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, hh = stage.clientHeight;
    if (Math.abs(w - lastW) < 2 && Math.abs(hh - lastH) < 2) return;
    lastW = w; lastH = hh;
    if (ch >= 0 && !busy) relayout();
  });

  function relayout() {
    const p = ch >= 0 ? (anchor >= 0 ? anchor : paraAtPage(page)) : start.p;
    const c = ch >= 0 ? ch : start.ch;
    ch = -1;
    build(c);
    page = pageOfPara(p);
    place();
    report(p);
  }

  function jumpTo(ci, p = 0) {
    gen++;
    busy = false;
    stage.querySelectorAll('.pg-snap, .pg-curl').forEach((s) => s.remove());
    pages.style.transition = '';
    ch = -1;
    build(Math.max(0, Math.min(ci, chapters.length - 1)));
    page = p > 0 ? pageOfPara(p) : 0;
    place();
    report(p > 0 ? p : -1);
  }

  /**
   * Переход к месту внутри абзаца (результат поиска): абзац может занимать несколько страниц,
   * поэтому страницу определяем по положению найденного фрагмента. getRange(el) → Range или null.
   */
  function revealAt(ci, p, getRange) {
    jumpTo(ci, p);
    const el = pages.querySelector(`p[data-p="${Number(p)}"]`);
    const rect = (el && getRange?.(el))?.getClientRects()[0];
    if (!rect) return;
    const x = rect.left - pages.getBoundingClientRect().left;
    const pg = Math.max(0, Math.min(pageCount - 1, Math.floor((x + 2) / stride)));
    if (pg !== page) { page = pg; place(); report(); }
  }

  requestAnimationFrame(() => {
    lastW = stage.clientWidth; lastH = stage.clientHeight;
    jumpTo(start.ch, start.p);
    ro.observe(stage);
    document.fonts?.ready?.then(() => { if (stage.isConnected && !busy) relayout(); });
  });

  return {
    kind: 'paged',
    jumpTo,
    revealAt,
    /** Абзацы на текущей странице: от того, что идёт с её верха, до последнего, который на ней начинается */
    pageRange() {
      const from = paraAtPage(page);
      let to = lefts.length - 1;
      if (page < pageCount - 1) { to = paraAtPage(page + 1); if ((lefts[to] || 0) >= (page + 1) * stride - 2) to -= 1; }
      return { ch, from, to: Math.max(from, to) };
    },
    /** Отрисованные абзацы: [элемент, глава, номер абзаца] */
    paras: () => [...pages.querySelectorAll('p[data-p]')].map((el) => [el, ch, Number(el.dataset.p)]),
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
