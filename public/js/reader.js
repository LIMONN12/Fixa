import { h, icon, sheet, debounce, haptic } from './ui.js';
import { mirrorPos, applyMirror } from './positions.js';
import { pushProgress } from './cloud.js';
import { t, nf } from './i18n.js';
import { bionicFragment, splitWords, mergeTokens, INVISIBLE, countWords } from './bionic.js';
import { settings, setSetting, onSettings } from './settings.js';
import { getDoc, getContent, putDoc } from './db.js';
import { openFlow } from './flow.js';
import { appearanceSheet } from './appearance.js';
import { createPager } from './pager.js';
import { startSession, bookFinished } from './stats.js';

/**
 * Читалка. Два режима: постраничный (сдвиг / перелистывание страницы, как в Apple Books)
 * и лента (непрерывная прокрутка). Позиция хранится как {глава, абзац}.
 */
export async function renderReader(root, id, ctx) {
  const doc = await getDoc(id);
  const content = doc && await getContent(id);
  if (!doc || !content || doc.deletedAt) { ctx.go('#/'); return () => {}; }
  // Быстрая копия места чтения могла оказаться свежее базы (приложение закрыли сразу после перелистывания)
  applyMirror(doc);

  const chapters = content.chapters;
  const offsets = [];
  let total = 0;
  for (const c of chapters) { offsets.push(total); total += c.paras.length; }

  doc.lastOpenedAt = Date.now();
  putDoc(doc);

  // ----- Каркас -----
  const progressFill = h('div', { class: 'progress-fill' });
  const timeLeft = h('span', { class: 'rd-time' });
  const scrollBtn = h('button', { class: 'icon-btn', 'aria-label': t('autoscroll'), 'aria-pressed': 'false', hidden: settings.pageTurn !== 'scroll', onClick: () => layout?.autoscroll?.toggle() }, icon('scroll'));
  const bionicBtn = h('button', { class: 'icon-btn', 'aria-label': t('bionic'), 'aria-pressed': String(settings.bionic), onClick: () => { setSetting('bionic', !settings.bionic); haptic(); } }, icon('bold'));
  const bar = h('header', { class: 'rd-bar' },
    h('button', { class: 'icon-btn', 'aria-label': t('back'), onClick: () => ctx.go('#/') }, icon('back')),
    h('div', { class: 'rd-title' }, h('strong', { text: doc.title }), timeLeft),
    h('div', { class: 'rd-actions' },
      bionicBtn,
      scrollBtn,
      h('button', { class: 'icon-btn', 'aria-label': t('flow'), onClick: startFlow }, icon('play')),
      chapters.length > 1 ? h('button', { class: 'icon-btn', 'aria-label': t('chapters'), onClick: showChapters }, icon('list')) : null,
      h('button', { class: 'icon-btn', 'aria-label': t('appearance'), onClick: () => appearanceSheet(ctx) }, icon('textsize'))),
    h('div', { class: 'progress' }, progressFill));
  const body = h('div', { class: 'rd-body' });
  const foot = h('footer', { class: 'rd-foot' }, h('span', { class: 'rd-foot-ch' }), h('span', { class: 'rd-foot-page' }));
  const dimmer = h('div', { class: 'rd-dimmer', 'aria-hidden': 'true' });
  // Панель автопрокрутки: скорость в словах в минуту, касание экрана ставит на паузу
  const asSpeed = h('span', { class: 'as-speed' });
  const paintSpeed = () => { asSpeed.textContent = t('wpmN', { n: nf(settings.scrollWpm) }); };
  let idleT = 0;
  const wake = () => { asPill.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => asPill.classList.add('idle'), 3000); };
  const speedStep = (d) => { setSetting('scrollWpm', Math.max(60, Math.min(800, settings.scrollWpm + d))); paintSpeed(); haptic(); wake(); };
  const asPill = h('div', { class: 'as-pill', hidden: true, role: 'toolbar', 'aria-label': t('autoscroll') },
    h('button', { class: 'as-btn', 'aria-label': t('slower'), onClick: () => speedStep(-20) }, icon('minus', 18)),
    asSpeed,
    h('button', { class: 'as-btn', 'aria-label': t('faster'), onClick: () => speedStep(20) }, icon('plus', 18)),
    h('button', { class: 'as-btn as-stop', 'aria-label': t('stopAutoscroll'), onClick: () => layout?.autoscroll?.stop() }, icon('pause', 18)));
  const onAuto = (running) => {
    scrollBtn.setAttribute('aria-pressed', String(running));
    asPill.hidden = !running;
    if (running) {
      paintSpeed(); wake();
      setTimeout(() => { if (layout?.autoscroll?.running) view.classList.add('immersive'); }, 1200);
    } else {
      clearTimeout(idleT);
      view.classList.remove('immersive'); // после остановки снова видна панель
    }
  };
  const view = h('div', { class: 'reader-view' }, body, foot, bar, asPill, dimmer);
  view.addEventListener('pointerdown', () => { if (!asPill.hidden) wake(); }, { passive: true });
  root.replaceChildren(view);

  // Язык текста нужен браузеру для правильных переносов слов
  const sample = chapters.slice(0, 3).flatMap((c) => c.paras.slice(0, 20)).join(' ').slice(0, 4000);
  const docLang = /[іїєґ]/i.test(sample) ? 'uk' : /[а-яё]/i.test(sample) ? 'ru' : /[a-z]/i.test(sample) ? 'en' : '';
  const renderPara = (text) => bionicFragment(text, settings.fixation, settings.bionic);
  let pos = { ch: Math.min(doc.pos?.ch || 0, chapters.length - 1), p: doc.pos?.p || 0 };

  const save = debounce(() => putDoc(doc), 500);
  // Мгновенная копия места в localStorage (не чаще 4 раз в секунду) и сохранение при сворачивании
  let mirrorT = 0;
  const mirrorSoon = () => { if (!mirrorT) mirrorT = setTimeout(() => { mirrorT = 0; mirrorPos(doc); }, 250); };
  const flush = () => {
    clearTimeout(mirrorT); mirrorT = 0;
    mirrorPos(doc);
    putDoc(doc).catch(() => {});
    if (doc.cloudId) pushProgress([doc], { keepalive: true }).catch(() => {});
  };
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pagehide', flush);
  // Учёт чтения: время + прочитанные слова (по продвижению вперёд, без скачков по оглавлению).
  // Во время автопрокрутки человек не касается экрана, но читает — время идёт.
  const session = startSession({ always: () => !!layout?.autoscroll?.running });
  let lastProgress = null;
  let skipDelta = false;
  function countProgress() {
    if (lastProgress !== null && !skipDelta) {
      const words = (doc.progress - lastProgress) * doc.wordCount;
      if (words > 0 && words < 2500) session.words(words);
    }
    skipDelta = false;
    lastProgress = doc.progress;
  }
  function setPos(ch, p, pageInfo) {
    pos = { ch, p };
    const g = (offsets[ch] || 0) + p;
    doc.pos = { ch, p };
    doc.posAt = Date.now();
    doc.progress = total > 1 ? Math.min(1, g / (total - 1)) : 1;
    if (pageInfo?.atEnd && ch === chapters.length - 1) doc.progress = 1;
    progressFill.style.transform = `scaleX(${doc.progress})`;
    const mins = Math.max(1, Math.ceil((doc.wordCount * (1 - doc.progress)) / settings.wpm));
    timeLeft.textContent = t('minLeft', { n: nf(mins) });
    foot.firstChild.textContent = chapters.length > 1 ? chapters[ch].title : '';
    foot.lastChild.textContent = pageInfo ? t('pageOf', { a: pageInfo.page + 1, b: pageInfo.pages }) : Math.round(doc.progress * 100) + '%';
    countProgress();
    save();
    mirrorSoon();
    if (doc.progress >= 1) finished();
  }

  let didFinish = !!doc.finishedAt;
  function finished() {
    if (didFinish) return;
    didFinish = true;
    doc.finishedAt = Date.now();
    putDoc(doc);
    bookFinished(doc);
    ctx.supportReminder?.('finish');
  }

  const toggleChrome = () => view.classList.toggle('immersive');

  // ----- Режимы -----
  let layout = null;
  function mountLayout() {
    layout?.destroy();
    body.replaceChildren();
    view.classList.toggle('paged', settings.pageTurn !== 'scroll');
    scrollBtn.hidden = settings.pageTurn !== 'scroll';
    onAuto(false);
    layout = settings.pageTurn === 'scroll'
      ? createScroller(body, { doc, chapters, renderPara, setPos, toggleChrome, start: pos, docLang, onAuto })
      : createPager(body, { doc, chapters, renderPara, setPos, toggleChrome, start: pos, docLang, mode: () => settings.pageTurn, onTurned: () => session.page() });
  }
  mountLayout();

  const relayout = debounce(() => layout.relayout(), 120);
  const off = onSettings((key) => {
    if (key === 'pageTurn') { mountLayout(); return; }
    if (key === 'bionic') bionicBtn.setAttribute('aria-pressed', String(settings.bionic));
    if (key === 'wpm' || key === 'theme' || key === 'brightness') { if (key === 'wpm') setPos(pos.ch, pos.p); return; }
    // dimRest меняет только цвет (CSS-переменная) — перераскладка не нужна
    if (['fixation', 'bionic', 'fontSize', 'lineHeight', 'font', 'letterSpacing', 'wordSpacing', 'paraSpacing', 'align', 'hyphens', 'margins', 'weight', '*'].includes(key)) {
      if (key === '*' && (settings.pageTurn === 'scroll') !== (layout.kind === 'scroll')) { mountLayout(); return; }
      relayout();
    }
  });

  // ----- Flow и главы -----
  let flowCtl = null;
  function startFlow() {
    session.pause(true); // время во Flow считает сам Flow
    const { ch, p } = pos;
    const words = [], map = [], ends = new Set();
    for (let ci = ch; ci < chapters.length; ci++) {
      const paras = chapters[ci].paras;
      for (let pi = ci === ch ? p : 0; pi < paras.length; pi++) {
        for (const w of mergeTokens(splitWords(paras[pi].replace(INVISIBLE, '')))) { words.push(w); map.push(ci * 1e6 + pi); }
        if (words.length) ends.add(words.length - 1);
      }
      if (words.length > 300000) break;
    }
    flowCtl = openFlow(words, (i) => {
      flowCtl = null;
      const code = map[Math.min(i, map.length - 1)];
      skipDelta = true; // слова из Flow уже посчитаны там
      session.pause(false);
      if (code !== undefined) layout.jumpTo(Math.floor(code / 1e6), code % 1e6);
    }, { ends }) || null;
    if (!flowCtl) session.pause(false);
  }

  function showChapters() {
    const list = h('div', { class: 'chapter-list' }, chapters.map((c, i) =>
      h('button', { class: 'chapter-item' + (i === pos.ch ? ' current' : ''), onClick: () => { s.close(); layout.jumpTo(i, 0); } },
        h('span', { class: 'chapter-num', text: String(i + 1) }), h('span', { text: c.title || String(i + 1) }))));
    const s = sheet(h('div', {}, h('h3', { class: 'sheet-title', text: t('chapters') }), list), { tall: true });
    requestAnimationFrame(() => list.querySelector('.current')?.scrollIntoView({ block: 'center' }));
  }

  const onKey = (e) => {
    if (document.querySelector('dialog[open]') || document.querySelector('.flow')) return;
    if (e.key === 'Escape') { ctx.go('#/'); return; }
    // Пробел/Enter на кнопке панели не должен ещё и листать страницу
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('button, input, select, textarea, a')) return;
    layout.onKey?.(e);
  };
  document.addEventListener('keydown', onKey);

  return () => {
    // Ушли из книги (жест «назад», ссылка) при открытом Flow — закрываем его и сохраняем место
    if (flowCtl) { try { flowCtl.close(); } catch {} }
    session.stop();
    off(); layout?.destroy();
    clearTimeout(idleT);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    removeEventListener('pagehide', flush);
    flush();
  };
}

