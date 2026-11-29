import { h, icon, sheet, toast, haptic } from './ui.js';
import { t, nf, lang, setLang, LANGS } from './i18n.js';
import { countWords, bionicFragment } from './bionic.js';
import { settings, setSetting, onSettings, FONTS, effectiveTheme, effectiveFont } from './settings.js';
import { listDocs, addDoc, deleteDoc, putDoc, persist } from './db.js';
import { initLicense, isPro, license, onLicenseChange, claim, portalUrl } from './license.js';
import { CONFIG } from './config.js';
import { renderReader } from './reader.js';
import { openPaywall } from './paywall.js';
import { importFile, ImportError, ACCEPT, MAX_FILE_MB, textToBook, htmlToBook, sanitizeBook } from './importers/index.js';

const root = document.getElementById('app');
let cleanup = () => {};
let deferredInstall = null;

const ctx = {
  go: (hash) => { if (location.hash === hash) route(); else location.hash = hash; },
  paywall: (opts) => openPaywall(opts),
};

// ---------------- Оформление ----------------
function applyLook() {
  const r = document.documentElement;
  const theme = effectiveTheme(isPro());
  r.dataset.theme = theme;
  r.style.setProperty('--rd-size', settings.fontSize + 'px');
  r.style.setProperty('--rd-lh', settings.lineHeight);
  r.style.setProperty('--rd-font', FONTS[effectiveFont(isPro())].css);
  r.style.setProperty('--rd-dim', String(settings.bionic ? 1 - settings.dimRest : 1));
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(r).getPropertyValue('--bg').trim();
  if (meta && bg) meta.setAttribute('content', bg);
}
onSettings(applyLook);
onLicenseChange(() => { applyLook(); if (!location.hash.startsWith('#/read')) route({ silent: true }); });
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

async function userDocCount() {
  return (await listDocs()).filter((d) => !d.sample).length;
}

/** Проверка бесплатного лимита перед добавлением */
async function canAdd() {
  if (isPro()) return true;
  if ((await userDocCount()) < CONFIG.freeLimit) return true;
  openPaywall({ reason: 'limit' });
  return false;
}

