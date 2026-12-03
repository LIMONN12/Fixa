import { h, icon, sheet, toast, toastAction, haptic, stagger, leaveSheetRoute } from './ui.js';
import { t, nf, pl, lang, setLang, LANGS } from './i18n.js';
import './v2-i18n.js';
import { countWords, bionicFragment } from './bionic.js';
import { settings, setSetting, onSettings } from './settings.js';
import { applyLook, syncThemeColor } from './look.js';
import { listDocs, addDoc, deleteDoc, putDoc, putCover, persist, getDoc } from './db.js';
import { makeThumb, forgetCover } from './covers.js';
import { renderView, viewPicker } from './views.js';
import { onStats, syncLibrary, streak } from './stats.js';
import { goalCard, statsSheet } from './statsui.js';
import { confetti, badgeToast } from './celebrate.js';
import { CONFIG } from './config.js';
import { renderPortal, renderUser, renderMe, publishSheet } from './portal.js';
import { api, cachedMe, refreshMe, onAuth } from './api.js';
import { avatarEl } from './auth.js';
import { scheduleSync, pushStats } from './cloud.js';
import { backupSheet, trashSheet, purgeTrash } from './backup.js';
import { applyMirror } from './positions.js';
import { IS_IOS, IS_ANDROID, isStandalone, canPrompt, promptInstall, shouldOfferInstall, installGuide, installSheet, installTitle, installText } from './install.js';
import { renderReader } from './reader.js';
import { initBounce } from './bounce.js';
import { supportSheet, supportBanner, maybeRemind, countOpen, openPatreon } from './support.js';
import { importFile, ImportError, ACCEPT, MAX_FILE_MB, textToBook, htmlToBook, sanitizeBook } from './importers/index.js';
import { initJourney, onJourney, state as journeyState } from './journey.js';
import { detectLang, TITLES } from './journey-rules.js';

const root = document.getElementById('app');
let cleanup = () => {};

const ctx = {
  go: (hash) => { if (location.hash === hash) route({ force: true }); else location.hash = hash; },
  supportReminder: (trigger) => maybeRemind(trigger),
  saveBook: (book, open, extra) => saveBook(book, open, extra),
  putDoc: (doc) => putDoc(doc),
  tabBar: (active) => tabBar(active),
  refresh: () => route({ silent: true }),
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
// Новый уровень (не на экране «Книга прочитана» — там он показан крупно)
onJourney((type, p) => {
  if (type === 'level') {
    const title = TITLES.find((x) => x.id === p.title);
    badgeToast({ icon: title?.icon || '⭐', label: t('jLevelToast'), name: p.newTitle ? `${t('jLevel', { n: p.level })} · ${t('ti_' + p.title)}` : t('jLevel', { n: p.level }) });
  }
  if (type === 'visited' && !(journeyState.lookNew || []).length) document.querySelector('.tab.world-tab .tab-dot')?.remove();
});

// ---------------- Оформление ----------------
onSettings(applyLook);
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyLook);

// ---------------- Документы ----------------
function makeDoc(book) {
  const id = crypto.randomUUID();
  let words = 0;
  for (const c of book.chapters) for (const p of c.paras) words += countWords(p);
  const sample = book.chapters.slice(0, 3).flatMap((c) => c.paras.slice(0, 20)).join(' ').slice(0, 6000);
  return {
    doc: {
      id, title: book.title || t('untitled'), author: book.author || '', source: book.source || 'paste',
      createdAt: Date.now(), lastOpenedAt: null, wordCount: words, chapterCount: book.chapters.length,
      pos: { ch: 0, p: 0 }, progress: 0, favorite: false, sample: !!book.sample,
      preview: (book.chapters[0]?.paras.slice(0, 2).join(' ') || '').slice(0, 180),
      // Для «Пути читателя»: жанр, серия и год — из файла, если там были; язык — из файла или по тексту
      genre: book.genre || '', series: book.series || '', seriesNo: book.seriesNo || 0, year: book.year || 0,
      lang: book.lang || detectLang(sample),
    },
    content: { chapters: book.chapters },
  };
}

