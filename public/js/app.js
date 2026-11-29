import { h, icon, sheet, toast, haptic } from './ui.js';
import { t, nf, pl, lang, setLang, LANGS } from './i18n.js';
import { countWords, bionicFragment } from './bionic.js';
import { settings, setSetting, onSettings } from './settings.js';
import { applyLook, syncThemeColor } from './look.js';
import { listDocs, addDoc, deleteDoc, putDoc, putCover, persist } from './db.js';
import { makeThumb, forgetCover } from './covers.js';
import { renderView, viewPicker } from './views.js';
import { onStats, syncLibrary, streak } from './stats.js';
import { goalCard, statsSheet } from './statsui.js';
import { confetti, badgeToast } from './celebrate.js';
import { CONFIG } from './config.js';
import { renderReader } from './reader.js';
import { supportSheet, supportBanner, maybeRemind, countOpen, openPatreon } from './support.js';
import { importFile, ImportError, ACCEPT, MAX_FILE_MB, textToBook, htmlToBook, sanitizeBook } from './importers/index.js';

const root = document.getElementById('app');
let cleanup = () => {};
let deferredInstall = null;

const ctx = {
  go: (hash) => { if (location.hash === hash) route(); else location.hash = hash; },
  supportReminder: (trigger) => maybeRemind(trigger),
};

// ---------------- Цели и достижения ----------------
onStats((type, payload) => {
  if (type === 'goal') {
    confetti();
    const n = payload?.streak || streak().current;
    toast(t('goalReached', { n: t('streakN', { n: nf(n), d: pl(n, 'days') }) }), 3400);
  }
  if (type === 'badge') badgeToast(payload);
});

// ---------------- Оформление ----------------
onSettings(applyLook);
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyLook);

// ---------------- Документы ----------------
function makeDoc(book) {
  const id = crypto.randomUUID();
  let words = 0;
  for (const c of book.chapters) for (const p of c.paras) words += countWords(p);
  return {
    doc: {
      id, title: book.title || t('untitled'), author: book.author || '', source: book.source || 'paste',
      createdAt: Date.now(), lastOpenedAt: null, wordCount: words, chapterCount: book.chapters.length,
      pos: { ch: 0, p: 0 }, progress: 0, favorite: false, sample: !!book.sample,
      preview: (book.chapters[0]?.paras.slice(0, 2).join(' ') || '').slice(0, 180),
    },
    content: { chapters: book.chapters },
  };
}

async function saveBook(book, open = true) {
  const { doc, content } = makeDoc(book);
  try {
    const thumb = await makeThumb(book.cover);
    if (thumb) { await putCover(doc.id, thumb); doc.cover = true; }
    await addDoc(doc, content);
  } catch (e) {
    toast(e?.name === 'QuotaExceededError' ? t('storageWarn') : t('importFailed'));
    return null;
  }
  persist();
  if (open) ctx.go('#/read/' + doc.id);
  return doc;
}

async function seedSample() {
  if (localStorage.getItem('fixa.seeded')) return;
  // Флаг ставим только после сохранения: если первый запуск прервали, пример добавится в следующий раз
  const existing = await listDocs().catch(() => []);
  if (existing.some((d) => d.sample)) { localStorage.setItem('fixa.seeded', '1'); return; }
  const texts = {
    en: ['Welcome to Fixa', 'Fixa helps your eyes move faster. It makes the first letters of every word bold, so your brain recognizes words at a glance and fills in the rest on its own.\n\nJust read this paragraph naturally, without forcing yourself. Most people notice that their eyes jump from one bold anchor to the next.\n\nTap the Aa button to adjust the fixation strength. A lighter fixation feels calmer, a stronger one feels faster.\n\nWant to go even faster? Try Flow mode: words appear one at a time in the center of the screen, so your eyes never need to move.\n\nOpen your own books: EPUB, FB2, PDF and Word files all work, right on your device. Happy reading!'],
    ru: ['Добро пожаловать в Fixa', 'Fixa помогает глазам двигаться быстрее. Первые буквы каждого слова выделяются жирным, поэтому мозг узнаёт слово с одного взгляда и сам достраивает остальное.\n\nПросто прочитайте этот абзац как обычно, не напрягаясь. Большинство людей замечают, что взгляд прыгает от одной жирной опоры к другой.\n\nНажмите кнопку Aa, чтобы настроить силу выделения. Слабое выделение спокойнее, сильное — быстрее.\n\nХотите ещё быстрее? Попробуйте Flow-режим: слова появляются по одному в центре экрана, и глазам вообще не нужно двигаться.\n\nОткрывайте свои книги: EPUB, FB2, PDF и Word — всё работает прямо на устройстве. Приятного чтения!'],
    uk: ['Ласкаво просимо до Fixa', 'Fixa допомагає очам рухатися швидше. Перші літери кожного слова виділяються жирним, тож мозок впізнає слово з одного погляду й сам добудовує решту.\n\nПросто прочитайте цей абзац як зазвичай, не напружуючись. Більшість людей помічає, що погляд стрибає від однієї жирної опори до іншої.\n\nНатисніть кнопку Aa, щоб налаштувати силу виділення. Слабке виділення спокійніше, сильне — швидше.\n\nХочете ще швидше? Спробуйте Flow-режим: слова зʼявляються по одному в центрі екрана, і очам узагалі не треба рухатися.\n\nВідкривайте свої книги: EPUB, FB2, PDF і Word — усе працює просто на пристрої. Приємного читання!'],
  };
  const [title, body] = texts[lang] || texts.en;
  const book = textToBook(body, title);
  book.sample = true; book.source = 'sample';
  if (await saveBook(book, false)) localStorage.setItem('fixa.seeded', '1');
}