async function saveBook(book, open = true) {
  const { doc, content } = makeDoc(book);
  try {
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
  localStorage.setItem('fixa.seeded', '1');
  const texts = {
    en: ['Welcome to Fixa', 'Fixa helps your eyes move faster. It makes the first letters of every word bold, so your brain recognizes words at a glance and fills in the rest on its own.\n\nJust read this paragraph naturally, without forcing yourself. Most people notice that their eyes jump from one bold anchor to the next.\n\nTap the Aa button to adjust the fixation strength. A lighter fixation feels calmer, a stronger one feels faster.\n\nWant to go even faster? Try Flow mode: words appear one at a time in the center of the screen, so your eyes never need to move.\n\nOpen your own books: EPUB, FB2, PDF and Word files all work, right on your device. Happy reading!'],
    ru: ['Добро пожаловать в Fixa', 'Fixa помогает глазам двигаться быстрее. Первые буквы каждого слова выделяются жирным, поэтому мозг узнаёт слово с одного взгляда и сам достраивает остальное.\n\nПросто прочитайте этот абзац как обычно, не напрягаясь. Большинство людей замечают, что взгляд прыгает от одной жирной опоры к другой.\n\nНажмите кнопку Aa, чтобы настроить силу выделения. Слабое выделение спокойнее, сильное — быстрее.\n\nХотите ещё быстрее? Попробуйте Flow-режим: слова появляются по одному в центре экрана, и глазам вообще не нужно двигаться.\n\nОткрывайте свои книги: EPUB, FB2, PDF и Word — всё работает прямо на устройстве. Приятного чтения!'],
    uk: ['Ласкаво просимо до Fixa', 'Fixa допомагає очам рухатися швидше. Перші літери кожного слова виділяються жирним, тож мозок впізнає слово з одного погляду й сам добудовує решту.\n\nПросто прочитайте цей абзац як зазвичай, не напружуючись. Більшість людей помічає, що погляд стрибає від однієї жирної опори до іншої.\n\nНатисніть кнопку Aa, щоб налаштувати силу виділення. Слабке виділення спокійніше, сильне — швидше.\n\nХочете ще швидше? Спробуйте Flow-режим: слова зʼявляються по одному в центрі екрана, і очам узагалі не треба рухатися.\n\nВідкривайте свої книги: EPUB, FB2, PDF і Word — усе працює просто на пристрої. Приємного читання!'],
  };
  const [title, body] = texts[lang] || texts.en;
  const book = textToBook(body, title);
  book.sample = true; book.source = 'sample';
  await saveBook(book, false);
}

// ---------------- Библиотека ----------------
async function renderLibrary() {
  const docs = await listDocs();
  const pro = isPro();
  const used = docs.filter((d) => !d.sample).length;
  let query = '';

  const list = h('div', { class: 'doc-list' });
  const paintList = () => {
    const q = query.toLowerCase();
    const items = docs.filter((d) => !q || d.title.toLowerCase().includes(q) || (d.author || '').toLowerCase().includes(q) || (d.preview || '').toLowerCase().includes(q));
    list.replaceChildren(...items.map(docRow));
  };

  const cont = docs.filter((d) => d.lastOpenedAt && d.progress < 0.98).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0];

  const header = h('header', { class: 'lib-bar' },
    h('button', { class: 'icon-btn', 'aria-label': t('settings'), onClick: () => ctx.go('#/settings') }, icon('gear')),
    h('h1', { text: t('library') }),
    pro ? h('span', { class: 'pro-tag', text: 'PRO' })
      : h('button', { class: 'pill', onClick: () => openPaywall() }, icon('crown', 16), t('pro')));

  const search = docs.length > 3 ? h('label', { class: 'search' }, icon('search', 18),
    h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), onInput: (e) => { query = e.target.value; paintList(); } })) : null;

  const installBanner = installCta();

  const content = docs.length === 0
    ? h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, icon('book', 40)), h('h2', { text: t('emptyTitle') }), h('p', { text: t('emptyText') }),
        h('button', { class: 'btn primary', onClick: addMenu }, t('addFirst')))
    : h('div', {},
        cont ? continueCard(cont) : null,
        !pro ? limitBanner(used) : null,
        list);

  const fab = h('button', { class: 'fab', onClick: addMenu }, icon('plus'), h('span', { text: t('add') }));
  const drop = h('div', { class: 'drop-hint', text: t('addFile') });

  const page = h('div', { class: 'library' }, header, h('main', { class: 'lib-main' }, installBanner, search, content), fab, drop);
  root.replaceChildren(page);
  paintList();

  // Перетаскивание файлов на компьютере
  const onDrag = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); page.classList.add('dragging'); } };
  const onLeave = (e) => { if (e.target === page || e.relatedTarget === null) page.classList.remove('dragging'); };
  const onDrop = async (e) => { e.preventDefault(); page.classList.remove('dragging'); const f = e.dataTransfer?.files?.[0]; if (f) importFromFile(f); };
  page.addEventListener('dragover', onDrag);
  page.addEventListener('dragleave', onLeave);
  page.addEventListener('drop', onDrop);
  return () => {};
}

function docRow(d) {
  const minutes = Math.max(1, Math.ceil((d.wordCount * (1 - (d.progress || 0))) / settings.wpm));
  const row = h('div', { class: 'doc-row', role: 'listitem' },
    h('button', { class: 'doc-open', onClick: () => ctx.go('#/read/' + d.id) },
      h('span', { class: 'doc-ic' }, icon(d.source === 'paste' ? 'pen' : d.source === 'web' ? 'link' : d.source === 'sample' ? 'bolt' : 'book', 20)),
      h('span', { class: 'doc-meta' },
        h('strong', { class: 'doc-title' }, d.title, d.favorite ? h('span', { class: 'fav' }, icon('star', 12)) : null),
        h('small', { class: 'doc-sub', text: d.author ? d.author : d.preview }),
        h('span', { class: 'doc-foot' }, t('minLeft', { n: nf(minutes) }),
          d.progress > 0 ? h('span', { class: 'mini-progress' }, h('span', { style: { transform: `scaleX(${d.progress})` } })) : null))),
    h('button', { class: 'icon-btn doc-more', 'aria-label': t('delete'), onClick: () => docActions(d) }, icon('trash', 18)));
  return row;
}

