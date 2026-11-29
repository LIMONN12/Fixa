import { h, icon, sheet, debounce, haptic } from './ui.js';
import { t, nf } from './i18n.js';
import { bionicFragment, splitWords } from './bionic.js';
import { settings, setSetting, onSettings } from './settings.js';
import { getDoc, getContent, putDoc } from './db.js';
import { isPro } from './license.js';
import { openFlow } from './flow.js';
import { appearanceSheet } from './appearance.js';

/**
 * Читалка: рендерит главы по мере прокрутки, запоминает позицию,
 * пересчитывает выделение при изменении настроек.
 */
export async function renderReader(root, id, ctx) {
  const doc = await getDoc(id);
  const content = doc && await getContent(id);
  if (!doc || !content) { ctx.go('#/'); return () => {}; }

  const chapters = content.chapters;
  const offsets = []; // глобальный индекс первого абзаца каждой главы
  let total = 0;
  for (const c of chapters) { offsets.push(total); total += c.paras.length; }

  doc.lastOpenedAt = Date.now();
  putDoc(doc);

  const progressBar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const timeLeft = h('span', { class: 'rd-time' });
  const titleEl = h('div', { class: 'rd-title' }, h('strong', { text: doc.title }), timeLeft);
  const bionicBtn = h('button', { class: 'icon-btn', 'aria-label': t('bionic'), 'aria-pressed': String(settings.bionic), onClick: () => { setSetting('bionic', !settings.bionic); haptic(); } }, icon('bold'));
  const flowBtn = h('button', { class: 'icon-btn', 'aria-label': t('flow'), onClick: startFlow }, icon('play'));
  const chaptersBtn = chapters.length > 1 ? h('button', { class: 'icon-btn', 'aria-label': t('chapters'), onClick: showChapters }, icon('list')) : null;
  const aaBtn = h('button', { class: 'icon-btn', 'aria-label': t('appearance'), onClick: () => appearanceSheet(ctx) }, icon('textsize'));
  const bar = h('header', { class: 'rd-bar' },
    h('button', { class: 'icon-btn', 'aria-label': t('back'), onClick: () => ctx.go('#/') }, icon('back')),
    titleEl, h('div', { class: 'rd-actions' }, bionicBtn, flowBtn, chaptersBtn, aaBtn));
  const article = h('article', { class: 'rd-text' });
  const scroller = h('main', { class: 'reader', tabindex: '-1' }, article);
  const view = h('div', { class: 'reader-view' }, bar, progressBar, scroller);
  root.replaceChildren(view);

  // ----- Рендер глав -----
  const rendered = []; // [{ch, el}]
  let currentPos = { ch: Math.min(doc.pos?.ch || 0, chapters.length - 1), p: doc.pos?.p || 0 };

  function renderPara(text) {
    return bionicFragment(text, settings.fixation, settings.bionic);
  }

  function chapterEl(ci) {
    const c = chapters[ci];
    const sec = h('section', { class: 'rd-chapter', dataset: { ch: ci } });
    if (chapters.length > 1 || ci === 0) sec.append(h(ci === 0 ? 'h1' : 'h2', { text: ci === 0 && chapters.length === 1 ? doc.title : c.title }));
    if (ci === 0 && doc.author) sec.append(h('p', { class: 'rd-author', text: doc.author }));
    c.paras.forEach((p, pi) => {
      const el = h('p', { dataset: { p: pi, ch: ci } });
      el.append(renderPara(p));
      sec.append(el);
    });
    return sec;
  }

  function appendChapter(ci) {
    if (ci >= chapters.length || rendered.some((r) => r.ch === ci)) return;
    const el = chapterEl(ci);
    article.insertBefore(el, sentinel);
    rendered.push({ ch: ci, el });
    observeParas(el);
    // Держим в DOM не больше 4 глав, чтобы большие книги не тормозили
    if (rendered.length > 4) {
      const first = rendered.shift();
      const hgt = first.el.offsetHeight;
      unobserve(first.el);
      first.el.remove();
      scroller.scrollTop -= hgt;
      prevBtn.hidden = rendered[0].ch === 0;
    }
  }

  function prependChapter(ci) {
    if (ci < 0 || rendered.some((r) => r.ch === ci)) return;
    const el = chapterEl(ci);
    const before = scroller.scrollHeight;
    article.insertBefore(el, rendered[0].el);
    scroller.scrollTop += scroller.scrollHeight - before;
    rendered.unshift({ ch: ci, el });
    observeParas(el);
    prevBtn.hidden = ci === 0;
  }

  const prevBtn = h('button', { class: 'chip rd-prev', onClick: () => prependChapter(rendered[0].ch - 1) }, '↑ ' + t('prevChapter'));
  const sentinel = h('div', { class: 'rd-end' });
  article.append(prevBtn, sentinel);

  function jumpTo(ch, p = 0) {
    rendered.splice(0).forEach((r) => { unobserve(r.el); r.el.remove(); });
    const el = chapterEl(ch);
    article.insertBefore(el, sentinel);
    rendered.push({ ch, el });
    observeParas(el);
    prevBtn.hidden = ch === 0;
    const target = el.querySelector(`p[data-p="${Number(p)}"]`);
    requestAnimationFrame(() => {
      if (target && p > 0) scroller.scrollTop = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 70;
      else scroller.scrollTop = 0;
    });
    setPos(ch, p);
  }

  // ----- Позиция чтения -----
  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
    let top = null, topY = Infinity;
    for (const el of visible) {
      if (!el.isConnected) { visible.delete(el); continue; }
      const y = el.getBoundingClientRect().top;
      if (y < topY) { topY = y; top = el; }
    }
    if (top) setPos(Number(top.dataset.ch), Number(top.dataset.p));
  }, { root: scroller, rootMargin: '-60px 0px -60% 0px' });

  function observeParas(sec) { sec.querySelectorAll('p[data-p]').forEach((p) => io.observe(p)); }
  function unobserve(sec) { sec.querySelectorAll('p[data-p]').forEach((p) => { io.unobserve(p); visible.delete(p); }); }

  const endIo = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    const last = rendered[rendered.length - 1]?.ch ?? -1;
    if (last + 1 < chapters.length) appendChapter(last + 1);
    else finished();
  }, { root: scroller, rootMargin: '0px 0px 600px 0px' });
  endIo.observe(sentinel);

  const save = debounce(() => putDoc(doc), 600);
  function setPos(ch, p) {
    currentPos = { ch, p };
    const g = (offsets[ch] || 0) + p;
    doc.pos = { ch, p };
    doc.progress = total > 1 ? Math.min(1, g / (total - 1)) : 1;
    progressBar.firstChild.style.transform = `scaleX(${doc.progress})`;
    timeLeft.textContent = t('minLeft', { n: nf(Math.max(1, Math.ceil((doc.wordCount * (1 - doc.progress)) / settings.wpm))) });
    save();
  }

  let didFinish = false;
  function finished() {
    if (didFinish) return;
    didFinish = true;
    sentinel.replaceChildren(h('div', { class: 'rd-finish' },
      h('div', { class: 'rd-finish-badge' }, icon('check', 28)),
      h('strong', { text: t('words', { n: nf(doc.wordCount) }) }),
      h('span', { text: t('niceReading') })));
    doc.progress = 1;
    doc.finishedAt = Date.now();
    putDoc(doc);
  }

  // ----- Кнопки -----
  function startFlow() {
    if (!isPro()) return ctx.paywall({ feature: t('flow') });
    const { ch, p } = currentPos;
    const words = [];
    const map = []; // индекс слова → [ch, p]
    for (let ci = ch; ci < chapters.length; ci++) {
      const paras = chapters[ci].paras;
      for (let pi = ci === ch ? p : 0; pi < paras.length; pi++) {
        for (const w of splitWords(paras[pi])) { words.push(w); map.push(ci * 1e6 + pi); }
      }
      if (words.length > 300000) break;
    }
    openFlow(words, (i) => {
      const code = map[Math.min(i, map.length - 1)];
      if (code !== undefined) jumpTo(Math.floor(code / 1e6), code % 1e6);
    });
  }

  function showChapters() {
    const list = h('div', { class: 'chapter-list' }, chapters.map((c, i) =>
      h('button', { class: 'chapter-item' + (i === currentPos.ch ? ' current' : ''), onClick: () => { s.close(); jumpTo(i, 0); } },
        h('span', { class: 'chapter-num', text: String(i + 1) }), h('span', { text: c.title || String(i + 1) }))));
    const s = sheet(h('div', {}, h('h3', { class: 'sheet-title', text: t('chapters') }), list), { tall: true });
    requestAnimationFrame(() => list.querySelector('.current')?.scrollIntoView({ block: 'center' }));
  }

  // Тап по тексту прячет панели (как в iOS-версии)
  scroller.addEventListener('click', (e) => {
    if (e.target.closest('button,a') || getSelection()?.toString()) return;
    view.classList.toggle('immersive');
  });

  // Пересчёт выделения при изменении настроек
  const rerender = debounce(() => {
    for (const r of rendered) {
      r.el.querySelectorAll('p[data-p]').forEach((el) => {
        el.replaceChildren(renderPara(chapters[r.ch].paras[Number(el.dataset.p)]));
      });
    }
  }, 120);
  const off = onSettings((key) => {
    if (key === 'fixation' || key === 'bionic') rerender();
    if (key === 'bionic') bionicBtn.setAttribute('aria-pressed', String(settings.bionic));
    if (key === 'wpm') setPos(currentPos.ch, currentPos.p);
  });

  // Клавиатура на компьютере
  const onKey = (e) => {
    if (document.querySelector('dialog[open]') || document.querySelector('.flow')) return;
    if (e.key === 'Escape') ctx.go('#/');
    if (e.key === ' ' && e.shiftKey) { e.preventDefault(); scroller.scrollBy({ top: -scroller.clientHeight * 0.85, behavior: 'smooth' }); }
    else if (e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); scroller.scrollBy({ top: scroller.clientHeight * 0.85, behavior: 'smooth' }); }
  };
  document.addEventListener('keydown', onKey);

  jumpTo(currentPos.ch, currentPos.p);
  scroller.focus({ preventScroll: true });

  return () => {
    off(); io.disconnect(); endIo.disconnect();
    document.removeEventListener('keydown', onKey);
    putDoc(doc);
  };
}