// ---------------- Библиотека ----------------
async function renderLibrary() {
  const docs = await listDocs();
  syncLibrary(docs);
  let query = '';
  const area = h('div', { class: 'lib-content' });
  const continueDoc = docs.filter((d) => d.lastOpenedAt && d.progress < 0.98).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0];
  const api = {
    open: (d) => ctx.go('#/read/' + d.id),
    actions: docActions,
    continueDoc,
    banner: null,
  };
  const paint = () => {
    const q = query.toLowerCase();
    const items = docs.filter((d) => !q || d.title.toLowerCase().includes(q) || (d.author || '').toLowerCase().includes(q) || (d.preview || '').toLowerCase().includes(q));
    api.banner = q ? null : supportBanner();
    api.continueDoc = q ? null : continueDoc;
    goalEl = q ? null : goalCard(() => ctx.go('#/stats'));
    area.replaceChildren(...[goalEl, renderView(items, api)].filter(Boolean));
  };
  let goalEl = null;
  // Цель дня обновляется сразу (например, когда её поменяли в статистике)
  const offStats = onStats((type) => {
    if (type !== 'change' || !goalEl?.isConnected) return;
    const fresh = goalCard(() => ctx.go('#/stats'));
    goalEl.replaceWith(fresh);
    goalEl = fresh;
  });

  const header = h('header', { class: 'lib-bar' },
    h('button', { class: 'icon-btn tinted', 'aria-label': t('settings'), onClick: () => ctx.go('#/settings') }, icon('gear')),
    h('h1', { text: t('library') }),
    docs.length ? h('button', { class: 'icon-btn tinted', 'aria-label': t('libraryView'), onClick: () => viewPicker(() => route({ silent: true })) }, icon('grid')) : null,
    h('button', { class: 'pill', onClick: supportSheet, 'aria-label': t('supportBtn') }, icon('heart', 16), h('span', { class: 'pill-text', text: t('support') })));

  const search = docs.length > 3 ? h('label', { class: 'search' }, icon('search', 18),
    h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), onInput: (e) => { query = e.target.value; paint(); } })) : null;

  const content = docs.length === 0
    ? h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, icon('book', 40)), h('h2', { text: t('emptyTitle') }), h('p', { text: t('emptyText') }),
        h('button', { class: 'btn primary', onClick: addMenu }, t('addFirst')))
    : area;

  const fab = h('button', { class: 'fab', onClick: addMenu }, icon('plus'), h('span', { text: t('add') }));
  const drop = h('div', { class: 'drop-hint', text: t('addFile') });

  const page = h('div', { class: 'library lib-' + settings.libraryView }, header, h('main', { class: 'lib-main' }, installCta(), search, content), fab, drop);
  root.replaceChildren(page);
  if (docs.length) paint();

  // Перетаскивание файлов на компьютере
  const onDrag = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); page.classList.add('dragging'); } };
  const onLeave = (e) => { if (e.target === page || e.relatedTarget === null) page.classList.remove('dragging'); };
  const onDrop = async (e) => { e.preventDefault(); page.classList.remove('dragging'); const f = e.dataTransfer?.files?.[0]; if (f) importFromFile(f); };
  page.addEventListener('dragover', onDrag);
  page.addEventListener('dragleave', onLeave);
  page.addEventListener('drop', onDrop);
  // Полка считает число книг в ряду по ширине экрана — перерисовываем при повороте
  let rt = 0, lastW = window.innerWidth;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) > 40 && docs.length) { lastW = window.innerWidth; paint(); } }, 200); };
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); clearTimeout(rt); offStats(); };
}

