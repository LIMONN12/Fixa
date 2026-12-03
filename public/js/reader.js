import { h, icon, sheet, debounce, haptic, toast } from './ui.js';
import { mirrorPos, applyMirror } from './positions.js';
import { pushProgress } from './cloud.js';
import { t, nf, lang, fmtDuration } from './i18n.js';
import { bionicFragment, splitWords, mergeTokens, INVISIBLE, countWords } from './bionic.js';
import { settings, setSetting, onSettings } from './settings.js';
import { getDoc, getContent, putDoc } from './db.js';
import { openFlow } from './flow.js';
import { appearanceSheet } from './appearance.js';
import { createPager, controlAt } from './pager.js';
import { startSession } from './stats.js';
import { recordCompletion, coverForward, freshWord, creditReading, startPass } from './journey.js';
import { detectLang } from './journey-rules.js';
import { searchBook, snippet, rangesIn, paraHas, cleanPara, MAX_HITS } from './booksearch.js';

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
  const bar = h('header', { class: 'rd-bar' + (chapters.length > 1 ? ' has-ch' : '') },
    h('button', { class: 'icon-btn', 'aria-label': t('back'), onClick: () => ctx.go('#/') }, icon('back')),
    h('div', { class: 'rd-title' }, h('strong', { text: doc.title }), timeLeft),
    h('div', { class: 'rd-actions' },
      bionicBtn,
      scrollBtn,
      h('button', { class: 'icon-btn', 'aria-label': t('flow'), onClick: startFlow }, icon('play')),
      h('button', { class: 'icon-btn rd-search-btn', 'aria-label': t('searchBook'), onClick: () => showContents({ focus: true }) }, icon('search')),
      chapters.length > 1 ? h('button', { class: 'icon-btn', 'aria-label': t('chapters'), onClick: () => showContents() }, icon('list')) : null,
      h('button', { class: 'icon-btn', 'aria-label': t('appearance'), onClick: () => appearanceSheet(ctx) }, icon('textsize'))),
    h('div', { class: 'progress' }, progressFill));
  const body = h('div', { class: 'rd-body' });
  // Флажок закладки — в подвале: он виден и тогда, когда верхняя панель спрятана
  const markBtn = h('button', { class: 'rd-mark', 'aria-pressed': 'false', 'aria-label': t('bookmarkAdd'), onClick: () => toggleMark() }, icon('bookmark', 18));
  const footPage = h('span', { class: 'rd-foot-page' });
  // Цитата-картинка: выделенный текст (в режиме прокрутки) или абзац с текущей страницы
  const quoteBtn = h('button', { class: 'rd-quote', 'aria-label': t('quoteTitle'), onClick: () => openQuote() }, icon('quote', 18));
  const foot = h('footer', { class: 'rd-foot' }, h('span', { class: 'rd-foot-ch' }), h('span', { class: 'rd-foot-right' }, quoteBtn, markBtn, footPage));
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
  // Панель поиска: «3 из 17», к предыдущему и следующему совпадению, назад к месту чтения, закрыть
  const findCount = h('button', { class: 'find-count', 'aria-label': t('searchBook'), onClick: () => showContents() });
  const findPill = h('div', { class: 'find-pill', hidden: true, role: 'toolbar', 'aria-label': t('searchBook') },
    h('button', { class: 'as-btn', 'aria-label': t('findBack'), onClick: () => endFind(true) }, icon('undo', 18)),
    h('button', { class: 'as-btn', 'aria-label': t('findPrev'), onClick: () => stepFind(-1) }, icon('back', 18)),
    findCount,
    h('button', { class: 'as-btn find-next', 'aria-label': t('findNext'), onClick: () => stepFind(1) }, icon('back', 18)),
    h('button', { class: 'as-btn', 'aria-label': t('findClose'), onClick: () => endFind(false) }, icon('close', 18)));
  // «Вернуться»: после перехода по оглавлению, закладке или ползунку — одним нажатием туда, где читали
  const backPill = h('div', { class: 'back-pill', hidden: true },
    h('button', { class: 'back-go', onClick: () => goBack() }, icon('undo', 18), h('span', { text: t('backToPlace') })),
    h('button', { class: 'as-btn', 'aria-label': t('dismiss'), onClick: () => hideBack() }, icon('close', 18)));
  const view = h('div', { class: 'reader-view' }, body, foot, bar, asPill, findPill, backPill, dimmer);
  view.addEventListener('pointerdown', () => { if (!asPill.hidden) wake(); }, { passive: true });
  // iPhone: свайп от самого края экрана — это системный жест «Назад», и он закрывал книгу вместо того,
  // чтобы листать. Касание, начавшееся у края (не на кнопке), забираем себе — так Safari не начинает свой жест
  // (работает с iOS 13.4). Страница при этом листается как обычно: она слушает pointer-события.
  // В «Ленте» правый край не трогаем, чтобы там по-прежнему можно было прокручивать; левый — 24 px.
  view.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const x = e.touches[0].clientX;
    const left = x < 24, right = x > innerWidth - 24 && settings.pageTurn !== 'scroll';
    if (!left && !right) return;
    if (e.target.closest?.('button, a, input, select, textarea, label, [role="slider"], dialog')) return;
    e.preventDefault();
  }, { passive: false });
  root.replaceChildren(view);

  // Язык текста нужен браузеру для правильных переносов слов
  const sample = chapters.slice(0, 3).flatMap((c) => c.paras.slice(0, 20)).join(' ').slice(0, 4000);
  const docLang = /[іїєґ]/i.test(sample) ? 'uk' : /[а-яё]/i.test(sample) ? 'ru' : /[a-z]/i.test(sample) ? 'en' : '';
  // Язык книги для «Пути читателя» (если в файле не был указан)
  if (!doc.lang) doc.lang = detectLang(sample);
  const renderPara = (text) => bionicFragment(text, settings.fixation, settings.bionic);
  let pos = { ch: Math.min(doc.pos?.ch || 0, chapters.length - 1), p: doc.pos?.p || 0 };

  // Отложенное сохранение; после выхода из книги — только итоговое (flush), иначе устаревшая копия
  // книги может записаться поверх изменений из библиотеки (например, удаления в корзину)
  let saveT = 0, closed = false;
  const save = () => { if (closed) return; clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; putDoc(doc); }, 500); };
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
  // Быстрее ~900 слов в минуту (или вдвое быстрее своей скорости из настроек) люди не читают, а пролистывают
  // Засчитанные время и новые слова записываются и в саму книгу — для опыта за неё в «Пути читателя»
  const credit = (c) => { creditReading(doc, c); save(); };
  const session = startSession({ always: () => !!layout?.autoscroll?.running, maxWpm: () => Math.max(900, (settings.wpm || 250) * 2), onCount: credit });
  let lastProgress = null;
  let skipDelta = false;
  function countProgress() {
    if (lastProgress !== null && !skipDelta) {
      const words = (doc.progress - lastProgress) * doc.wordCount;
      // Сколько из пролистанного — впервые: перечитанное опыта не даёт
      if (words > 0 && words < 2500) session.words(words, coverForward(doc, lastProgress, doc.progress));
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
    footPage.textContent = pageInfo ? t('pageOf', { a: pageInfo.page + 1, b: pageInfo.pages }) : Math.round(doc.progress * 100) + '%';
    paintMark();
    countProgress();
    save();
    mirrorSoon();
    // Дочитанную книгу начали сначала — это, возможно, повторное прочтение (засчитаем, если прочитают заново)
    if (doc.finishedAt && didFinish && doc.progress < 0.03) { startPass(doc); didFinish = false; }
    // Прыжок в конец книги (поиск, оглавление) — ещё не «дочитал»
    if (doc.progress >= 1 && Date.now() - jumpedAt > 1500) finished();
  }

  let didFinish = !!doc.finishedAt && !doc.jr?.p;
  async function finished() {
    if (didFinish) return;
    didFinish = true;
    if (!doc.finishedAt) doc.finishedAt = Date.now(); // при перечитывании остаётся дата первого раза
    putDoc(doc);
    // «Книга прочитана»: опыт, уровень, новые достижения, оценка и жанр
    let res = null;
    try { res = await recordCompletion(doc); } catch (e) { console.warn(e); }
    const remind = () => ctx.supportReminder?.('finish');
    if (!res || !view.isConnected) { remind(); return; }
    import('./journey-ui.js').then((m) => m.completionSheet(res, ctx, remind)).catch(remind);
  }

  const toggleChrome = () => view.classList.toggle('immersive');

  // Состояние поиска по книге (объявлено до раскладки: она сообщает о каждой отрисовке)
  const canHighlight = typeof globalThis.Highlight === 'function' && !!globalThis.CSS?.highlights;
  let find = null;      // { q, hits, total, idx, origin }
  let lastQuery = '';
  let jumpedAt = 0;     // когда последний раз перешли по поиску или оглавлению

  // Закладки лежат в самой книге (и попадают в резервную копию): [{ ch, p, at, text }]
  const marks = () => (Array.isArray(doc.bookmarks) ? doc.bookmarks : (doc.bookmarks = []));
  const pageRange = () => layout?.pageRange?.() || { ch: pos.ch, from: pos.p, to: pos.p };
  async function openQuote() {
    const sel = getSelection();
    const picked = sel && !sel.isCollapsed && body.contains(sel.anchorNode) ? sel.toString().trim() : '';
    const m = await import('./quote.js');
    const meta = { title: doc.title, author: doc.author || '' };
    if (picked.length > 1) { sel.removeAllRanges(); return m.quoteSheet({ text: picked, ...meta }); }
    // Абзацы, которые сейчас на экране (в том числе продолжение абзаца с прошлой страницы)
    const paras = [];
    for (const [el, c, p] of layout?.paras?.() || []) {
      const seen = [...el.getClientRects()].some((r) => r.width > 1 && r.right > 4 && r.left < innerWidth - 4 && r.bottom > 40 && r.top < innerHeight - 40);
      const text = seen ? cleanPara(chapters[c]?.paras[p] || '').trim() : '';
      if (text.length > 1) paras.push(text);
    }
    if (paras.length === 1) m.quoteSheet({ text: paras[0], ...meta });
    else if (paras.length) m.pickQuote({ paras, ...meta });
  }
  const marksHere = () => { const r = pageRange(); return marks().filter((m) => m.ch === r.ch && m.p >= r.from && m.p <= r.to); };
  function paintMark() {
    const on = marksHere().length > 0;
    markBtn.setAttribute('aria-pressed', String(on));
    markBtn.setAttribute('aria-label', t(on ? 'bookmarkRemove' : 'bookmarkAdd'));
  }
  function toggleMark() {
    const here = marksHere();
    if (here.length) doc.bookmarks = marks().filter((m) => !here.includes(m));
    else {
      const r = pageRange();
      marks().push({ ch: r.ch, p: r.from, at: Date.now(), text: cleanPara(chapters[r.ch]?.paras[r.from] || '').slice(0, 160) });
      marks().sort((a, b) => a.ch - b.ch || a.p - b.p);
      if (marks().length > 300) marks().length = 300;
    }
    haptic(10);
    paintMark();
    markBtn.classList.remove('pop'); void markBtn.offsetWidth; markBtn.classList.add('pop');
    putDoc(doc).catch(() => {});
    toast(t(here.length ? 'bookmarkRemoved' : 'bookmarkAdded'), 1300);
  }

  let backTo = null, backTimer = 0, backTurns = 0;
  function hideBack() { backPill.hidden = true; backTo = null; clearTimeout(backTimer); }
  function showBack(origin) {
    if (find) return; // у поиска своя кнопка возврата
    if (!backTo) backTo = origin;
    backTurns = 0;
    backPill.hidden = false;
    clearTimeout(backTimer);
    backTimer = setTimeout(hideBack, 20000);
  }
  function goBack() {
    const o = backTo;
    hideBack();
    if (o) { skipDelta = true; jumpedAt = Date.now(); layout.jumpTo(o.ch, o.p); }
  }
  /** Переход в другое место книги с возможностью вернуться */
  function jumpWithBack(ch, p) {
    const origin = { ...pos };
    skipDelta = true;
    jumpedAt = Date.now();
    layout.jumpTo(ch, p);
    if (origin.ch !== ch || Math.abs(origin.p - p) > 2) showBack(origin);
  }

  // ----- Режимы -----
  let layout = null;
  function mountLayout() {
    layout?.destroy();
    body.replaceChildren();
    view.classList.toggle('paged', settings.pageTurn !== 'scroll');
    scrollBtn.hidden = settings.pageTurn !== 'scroll';
    onAuto(false);
    const onRendered = () => paintFind();
    layout = settings.pageTurn === 'scroll'
      ? createScroller(body, { doc, chapters, renderPara, setPos, toggleChrome, start: pos, docLang, onAuto, onRendered })
      : createPager(body, { doc, chapters, renderPara, setPos, toggleChrome, start: pos, docLang, mode: () => settings.pageTurn, onTurned: (dir) => { session.page(dir); if (backTo && ++backTurns >= 3) hideBack(); }, onRendered });
  }
  mountLayout();

  // Место чтения запоминаем в момент изменения настройки — до того, как текст перестроится:
  // после перестройки «верхний абзац» на экране уже другой, и место уезжало бы
  let anchorPos = null;
  const relayoutNow = debounce(() => { const at = anchorPos; anchorPos = null; layout.relayout(at); }, 120);
  const relayout = () => { if (!anchorPos) anchorPos = { ...pos }; relayoutNow(); };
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
    // Слова во Flow — тоже чтение книги: новые дают опыт, перечитанные нет
    const startW = Math.round(doc.progress * doc.wordCount);
    flowCtl = openFlow(words, (i) => {
      flowCtl = null;
      const code = map[Math.min(i, map.length - 1)];
      skipDelta = true; // слова из Flow уже посчитаны там
      session.pause(false);
      if (code !== undefined) layout.jumpTo(Math.floor(code / 1e6), code % 1e6);
    }, { ends, fresh: (i) => freshWord(doc, startW + i), onCount: credit }) || null;
    if (!flowCtl) session.pause(false);
  }

  // ----- Поиск по книге -----
  // Найденное подсвечивается через CSS Custom Highlight API: разметка абзацев не меняется,
  // поэтому раскладка страниц остаётся прежней. Где API нет — абзац коротко мигает.

  function paintFind() {
    if (!canHighlight) return;
    CSS.highlights.delete('fx-find');
    CSS.highlights.delete('fx-find-cur');
    if (!find || !layout?.paras) return;
    const all = new Highlight(), cur = new Highlight();
    const hit = find.hits[find.idx];
    for (const [el, ch, p] of layout.paras()) {
      if (!paraHas(chapters, ch, p, find.q)) continue;
      rangesIn(el, find.q).forEach((r, n) => (hit && ch === hit.ch && p === hit.p && n === hit.n ? cur : all).add(r));
    }
    cur.priority = 1;
    CSS.highlights.set('fx-find', all);
    CSS.highlights.set('fx-find-cur', cur);
  }

  function goHit(idx) {
    if (!find) return;
    find.idx = (idx + find.hits.length) % find.hits.length;
    const hit = find.hits[find.idx];
    skipDelta = true; // переход по результатам поиска — не «прочитанные слова»
    jumpedAt = Date.now();
    hideBack();
    layout.autoscroll?.stop();
    view.classList.remove('immersive');
    layout.revealAt(hit.ch, hit.p, (el) => rangesIn(el, find.q)[hit.n] || null);
    paintFind();
    if (!canHighlight) {
      requestAnimationFrame(() => {
        const el = layout.paras().find(([, ch, p]) => ch === hit.ch && p === hit.p)?.[0];
        if (el) { el.classList.remove('fx-flash'); void el.offsetWidth; el.classList.add('fx-flash'); }
      });
    }
    findCount.textContent = t('pageOf', { a: nf(find.idx + 1), b: nf(find.hits.length) + (find.total > find.hits.length ? '+' : '') });
    findPill.hidden = false;
    view.classList.add('finding');
  }
  const stepFind = (d) => { haptic(); goHit(find.idx + d); };

  /** Закрыть поиск; back — вернуться туда, где читали до поиска */
  function endFind(back) {
    if (!find) return;
    const origin = find.origin;
    find = null;
    findPill.hidden = true;
    view.classList.remove('finding');
    paintFind();
    if (back && origin) { skipDelta = true; jumpedAt = Date.now(); layout.jumpTo(origin.ch, origin.p); }
  }

  let chapterWords = null;
  /** Лист «Поиск и оглавление»: строка поиска, ползунок по книге, главы и закладки или найденные места */
  function showContents({ focus = false } = {}) {
    const input = h('input', { type: 'search', placeholder: t('searchBookPh'), 'aria-label': t('searchBook'), enterkeyhint: 'search', autocapitalize: 'none', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false' });
    input.value = find ? lastQuery : '';
    const out = h('div', { class: 'bs-out' });
    let res = null;
    const pick = (i) => {
      const origin = find?.origin || { ...pos };
      find = { q: res.q, hits: res.hits, total: res.total, idx: i, origin };
      s.close();
      goHit(i);
    };
    const go = (ch, p) => { s.close(); endFind(false); jumpWithBack(ch, p); };
    const pctOf = (ch, p) => (total > 1 ? Math.round((((offsets[ch] || 0) + p) / (total - 1)) * 100) : 0);
    // Сколько читать каждую главу — по числу слов и скорости из настроек (считается при первом открытии листа)
    chapterWords ||= chapters.map((c) => c.paras.reduce((n, para) => n + countWords(para), 0));
    const chapterList = () => h('div', { class: 'chapter-list' }, chapters.map((c, i) =>
      h('button', { class: 'chapter-item' + (i === pos.ch ? ' current' : '') + (i < pos.ch ? ' done' : ''), onClick: () => go(i, 0) },
        h('span', { class: 'chapter-num', text: String(i + 1) }), h('span', { class: 'chapter-name', text: c.title || String(i + 1) }),
        h('small', { class: 'chapter-time', text: fmtDuration(Math.max(60000, (chapterWords[i] / Math.max(60, settings.wpm)) * 60000)) }))));
    const marksList = () => (marks().length
      ? h('div', { class: 'bs-list' }, marks().map((m) => {
        const row = h('div', { class: 'bs-mark' },
          h('button', { class: 'bs-hit', onClick: () => go(m.ch, m.p) },
            h('span', { class: 'bs-text', text: m.text || '…' }),
            h('small', { class: 'muted', text: [chapters.length > 1 ? chapters[m.ch]?.title : '', pctOf(m.ch, m.p) + '%', new Date(m.at).toLocaleDateString(lang, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ') })),
          h('button', { class: 'icon-btn', 'aria-label': t('bookmarkRemove'), onClick: () => {
            doc.bookmarks = marks().filter((x) => x !== m);
            putDoc(doc).catch(() => {});
            paintMark(); row.remove(); paintTabs();
            if (!marks().length) paint();
          } }, icon('close', 18)));
        return row;
      }))
      : h('p', { class: 'muted center bs-hint', text: t('bookmarksEmpty') }));

    // Ползунок «Перейти»: по всей книге, с подписью «42% · название главы»
    const seek = h('input', { type: 'range', min: 0, max: Math.max(1, total - 1), step: 1, value: (offsets[pos.ch] || 0) + pos.p, 'aria-label': t('goTo') });
    const seekLabel = h('span', { class: 'bs-seek-label' });
    const locate = (gi) => { let ch = 0; while (ch < chapters.length - 1 && offsets[ch + 1] <= gi) ch++; return { ch, p: gi - offsets[ch] }; };
    const paintSeek = () => { const { ch, p } = locate(Number(seek.value)); seekLabel.textContent = pctOf(ch, p) + '%' + (chapters.length > 1 && chapters[ch].title ? ' · ' + chapters[ch].title : ''); };
    seek.addEventListener('input', paintSeek);
    seek.addEventListener('change', () => { const { ch, p } = locate(Number(seek.value)); go(ch, p); });
    const seekRow = h('label', { class: 'bs-seek', hidden: total < 3 }, h('span', { class: 'bs-seek-head' }, h('strong', { text: t('goTo') }), seekLabel), seek);
    paintSeek();

    let tab = chapters.length > 1 ? 'chapters' : 'marks';
    const tabs = h('div', { class: 'segmented', role: 'radiogroup', hidden: chapters.length < 2 });
    const paintTabs = () => tabs.replaceChildren(...[['chapters', t('chapters')], ['marks', t('bookmarks') + (marks().length ? ' · ' + marks().length : '')]].map(([k, label]) =>
      h('button', { role: 'radio', 'aria-checked': String(tab === k), onClick: () => { if (tab !== k) { tab = k; paintTabs(); paint(); } } }, label)));
    paintTabs();

    const title = h('h3', { class: 'sheet-title' });
    function paint() {
      lastQuery = input.value;
      res = searchBook(chapters, input.value);
      title.textContent = t(res || chapters.length < 2 ? 'searchBook' : 'chapters');
      seekRow.hidden = !!res || total < 3;
      tabs.hidden = !!res || chapters.length < 2;
      box.classList.toggle('browse', !res);
      if (!res) {
        out.replaceChildren(tab === 'chapters' ? chapterList() : chapters.length > 1 || marks().length ? marksList() : h('p', { class: 'muted center bs-hint', text: t('searchBookHint') + ' ' + t('bookmarksEmpty') }));
        requestAnimationFrame(() => out.querySelector('.current')?.scrollIntoView({ block: 'center' }));
        return;
      }
      if (!res.total) {
        out.replaceChildren(h('div', { class: 'bs-none' }, h('strong', { text: t('searchNothing') }), h('p', { class: 'muted', text: t('searchNothingText') })));
        return;
      }
      const qLen = res.q.length;
      const here = find && find.q === res.q ? find.idx : -1;
      out.replaceChildren(
        h('p', { class: 'muted small bs-count', text: t('foundN', { n: nf(res.total) }) + (res.total > res.hits.length ? ' · ' + t('foundFirst', { n: nf(MAX_HITS) }) : '') }),
        h('div', { class: 'bs-list' }, res.hits.map((hit, i) => {
          const sn = snippet(chapters, hit, qLen);
          const pct = total > 1 ? Math.round((((offsets[hit.ch] || 0) + hit.p) / (total - 1)) * 100) : 0;
          return h('button', { class: 'bs-hit' + (i === here ? ' current' : ''), onClick: () => pick(i) },
            h('span', { class: 'bs-text' }, sn.before, h('mark', { text: sn.match }), sn.after),
            h('small', { class: 'muted', text: (chapters.length > 1 && chapters[hit.ch].title ? chapters[hit.ch].title + ' · ' : '') + pct + '%' }));
        })));
      requestAnimationFrame(() => out.querySelector('.bs-hit.current')?.scrollIntoView({ block: 'center' }));
    }
    input.addEventListener('input', debounce(paint, 160));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      paint();
      if (!res?.total) return;
      // Enter — к первому совпадению от места чтения и дальше
      const next = res.hits.findIndex((x) => x.ch > pos.ch || (x.ch === pos.ch && x.p >= pos.p));
      pick(next < 0 ? 0 : next);
    });
    const box = h('div', { class: 'bs' }, title, h('label', { class: 'search' }, icon('search', 18), input), seekRow, tabs, out);
    const s = sheet(box, { tall: true, label: t('searchBook') });
    paint();
    // Фокус — сразу, внутри нажатия: иначе на iPhone не откроется клавиатура
    if (focus) input.focus();
  }

  // ----- Экран не гаснет, пока читают -----
  // Держим экран включённым, если за последние 5 минут листали или касались экрана, а также во время
  // автопрокрутки и Flow. Оставили телефон с открытой книгой — через 5 минут он погаснет как обычно.
  let screenLock = null, wakeBusy = false, lastActive = Date.now();
  const wantWake = () => document.visibilityState === 'visible' && (!!layout?.autoscroll?.running || !!flowCtl || Date.now() - lastActive < 5 * 60000);
  async function syncWake() {
    if (!('wakeLock' in navigator) || wakeBusy) return;
    if (!wantWake()) { if (screenLock) { screenLock.release().catch(() => {}); screenLock = null; } return; }
    if (screenLock) return;
    wakeBusy = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { if (screenLock === lock) screenLock = null; });
      screenLock = lock;
    } catch {}
    wakeBusy = false;
  }
  const active = () => { lastActive = Date.now(); if (!screenLock) syncWake(); };
  view.addEventListener('pointerdown', active, { passive: true });
  document.addEventListener('visibilitychange', syncWake);
  const wakeTimer = setInterval(syncWake, 30000);
  syncWake();

  const onKey = (e) => {
    active();
    if (document.querySelector('dialog[open]') || document.querySelector('.flow')) return;
    // Ctrl/⌘+F — поиск по книге вместо поиска браузера (он не видит текст за пределами страницы)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); showContents({ focus: true }); return; }
    if (e.key === 'Escape') { if (find) endFind(false); else ctx.go('#/'); return; }
    // Пробел/Enter на кнопке панели не должен ещё и листать страницу
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('button, input, select, textarea, a')) return;
    layout.onKey?.(e);
  };
  document.addEventListener('keydown', onKey);

  return () => {
    // Ушли из книги (жест «назад», ссылка) при открытом Flow — закрываем его и сохраняем место
    if (flowCtl) { try { flowCtl.close(); } catch {} }
    closed = true;
    session.stop(); // досчитает последние секунды в книгу — их запишет flush() ниже
    clearTimeout(saveT);
    clearInterval(wakeTimer); clearTimeout(backTimer);
    document.removeEventListener('visibilitychange', syncWake);
    screenLock?.release().catch(() => {}); screenLock = null;
    find = null; paintFind();
    off(); layout?.destroy();
    clearTimeout(idleT);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    removeEventListener('pagehide', flush);
    flush();
  };
}

/** Режим «Лента»: непрерывная прокрутка с подгрузкой глав */
function createScroller(body, { doc, chapters, renderPara, setPos, toggleChrome, start, docLang, onAuto, onRendered }) {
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
    // Абзац, от которого видна лишь последняя строчка у верхнего края, — уже прочитан
    const line = scroller.getBoundingClientRect().top + 84;
    for (const el of visible) {
      if (!el.isConnected) { visible.delete(el); continue; }
      const r = el.getBoundingClientRect();
      if (r.bottom < line && visible.size > 1) continue;
      if (r.top < topY) { topY = r.top; top = el; }
    }
    if (top) { topCh = Number(top.dataset.ch); last = { ch: topCh, p: Number(top.dataset.p) }; setPos(last.ch, last.p); }
  }, { root: scroller, rootMargin: '-60px 0px -60% 0px' });
  let topCh = start.ch, last = null;
  // Поворот экрана: текст переносится по-новому, а прокрутка в пикселях остаётся прежней — возвращаем абзац наверх.
  // ResizeObserver срабатывает раньше IntersectionObserver, поэтому last ещё указывает на прежний абзац.
  let lastW = scroller.clientWidth;
  const ro = new ResizeObserver(() => {
    const w = scroller.clientWidth;
    if (!w || Math.abs(w - lastW) < 2) return;
    lastW = w;
    if (!last || auto) return;
    const el = article.querySelector(`p[data-ch="${last.ch}"][data-p="${last.p}"]`);
    if (el) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 90;
  });
  ro.observe(scroller);
  const observe = (sec) => sec.querySelectorAll('p[data-p]').forEach((p) => io.observe(p));
  const unobserve = (sec) => sec.querySelectorAll('p[data-p]').forEach((p) => { io.unobserve(p); visible.delete(p); });

  function appendChapter(ci) {
    if (ci >= chapters.length || rendered.some((r) => r.ch === ci)) return;
    const el = chapterEl(ci);
    article.insertBefore(el, sentinel);
    rendered.push({ ch: ci, el });
    observe(el);
    onRendered?.();
    // Держим не больше 4 глав, но старую убираем, только если оставшихся хватает на несколько экранов
    // (короткие главы — обложка, посвящение — иначе исчезали бы раньше, чем дочитаны)
    while (rendered.length > 4 && rendered.slice(1).reduce((s, r) => s + r.el.offsetHeight, 0) > scroller.clientHeight * 3) {
      const first = rendered.shift();
      const hgt = first.el.offsetHeight;
      unobserve(first.el); first.el.remove();
      scroller.scrollTop -= hgt;
      if (auto) auto.pos -= hgt;
      prevBtn.hidden = rendered[0].ch === 0;
    }
  }
  // Подгрузка следующих глав, пока конец текста близко (ближе 300 px к низу экрана). Наблюдатель за концом
  // срабатывает, только когда конец появляется или уходит; если глава короткая и конец так и остаётся
  // рядом, второй раз он не сработает — поэтому догружаем в цикле, пока экран не заполнится
  function fill() {
    for (let i = 0; i < 60; i++) {
      const lastCh = rendered[rendered.length - 1]?.ch ?? -1;
      if (lastCh + 1 >= chapters.length || !rendered.length) return;
      if (sentinel.getBoundingClientRect().top - scroller.getBoundingClientRect().bottom > 300) return;
      appendChapter(lastCh + 1);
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
    onRendered?.();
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
      fill();
    });
    setPos(ch, p);
    onRendered?.();
  }
  /** Переход к месту внутри абзаца (результат поиска): найденное оказывается в верхней трети экрана */
  function revealAt(ch, p, getRange) {
    jumpTo(ch, p);
    requestAnimationFrame(() => {
      const el = article.querySelector(`p[data-ch="${Number(ch)}"][data-p="${Number(p)}"]`);
      const rect = (el && getRange?.(el))?.getClientRects()[0];
      if (!rect) return;
      const top = scroller.getBoundingClientRect().top;
      if (rect.top - top < 80 || rect.bottom - top > scroller.clientHeight * 0.7) scroller.scrollTop += rect.top - top - scroller.clientHeight * 0.3;
      if (auto) auto.pos = scroller.scrollTop;
    });
  }
  const endIo = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) fill();
  }, { root: scroller, rootMargin: '0px 0px 300px 0px' });
  // Запасной путь: при прокрутке тоже проверяем, не пора ли догрузить (дёшево — одно измерение)
  let fillQueued = false;
  scroller.addEventListener('scroll', () => {
    if (fillQueued) return;
    fillQueued = true;
    requestAnimationFrame(() => { fillQueued = false; fill(); });
  }, { passive: true });
  endIo.observe(sentinel);
  // Следующая глава подгружается заранее (за 300 px), а книга считается дочитанной,
  // только когда её конец действительно показался на экране
  const doneIo = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    if ((rendered[rendered.length - 1]?.ch ?? -1) === chapters.length - 1) setPos(chapters.length - 1, chapters[chapters.length - 1].paras.length - 1, { atEnd: true, page: 0, pages: 1 });
  }, { root: scroller });
  doneIo.observe(sentinel);

  scroller.addEventListener('click', (e) => {
    if (e.target.closest('button,a') || getSelection()?.toString()) return;
    // Касание пришло тексту, хотя сверху видна кнопка панели (iPhone после поворота экрана) — нажимаем её
    const btn = controlAt(scroller, e.clientX, e.clientY);
    if (btn) { btn.click(); return; }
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
    revealAt,
    paras: () => [...article.querySelectorAll('p[data-p]')].map((el) => [el, Number(el.dataset.ch), Number(el.dataset.p)]),
    /** Абзацы в верхней части экрана (там, где читают) */
    pageRange() {
      let from = Infinity, to = -1;
      for (const el of visible) {
        if (!el.isConnected || Number(el.dataset.ch) !== topCh) continue;
        const p = Number(el.dataset.p);
        from = Math.min(from, p); to = Math.max(to, p);
      }
      return to < 0 ? null : { ch: topCh, from, to };
    },
    relayout(at) {
      // Перерисовка с сохранением абзаца, на котором читали до изменения
      if (at) cur = at;
      else if (last) cur = last;
      jumpTo(cur.ch, cur.p);
    },
    onKey(e) {
      if (e.key === ' ' || e.key === 'PageDown' || e.key === 'ArrowDown') { e.preventDefault(); scroller.scrollBy({ top: (e.shiftKey ? -1 : 1) * scroller.clientHeight * 0.85, behavior: 'smooth' }); }
      else if (e.key === 'PageUp' || e.key === 'ArrowUp') { e.preventDefault(); scroller.scrollBy({ top: -scroller.clientHeight * 0.85, behavior: 'smooth' }); }
    },
    destroy() { stopAuto(); io.disconnect(); ro.disconnect(); endIo.disconnect(); doneIo.disconnect(); unsub(); },
  };
}