async function saveBook(book, open = true, extra = {}) {
  const { doc, content } = makeDoc(book);
  Object.assign(doc, extra);
  try {
    const thumb = await makeThumb(book.cover);
    if (thumb) { await putCover(doc.id, thumb); doc.cover = true; }
    await addDoc(doc, content);
  } catch (e) {
    toast(e?.name === 'QuotaExceededError' ? t('storageWarn') : t('importFailed'));
    return null;
  }
  persist();
  if (!book.sample && !extra.cloudId && settings.cloudSync && cachedMe()) scheduleSync(4000);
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
async function renderLibrary({ animate = false } = {}) {
  const docs = (await listDocs()).filter((d) => !d.deletedAt);
  // Место чтения из быстрой копии, если база не успела его сохранить
  for (const d of docs) if (applyMirror(d)) putDoc(d).catch(() => {});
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
    if (animate) {
      animate = false;
      stagger(area.querySelectorAll(':scope > *, .doc-row, .shelf-book, .grid-item, .compact-row, .car-item'), 12);
    }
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

  const page = h('div', { class: 'library lib-' + settings.libraryView }, header, h('main', { class: 'lib-main' }, installCta(), search, content), fab, drop, tabBar('library'));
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
    d.sample ? null : h('button', { class: 'menu-item', onClick: () => {
      s.close();
      if (d.publishedAt && d.cloudId) ctx.go('#/portal/b/' + d.cloudId);
      else setTimeout(() => publishSheet(d, ctx, { onDone: () => route({ silent: true }) }), 220);
    } }, icon(d.publishedAt ? 'globe' : 'upload'), d.publishedAt ? t('openInPortal') : t('publish')),
    h('button', { class: 'menu-item danger', onClick: async () => {
      // В корзину: книгу можно вернуть ещё 30 дней
      d.deletedAt = Date.now();
      await putDoc(d);
      s.close();
      route({ silent: true });
      toastAction(t('movedToTrash'), t('undo'), async () => { delete d.deletedAt; d.restoredAt = Date.now(); await putDoc(d); route({ silent: true }); });
    } }, icon('trash'), t('delete'))));
}

// ---------------- Счётчик посетителей ----------------
// Раз в сутки (по UTC) приложение сообщает серверу, что его открыли: без профиля и без данных об устройстве,
// кроме типа (iPhone / Android / компьютер), языка и того, установлено ли приложение.
function hello() {
  const day = new Date().toISOString().slice(0, 10);
  let last = null;
  try { last = localStorage.getItem('fixa.hello'); } catch {}
  if (last === day || !navigator.onLine) return;
  try { localStorage.setItem('fixa.hello', day); } catch {}
  const body = { first: !last && !settings.onboarded, app: isStandalone(), os: IS_IOS ? 'ios' : IS_ANDROID ? 'android' : 'desktop', lang };
  api('/api/hello', { method: 'POST', body, keepalive: true }).catch(() => { try { localStorage.setItem('fixa.hello', last || ''); } catch {} });
}

// ---------------- Нижняя панель вкладок ----------------
function tabBar(active) {
  const me = cachedMe();
  // Точка: непрочитанные уведомления в профиле или ещё не открытый «Путь»
  const dot = (key) => (key === 'me' && me?.unread) || (key === 'world' && (!journeyState.visited || (journeyState.lookNew || []).length > 0));
  const tab = (key, hash, ic, label) => h('button', {
    class: 'tab ' + key + '-tab' + (active === key ? ' on' : ''), 'aria-current': active === key ? 'page' : null,
    onClick: () => { if (view.key === key) window.scrollTo({ top: 0, behavior: 'smooth' }); else ctx.go(hash); },
  }, key === 'me' && me ? avatarEl(me, 24) : icon(ic, 23), h('span', { text: label }), dot(key) ? h('i', { class: 'tab-dot', 'aria-hidden': 'true' }) : null);
  return h('nav', { class: 'tabbar', 'aria-label': t('navigation') },
    tab('library', '#/', 'books', t('library')), tab('world', '#/world', 'lantern', t('world')),
    tab('portal', '#/portal', 'campfire', t('club')), tab('me', '#/me', 'user', t('profile')));
}

function installCta() {
  if (isStandalone() || localStorage.getItem('fixa.installDismissed')) return null;
  if (!IS_IOS && !IS_ANDROID && !canPrompt()) return null;
  const el = h('div', { class: 'install' },
    h('span', { class: 'install-ic' }, icon('download', 20)),
    h('span', { class: 'install-text' }, h('strong', { text: t('install') }), h('small', { text: canPrompt() ? installText() : t('installHow') + ' →' })),
    h('button', { class: 'btn small', onClick: async () => {
      if (canPrompt()) { if (await promptInstall()) { toast(t('installed')); el.remove(); } }
      else installSheet();
    } }, canPrompt() ? t('install') : t('installHow')),
    h('button', { class: 'icon-btn', 'aria-label': t('cancel'), onClick: () => { localStorage.setItem('fixa.installDismissed', '1'); el.remove(); } }, icon('close', 18)));
  return el;
}