function docActions(d) {
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: d.title }),
    h('button', { class: 'menu-item', onClick: () => { s.close(); ctx.go('#/read/' + d.id); } }, icon('book'), t('read')),
    h('button', { class: 'menu-item', onClick: async () => { d.favorite = !d.favorite; await putDoc(d); s.close(); route({ silent: true }); } }, icon('star'), d.favorite ? t('unfavorite') : t('favorite')),
    h('button', { class: 'menu-item danger', onClick: async () => { await deleteDoc(d.id); forgetCover(d.id); s.close(); route({ silent: true }); } }, icon('trash'), t('delete'))));
}

function installCta() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem('fixa.installDismissed')) return null;
  const ios = IS_IOS;
  if (!deferredInstall && !ios) return null;
  const el = h('div', { class: 'install' },
    h('span', { class: 'install-ic' }, icon('download', 20)),
    h('span', { class: 'install-text' }, h('strong', { text: t('install') }), ios && !deferredInstall ? h('small', { text: t('installIos') }) : null),
    deferredInstall ? h('button', { class: 'btn small', onClick: async () => { deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; el.remove(); } }, t('install')) : null,
    h('button', { class: 'icon-btn', 'aria-label': t('cancel'), onClick: () => { localStorage.setItem('fixa.installDismissed', '1'); el.remove(); } }, icon('close', 18)));
  return el;
}

// ---------------- Добавление текста ----------------
const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function addMenu() {
  haptic();
  // Лимит проверяем заранее: Safari открывает выбор файла только синхронно по нажатию
  // На iOS фильтр accept скрывает FB2/EPUB (у них нет системного типа), поэтому там его не задаём
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: IS_IOS ? null : ACCEPT, tabindex: '-1',
    onChange: (e) => { const f = e.target.files?.[0]; s.close(); if (f) importFromFile(f); } });
  const fileItem = h('label', { class: 'menu-item', role: 'button', tabindex: '0',
    onClick: (e) => {
      if (e.target === fileInput) return;
    },
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
    icon('book'), h('span', {}, t('addFile'), h('small', { text: 'EPUB · FB2 · PDF · DOCX · TXT' })), fileInput);
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: t('add') }),
    fileItem,
    h('button', { class: 'menu-item', onClick: () => { s.close(); composeSheet(); } }, icon('pen'), t('addPaste')),
    h('button', { class: 'menu-item', onClick: () => { s.close(); linkSheet(); } }, icon('link'), t('addLink'))));
}

async function importFromFile(file) {
  const overlay = h('div', { class: 'busy', role: 'status' }, h('div', { class: 'spinner' }), h('span', { text: t('importing') }));
  document.body.append(overlay);
  try {
    const book = await importFile(file, (p) => { overlay.lastChild.textContent = `${t('importing')} ${Math.round(p * 100)}%`; });
    await saveBook(book);
  } catch (e) {
    const code = e instanceof ImportError ? e.code : 'emptyFile';
    alertSheet(t('importFailed'), t(code, { n: MAX_FILE_MB }));
  } finally {
    overlay.remove();
  }
}

function composeSheet(prefill = {}) {
  const title = h('input', { class: 'input', placeholder: t('title'), maxlength: 200, value: prefill.title || '' });
  const area = h('textarea', { class: 'input area', placeholder: t('pasteHere'), maxlength: 2000000 });
  area.value = prefill.text || '';
  const count = h('small', { class: 'muted' });
  const upd = () => { count.textContent = t('words', { n: nf(countWords(area.value)) }); saveBtn.disabled = !area.value.trim(); };
  area.addEventListener('input', upd);
  const pasteBtn = navigator.clipboard?.readText ? h('button', { class: 'btn small', onClick: async () => {
    try { area.value += (area.value ? '\n\n' : '') + await navigator.clipboard.readText(); upd(); } catch {}
  } }, t('pasteBtn')) : null;
  const saveBtn = h('button', { class: 'btn primary', onClick: async () => {
    const text = area.value.trim();
    if (!text) return;
    const name = title.value.trim() || text.split('\n')[0].slice(0, 60) || t('untitled');
    s.close();
    const book = sanitizeBook({ ...textToBook(text, name), source: 'paste' });
    await saveBook(book);
  } }, t('save'));
  const s = sheet(h('div', { class: 'compose' },
    h('h3', { class: 'sheet-title', text: t('newText') }), title, area,
    h('div', { class: 'row' }, pasteBtn, count, h('span', { class: 'spacer' }), saveBtn)), { tall: true });
  upd();
  setTimeout(() => area.focus(), 250);
}