function docActions(d) {
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: d.title }),
    h('button', { class: 'menu-item', onClick: async () => { d.favorite = !d.favorite; await putDoc(d); s.close(); route(); } }, icon('star'), d.favorite ? t('unfavorite') : t('favorite')),
    h('button', { class: 'menu-item danger', onClick: async () => { await deleteDoc(d.id); s.close(); route(); } }, icon('trash'), t('delete')),
    h('button', { class: 'menu-item', onClick: () => s.close() }, t('cancel'))));
}

function continueCard(d) {
  const minutes = Math.max(1, Math.ceil((d.wordCount * (1 - d.progress)) / settings.wpm));
  return h('button', { class: 'continue', onClick: () => ctx.go('#/read/' + d.id) },
    h('span', { class: 'eyebrow light' }, t('continueReading')),
    h('strong', { text: d.title }),
    h('span', { class: 'continue-progress' }, h('span', { class: 'bar' }, h('span', { style: { transform: `scaleX(${d.progress})` } })),
      h('span', { text: Math.round(d.progress * 100) + '%' })),
    h('small', { text: t('aboutMinLeft', { n: nf(minutes) }) }));
}

function limitBanner(used) {
  const pct = Math.min(1, used / CONFIG.freeLimit);
  return h('button', { class: 'limit', onClick: () => openPaywall({ reason: used >= CONFIG.freeLimit ? 'limit' : 'generic' }) },
    h('span', { class: 'ring', style: { '--p': pct } }),
    h('span', { class: 'limit-text' }, h('strong', { text: t('limitUsed', { used: Math.min(used, CONFIG.freeLimit), limit: CONFIG.freeLimit }) }), h('small', { text: t('limitSub') })),
    h('span', { class: 'chev', text: '›' }));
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
  let allowed = isPro();
  if (!allowed) userDocCount().then((n) => { allowed = n < CONFIG.freeLimit; });
  // На iOS фильтр accept скрывает FB2/EPUB (у них нет системного типа), поэтому там его не задаём
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: IS_IOS ? null : ACCEPT, tabindex: '-1',
    onChange: (e) => { const f = e.target.files?.[0]; s.close(); if (f) importFromFile(f); } });
  const fileItem = h('label', { class: 'menu-item', role: 'button', tabindex: '0',
    onClick: (e) => {
      if (e.target === fileInput) return;
      if (!allowed) { e.preventDefault(); s.close(); setTimeout(() => openPaywall({ reason: 'limit' }), 200); }
    },
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
    icon('book'), h('span', {}, t('addFile'), h('small', { text: 'EPUB · FB2 · PDF · DOCX · TXT' })), fileInput);
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: t('add') }),
    fileItem,
    h('button', { class: 'menu-item', onClick: async () => { s.close(); if (await canAdd()) composeSheet(); } }, icon('pen'), t('addPaste')),
    h('button', { class: 'menu-item', onClick: () => { s.close(); if (!isPro()) return openPaywall({ feature: t('linkImport') }); linkSheet(); } }, icon('link'), h('span', {}, t('addLink'), !isPro() ? h('em', { class: 'badge', text: 'PRO' }) : null))));
}