// ---------------- Добавление текста ----------------

function addMenu() {
  haptic();
  // Лимит проверяем заранее: Safari открывает выбор файла только синхронно по нажатию
  // На iOS и Android фильтр accept скрывает FB2/EPUB (у них нет системного типа), поэтому там его не задаём
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', accept: IS_IOS || IS_ANDROID ? null : ACCEPT, tabindex: '-1',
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

// Юридические страницы есть на en/ru/uk: /legal/privacy, /legal/privacy.ru … (адреса без .html — такие отдаёт
// Cloudflare; с .html он перенаправляет, и поисковик считает их «страницами с переадресацией»)
const legalUrl = (url) => (lang === 'ru' || lang === 'uk' ? `${url}.${lang}` : url);

// ---------------- Настройки ----------------
function settingsSheet() {
  const langSel = h('select', { class: 'input', 'aria-label': t('language'), onChange: (e) => { setLang(e.target.value); s.close(); route(); } },
    Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: k === lang }, v)));

  const body = h('div', { class: 'settings' },
    h('h3', { class: 'sheet-title', text: t('settings') }),
    h('section', { class: 'group support-group' },
      h('button', { class: 'group-row', onClick: openPatreon }, icon('heart'), h('span', {}, h('strong', { text: t('supportBtn') }), h('small', { class: 'block muted', text: t('supportShort') })), h('span', { class: 'chev', text: '›' })),
      h('a', { class: 'group-row', href: 'mailto:' + CONFIG.supportEmail }, icon('mail'), h('span', {}, h('strong', { text: t('contact') }), h('small', { class: 'block muted', text: CONFIG.supportEmail })), h('span', { class: 'chev', text: '›' }))),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => ctx.go('#/me'), 220); } },
        cachedMe() ? avatarEl(cachedMe(), 26) : icon('user'), h('span', {}, h('strong', { text: cachedMe()?.name || t('profileTitle') }), h('small', { class: 'block muted', text: cachedMe() ? '@' + cachedMe().handle : t('profileShort') })), h('span', { class: 'chev', text: '›' })),
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => backupSheet(ctx), 220); } }, icon('shield'), t('backupTitle'), h('span', { class: 'chev', text: '›' })),
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => trashSheet(ctx), 220); } }, icon('trash'), t('trash'), h('span', { class: 'chev', text: '›' }))),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => ctx.go('#/stats'), 220); } }, icon('chart'), t('statsTitle'), h('span', { class: 'chev', text: '›' })),
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => import('./speedtest.js').then((m) => m.openSpeedTest(ctx)), 220); } }, icon('bolt'), t('speedTest'), h('span', { class: 'chev', text: '›' }))),
    h('section', { class: 'group' },
      h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => import('./appearance.js').then((m) => m.appearanceSheet(ctx)), 200); } }, icon('textsize'), t('appearance'), h('span', { class: 'chev', text: '›' })),
      h('label', { class: 'group-row' }, h('span', { text: t('language') }), langSel),
      'vibrate' in navigator ? h('label', { class: 'group-row switch-row' }, h('span', { text: t('haptics') }),
        h('input', { type: 'checkbox', role: 'switch', checked: settings.haptics !== false, onChange: (e) => { setSetting('haptics', e.target.checked); if (e.target.checked) haptic(12); } })) : null),
    h('section', { class: 'group' },
      h('a', { class: 'group-row', href: legalUrl(CONFIG.privacyUrl), target: '_blank', rel: 'noopener' }, t('privacy')),
      h('a', { class: 'group-row', href: legalUrl(CONFIG.termsUrl), target: '_blank', rel: 'noopener' }, t('terms'))),
    h('p', { class: 'muted small center', text: 'Fixa · v' + CONFIG.version + ' · ' + t('freeForever') }));

  const s = sheet(body, { tall: true, onClose: () => { if (location.hash.startsWith('#/settings')) leaveSheetRoute('#/'); } });
}