/** Режим «Лента»: непрерывная прокрутка с подгрузкой глав */
function createScroller(body, { doc, chapters, renderPara, setPos, toggleChrome, start, docLang, onAuto }) {
  const article = h('article', { class: 'rd-text', lang: docLang || null });
  const scroller = h('main', { class: 'reader', tabindex: '-1' }, article);
  body.append(scroller);
  const rendered = [];
  const prevBtn = h('button', { class: 'chip rd-prev', onClick: () => prependChapter(rendered[0].ch - 1) }, '↑ ' + t('prevChapter'));
  const sentinel = h('div', { class: 'rd-end' });
  article.append(prevBtn, sentinel);

  function chapterEl(ci) {
    const c = chapters[ci];
    const sec = h('section', { class: 'rd-chapter', dataset: { ch: ci } });
    sec.append(h(ci === 0 ? 'h1' : 'h2', { text: chapters.length === 1 ? doc.title : c.title }));
    if (ci === 0 && doc.author) sec.append(h('p', { class: 'rd-author', text: doc.author }));
    c.paras.forEach((p, pi) => { const el = h('p', { dataset: { p: pi, ch: ci } }); el.append(renderPara(p)); sec.append(el); });
    return sec;
  }

  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
    let top = null, topY = Infinity;
    for (const el of visible) {
      if (!el.isConnected) { visible.delete(el); continue; }
      const y = el.getBoundingClientRect().top;
      if (y < topY) { topY = y; top = el; }
    }
    if (top) { topCh = Number(top.dataset.ch); setPos(topCh, Number(top.dataset.p)); }
  }, { root: scroller, rootMargin: '-60px 0px -60% 0px' });
  let topCh = start.ch;
  const observe = (sec) => sec.querySelectorAll('p[data-p]').forEach((p) => io.observe(p));
  const unobserve = (sec) => sec.querySelectorAll('p[data-p]').forEach((p) => { io.unobserve(p); visible.delete(p); });

  function appendChapter(ci) {
    if (ci >= chapters.length || rendered.some((r) => r.ch === ci)) return;
    const el = chapterEl(ci);
    article.insertBefore(el, sentinel);
    rendered.push({ ch: ci, el });
    observe(el);
    if (rendered.length > 4) {
      const first = rendered.shift();
      const hgt = first.el.offsetHeight;
      unobserve(first.el); first.el.remove();
      scroller.scrollTop -= hgt;
      if (auto) auto.pos -= hgt;
      prevBtn.hidden = rendered[0].ch === 0;
    }
  }
  function prependChapter(ci) {
    if (ci < 0 || rendered.some((r) => r.ch === ci)) return;
    const el = chapterEl(ci);
    const before = scroller.scrollHeight;
    article.insertBefore(el, rendered[0].el);
    scroller.scrollTop += scroller.scrollHeight - before;
    if (auto) auto.pos += scroller.scrollHeight - before;
    rendered.unshift({ ch: ci, el });
    observe(el);
    prevBtn.hidden = ci === 0;
  }
  function jumpTo(ch, p = 0) {
    rendered.splice(0).forEach((r) => { unobserve(r.el); r.el.remove(); });
    const el = chapterEl(ch);
    article.insertBefore(el, sentinel);
    rendered.push({ ch, el });
    observe(el);
    prevBtn.hidden = ch === 0;
    const target = el.querySelector(`p[data-p="${Number(p)}"]`);
    requestAnimationFrame(() => {
      scroller.scrollTop = target && p > 0 ? target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 90 : 0;
      if (auto) auto.pos = scroller.scrollTop;
    });
    setPos(ch, p);
  }
  const endIo = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    const last = rendered[rendered.length - 1]?.ch ?? -1;
    if (last + 1 < chapters.length) appendChapter(last + 1);
    else setPos(chapters.length - 1, chapters[chapters.length - 1].paras.length - 1, { atEnd: true, page: 0, pages: 1 });
  }, { root: scroller, rootMargin: '0px 0px 300px 0px' });
  endIo.observe(sentinel);

  scroller.addEventListener('click', (e) => {
    if (e.target.closest('button,a') || getSelection()?.toString()) return;
    toggleChrome();
  });

  let cur = start;
  const unsub = (fn) => fn;
  jumpTo(start.ch, start.p);
  scroller.focus({ preventScroll: true });

  // ----- Автопрокрутка -----
  // Скорость задаётся в словах в минуту и пересчитывается в пиксели по плотности текста текущей главы,
  // поэтому она не зависит от шрифта и полей. Позиция копится с дробной частью — движение плавное.
  const density = new WeakMap();
  function wordsPerPx() {
    const sec = (rendered.find((r) => r.ch === topCh) || rendered[0])?.el;
    if (!sec) return 0.25;
    let d = density.get(sec);
    if (!d) {
      let words = 0;
      sec.querySelectorAll('p[data-p]').forEach((el) => { words += countWords(el.textContent); });
      d = words / Math.max(1, sec.offsetHeight);
      if (d > 0) density.set(sec, d);
    }
    return Math.min(2, Math.max(0.02, d || 0.25));
  }
  let auto = null;
  function startAuto() {
    if (auto) return;
    const a = { pos: scroller.scrollTop, last: 0, userUntil: 0, touching: false, raf: 0 };
    const markUser = () => { a.userUntil = performance.now() + 900; };
    const onScroll = () => { if (Math.abs(scroller.scrollTop - a.pos) > 1.5) { markUser(); a.pos = scroller.scrollTop; } };
    const down = () => { a.touching = true; };
    const up = () => { if (a.touching) { a.touching = false; markUser(); a.pos = scroller.scrollTop; } };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('pointerdown', down, { passive: true });
    scroller.addEventListener('wheel', markUser, { passive: true });
    scroller.addEventListener('touchmove', markUser, { passive: true });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    a.off = () => {
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('pointerdown', down);
      scroller.removeEventListener('wheel', markUser);
      scroller.removeEventListener('touchmove', markUser);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
    const step = (ts) => {
      if (auto !== a) return;
      const dt = a.last ? Math.min(100, ts - a.last) : 16;
      a.last = ts;
      const hold = a.touching || ts < a.userUntil || document.hidden || document.querySelector('dialog[open], .flow');
      if (hold) a.pos = scroller.scrollTop;
      else {
        const max = scroller.scrollHeight - scroller.clientHeight;
        a.pos = Math.min(max, a.pos + (settings.scrollWpm / 60 / wordsPerPx()) * (dt / 1000));
        scroller.scrollTop = a.pos;
        const lastCh = rendered[rendered.length - 1]?.ch;
        if (a.pos >= max - 1 && lastCh === chapters.length - 1) { stopAuto(); return; }
      }
      a.raf = requestAnimationFrame(step);
    };
    auto = a;
    a.raf = requestAnimationFrame(step);
    onAuto?.(true);
  }
  function stopAuto() {
    if (!auto) return;
    cancelAnimationFrame(auto.raf);
    auto.off();
    auto = null;
    onAuto?.(false);
  }
  const autoscroll = {
    get running() { return !!auto; },
    start: startAuto,
    stop: stopAuto,
    toggle() { if (auto) stopAuto(); else startAuto(); },
  };

  return {
    kind: 'scroll',
    autoscroll,
    jumpTo,
    relayout() {
      // Перерисовка с сохранением абзаца
      const top = [...visible].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
      if (top) cur = { ch: Number(top.dataset.ch), p: Number(top.dataset.p) };
      jumpTo(cur.ch, cur.p);
    },
    onKey(e) {
      if (e.key === ' ' || e.key === 'PageDown' || e.key === 'ArrowDown') { e.preventDefault(); scroller.scrollBy({ top: (e.shiftKey ? -1 : 1) * scroller.clientHeight * 0.85, behavior: 'smooth' }); }
      else if (e.key === 'PageUp' || e.key === 'ArrowUp') { e.preventDefault(); scroller.scrollBy({ top: -scroller.clientHeight * 0.85, behavior: 'smooth' }); }
    },
    destroy() { stopAuto(); io.disconnect(); endIo.disconnect(); unsub(); },
  };
}