function linkSheet(prefill = '') {
  const input = h('input', { class: 'input', type: 'url', inputmode: 'url', placeholder: 'https://', value: prefill, autocomplete: 'off' });
  const status = h('p', { class: 'muted small' , text: t('linkHint') });
  const go = h('button', { class: 'btn primary', onClick: async () => {
    let url = input.value.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    try { new URL(url); } catch { status.textContent = t('emptyFile'); return; }
    go.disabled = true; status.textContent = t('importing');
    try {
      const res = await fetch('/api/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'error');
      const book = htmlToBook(String(data.html || ''), new URL(url).hostname);
      if (!book.chapters.length) throw new Error(t('emptyFile'));
      s.close();
      await saveBook(sanitizeBook({ ...book, source: 'web' }));
    } catch (e) {
      status.textContent = t('importFailed') + ': ' + (e.message || '');
      go.disabled = false;
    }
  } }, t('import'));
  const s = sheet(h('div', { class: 'compose' }, h('h3', { class: 'sheet-title', text: t('linkPrompt') }), input, status, h('div', { class: 'row' }, h('span', { class: 'spacer' }), go)));
  setTimeout(() => input.focus(), 250);
}

function alertSheet(title, text) {
  const s = sheet(h('div', { class: 'alert' }, h('h3', { class: 'sheet-title', text: title }), h('p', { text }), h('button', { class: 'btn primary', onClick: () => s.close() }, t('ok'))));
}

// ---------------- Настройки ----------------
function settingsSheet() {
  const langSel = h('select', { class: 'input', 'aria-label': t('language'), onChange: (e) => { setLang(e.target.value); s.close(); route(); } },
    Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: k === lang }, v)));

  const body = h('div', { class: 'settings' },
    h('h3', { class: 'sheet-title', text: t('settings') }),
    h('section', { class: 'group support-group' },
      h('button', { class: 'group-row', onClick: openPatreon }, icon('heart'), h('span', {}, h('strong', { text: t('supportBtn') }), h('small', { class: 'block muted', text: t('supportShort') })), h('span', { class: 'chev', text: '›' }))),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => ctx.go('#/stats'), 220); } }, icon('chart'), t('statsTitle'), h('span', { class: 'chev', text: '›' })),
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => import('./speedtest.js').then((m) => m.openSpeedTest(ctx)), 220); } }, icon('bolt'), t('speedTest'), h('span', { class: 'chev', text: '›' }))),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => import('./appearance.js').then((m) => m.appearanceSheet(ctx)), 200); } }, icon('textsize'), t('appearance'), h('span', { class: 'chev', text: '›' })),
      h('label', { class: 'group-row' }, h('span', { text: t('language') }), langSel)),
    h('section', { class: 'group' },
      h('a', { class: 'group-row', href: 'mailto:' + CONFIG.supportEmail }, t('contact')),
      h('a', { class: 'group-row', href: CONFIG.privacyUrl, target: '_blank', rel: 'noopener' }, t('privacy')),
      h('a', { class: 'group-row', href: CONFIG.termsUrl, target: '_blank', rel: 'noopener' }, t('terms'))),
    h('p', { class: 'muted small center', text: 'Fixa · v' + CONFIG.version + ' · ' + t('freeForever') }));

  const s = sheet(body, { tall: true, onClose: () => { if (location.hash.startsWith('#/settings')) history.replaceState(null, '', '#/'); } });
}

