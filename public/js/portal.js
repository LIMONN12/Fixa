// Портал: общая библиотека, страницы книг, профили, публикация, жалобы, модерация и облако
import { h, icon, sheet, toast, toastAction, haptic, confirmSheet, debounce, stagger, fill, leaveSheetRoute } from './ui.js';
import { t, nf, pl, fmtDuration, lang } from './i18n.js';
import { api, cachedMe, refreshMe, setMe, onAuth, onMutate, errorText } from './api.js';
import { authSheet, avatarEl, editProfileSheet, addPasskeySheet, adminClaimSheet } from './auth.js';
import { coverEl, coverSrc } from './covers.js';
import { settings, setSetting } from './settings.js';
import { listDocs } from './db.js';
import { publishDoc, fetchBook, localByCloudId, syncNow, restoreMissing, cloudState, onCloud, compressionSupported } from './cloud.js';
import { CONFIG } from './config.js';
import { setRefresh } from './bounce.js';
import { GENRES, TITLES } from './journey-rules.js';
import { journey, shownTitle } from './journey.js';

// Жанры — одни на всё приложение (портал, «Путь читателя», сервер)
export { GENRES };
const LANG_NAMES = { en: 'English', ru: 'Русский', uk: 'Українська', de: 'Deutsch', fr: 'Français', es: 'Español', pl: 'Polski', ro: 'Română' };
const pcover = (b, cls) => coverEl({ id: 'p:' + b.id, title: b.title, author: b.author, src: coverSrc(b, cls !== 'cover-pbig') }, cls);
/** Имя с отметкой команды Fixa (модераторы) */
export const nameEl = (u, tag = 'strong') => h(tag, { class: 'uname' }, u?.name || '', u?.staff ? h('span', { class: 'staff', title: t('staffBadge'), 'aria-label': t('staffBadge') }, icon('shield', 13)) : null);
const openAdmin = (fn) => import('./admin.js').then(fn).catch(() => toast(t('errGeneric')));
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(/\.0$/, '')} ${t('mb')}` : `${Math.max(1, Math.round(n / 1024))} ${t('kb')}`);
const readTime = (words) => fmtDuration((words / Math.max(100, settings.wpm)) * 60000);
const rtf = () => new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
export function ago(ms) {
  // Сначала округляем, потом выбираем единицу: иначе бывало «60 секунд назад» и «24 часа назад»
  const s = Math.round((ms - Date.now()) / 1000);
  if (Math.abs(s) < 60) return rtf().format(s, 'second');
  const m = Math.round(s / 60);
  if (Math.abs(m) < 60) return rtf().format(m, 'minute');
  const hr = Math.round(s / 3600);
  if (Math.abs(hr) < 24) return rtf().format(hr, 'hour');
  return rtf().format(Math.round(s / 86400), 'day');
}

/** Нужен профиль: если не вошли — сначала лист входа */
export function requireSignIn(reason, then) {
  const me = cachedMe();
  if (me) return then(me);
  authSheet({ reason, onDone: then });
}

function stateEl(e, retry) {
  const off = e?.code === 'offline', closed = e?.code === 'portal_unavailable';
  return h('div', { class: 'pstate' },
    h('div', { class: 'empty-ic' }, icon(off ? 'cloud' : 'globe', 36)),
    h('h2', { text: off ? t('errOffline') : closed ? t('portalSoon') : errorText(e) }),
    off ? h('p', { class: 'muted', text: t('offlineLibraryOk') }) : null,
    retry && !closed ? h('button', { class: 'btn', onClick: retry }, icon('refresh', 18), t('retry')) : null);
}

const skeleton = () => h('div', { class: 'pcard skeleton', 'aria-hidden': 'true' }, h('span', { class: 'cover cover-p' }), h('span', { class: 'pcard-body' }, h('i'), h('i'), h('i')));

function bookCard(b, onOpen) {
  return h('button', { class: 'pcard', onClick: () => onOpen(b) },
    pcover(b, 'cover-p'),
    h('span', { class: 'pcard-body' },
      h('strong', { class: 'pcard-title', text: b.title }),
      b.author ? h('span', { class: 'pcard-author', text: b.author }) : null,
      h('span', { class: 'pcard-meta' },
        avatarEl(b.owner, 18), h('span', { class: 'pcard-owner', text: b.owner?.name || '' }),
        b.featured ? h('span', { class: 'pcard-stat feat-mark', title: t('featuredTitle') }, icon('star', 13)) : null,
        h('span', { class: 'pcard-stat' }, icon('heart', 13), nf(b.likes)),
        b.comments ? h('span', { class: 'pcard-stat' }, icon('chat', 13), nf(b.comments)) : null,
        h('span', { class: 'pcard-stat' }, icon('download', 13), nf(b.downloads)))));
}

function meButton(ctx) {
  const me = cachedMe();
  return h('button', { class: 'icon-btn tinted me-btn', 'aria-label': t('profile'), onClick: () => ctx.go('#/me') }, me ? avatarEl(me, 30) : icon('user'));
}

function shareLink(b) {
  // Короткая ссылка /b/ID: по ней мессенджеры и соцсети показывают обложку и название книги
  const url = `${location.origin}/b/${b.id}`;
  if (navigator.share) navigator.share({ title: b.title, text: t('shareBookText', { title: b.title }), url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast(t('linkCopied')), () => toast(url));
}

// ---------------- Каталог ----------------
const SORTS = [['new', 'sortNew'], ['trend', 'sortTrend'], ['top', 'sortBest'], ['feed', 'sortFeed']];
// Первая страница каталога по каждому запросу — в памяти до закрытия приложения; при входе и выходе сбрасывается
const listCache = new Map();
let cacheFor;
onAuth((me) => { const id = me?.id || ''; if (id !== cacheFor) { cacheFor = id; listCache.clear(); } });
onMutate(() => listCache.clear()); // что-то изменили в портале — в следующий раз каталог берётся с сервера
const store = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} };
const stored = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };

/** Колокольчик с числом непрочитанных уведомлений */
function bellButton(ctx) {
  const me = cachedMe();
  if (!me) return null;
  return h('button', { class: 'icon-btn tinted bell', 'aria-label': t('notifications') + (me.unread ? ` (${me.unread})` : ''), onClick: () => notesSheet(ctx) },
    icon('bell'), me.unread ? h('span', { class: 'dot', text: me.unread > 9 ? '9+' : String(me.unread) }) : null);
}

/** Объявление от команды: закрывается, пока не появится новое */
function noticeEl(site) {
  const n = site?.notice;
  if (!n || stored('fixa.notice') === String(n.id)) return null;
  const el = h('section', { class: 'notice', role: 'status' },
    h('span', { class: 'notice-ic' }, icon('bell', 18)),
    h('div', {}, h('strong', { text: t('noticeTitle') }), h('p', { text: n.text })),
    h('button', { class: 'icon-btn', 'aria-label': t('dismiss'), onClick: () => { store('fixa.notice', String(n.id)); el.remove(); } }, icon('close', 18)));
  return el;
}

export function renderPortal(root, ctx, { sub = '', animate = false } = {}) {
  let sort = SORTS.some(([k]) => k === sessionStorage.getItem('fixa.psort')) ? sessionStorage.getItem('fixa.psort') : 'new';
  if (sort === 'feed' && !cachedMe()) sort = 'new';
  let genre = '', blang = stored('fixa.plang');
  let q = '', offset = 0, seq = 0;
  const list = h('div', { class: 'plist' });
  const state = h('div', { class: 'slot-block' });
  const top = h('div', { class: 'portal-top' });
  const more = h('button', { class: 'btn more', hidden: true, onClick: () => load(false) }, t('showMore'));
  const input = h('input', { type: 'search', placeholder: t('portalSearch'), 'aria-label': t('portalSearch'), enterkeyhint: 'search' });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); load(true); }, 300));
  const setSort = (k) => {
    sort = k;
    sessionStorage.setItem('fixa.psort', k);
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === k)));
    load(true);
  };
  const seg = h('div', { class: 'segmented seg-4', role: 'radiogroup', 'aria-label': t('sort') }, SORTS.map(([k, label]) =>
    h('button', { role: 'radio', 'aria-checked': String(sort === k), dataset: { k }, onClick: () => {
      if (sort === k) return;
      if (k === 'feed') requireSignIn(t('signInToFollow'), () => setSort(k)); else setSort(k);
    } }, t(label))));
  // Язык книг и жанры — одной прокручиваемой строкой
  const langSel = h('select', { class: 'gchip gsel', 'aria-label': t('language') }, h('option', { value: '', text: t('langAll') }),
    Object.entries(LANG_NAMES).map(([k, name]) => h('option', { value: k, text: name, selected: k === blang })));
  langSel.addEventListener('change', () => { blang = langSel.value; store('fixa.plang', blang); langSel.classList.toggle('on', !!blang); load(true); });
  langSel.classList.toggle('on', !!blang);
  const chips = h('div', { class: 'gchips', role: 'group', 'aria-label': t('genre') }, langSel,
    [['', t('genreAll')], ...GENRES.map((g) => [g, t('g_' + g)])].map(([k, label]) => h('button', { class: 'gchip', 'aria-pressed': String(k === genre), dataset: { g: k }, onClick: () => {
      if (genre === k) return;
      genre = k;
      chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.g === k)));
      load(true);
    } }, label)));
  const bellSlot = h('span', { class: 'slot' }, bellButton(ctx));
  const header = h('header', { class: 'lib-bar club-bar' },
    h('div', { class: 'lb-titles' }, h('h1', { text: t('club') }), h('small', { class: 'muted', text: t('clubSub') })),
    h('button', { class: 'icon-btn tinted', 'aria-label': t('randomBook'), onClick: randomBook }, icon('dice')),
    bellSlot,
    h('button', { class: 'icon-btn tinted', 'aria-label': t('publish'), onClick: () => pickToPublish(ctx) }, icon('upload')),
    meButton(ctx));
  // Три вкладки: книги с файлами (читать в Fixa), все книги (каталог для «Отмечать») и люди (друзья)
  const TABS = ['fixa', 'all', 'people'];
  let tab = TABS.includes(sessionStorage.getItem('fixa.ptab')) ? sessionStorage.getItem('fixa.ptab') : 'fixa';
  const fixaPane = h('div', { class: 'club-pane' }, h('label', { class: 'search' }, icon('search', 18), input), seg, chips, top, state, list, more);
  const lazyPanes = {};
  const makePane = { all: () => import('./club.js').then((m) => m.allBooksPane(ctx)), people: () => import('./people.js').then((m) => m.peoplePane(ctx)) };
  const panes = h('div', { class: 'club-panes' });
  const tabs = h('div', { class: 'segmented club-tabs', role: 'tablist', 'aria-label': t('club') }, [['fixa', t('cbTabFixa')], ['all', t('cbTabAll')], ['people', t('cbTabPeople')]].map(([k, label]) =>
    h('button', { role: 'tab', 'aria-selected': String(tab === k), 'aria-checked': String(tab === k), dataset: { k }, onClick: () => { if (tab !== k) { tab = k; sessionStorage.setItem('fixa.ptab', k); haptic(); paintTab(); } } }, label)));
  function paintTab() {
    tabs.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.k === tab)); b.setAttribute('aria-checked', String(b.dataset.k === tab)); });
    if (tab === 'fixa') { fill(panes, fixaPane); return; }
    const k = tab;
    lazyPanes[k] ||= makePane[k]();
    lazyPanes[k].then((el) => { if (tab === k && page.isConnected) fill(panes, el); });
  }
  const main = h('main', { class: 'lib-main' }, tabs, panes);
  const page = h('div', { class: 'page portal' }, header, main, ctx.tabBar('portal'));
  fill(root, page);
  paintTab();
  // Потянуть вниз — обновить вкладку и счётчик уведомлений (карточки на месте, пока идёт загрузка)
  setRefresh(main, () => Promise.all([tab === 'fixa' ? load(true, true) : lazyPanes[tab]?.then((el) => el.refresh()), cachedMe() ? refreshMe() : null]));
  const offAuth = onAuth(() => fill(bellSlot, bellButton(ctx)));
  if (cachedMe()) refreshMe();

  async function randomBook(e) {
    const btn = e.currentTarget;
    btn.classList.remove('roll'); void btn.offsetWidth; btn.classList.add('roll');
    haptic(8);
    try { ctx.go('#/portal/b/' + (await api('/api/books/random' + (blang ? '?lang=' + blang : ''))).id); }
    catch (err) { toast(err.code === 'not_found' ? t('portalEmpty') : errorText(err)); }
  }

  function featuredEl(books) {
    if (!books?.length) return null;
    return h('section', { class: 'feat' },
      h('h4', { class: 'ap-title' }, icon('star', 14), t('featuredTitle')),
      h('div', { class: 'feat-row' }, books.map((b) => h('button', { class: 'feat-card', onClick: () => ctx.go('#/portal/b/' + b.id) },
        pcover(b, 'cover-feat'), h('strong', { text: b.title }), h('small', { class: 'muted', text: b.author || b.owner?.name || '' })))));
  }

  const pathFor = (off) => `/api/books?sort=${sort}&offset=${off}&q=${encodeURIComponent(q)}${genre ? '&genre=' + genre : ''}${blang ? '&lang=' + blang : ''}`;

  function show(d, reset) {
    if (reset) { fill(list, ); fill(state, ); fill(top, noticeEl(d.site), sort === 'feed' ? null : featuredEl(d.featured)); }
    const cards = d.books.map((b) => bookCard(b, (x) => ctx.go('#/portal/b/' + x.id)));
    list.append(...cards);
    if (reset && animate) { stagger(cards, 10); animate = false; }
    offset = d.next ?? offset;
    more.hidden = d.next == null;
    more.disabled = false;
    if (!list.children.length) {
      const plain = !q && !genre && !blang;
      fill(state, sort === 'feed'
        ? h('div', { class: 'pstate' }, h('div', { class: 'empty-ic' }, icon('users', 36)), h('h2', { text: t('feedEmpty') }), h('p', { class: 'muted', text: t('feedEmptyText') }))
        : h('div', { class: 'pstate' },
          h('div', { class: 'empty-ic' }, icon('globe', 36)),
          h('h2', { text: plain && sort !== 'trend' ? t('portalEmpty') : t('portalNothing') }),
          plain ? h('p', { class: 'muted', text: t('portalEmptyText') }) : null,
          plain ? h('button', { class: 'btn primary', onClick: () => pickToPublish(ctx) }, icon('upload', 18), t('publishFirst')) : null));
    }
  }

  /**
   * reset — с первой страницы; quiet — не показывать заглушки и не брать из памяти (обновление).
   * Первая страница каждого запроса помнится пару минут: при возврате на вкладку каталог виден сразу,
   * а если копии больше 15 секунд — тихо обновляется.
   */
  async function load(reset, quiet = false) {
    const my = ++seq;
    if (reset) offset = 0;
    const path = pathFor(offset);
    let shown = false;
    if (reset && !quiet) {
      const hit = listCache.get(path);
      if (hit && Date.now() - hit.t < 120000) {
        show(hit.d, true);
        if (Date.now() - hit.t < 15000) return;
        shown = true;
      } else { fill(state, ); fill(list, ...Array.from({ length: 5 }, skeleton)); more.hidden = true; }
    }
    more.disabled = true;
    try {
      const d = await api(path);
      if (my !== seq) return;
      if (reset) {
        listCache.set(path, { t: Date.now(), d });
        if (listCache.size > 16) listCache.delete(listCache.keys().next().value);
      }
      show(d, reset);
    } catch (e) {
      if (my !== seq) return;
      more.disabled = false;
      if (e.code === 'auth_required' && sort === 'feed') { setSort('new'); return; }
      // Уже есть что показать (копия из памяти или прежний список) — не заменяем его ошибкой
      if (shown || (quiet && list.children.length)) { if (quiet && !shown) toast(errorText(e)); return; }
      fill(list, );
      more.hidden = true;
      fill(state, stateEl(e, () => load(true)));
    }
  }
  load(true);

  let open = null;
  function onSub(s) {
    if (s.startsWith('b/')) {
      open?.close();
      open = bookSheet(s.slice(2), ctx, {
        onChange: () => load(true, true),
        onClose: () => { if (location.hash.startsWith('#/portal/b/')) leaveSheetRoute('#/portal'); },
      });
    } else open?.close();
  }
  if (sub) onSub(sub);
  return { cleanup: () => { seq++; offAuth(); lazyPanes.people?.then((el) => el.cleanup?.()); }, onSub };
}

// ---------------- Страница книги ----------------
export function bookSheet(id, ctx, { onChange, onClose } = {}) {
  const body = h('div', { class: 'pbook' }, h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const s = sheet(body, { tall: true, label: t('book'), onClose });
  load();

  async function load() {
    try {
      const [d, local] = await Promise.all([api('/api/books/' + encodeURIComponent(id)), localByCloudId(id)]);
      paint(d, local);
    } catch (e) { fill(body, stateEl(e, load)); }
  }

  function paint(d, local) {
    const b = d.book;
    let liked = d.liked, likes = b.likes;
    const likeBtn = h('button', { class: 'pill-btn like-btn' });
    const paintLike = () => {
      fill(likeBtn, icon('heart', 18), h('span', { text: nf(Math.max(0, likes)) }));
      likeBtn.classList.toggle('on', liked);
      likeBtn.setAttribute('aria-pressed', String(liked));
      likeBtn.setAttribute('aria-label', t(liked ? 'unlike' : 'like'));
    };
    likeBtn.addEventListener('click', () => requireSignIn(t('signInToLike'), async () => {
      liked = !liked; likes += liked ? 1 : -1; paintLike(); haptic(liked ? 12 : 6);
      if (liked) { likeBtn.classList.remove('pop'); void likeBtn.offsetWidth; likeBtn.classList.add('pop'); }
      try { const r = await api(`/api/books/${id}/like`, { method: 'POST', body: { on: liked } }); liked = r.liked; likes = r.likes; paintLike(); onChange?.(); }
      catch (e) { liked = !liked; likes += liked ? 1 : -1; paintLike(); toast(errorText(e)); }
    }));
    paintLike();

    const bar = h('span', { class: 'dl-bar' }, h('span'));
    const main = h('button', { class: 'btn primary big main-action' });
    const setMain = (doc) => {
      if (doc) {
        fill(main, icon('book', 20), t('read'));
        main.onclick = () => { s.close(); ctx.go('#/read/' + doc.id); };
      } else {
        fill(main, icon('download', 20), h('span', { text: t('downloadToLibrary') }), bar);
        main.onclick = download;
      }
    };
    async function download() {
      main.disabled = true; main.classList.add('loading');
      try {
        const book = await fetchBook(id, b.size, (p) => { bar.firstChild.style.transform = `scaleX(${p})`; }, b.cover);
        const doc = await ctx.saveBook(book, false, { cloudId: id, cloudOwn: !!d.own, source: 'portal', ...(GENRES.includes(b.genre) ? { genre: b.genre } : {}), ...(/^[a-z]{2}$/.test(b.lang || '') ? { lang: b.lang } : {}) });
        if (!doc) throw new Error('save');
        if (cachedMe() && !d.own) api(`/api/books/${id}/save`, { method: 'POST', body: {} }).catch(() => {});
        haptic(12);
        toast(t('downloaded'));
        main.classList.add('done');
        setMain(doc);
      } catch (e) { toast(errorText(e)); }
      main.disabled = false; main.classList.remove('loading');
    }
    setMain(local);

    const chips = h('div', { class: 'pchips' },
      h('span', { class: 'chip' }, icon('download', 14), nf(b.downloads)),
      b.genre ? h('span', { class: 'chip', text: t('g_' + b.genre) }) : null,
      b.featured ? h('span', { class: 'chip feat-chip' }, icon('star', 14), t('featuredTitle')) : null,
      b.words ? h('span', { class: 'chip', text: (b.words * 60000 / Math.max(100, settings.wpm) < 30000 ? '' : '≈ ') + readTime(b.words) }) : null,
      b.lang ? h('span', { class: 'chip', text: b.lang.toUpperCase() }) : null,
      h('span', { class: 'chip', text: fmtSize(b.size) }),
      b.visibility === 'private' ? h('span', { class: 'chip warn' }, icon('lock', 14), t('private')) : null,
      b.status === 'hidden' ? h('span', { class: 'chip warn', text: t('hiddenByReports') }) : null,
      b.status === 'pending' ? h('span', { class: 'chip warn' }, icon('clock', 14), t('pendingReview')) : null);

    const actions = h('div', { class: 'pactions' },
      likeBtn,
      h('button', { class: 'pill-btn', onClick: () => shareLink(b) }, icon('share', 18), h('span', { text: t('share') })),
      d.own ? null : h('button', { class: 'pill-btn', onClick: () => reportSheet(id) }, icon('flag', 18), h('span', { text: t('report') })));

    const mod = async (action, done) => {
      try { await api('/api/admin/books/' + id, { method: 'POST', body: { action } }); toast(t(done)); onChange?.(); if (action === 'remove') s.close(); else load(); }
      catch (e) { toast(errorText(e)); }
    };
    const row = (ic, label, onClick, cls = '') => h('button', { class: 'group-row ' + cls, onClick }, icon(ic), label);
    const tools = d.own || d.canModerate ? h('section', { class: 'group' },
      d.own ? row('pen', t('editDetails'), () => editBookSheet(b, () => { onChange?.(); load(); })) : null,
      d.own ? row(b.visibility === 'public' ? 'lock' : 'globe', t(b.visibility === 'public' ? 'makePrivate' : 'makePublic'), async () => {
        const vis = b.visibility === 'public' ? 'private' : 'public';
        try {
          const r = await api('/api/books/' + id, { method: 'PATCH', body: { visibility: vis } });
          toast(t(r.book.status === 'pending' ? 'pendingToast' : vis === 'public' ? 'madePublic' : 'madePrivate'), r.book.status === 'pending' ? 4200 : undefined); onChange?.(); load();
        } catch (e) { toast(errorText(e)); }
      }) : null,
      d.canModerate && (b.status !== 'ok' || b.reports > 0) ? row(b.status === 'pending' ? 'check' : 'undo', t(b.status === 'pending' ? 'modApprove' : 'modRestore'), () => mod('restore', 'modRestored')) : null,
      d.canModerate && b.status === 'ok' && b.visibility === 'public' ? row('eye', t('modHide'), () => mod('hide', 'modDone')) : null,
      d.canModerate && b.status === 'ok' && b.visibility === 'public' ? row('star', t(b.featured ? 'modUnfeature' : 'modFeature'), () => mod(b.featured ? 'unfeature' : 'feature', 'modDone')) : null,
      d.canModerate && !d.own && b.cover > 0 ? row('image', t('removeCover'), async () => {
        if (await confirmSheet({ title: t('removeCover'), text: t('removeCoverModText'), ok: t('removeCoverOk'), cancel: t('cancel'), danger: true })) mod('uncover', 'coverRemoved');
      }) : null,
      d.canModerate && !d.own && b.ownerId ? row('user', t('modOwner'), () => openAdmin((m) => m.userCard(b.ownerId, ctx))) : null,
      row('trash', t('deleteFromPortal'), async () => {
        if (!(await confirmSheet({ title: t('deleteFromPortal'), text: t('deleteFromPortalText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
        try { await api('/api/books/' + id, { method: 'DELETE' }); toast(t('deletedFromPortal')); s.close(); onChange?.(); }
        catch (e) { toast(errorText(e)); }
      }, 'danger')) : null;

    const shelf = (list, title) => list?.length ? h('section', { class: 'feat' },
      h('h4', { class: 'ap-title', text: title }),
      h('div', { class: 'feat-row' }, list.map((x) => h('button', { class: 'feat-card', onClick: () => { s.close(); setTimeout(() => ctx.go('#/portal/b/' + x.id), 200); } },
        pcover(x, 'cover-feat'), h('strong', { text: x.title }), h('small', { class: 'muted', text: x.author || '' }))))) : null;
    const moreBooks = shelf(d.more, t('moreFrom', { name: '@' + b.owner.handle }));
    const similarBooks = shelf(d.similar, t('similarBooks'));

    fill(body, 
      h('div', { class: 'pbook-head' }, pcover(b, 'cover-pbig'),
        h('div', { class: 'pbook-titles' }, h('h2', { text: b.title }), b.author ? h('p', { class: 'muted', text: b.author }) : null)),
      b.visibility === 'private' && !d.own ? null : main, actions, chips,
      b.description ? h('p', { class: 'pbook-desc', text: b.description }) : null,
      h('button', { class: 'owner-row', onClick: () => { s.close(); ctx.go('#/u/' + b.owner.handle); } },
        avatarEl(b.owner, 38), h('span', {}, nameEl(b.owner), h('small', { class: 'muted', text: '@' + b.owner.handle })), h('span', { class: 'chev', text: '›' })),
      b.visibility === 'public' && b.status === 'ok' ? commentsSection(id, b, d, ctx, s) : null,
      moreBooks,
      similarBooks,
      tools,
      h('p', { class: 'muted small center', text: t('publishedOn', { d: new Date(b.created * 1000).toLocaleDateString(lang) }) }));
    stagger(body.children, 8);
  }
  return s;
}

// ---------------- Комментарии ----------------
function commentsSection(bookId, b, d, ctx, bookDlg) {
  let total = b.comments || 0, next = null, replyTo = null;
  const title = h('h4', { class: 'ap-title' });
  const paintTitle = () => fill(title, icon('chat', 14), `${t('comments')} · ${nf(Math.max(0, total))}`);
  const listEl = h('div', { class: 'cmt-list' });
  const empty = h('p', { class: 'muted small cmt-empty', text: t('commentsEmpty'), hidden: true });
  const more = h('button', { class: 'btn small more', hidden: true, onClick: () => load() }, t('showMore'));
  const area = h('textarea', { class: 'input cmt-input', rows: 1, maxlength: 1000, placeholder: t('commentPh'), 'aria-label': t('commentPh'), enterkeyhint: 'send' });
  const grow = () => { area.style.height = 'auto'; area.style.height = Math.min(160, area.scrollHeight + 2) + 'px'; };
  area.addEventListener('input', () => { grow(); send.disabled = !area.value.trim(); });
  const replyBar = h('div', { class: 'cmt-reply', hidden: true });
  const setReply = (m) => {
    replyTo = m;
    replyBar.hidden = !m;
    if (m) { fill(replyBar, icon('undo', 14), h('span', { text: t('replyingTo', { name: m.user.name }) }), h('button', { class: 'icon-btn', 'aria-label': t('cancel'), onClick: () => setReply(null) }, icon('close', 16))); area.focus(); }
  };
  const send = h('button', { class: 'icon-btn cmt-send', disabled: true, 'aria-label': t('send'), onClick: () => requireSignIn(t('signInToComment'), async () => {
    const text = area.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      const r = await api(`/api/books/${bookId}/comments`, { method: 'POST', body: { body: text, parent: replyTo?.id } });
      area.value = ''; grow(); setReply(null);
      total = r.total; paintTitle(); empty.hidden = true;
      const el = item(r.comment);
      listEl.prepend(el);
      el.classList.add('fresh');
      haptic(10);
    } catch (e) { toast(errorText(e)); send.disabled = false; }
  }) }, icon('send', 20));
  const me = cachedMe();
  const form = !d.commentsOpen && !d.canModerate ? h('p', { class: 'muted small', text: t('commentsClosed') })
    : me?.banned || me?.muted ? h('p', { class: 'muted small', text: t(me.banned ? 'errBanned' : 'errMuted') })
      : h('div', { class: 'cmt-form' }, replyBar, h('div', { class: 'cmt-row' }, me ? avatarEl(me, 32) : null, area, send));

  function item(m) {
    const el = h('article', { class: 'cmt' },
      h('button', { class: 'cmt-av', 'aria-label': '@' + m.user.handle, onClick: () => { bookDlg.close(); setTimeout(() => ctx.go('#/u/' + m.user.handle), 200); } }, avatarEl(m.user, 32)),
      h('div', { class: 'cmt-main' },
        h('div', { class: 'cmt-head' }, nameEl(m.user), h('small', { class: 'muted', text: ago(m.created * 1000) })),
        m.replyTo ? h('small', { class: 'cmt-to' }, icon('undo', 12), m.replyTo.name) : null,
        h('p', { class: 'cmt-body', text: m.body }),
        h('div', { class: 'cmt-actions' },
          h('button', { onClick: () => requireSignIn(t('signInToComment'), () => setReply(m)) }, t('reply')),
          m.canDelete ? h('button', { onClick: async () => {
            if (!(await confirmSheet({ title: t('deleteComment'), text: t('deleteCommentText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
            try { await api('/api/comments/' + m.id, { method: 'DELETE' }); el.remove(); total--; paintTitle(); empty.hidden = !!listEl.children.length; toast(t('commentDeleted')); }
            catch (e) { toast(errorText(e)); }
          } }, t('delete')) : null,
          m.own ? null : h('button', { 'aria-label': t('reportComment'), onClick: () => requireSignIn(t('reportComment'), () => reportSheet(m.id, 'comment')) }, icon('flag', 13)))));
    return el;
  }

  async function load() {
    more.disabled = true;
    try {
      const r = await api(`/api/books/${bookId}/comments${next ? '?before=' + next : ''}`);
      listEl.append(...r.comments.map(item));
      next = r.next; more.hidden = !next; more.disabled = false;
      total = r.total; paintTitle();
      empty.hidden = !!listEl.children.length;
    } catch { more.hidden = true; }
  }
  paintTitle();
  load();
  return h('section', { class: 'cmts' }, title, form, empty, listEl, more);
}

// ---------------- Уведомления ----------------
export function notesSheet(ctx) {
  const body = h('div', { class: 'menu notes' }, h('h3', { class: 'sheet-title', text: t('notifications') }), h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const s = sheet(body, { tall: true, label: t('notifications') });
  const go = (hash) => { s.close(); setTimeout(() => ctx.go(hash), 200); };
  (async function load() {
    try {
      const d = await api('/api/me/notes');
      const line = (n) => t('note_' + n.kind, { name: n.actor?.name || '', book: n.book?.title || n.info || '' });
      fill(body, h('h3', { class: 'sheet-title', text: t('notifications') }),
        d.notes.length ? null : h('div', { class: 'pstate' }, h('div', { class: 'empty-ic' }, icon('bell', 36)), h('h2', { text: t('notesEmpty') }), h('p', { class: 'muted', text: t('notesEmptyText') })),
        ...d.notes.filter((n) => ['comment', 'reply', 'follow', 'friend_req', 'friend_ok', 'featured', 'approved', 'removed', 'banned'].includes(n.kind)).map((n) => h('button', {
          class: 'note' + (n.seen ? '' : ' new') + (n.kind.startsWith('friend') ? ' note-friend' : ''),
          onClick: () => { if (n.book) go('#/portal/b/' + n.book.id); else if ((n.kind === 'follow' || n.kind.startsWith('friend')) && n.actor) go('#/u/' + n.actor.handle); else if (n.kind === 'banned') go('#/me'); },
        },
          n.actor ? avatarEl(n.actor, 38) : h('span', { class: 'note-ic' }, icon(n.kind === 'featured' ? 'star' : n.kind === 'approved' ? 'check' : 'shield', 20)),
          h('span', { class: 'note-text' }, h('strong', { text: line(n) }),
            (n.kind === 'comment' || n.kind === 'reply' || n.kind === 'banned') && n.info ? h('span', { class: 'note-quote', text: n.info }) : null,
            h('small', { class: 'muted', text: ago(n.created * 1000) })))));
      if (d.unread) {
        api('/api/me/notes/seen', { method: 'POST', body: {} }).catch(() => {});
        const me = cachedMe();
        if (me) setMe({ ...me, unread: 0 });
      }
    } catch (e) { fill(body, stateEl(e, load)); }
  })();
  return s;
}

const genreSelect = (value) => h('select', { class: 'input', 'aria-label': t('genre') }, h('option', { value: '', text: t('genreNone') }),
  GENRES.map((g) => h('option', { value: g, text: t('g_' + g), selected: g === value })));

/** Правка названия, автора, описания и жанра своей книги */
function editBookSheet(b, onSaved) {
  const title = h('input', { class: 'input', type: 'text', maxlength: 200, value: b.title, 'aria-label': t('bookTitle') });
  const author = h('input', { class: 'input', type: 'text', maxlength: 120, value: b.author || '', 'aria-label': t('bookAuthor') });
  const desc = h('textarea', { class: 'input', rows: 4, maxlength: 2000, placeholder: t('descriptionPh'), 'aria-label': t('description') });
  desc.value = b.description || '';
  const genre = genreSelect(b.genre);
  const err = h('p', { class: 'auth-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary big', onClick: async () => {
    btn.disabled = true; err.textContent = '';
    try {
      await api('/api/books/' + b.id, { method: 'PATCH', body: { title: title.value.trim() || b.title, author: author.value.trim(), description: desc.value, genre: genre.value } });
      toast(t('saved')); s.close(); onSaved?.();
    } catch (e) { err.textContent = errorText(e); btn.disabled = false; }
  } }, t('save'));
  // Обложку можно убрать (например, если она не та); вернуть её модератор может только сам
  const coverRow = b.cover > 0 ? h('div', { class: 'edit-cover' }, pcover(b, 'cover-xs'), h('span', { class: 'muted small', text: t('coverOnPortal') }),
    h('button', { class: 'btn small danger-text', onClick: async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmSheet({ title: t('removeCover'), text: t('removeCoverText'), ok: t('removeCoverOk'), cancel: t('cancel'), danger: true }))) return;
      btn.disabled = true;
      try { await api(`/api/books/${b.id}/cover`, { method: 'DELETE' }); toast(t('coverRemoved')); coverRow.remove(); b.cover = 0; onSaved?.(); }
      catch (er) { toast(errorText(er)); btn.disabled = false; }
    } }, t('removeCoverOk'))) : null;
  const s = sheet(h('div', { class: 'publish' },
    h('h3', { class: 'sheet-title', text: t('editDetails') }),
    coverRow,
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookTitle') }), title),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookAuthor') }), author),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('genre') }), genre),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('description') }), desc),
    btn, err), { tall: true, label: t('editDetails') });
}

function reportSheet(id, kind = 'book') {
  let reason = 'copyright';
  const details = kind === 'book' ? h('textarea', { class: 'input', rows: 3, maxlength: 1000, placeholder: t('reportDetailsPh'), 'aria-label': t('reportDetailsPh') }) : null;
  const opts = h('div', { class: 'radio-list', role: 'radiogroup' }, ['copyright', 'illegal', 'spam', 'other'].map((k) =>
    h('button', { role: 'radio', 'aria-checked': String(k === reason), onClick: (e) => {
      reason = k;
      opts.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget)));
    } }, h('span', { class: 'radio-dot' }), t('reason_' + k))));
  const btn = h('button', { class: 'btn primary big', onClick: async () => {
    btn.disabled = true;
    try { await api(kind === 'book' ? `/api/books/${id}/report` : `/api/comments/${id}/report`, { method: 'POST', body: { reason, details: details?.value } }); toast(t('reportSent')); s.close(); }
    catch (e) { toast(errorText(e)); btn.disabled = false; }
  } }, t('send'));
  const s = sheet(h('div', { class: 'report' },
    h('h3', { class: 'sheet-title', text: t(kind === 'book' ? 'reportTitle' : 'reportComment') }),
    kind === 'book' ? h('p', { class: 'muted small', text: t('reportText', { email: CONFIG.supportEmail }) }) : null,
    opts, details, btn), { label: t('reportTitle') });
}

// ---------------- Публикация ----------------
/** Выбор книги из библиотеки для публикации */
export async function pickToPublish(ctx) {
  const docs = (await listDocs()).filter((d) => !d.deletedAt && !d.sample);
  if (!docs.length) { toast(t('nothingToPublish')); return; }
  const s = sheet(h('div', { class: 'menu' },
    h('h3', { class: 'sheet-title', text: t('choosePublish') }),
    docs.map((d) => h('button', { class: 'menu-item pick-row', onClick: () => { s.close(); setTimeout(() => publishSheet(d, ctx), 220); } },
      coverEl(d, 'cover-mini'), h('span', { class: 'pick-text' }, h('strong', { text: d.title }), d.author ? h('small', { class: 'muted', text: d.author }) : null),
      d.publishedAt ? h('span', { class: 'chip', text: t('published') }) : null))), { tall: true, label: t('choosePublish') });
}

export function publishSheet(doc, ctx, { onDone } = {}) {
  requireSignIn(t('signInToPublish'), () => {
    if (!compressionSupported()) { toast(t('errUnsupported')); return; }
    if (doc.cloudId && doc.cloudOwn && doc.publishedAt) {
      toastAction(t('alreadyPublished'), t('open'), () => ctx.go('#/portal/b/' + doc.cloudId));
      return;
    }
    let visibility = 'public';
    const title = h('input', { class: 'input', type: 'text', maxlength: 200, value: doc.title, 'aria-label': t('bookTitle') });
    const author = h('input', { class: 'input', type: 'text', maxlength: 120, value: doc.author || '', 'aria-label': t('bookAuthor') });
    const desc = h('textarea', { class: 'input', rows: 4, maxlength: 2000, placeholder: t('descriptionPh'), 'aria-label': t('description') });
    const genre = genreSelect('');
    const vis = h('div', { class: 'segmented', role: 'radiogroup' }, [['public', t('visPublic')], ['private', t('visPrivate')]].map(([k, label]) =>
      h('button', { role: 'radio', 'aria-checked': String(k === visibility), onClick: (e) => {
        visibility = k;
        vis.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget)));
        btn.lastChild.textContent = t(k === 'public' ? 'publish' : 'saveToCloud');
      } }, label)));
    const err = h('p', { class: 'auth-err', role: 'alert' });
    const btn = h('button', { class: 'btn primary big', onClick: async () => {
      btn.disabled = true; btn.classList.add('loading'); err.textContent = '';
      try {
        const meta = { visibility, title: title.value.trim() || doc.title, author: author.value.trim(), description: desc.value, genre: genre.value };
        const book = await publishDoc(doc, meta);
        haptic(12);
        s.close();
        toastAction(t(book.status === 'pending' ? 'pendingToast' : visibility === 'public' ? 'publishedToast' : 'savedToCloud'), t('open'), () => ctx.go('#/portal/b/' + book.id), book.status === 'pending' ? 7000 : undefined);
        onDone?.(book);
      } catch (e) { err.textContent = errorText(e); btn.disabled = false; btn.classList.remove('loading'); }
    } }, icon('upload', 20), h('span', { text: t('publish') }));
    const s = sheet(h('div', { class: 'publish' },
      h('h3', { class: 'sheet-title', text: t('publishTitle') }),
      h('div', { class: 'publish-head' }, coverEl(doc, 'cover-sm'), h('p', { class: 'muted small', text: t('publishNote') })),
      vis,
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookTitle') }), title),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookAuthor') }), author),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('genre') }), genre),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('description') }), desc),
      btn, err), { tall: true, label: t('publishTitle') });
  });
}

// ---------------- Профили ----------------
/** Уровень и звание из «Пути читателя» (у своего профиля — кнопка во вкладку «Путь») */
function journeyChip(jr, onClick) {
  if (!jr?.level) return null;
  const ti = TITLES.find((x) => x.id === jr.title) || TITLES[0];
  return h(onClick ? 'button' : 'span', { class: 'jr-chip', onClick },
    h('span', { 'aria-hidden': 'true', text: ti.icon }), t('jProfileLevel', { n: nf(jr.level), t: t('ti_' + ti.id) }));
}

/** Цифры под именем: [подпись, число, onClick?] */
function statsRow(list) {
  return h('div', { class: 'profile-stats' }, list.map(([label, n, onClick]) => h(onClick ? 'button' : 'span', { onClick, class: onClick ? 'ps-link' : null },
    h('strong', { text: nf(n || 0) }), h('small', { text: label }))));
}
/** Друзья, подписчики (кто не в друзьях) и публикации — у того, кто выкладывает книги */
function socialStats(d, onFriends) {
  const st = d.stats || {};
  const subs = st.subscribers ?? st.followers ?? 0;
  return [
    [pl(st.friends || 0, 'friends'), st.friends || 0, onFriends],
    [pl(subs, 'followers'), subs],
    ...(st.books ? [[pl(st.books, 'pubs'), st.books], [pl(st.likes || 0, 'likes'), st.likes]] : []),
  ];
}

function profileHeader(user, statsEl, action, jr = null, onJourney = null, note = null) {
  return h('section', { class: 'profile-head' },
    avatarEl(user, 84),
    nameEl(user, 'h2'),
    h('p', { class: 'muted', text: '@' + user.handle }),
    journeyChip(jr, onJourney),
    user.bio ? h('p', { class: 'profile-bio', text: user.bio }) : null,
    statsEl || null,
    note || null,
    action || null);
}

function booksList(books, ctx, title) {
  if (!books.length) return null;
  return h('section', { class: 'ap-group' },
    h('h4', { class: 'ap-title', text: `${title} · ${books.length}` }),
    h('div', { class: 'plist' }, books.map((b) => bookCard(b, () => bookSheet(b.id, ctx)))));
}

export function renderUser(root, ctx, handle) {
  const main = h('main', { class: 'lib-main' }, h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const page = h('div', { class: 'page profile' },
    h('header', { class: 'lib-bar' },
      h('button', { class: 'icon-btn tinted', 'aria-label': t('back'), onClick: () => (history.length > 1 ? history.back() : ctx.go('#/portal')) }, icon('back')),
      h('h1', { class: 'small-title', text: '@' + handle })),
    main, ctx.tabBar('portal'));
  fill(root, page);
  let alive = true, first = true;
  setRefresh(main, () => load());
  load();
  async function load() {
    try {
      // Свой профиль здесь — «Публичная страница»: виджеты такие, какими их видят не-друзья
      const path = '/api/users/' + encodeURIComponent(handle);
      const mine = cachedMe()?.handle === handle.toLowerCase();
      let [d, pm, people] = await Promise.all([api(path + (mine ? '?as=guest' : '')), import('./profile.js'), import('./people.js')]);
      if (d.own && !mine) d = await api(path + '?as=guest');
      if (!alive) return;
      const u = { ...d.user, relation: d.relation };
      // Друзья открыты смотрящему — число друзей открывает их список
      const friendsOpen = d.widgets?.friends && !d.widgets.friends.locked && d.stats?.friends ? () => people.userFriendsSheet(d.user, ctx) : null;
      const actions = h('div', { class: 'row center-row profile-acts' },
        d.own ? h('button', { class: 'btn small', onClick: () => editProfileSheet(cachedMe() || d.user, () => ctx.go('#/u/' + (cachedMe()?.handle || handle))) }, icon('pen', 16), t('editProfile'))
          : people.friendButton(u, { onChange: () => load() }),
        d.canModerate && d.user.id && !d.own ? h('button', { class: 'btn small', onClick: () => openAdmin((m) => m.userCard(d.user.id, ctx)) }, icon('shield', 16), t('modPanel')) : null);
      const note = d.relation === 'incoming' ? h('p', { class: 'fr-note' }, icon('userPlus', 16), t('frIncoming', { name: d.user.name }))
        : d.own ? h('button', { class: 'fr-note as-guest', onClick: () => people.privacySheet() }, icon('eye', 16), t('pfAsGuest')) : null;
      const P = pm.fromServer(d);
      fill(main,
        profileHeader(d.user, statsRow(socialStats(d, friendsOpen)), actions, d.journey || null, null, note),
        P ? pm.profileWidgets(P, ctx) : null,
        booksList(d.books, ctx, t('booksTitle')));
      if (first) { stagger(main.querySelectorAll('.profile-head > *, .pw'), 12); first = false; }
    } catch (e) { if (alive) fill(main, stateEl(e, load)); }
  }
  return { cleanup: () => { alive = false; } };
}

// ---------------- Мой профиль и облако ----------------
export function renderMe(root, ctx, { animate = false } = {}) {
  const main = h('main', { class: 'lib-main' });
  // Настройки и «Поддержать» в 2.0 живут здесь (шапка библиотеки отдана видам и «+»)
  const page = h('div', { class: 'page me' }, h('header', { class: 'lib-bar' }, h('h1', { text: t('profile') }),
    h('span', { class: 'spacer' }),
    h('button', { class: 'pill', onClick: () => import('./support.js').then((m) => m.supportSheet()), 'aria-label': t('supportBtn') }, icon('heart', 16), h('span', { class: 'pill-text', text: t('support') })),
    h('button', { class: 'icon-btn tinted me-settings', 'aria-label': t('settings'), onClick: () => ctx.go('#/me/settings') }, icon('gear'))), main, ctx.tabBar('me'));
  fill(root, page);
  let alive = true;
  const offAuth = onAuth(() => { if (alive) paint(); });
  const offCloud = onCloud(() => { if (alive) paintCloud(); });
  const cloudBox = h('section', { class: 'cloud-card' });
  // Прошлые виджеты и ответ сервера: при перерисовке (вход, приватность, обновление) страница не прыгает
  let paintSeq = 0, lastWidgets = null, lastServer = null;

  function paint() {
    const me = cachedMe();
    if (!me) {
      fill(main, h('section', { class: 'me-hero' },
        h('div', { class: 'auth-badge big' }, icon('user', 34)),
        h('h2', { text: t('profileTitle') }),
        h('p', { class: 'muted', text: t('profilePitch') }),
        h('ul', { class: 'ob-list' },
          h('li', {}, icon('cloud', 18), t('perkCloud')),
          h('li', {}, icon('globe', 18), t('perkPortal')),
          h('li', {}, icon('key', 18), t('perkPasskey'))),
        h('button', { class: 'btn primary big', onClick: () => authSheet({}) }, t('createOrSignIn'))));
      if (animate) stagger(main.querySelectorAll('.me-hero > *'), 8);
      return;
    }
    const mine = h('div');
    const until = me.banned && me.banned < 4102444800 ? new Date(me.banned * 1000).toLocaleDateString(lang) : '';
    const people = () => import('./people.js');
    const statsEl = h('div', { class: 'profile-stats', hidden: true });
    const showServer = (d) => {
      fill(mine, booksList(d.books, ctx, t('myPublications')) || '');
      fill(statsEl, ...statsRow(socialStats(d, d.stats?.friends ? () => people().then((m) => m.friendsSheet(ctx)) : null)).childNodes);
      statsEl.hidden = false;
    };
    const widgetsSlot = h('div', { class: 'pw-slot me-widgets' }, lastServer?.user?.handle === me.handle ? lastWidgets : null);
    fill(main,
      profileHeader(me, statsEl, h('div', { class: 'row center-row profile-acts' },
        h('button', { class: 'btn small', onClick: () => editProfileSheet(me, () => paint()) }, icon('pen', 16), t('editProfile')),
        h('button', { class: 'btn small', onClick: () => ctx.go('#/u/' + me.handle) }, icon('eye', 16), t('publicPage'))),
        { level: journey().level, title: shownTitle() }, () => ctx.go('#/journey')),
      me.banned ? h('section', { class: 'banned-card', role: 'alert' }, h('strong', {}, icon('ban', 18), t('bannedTitle')),
        h('p', { text: until ? t('bannedText', { d: until }) : t('bannedTextForever') }),
        me.banReason ? h('p', { text: t('banReason', { r: me.banReason }) }) : null,
        h('p', { class: 'muted small', text: t('bannedContact', { email: CONFIG.supportEmail }) })) : null,
      widgetsSlot,
      me.isAdmin ? h('section', { class: 'group' }, h('button', { class: 'group-row mod-row', onClick: () => ctx.go('#/admin') }, icon('shield'), t('modPanel'), h('span', { class: 'chev', text: '›' }))) : null,
      h('section', { class: 'group' },
        h('button', { class: 'group-row', onClick: () => notesSheet(ctx) }, icon('bell'), t('notifications'), me.unread ? h('span', { class: 'count', text: String(me.unread) }) : null, h('span', { class: 'chev', text: '›' })),
        h('button', { class: 'group-row me-friends', onClick: () => people().then((m) => m.friendsSheet(ctx)) }, icon('users'), t('frFriends'), me.requests ? h('span', { class: 'count', text: String(me.requests) }) : null, h('span', { class: 'chev', text: '›' })),
        h('button', { class: 'group-row me-privacy', onClick: () => people().then((m) => m.privacySheet()) }, icon('lock'), t('pvTitle'), h('span', { class: 'chev', text: '›' }))),
      cloudBox,
      mine,
      h('section', { class: 'group' },
        h('button', { class: 'group-row', onClick: () => addPasskeySheet() }, icon('key'), t('addPasskey'), h('span', { class: 'chev', text: '›' })),
        me.adminAvailable && !me.isAdmin ? h('button', { class: 'group-row', onClick: () => adminClaimSheet(() => paint()) }, icon('shield'), t('adminKey'), h('span', { class: 'chev', text: '›' })) : null,
        h('button', { class: 'group-row', onClick: async () => {
          await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
          setMe(null); toast(t('signedOut'));
        } }, icon('logout'), t('signOut')),
        h('button', { class: 'group-row danger', onClick: async () => {
          if (!(await confirmSheet({ title: t('deleteAccount'), text: t('deleteAccountText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
          try { await api('/api/me', { method: 'DELETE' }); setMe(null); toast(t('accountDeleted')); } catch (e) { toast(errorText(e)); }
        } }, icon('trash'), t('deleteAccount'))),
      h('p', { class: 'muted small center', text: t('passkeyFooter') }));
    if (lastServer?.user?.handle === me.handle) showServer(lastServer);
    paintCloud();
    if (animate) { stagger(main.children, 8); animate = false; }
    // Виджеты — из того, что на устройстве (сразу), друзья, цифры и мои публикации — с сервера
    const my = ++paintSeq;
    let widgets = null, server = null;
    import('./profile.js').then(async (pm) => {
      const P = await pm.fromLocal(me);
      if (!alive || my !== paintSeq) return;
      widgets = pm.profileWidgets(P, ctx, { priv: me.privacy });
      const known = server || (lastServer?.user?.handle === me.handle ? lastServer : null);
      if (known) widgets.setFriends(known.widgets?.friends || null, me.privacy);
      fill(widgetsSlot, widgets);
      lastWidgets = widgets;
    }).catch((e) => console.warn('profile widgets', e));
    api('/api/users/' + me.handle).then((d) => {
      if (!alive || my !== paintSeq) return;
      server = lastServer = d;
      showServer(d);
      widgets?.setFriends(d.widgets?.friends || null, me.privacy);
    }).catch(() => {});
  }

  function paintCloud() {
    const me = cachedMe();
    if (!me) return;
    const st = cloudState;
    const sw = h('input', { type: 'checkbox', role: 'switch', checked: settings.cloudSync, onChange: (e) => { setSetting('cloudSync', e.target.checked); if (e.target.checked) syncNow(); } });
    const used = st.storage ?? me.storage ?? 0, quota = st.quota ?? me.quota ?? 1;
    const line = st.running ? (st.total ? t('syncingN', { a: st.done, b: st.total }) : t('syncing'))
      : st.error === 'quota' ? t('cloudFull') : st.error === 'offline' ? t('errOffline') : st.error ? t('syncError')
        : st.last ? t('syncedAgo', { t: ago(st.last) }) : t('cloudIdle');
    fill(cloudBox, 
      h('div', { class: 'cloud-head' }, h('span', { class: 'cloud-ic' + (st.running ? ' spin' : '') }, icon(st.running ? 'refresh' : 'cloud', 22)),
        h('span', { class: 'cloud-text' }, h('strong', { text: t('cloudTitle') }), h('small', { class: 'muted', text: line }))),
      h('div', { class: 'cloud-bar' }, h('span', { style: { transform: `scaleX(${Math.min(1, used / quota)})` } })),
      h('small', { class: 'muted', text: t('cloudUsage', { a: fmtSize(used), b: fmtSize(quota), n: st.count ?? '—' }) }),
      h('label', { class: 'switch-row' }, h('span', { text: t('cloudAuto') }), sw),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', disabled: st.running, onClick: () => syncNow() }, icon('refresh', 16), t('syncNow')),
        st.missing?.length ? h('button', { class: 'btn small primary', disabled: st.running, onClick: async (e) => {
          e.currentTarget.disabled = true;
          const n = await restoreMissing(ctx.saveBook, (a, b) => toast(t('restoringN', { a, b }), 1200));
          toast(t('restoredN', { n }));
          paintCloud();
        } }, icon('download', 16), t('restoreN', { n: st.missing.length })) : null));
  }

  paint();
  setRefresh(main, async () => { await refreshMe(); if (alive && cachedMe()) syncNow(); });
  refreshMe().then(() => { if (alive) { paint(); if (cachedMe()) syncNow(); } });
  return { cleanup: () => { alive = false; offAuth(); offCloud(); } };
}