async function importFromFile(file) {
  if (!(await canAdd())) return;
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
    if (!(await canAdd())) return;
    go.disabled = true; status.textContent = t('importing');
    try {
      const res = await fetch('/api/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, token: license().token }) });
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
function settingsSheet(openRestore = false) {
  const lic = license();
  const restoreInput = h('input', { class: 'input', placeholder: 'txn_…', autocomplete: 'off', spellcheck: 'false', maxlength: 40 });
  const restoreStatus = h('p', { class: 'muted small', text: t('restoreHint') });
  const restoreBox = h('div', { class: 'restore', hidden: !openRestore },
    restoreStatus, h('div', { class: 'row' }, restoreInput, h('button', { class: 'btn', onClick: async (e) => {
      e.target.disabled = true;
      try { await claim(restoreInput.value, 1); toast(t('restored')); s.close(); }
      catch (err) { restoreStatus.textContent = err.message; }
      finally { e.target.disabled = false; }
    } }, t('restoreBtn'))));

  const langSel = h('select', { class: 'input', 'aria-label': t('language'), onChange: (e) => { setLang(e.target.value); s.close(); route(); } },
    Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: k === lang }, v)));

  const body = h('div', { class: 'settings' },
    h('h3', { class: 'sheet-title', text: t('settings') }),
    h('section', { class: 'group' },
      lic.pro
        ? h('div', { class: 'group-row pro-row' }, icon('crown'), h('span', { text: t('proActive') + (lic.plan ? ` · ${t(lic.plan)}` : '') }))
        : h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => openPaywall(), 200); } }, icon('crown'), h('strong', { text: t('upgrade') }), h('span', { class: 'chev', text: '›' })),
      lic.pro && lic.plan !== 'lifetime' ? h('button', { class: 'group-row', onClick: async () => {
        try { const url = await portalUrl(); if (url) location.href = url; } catch (e) { toast(e.message); }
      } }, t('manageSub'), h('span', { class: 'chev', text: '›' })) : null,
      h('button', { class: 'group-row', onClick: () => { restoreBox.hidden = !restoreBox.hidden; } }, t('restore'), h('span', { class: 'chev', text: '›' })),
      restoreBox),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => import('./appearance.js').then((m) => m.appearanceSheet(ctx)), 200); } }, icon('textsize'), t('appearance'), h('span', { class: 'chev', text: '›' })),
      h('label', { class: 'group-row' }, h('span', { text: t('language') }), langSel)),
    h('section', { class: 'group' },
      h('a', { class: 'group-row', href: 'mailto:' + CONFIG.supportEmail }, t('contact')),
      h('a', { class: 'group-row', href: CONFIG.privacyUrl, target: '_blank', rel: 'noopener' }, t('privacy')),
      h('a', { class: 'group-row', href: CONFIG.termsUrl, target: '_blank', rel: 'noopener' }, t('terms'))),
    h('p', { class: 'muted small center', text: 'Fixa · v1.0' }));

  const s = sheet(body, { tall: true, onClose: () => { if (location.hash.startsWith('#/settings')) history.replaceState(null, '', '#/'); } });
  if (openRestore) setTimeout(() => restoreInput.focus(), 250);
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
    setTimeout(() => { el.remove(); if (!isPro()) openPaywall(); }, 250);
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
  if (m) { cleanup = await renderReader(root, m[1], ctx); return; }
  cleanup = await renderLibrary();
  if (opts.silent) return;
  if (hash === '#/settings') settingsSheet(false);
  if (hash === '#/settings/restore') settingsSheet(true);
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
    if (isPro()) linkSheet(url); else openPaywall({ feature: t('linkImport') });
  } else if (text) {
    if (await canAdd()) composeSheet({ title, text });
  }
}

// ---------------- Старт ----------------
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (!location.hash.startsWith('#/read')) route({ silent: true }); });
window.addEventListener('hashchange', () => route({ navigated: true }));
window.addEventListener('offline', () => toast(t('offline')));

(async function start() {
  document.documentElement.lang = lang;
  await initLicense();
  applyLook();
  await seedSample();
  await route();
  if (!settings.onboarded) onboarding();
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
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && license().token) initLicense(); });
})();