// ---------------- Онбординг ----------------
function onboarding() {
  let page = 0;
  const pages = [
    { title: t('obTitle1'), text: t('obText1'), demo: 'toggle' },
    { title: t('obTitle2'), text: t('obText2'), demo: 'slider' },
    { title: t('obTitle3'), text: t('obText3'), demo: 'list' },
  ];
  const stage = h('div', { class: 'ob-stage' });
  const dots = h('div', { class: 'dots' }, pages.map(() => h('span')));
  const next = h('button', { class: 'btn primary big', onClick: () => { if (page < pages.length - 1) { page++; paint(); } else finish(); } });
  const el = h('div', { class: 'onboarding', role: 'dialog', 'aria-modal': 'true' }, stage, dots, next);
  document.body.append(el);
  syncThemeColor();

  function demo(kind) {
    if (kind === 'toggle') {
      const p = h('p', { class: 'preview' });
      let on = false;
      const sw = h('input', { type: 'checkbox', role: 'switch', onChange: (e) => { on = e.target.checked; paintP(); } });
      const paintP = () => p.replaceChildren(bionicFragment(t('sample'), 0.5, on));
      paintP();
      setTimeout(() => { if (!on) { sw.checked = on = true; paintP(); } }, 1200);
      return h('div', {}, p, h('label', { class: 'switch-row' }, h('span', { text: t('bionic') }), sw));
    }
    if (kind === 'slider') {
      const p = h('p', { class: 'preview' });
      const paintP = () => p.replaceChildren(bionicFragment(t('sample'), settings.fixation, true));
      paintP();
      return h('div', {}, p, h('input', { type: 'range', min: 0.2, max: 0.7, step: 0.01, value: settings.fixation, 'aria-label': t('fixation'),
        onInput: (e) => { setSetting('fixation', Number(e.target.value)); paintP(); } }),
        h('div', { class: 'slider-legend' }, h('small', { text: t('light') }), h('small', { text: t('strong') })));
    }
    return h('ul', { class: 'ob-list' }, ['obRow1', 'obRow2', 'obRow3', 'obRow4'].map((k, i) =>
      h('li', {}, icon(['download', 'book', 'check', 'play'][i], 18), t(k))));
  }

  function paint() {
    const p = pages[page];
    stage.replaceChildren(h('div', { class: 'ob-page' },
      h('div', { class: 'app-badge' }, icon(['bolt', 'textsize', 'book'][page], 28)),
      h('h1', {}, ...p.title.split('\n').flatMap((l, i) => (i ? [h('br'), l] : [l]))),
      h('p', { class: 'muted', text: p.text }), demo(p.demo)));
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === page));
    next.textContent = page < pages.length - 1 ? t('continue') : t('startReading');
  }

  function finish() {
    setSetting('onboarded', true);
    el.classList.add('closing');
    syncThemeColor();
    setTimeout(() => el.remove(), 250);
  }
  paint();
}

// ---------------- Роутер ----------------
async function route(opts = {}) {
  if (opts.navigated) document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  cleanup();
  cleanup = () => {};
  const hash = location.hash || '#/';
  const m = /^#\/read\/([\w-]{8,64})$/.exec(hash);
  if (m) { cleanup = await renderReader(root, m[1], ctx); syncThemeColor(); return; }
  cleanup = await renderLibrary();
  syncThemeColor();
  if (opts.silent) return;
  if (hash.startsWith('#/settings')) settingsSheet();
  if (hash === '#/stats') statsSheet(ctx);
  if (hash === '#/speedtest') import('./speedtest.js').then((m) => { history.replaceState(null, '', '#/'); m.openSpeedTest(ctx); });
}

// ---------------- Share Target (Android) ----------------
async function handleShare() {
  const q = new URLSearchParams(location.search);
  if (!q.has('text') && !q.has('url') && !q.has('title')) return;
  const title = q.get('title') || '';
  const text = q.get('text') || '';
  const url = q.get('url') || (/^https?:\/\/\S+$/.test(text.trim()) ? text.trim() : '');
  history.replaceState(null, '', '/#/');
  if (url && (!text || text.trim() === url)) {
    linkSheet(url);
  } else if (text) {
    composeSheet({ title, text });
  }
}

// ---------------- Старт ----------------
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (!location.hash.startsWith('#/read')) route({ silent: true }); });
window.addEventListener('hashchange', () => route({ navigated: true }));
window.addEventListener('offline', () => toast(t('offline')));

(async function start() {
  document.documentElement.lang = lang;
  applyLook();
  await seedSample();
  await route();
  const opens = countOpen();
  if (!settings.onboarded) onboarding();
  else if (opens > 1) maybeRemind('open');
  handleShare();
  // Открытие файлов из системы (установленное PWA на Android/ПК)
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      const handle = params.files?.[0];
      if (handle) importFromFile(await handle.getFile());
    });
  }
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && secure) navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Обновляем статус подписки при возвращении в приложение
})();