// ---------------- Онбординг ----------------
function onboarding() {
  let page = 0;
  const startLang = lang;
  const steps = () => ['lang', 'toggle', 'slider', 'list', ...(shouldOfferInstall() ? ['install'] : [])];
  const stage = h('div', { class: 'ob-stage' });
  const dots = h('div', { class: 'dots' });
  const next = h('button', { class: 'btn primary big', onClick: () => { if (page < steps().length - 1) { page++; paint(); } else finish(); } });
  const el = h('div', { class: 'onboarding', role: 'dialog', 'aria-modal': 'true' }, stage, dots, next);
  document.body.append(el);
  syncThemeColor();

  function demo(kind) {
    if (kind === 'lang') {
      return h('div', { class: 'ob-langs', role: 'radiogroup', 'aria-label': t('language') }, Object.entries(LANGS).map(([k, v]) =>
        h('button', { class: 'ob-lang' + (k === lang ? ' on' : ''), role: 'radio', 'aria-checked': String(k === lang), lang: k, onClick: () => {
          if (k !== lang) { setLang(k); haptic(); }
          paint();
        } }, h('span', { text: v }), k === lang ? icon('check', 20) : '')));
    }
    if (kind === 'toggle') {
      const p = h('p', { class: 'preview' });
      let on = false;
      const sw = h('input', { type: 'checkbox', role: 'switch', onChange: (e) => { on = e.target.checked; paintP(); } });
      const paintP = () => p.replaceChildren(bionicFragment(t('sample'), 0.5, on));
      paintP();
      setTimeout(() => { if (!on && sw.isConnected) { sw.checked = on = true; paintP(); } }, 1200);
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
    if (kind === 'install') return installGuide({ onInstalled: finish });
    return h('ul', { class: 'ob-list' }, ['obRow1', 'obRow2', 'obRow3', 'obRow4'].map((k, i) =>
      h('li', {}, icon(['download', 'book', 'check', 'play'][i], 18), t(k))));
  }

  const PAGES = {
    lang: () => ({ icon: 'globe', stroke: true, title: t('obLangTitle'), text: t('obLangText') }),
    toggle: () => ({ icon: 'bolt', title: t('obTitle1'), text: t('obText1') }),
    slider: () => ({ icon: 'textsize', title: t('obTitle2'), text: t('obText2') }),
    list: () => ({ icon: 'book', title: t('obTitle3'), text: t('obText3') }),
    install: () => ({ icon: 'download', stroke: true, title: installTitle(), text: installText() }),
  };

  function paint() {
    const list = steps();
    page = Math.min(page, list.length - 1);
    const kind = list[page];
    const p = PAGES[kind]();
    stage.replaceChildren(h('div', { class: 'ob-page' },
      h('div', { class: 'app-badge' + (p.stroke ? ' stroke' : '') }, icon(p.icon, 28)),
      h('h1', {}, ...p.title.split('\n').flatMap((l, i) => (i ? [h('br'), l] : [l]))),
      h('p', { class: 'muted', text: p.text }), demo(kind)));
    dots.replaceChildren(...list.map((_, i) => h('span', { class: i === page ? 'on' : '' })));
    next.textContent = page < list.length - 1 ? t('continue') : t('startReading');
    el.setAttribute('aria-label', p.title.replace('\n', ' '));
  }

  function finish() {
    if (!el.isConnected || el.classList.contains('closing')) return;
    setSetting('onboarded', true);
    el.classList.add('closing');
    syncThemeColor();
    if (lang !== startLang) route({ force: true }); // библиотека позади нарисована на прежнем языке
    setTimeout(() => el.remove(), 250);
    navigator.storage?.persist?.().catch(() => {});
  }
  window.addEventListener('fixa-installed', finish, { once: true });
  paint();
}

// ---------------- Роутер ----------------
// Экраны: библиотека (#/, листы #/settings, #/stats, #/speedtest), читалка (#/read/id),
// портал (#/portal, книга #/portal/b/id), профиль пользователя (#/u/ник), мой профиль (#/me)
let view = { key: '', onSub: null };
let lastKey = '';

function parseHash(hash) {
  const m = /^#\/read\/([\w-]{8,64})$/.exec(hash);
  if (m) return { key: 'read:' + m[1], id: m[1] };
  if (hash === '#/portal' || hash.startsWith('#/portal/')) return { key: 'portal', sub: hash.slice(9) };
  const u = /^#\/u\/([A-Za-z0-9_]{3,20})$/.exec(hash);
  if (u) return { key: 'user:' + u[1].toLowerCase(), handle: u[1] };
  if (hash === '#/me') return { key: 'me' };
  // «Мир» (2.0): главный экран, домик, наряды, карта; «Путь» и «Витрина» — свои экраны внутри «Мира»
  if (hash === '#/journey' || hash === '#/world/path') return { key: 'path' };
  if (hash === '#/shelf' || hash === '#/world/showcase') return { key: 'showcase' };
  if (hash === '#/world') return { key: 'world', sub: '' };
  const w = /^#\/world\/(home|wardrobe|map)$/.exec(hash);
  if (w) return { key: 'world-' + w[1], sub: w[1] };
  if (hash === '#/admin' || hash.startsWith('#/admin/')) return { key: 'admin', sub: hash.slice(8) };
  return { key: 'library', sub: hash.replace(/^#\/?/, '') };
}

const rememberSession = (id) => { try { localStorage.setItem('fixa.session', JSON.stringify({ id, at: Date.now() })); } catch {} };
const forgetSession = () => { try { localStorage.removeItem('fixa.session'); } catch {} };

function librarySub(sub) {
  if (sub === 'settings') settingsSheet();
  else if (sub === 'stats') statsSheet(ctx);
  else if (sub === 'speedtest') import('./speedtest.js').then((m) => { history.replaceState(null, '', '#/'); m.openSpeedTest(ctx); });
  else if (!sub) document.querySelectorAll('dialog[open]').forEach((d) => d.close());
}

// У каждого экрана своё место прокрутки, как у вкладок на iPhone: вернулись — оказались там же.
const scrollMem = new Map();
let stopRestore = null;
function restoreScroll(y) {
  stopRestore?.();
  const fits = () => document.scrollingElement.scrollHeight - innerHeight >= y - 1;
  if (!y || fits()) { window.scrollTo(0, y || 0); return; }
  window.scrollTo(0, 0);
  // Содержимое ещё догружается — вернёмся на место, как только страница дорастёт (или человек начнёт листать сам)
  const ro = new ResizeObserver(() => { if (fits()) { stop(); window.scrollTo(0, y); } });
  const stop = () => { ro.disconnect(); clearTimeout(timer); removeEventListener('touchstart', stop, true); removeEventListener('wheel', stop, true); stopRestore = null; };
  const timer = setTimeout(stop, 2500);
  ro.observe(root);
  addEventListener('touchstart', stop, { capture: true, passive: true });
  addEventListener('wheel', stop, { capture: true, passive: true });
  stopRestore = stop;
}

async function route(opts = {}) {
  const p = parseHash(location.hash || '#/');
  lastKey = p.key;
  // Тот же экран, другой лист (например, книга в портале) — не перерисовываем
  if (!opts.silent && !opts.force && view.key === p.key && view.onSub) { view.onSub(p.sub || ''); return; }
  const fromY = Math.round(window.scrollY), same = view.key === p.key;
  if (view.key && !view.key.startsWith('read:')) scrollMem.set(view.key, fromY);
  if (opts.navigated) document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  cleanup();
  cleanup = () => {};
  view = { key: p.key, onSub: null };
  if (p.id) {
    cleanup = await renderReader(root, p.id, ctx);
    rememberSession(p.id);
  } else {
    forgetSession();
    if (p.key === 'portal') {
      const r = renderPortal(root, ctx, { sub: opts.silent ? '' : p.sub, animate: opts.animate });
      cleanup = r.cleanup; view.onSub = r.onSub;
    } else if (p.key === 'me') {
      cleanup = renderMe(root, ctx, { animate: opts.animate }).cleanup;
    } else if (p.key === 'world' || p.key.startsWith('world-')) {
      const m = await import('./world.js');
      if (lastKey !== p.key) return; // пока модуль грузился, ушли на другой экран
      cleanup = m.renderWorld(root, ctx, { animate: opts.animate, sub: p.sub }).cleanup;
    } else if (p.key === 'path') {
      const m = await import('./journey-ui.js');
      if (lastKey !== 'path') return;
      cleanup = m.renderJourney(root, ctx, { animate: opts.animate }).cleanup;
    } else if (p.key === 'showcase') {
      const m = await import('./shelf.js');
      if (lastKey !== 'showcase') return;
      cleanup = m.renderShelf(root, ctx, { animate: opts.animate }).cleanup;
    } else if (p.key === 'admin') {
      // Панель модератора — отдельный модуль, грузится только у команды; сервер всё равно проверяет права
      if (!cachedMe()?.isAdmin) { history.replaceState(null, '', '#/me'); return route(opts); }
      try {
        const r = (await import('./admin.js')).renderAdmin(root, ctx, { sub: p.sub });
        cleanup = r.cleanup; view.onSub = r.onSub;
      } catch { history.replaceState(null, '', '#/me'); return route(opts); }
    } else if (p.handle) {
      cleanup = renderUser(root, ctx, p.handle).cleanup;
    } else {
      cleanup = await renderLibrary({ animate: opts.animate });
      view.onSub = librarySub;
      if (!opts.silent) librarySub(p.sub);
    }
  }
  if (opts.enter) root.firstElementChild?.classList.add('fx-enter');
  if (!p.id) restoreScroll(same ? fromY : scrollMem.get(p.key) || 0);
  syncThemeColor();
}

// ---------------- Анимации переходов (View Transitions) ----------------
const canVT = () => typeof document.startViewTransition === 'function' && !window.__fixaNoVT && !matchMedia('(prefers-reduced-motion: reduce)').matches;

function viewTransition(kind, update) {
  if (!canVT()) return update();
  document.documentElement.dataset.vt = kind;
  const vt = document.startViewTransition(update);
  vt.finished.finally(() => { delete document.documentElement.dataset.vt; });
}

/** Обложка «раскрывается» в страницу книги и обратно сжимается в обложку */
function bookTransition(id, opening) {
  if (!canVT()) return route({ navigated: true, enter: true });
  const name = (el) => { el?.style.setProperty('view-transition-name', 'fx-book'); return el; };
  const coverOf = () => [...document.querySelectorAll('.cover[data-doc]')].find((c) => {
    if (c.dataset.doc !== id) return false;
    const r = c.getBoundingClientRect();
    return r.width > 20 && r.bottom > 0 && r.top < innerHeight;
  });
  let named = name(opening ? coverOf() : document.querySelector('.reader-view'));
  document.documentElement.dataset.vt = 'book';
  const vt = document.startViewTransition(async () => {
    named?.style.removeProperty('view-transition-name');
    await route({ navigated: true });
    named = name(opening ? document.querySelector('.reader-view') : coverOf());
  });
  vt.finished.finally(() => { named?.style.removeProperty('view-transition-name'); delete document.documentElement.dataset.vt; });
}

const TABS = ['library', 'world', 'portal', 'me'];
const tabOf = (key) => (key === 'admin' ? 'me' : key === 'path' || key === 'showcase' || key.startsWith('world') ? 'world' : key.startsWith('user:') ? 'portal' : TABS.find((k) => k === key) || 'library');
function onHashChange() {
  // Лист открыт переходом внутри приложения — пометим запись истории, чтобы закрытие вернуло шаг назад
  if (/^#\/(settings|stats)$|^#\/portal\/b\//.test(location.hash) && !history.state) history.replaceState({ fxSheet: location.hash }, '');
  const next = parseHash(location.hash || '#/');
  const prev = lastKey;
  const toReader = next.key.startsWith('read:'), fromReader = prev.startsWith('read:');
  if (toReader !== fromReader) return bookTransition((toReader ? next.key : prev).slice(5), toReader);
  if (TABS.includes(prev) && TABS.includes(next.key) && prev !== next.key) return viewTransition('tab', () => route({ navigated: true, animate: true }));
  if (prev !== next.key && !canVT()) return route({ navigated: true, enter: true });
  if (prev !== next.key) return viewTransition('tab', () => route({ navigated: true }));
  route({ navigated: true });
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
// Браузер разрешил установку — показать кнопку в библиотеке
window.addEventListener('fixa-installable', () => { if (view.key === 'library' && !document.querySelector('.onboarding')) route({ silent: true }); });
window.addEventListener('hashchange', onHashChange);
window.addEventListener('offline', () => toast(t('offline')));

// iPhone, приложение с экрана «Домой»: после поворота экрана туда и обратно Safari оставляет документ сдвинутым
// на высоту строки состояния (visualViewport.offsetTop ≈ 59, а scrollY = 0). Нарисовано всё на месте, но касания
// попадают на эти 59 px ниже — кнопки сверху «не нажимаются». Прокрутка «на то же место» возвращает его обратно.
// Пока открыта клавиатура или экран увеличен двумя пальцами, сдвиг законный — не трогаем.
export function fixStuckViewport() {
  const vv = window.visualViewport;
  if (!vv || Math.abs(vv.scale - 1) > 0.01 || innerHeight - vv.height > 150) return false;
  const shift = document.body.getBoundingClientRect().top + window.scrollY;
  if (Math.abs(vv.offsetTop) < 1 && Math.abs(vv.offsetLeft) < 1 && shift > -1) return false;
  const y = Math.max(0, Math.round(window.scrollY));
  window.scrollTo(0, y);
  document.documentElement.scrollTop = y;
  document.body.scrollTop = 0;
  return true;
}
// Поворот «досчитывается» несколько кадров — проверяем сразу и ещё несколько раз
let vvTimers = [];
function scheduleViewportFix() {
  vvTimers.forEach(clearTimeout);
  fixStuckViewport();
  vvTimers = [150, 400, 800, 1500].map((ms) => setTimeout(fixStuckViewport, ms));
}
window.addEventListener('resize', scheduleViewportFix);
window.addEventListener('orientationchange', scheduleViewportFix);
screen.orientation?.addEventListener?.('change', scheduleViewportFix);
window.visualViewport?.addEventListener('resize', scheduleViewportFix);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleViewportFix(); });

(async function start() {
  document.documentElement.lang = lang;
  applyLook();
  // Ссылка на книгу вида /b/ID (у неё превью в соцсетях) — открываем страницу книги в портале
  const bookLink = /^\/b\/([\w-]{6,32})\/?$/.exec(location.pathname);
  if (bookLink) history.replaceState(null, '', '/#/portal/b/' + bookLink[1]);
  await seedSample();
  purgeTrash().catch(() => {});
  // «Путь читателя»: прочтения и опыт (в первый раз — перенос уже прочитанного)
  await initJourney().catch((e) => console.warn(e));
  // Приложение закрыли посреди книги — открываем её снова на том же месте
  const q = new URLSearchParams(location.search);
  const sharing = q.has('text') || q.has('url') || q.has('title');
  if (!sharing && settings.onboarded && (!location.hash || location.hash === '#/')) {
    try {
      const last = JSON.parse(localStorage.getItem('fixa.session') || 'null');
      const d = last?.id && Date.now() - last.at < 30 * 864e5 ? await getDoc(last.id) : null;
      if (d && !d.deletedAt) history.replaceState(null, '', '#/read/' + d.id);
    } catch {}
  }
  initBounce();
  hello();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') hello(); });
  // Касание заголовка экрана — плавно наверх (как касание строки состояния на iPhone)
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('.lib-bar h1') && !e.target.closest('button, a, input') && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  await route({ animate: true });
  // Профиль: обновляем с сервера и синхронизируем облако в фоне
  if (cachedMe()) refreshMe().then((me) => { if (me && settings.cloudSync) scheduleSync(3000); });
  let statsTimer = 0;
  onStats(() => { if (cachedMe()) { clearTimeout(statsTimer); statsTimer = setTimeout(() => pushStats(), 20000); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && cachedMe()) pushStats({ keepalive: true }); });
  // Вернулись в приложение — подтянуть профиль и счётчик уведомлений (не чаще раза в минуту)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !cachedMe() || Date.now() - (window.__fixaLastSeenCheck || 0) < 60000) return;
    window.__fixaLastSeenCheck = Date.now();
    refreshMe();
  });
  onAuth((me) => {
    if (me) scheduleSync(1500);
    const nav = document.querySelector('.tabbar');
    if (nav && !location.hash.startsWith('#/read')) nav.replaceWith(tabBar(tabOf(view.key)));
  });
  const opens = countOpen();
  // Пришли по ссылке на книгу — сначала книга, знакомство с приложением покажем в следующий раз
  if (!settings.onboarded && !bookLink) onboarding();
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
  if ('serviceWorker' in navigator && secure) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // Установленное приложение может не перезапускаться днями — проверяем обновления при каждом возвращении
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // Вышла новая версия: тихо перезагружаемся, когда человек уходит из приложения (место чтения сохранено),
    // чтобы старый код не смешивался с новыми модулями
    let updated = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) updated = true; });
    document.addEventListener('visibilitychange', () => { if (updated && document.visibilityState === 'hidden') { updated = false; location.reload(); } });
  }
  // Обновляем статус подписки при возвращении в приложение
})();

