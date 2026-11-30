// Портал: общая библиотека, страницы книг, профили, публикация, жалобы, модерация и облако
import { h, icon, sheet, toast, toastAction, haptic, confirmSheet, debounce, stagger, fill, leaveSheetRoute } from './ui.js';
import { t, nf, fmtDuration, lang } from './i18n.js';
import { api, cachedMe, refreshMe, setMe, onAuth, errorText } from './api.js';
import { authSheet, avatarEl, editProfileSheet, addPasskeySheet, adminClaimSheet } from './auth.js';
import { coverEl } from './covers.js';
import { settings, setSetting } from './settings.js';
import { listDocs } from './db.js';
import { publishDoc, fetchBook, localByCloudId, syncNow, restoreMissing, cloudState, onCloud, compressionSupported } from './cloud.js';
import { CONFIG } from './config.js';

const pcover = (b, cls) => coverEl({ id: 'p:' + b.id, title: b.title, author: b.author }, cls);
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(/\.0$/, '')} ${t('mb')}` : `${Math.max(1, Math.round(n / 1024))} ${t('kb')}`);
const readTime = (words) => fmtDuration((words / Math.max(100, settings.wpm)) * 60000);
const rtf = () => new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
function ago(ms) {
  const s = (ms - Date.now()) / 1000;
  if (Math.abs(s) < 60) return rtf().format(Math.round(s), 'second');
  if (Math.abs(s) < 3600) return rtf().format(Math.round(s / 60), 'minute');
  if (Math.abs(s) < 86400) return rtf().format(Math.round(s / 3600), 'hour');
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
        h('span', { class: 'pcard-stat' }, icon('heart', 13), nf(b.likes)),
        h('span', { class: 'pcard-stat' }, icon('download', 13), nf(b.downloads)))));
}

function meButton(ctx) {
  const me = cachedMe();
  return h('button', { class: 'icon-btn tinted me-btn', 'aria-label': t('profile'), onClick: () => ctx.go('#/me') }, me ? avatarEl(me, 30) : icon('user'));
}

function shareLink(b) {
  const url = `${location.origin}/#/portal/b/${b.id}`;
  if (navigator.share) navigator.share({ title: b.title, text: t('shareBookText', { title: b.title }), url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast(t('linkCopied')), () => toast(url));
}

// ---------------- Каталог ----------------
export function renderPortal(root, ctx, { sub = '', animate = false } = {}) {
  let sort = sessionStorage.getItem('fixa.psort') === 'top' ? 'top' : 'new';
  let q = '', offset = 0, seq = 0;
  const list = h('div', { class: 'plist' });
  const state = h('div');
  const more = h('button', { class: 'btn more', hidden: true, onClick: () => load(false) }, t('showMore'));
  const input = h('input', { type: 'search', placeholder: t('portalSearch'), 'aria-label': t('portalSearch'), enterkeyhint: 'search' });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); load(true); }, 300));
  const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('sort') }, [['new', t('sortNew')], ['top', t('sortTop')]].map(([k, label]) =>
    h('button', { role: 'radio', 'aria-checked': String(sort === k), onClick: (e) => {
      if (sort === k) return;
      sort = k;
      sessionStorage.setItem('fixa.psort', k);
      seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget)));
      load(true);
    } }, label)));
  const header = h('header', { class: 'lib-bar' },
    h('h1', { text: t('portal') }),
    h('button', { class: 'icon-btn tinted', 'aria-label': t('publish'), onClick: () => pickToPublish(ctx) }, icon('upload')),
    meButton(ctx));
  const page = h('div', { class: 'page portal' }, header,
    h('main', { class: 'lib-main' }, h('label', { class: 'search' }, icon('search', 18), input), seg, state, list, more), ctx.tabBar('portal'));
  fill(root, page);

  async function load(reset) {
    const my = ++seq;
    if (reset) { offset = 0; fill(state, ); fill(list, ...Array.from({ length: 5 }, skeleton)); more.hidden = true; }
    more.disabled = true;
    try {
      const d = await api(`/api/books?sort=${sort}&offset=${offset}&q=${encodeURIComponent(q)}`);
      if (my !== seq) return;
      if (reset) fill(list, );
      const cards = d.books.map((b) => bookCard(b, (x) => ctx.go('#/portal/b/' + x.id)));
      list.append(...cards);
      if (reset && animate) { stagger(cards, 10); animate = false; }
      offset = d.next ?? offset;
      more.hidden = d.next == null;
      more.disabled = false;
      if (!list.children.length) {
        fill(state, h('div', { class: 'pstate' },
          h('div', { class: 'empty-ic' }, icon('globe', 36)),
          h('h2', { text: q ? t('portalNothing') : t('portalEmpty') }),
          q ? null : h('p', { class: 'muted', text: t('portalEmptyText') }),
          q ? null : h('button', { class: 'btn primary', onClick: () => pickToPublish(ctx) }, icon('upload', 18), t('publishFirst'))));
      }
    } catch (e) {
      if (my !== seq) return;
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
        onChange: () => load(true),
        onClose: () => { if (location.hash.startsWith('#/portal/b/')) leaveSheetRoute('#/portal'); },
      });
    } else open?.close();
  }
  if (sub) onSub(sub);
  return { cleanup: () => { seq++; }, onSub };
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
        const book = await fetchBook(id, b.size, (p) => { bar.firstChild.style.transform = `scaleX(${p})`; });
        const doc = await ctx.saveBook(book, false, { cloudId: id, cloudOwn: !!d.own, source: 'portal' });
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
      b.words ? h('span', { class: 'chip', text: '≈ ' + readTime(b.words) }) : null,
      b.lang ? h('span', { class: 'chip', text: b.lang.toUpperCase() }) : null,
      h('span', { class: 'chip', text: fmtSize(b.size) }),
      b.visibility === 'private' ? h('span', { class: 'chip warn' }, icon('lock', 14), t('private')) : null,
      b.status === 'hidden' ? h('span', { class: 'chip warn', text: t('hiddenByReports') }) : null);

    const actions = h('div', { class: 'pactions' },
      likeBtn,
      h('button', { class: 'pill-btn', onClick: () => shareLink(b) }, icon('share', 18), h('span', { text: t('share') })),
      d.own ? null : h('button', { class: 'pill-btn', onClick: () => reportSheet(id) }, icon('flag', 18), h('span', { text: t('report') })));

    const tools = d.own || d.canModerate ? h('section', { class: 'group' },
      d.own ? h('button', { class: 'group-row', onClick: async () => {
        const vis = b.visibility === 'public' ? 'private' : 'public';
        try { await api('/api/books/' + id, { method: 'PATCH', body: { visibility: vis } }); toast(t(vis === 'public' ? 'madePublic' : 'madePrivate')); onChange?.(); load(); }
        catch (e) { toast(errorText(e)); }
      } }, icon(b.visibility === 'public' ? 'lock' : 'globe'), t(b.visibility === 'public' ? 'makePrivate' : 'makePublic')) : null,
      d.canModerate && (b.status === 'hidden' || b.reports > 0) ? h('button', { class: 'group-row', onClick: async () => {
        try { await api('/api/admin/books/' + id, { method: 'POST', body: { action: 'restore' } }); toast(t('modRestored')); onChange?.(); load(); }
        catch (e) { toast(errorText(e)); }
      } }, icon('undo'), t('modRestore')) : null,
      h('button', { class: 'group-row danger', onClick: async () => {
        if (!(await confirmSheet({ title: t('deleteFromPortal'), text: t('deleteFromPortalText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
        try { await api('/api/books/' + id, { method: 'DELETE' }); toast(t('deletedFromPortal')); s.close(); onChange?.(); }
        catch (e) { toast(errorText(e)); }
      } }, icon('trash'), t('deleteFromPortal'))) : null;

    fill(body, 
      h('div', { class: 'pbook-head' }, pcover(b, 'cover-pbig'),
        h('div', { class: 'pbook-titles' }, h('h2', { text: b.title }), b.author ? h('p', { class: 'muted', text: b.author }) : null)),
      main, actions, chips,
      b.description ? h('p', { class: 'pbook-desc', text: b.description }) : null,
      h('button', { class: 'owner-row', onClick: () => { s.close(); ctx.go('#/u/' + b.owner.handle); } },
        avatarEl(b.owner, 38), h('span', {}, h('strong', { text: b.owner.name }), h('small', { class: 'muted', text: '@' + b.owner.handle })), h('span', { class: 'chev', text: '›' })),
      tools,
      h('p', { class: 'muted small center', text: t('publishedOn', { d: new Date(b.created * 1000).toLocaleDateString(lang) }) }));
    stagger(body.children, 8);
  }
  return s;
}

function reportSheet(id) {
  let reason = 'copyright';
  const details = h('textarea', { class: 'input', rows: 3, maxlength: 1000, placeholder: t('reportDetailsPh'), 'aria-label': t('reportDetailsPh') });
  const opts = h('div', { class: 'radio-list', role: 'radiogroup' }, ['copyright', 'illegal', 'spam', 'other'].map((k) =>
    h('button', { role: 'radio', 'aria-checked': String(k === reason), onClick: (e) => {
      reason = k;
      opts.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget)));
    } }, h('span', { class: 'radio-dot' }), t('reason_' + k))));
  const btn = h('button', { class: 'btn primary big', onClick: async () => {
    btn.disabled = true;
    try { await api(`/api/books/${id}/report`, { method: 'POST', body: { reason, details: details.value } }); toast(t('reportSent')); s.close(); }
    catch (e) { toast(errorText(e)); btn.disabled = false; }
  } }, t('send'));
  const s = sheet(h('div', { class: 'report' },
    h('h3', { class: 'sheet-title', text: t('reportTitle') }),
    h('p', { class: 'muted small', text: t('reportText', { email: CONFIG.supportEmail }) }),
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
        const meta = { visibility, title: title.value.trim() || doc.title, author: author.value.trim(), description: desc.value };
        const book = await publishDoc(doc, meta);
        haptic(12);
        s.close();
        toastAction(t(visibility === 'public' ? 'publishedToast' : 'savedToCloud'), t('open'), () => ctx.go('#/portal/b/' + book.id));
        onDone?.(book);
      } catch (e) { err.textContent = errorText(e); btn.disabled = false; btn.classList.remove('loading'); }
    } }, icon('upload', 20), h('span', { text: t('publish') }));
    const s = sheet(h('div', { class: 'publish' },
      h('h3', { class: 'sheet-title', text: t('publishTitle') }),
      h('div', { class: 'publish-head' }, coverEl(doc, 'cover-sm'), h('p', { class: 'muted small', text: t('publishNote') })),
      vis,
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookTitle') }), title),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bookAuthor') }), author),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('description') }), desc),
      btn, err), { tall: true, label: t('publishTitle') });
  });
}

// ---------------- Профили ----------------
function profileHeader(user, stats, action) {
  return h('section', { class: 'profile-head' },
    avatarEl(user, 84),
    h('h2', { text: user.name }),
    h('p', { class: 'muted', text: '@' + user.handle }),
    user.bio ? h('p', { class: 'profile-bio', text: user.bio }) : null,
    stats ? h('div', { class: 'profile-stats' },
      [['books', stats.books], ['likesN', stats.likes], ['downloadsN', stats.downloads]].map(([k, n]) => h('span', {}, h('strong', { text: nf(n) }), h('small', { text: t(k) })))) : null,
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
  let alive = true;
  (async function load() {
    try {
      const d = await api('/api/users/' + encodeURIComponent(handle));
      if (!alive) return;
      fill(main, 
        profileHeader(d.user, d.stats, d.own ? h('button', { class: 'btn small', onClick: () => editProfileSheet(cachedMe() || d.user, () => ctx.go('#/u/' + (cachedMe()?.handle || handle))) }, icon('pen', 16), t('editProfile')) : null),
        booksList(d.books, ctx, t('booksTitle')) || h('p', { class: 'muted center', text: t('noBooksYet') }));
      stagger(main.querySelectorAll('.profile-head > *, .pcard'), 12);
    } catch (e) { if (alive) fill(main, stateEl(e, load)); }
  })();
  return { cleanup: () => { alive = false; } };
}

// ---------------- Мой профиль и облако ----------------
export function renderMe(root, ctx, { animate = false } = {}) {
  const main = h('main', { class: 'lib-main' });
  const page = h('div', { class: 'page me' }, h('header', { class: 'lib-bar' }, h('h1', { text: t('profile') })), main, ctx.tabBar('me'));
  fill(root, page);
  let alive = true;
  const offAuth = onAuth(() => { if (alive) paint(); });
  const offCloud = onCloud(() => { if (alive) paintCloud(); });
  const cloudBox = h('section', { class: 'cloud-card' });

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
    fill(main, 
      profileHeader(me, null, h('div', { class: 'row center-row' },
        h('button', { class: 'btn small', onClick: () => editProfileSheet(me, () => paint()) }, icon('pen', 16), t('editProfile')),
        h('button', { class: 'btn small', onClick: () => ctx.go('#/u/' + me.handle) }, icon('eye', 16), t('publicPage')))),
      cloudBox,
      mine,
      me.isAdmin ? h('section', { class: 'group' }, h('button', { class: 'group-row', onClick: () => moderationSheet(ctx) }, icon('shield'), t('moderation'), h('span', { class: 'chev', text: '›' }))) : null,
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
    paintCloud();
    if (animate) { stagger(main.children, 8); animate = false; }
    // Мои публикации
    api('/api/users/' + me.handle).then((d) => { if (alive) fill(mine, booksList(d.books, ctx, t('myPublications')) || ''); }).catch(() => {});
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
  refreshMe().then(() => { if (alive) { paint(); if (cachedMe()) syncNow(); } });
  return { cleanup: () => { alive = false; offAuth(); offCloud(); } };
}

async function moderationSheet(ctx) {
  const body = h('div', { class: 'menu' }, h('h3', { class: 'sheet-title', text: t('moderation') }), h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const s = sheet(body, { tall: true, label: t('moderation') });
  async function load() {
    try {
      const d = await api('/api/admin/queue');
      fill(body, h('h3', { class: 'sheet-title', text: t('moderation') }),
        d.books.length ? null : h('p', { class: 'muted', text: t('modEmpty') }),
        ...d.books.map((b) => h('div', { class: 'mod-item' },
          h('button', { class: 'mod-open', onClick: () => bookSheet(b.id, ctx, { onChange: load }) },
            h('strong', { text: b.title }), h('small', { class: 'muted', text: `@${b.owner.handle} · ${t('reportsN', { n: b.reports })} · ${b.reasons.map((r) => t('reason_' + r)).join(', ')}` }),
            b.status === 'hidden' ? h('span', { class: 'chip warn', text: t('hiddenByReports') }) : null),
          h('div', { class: 'row' },
            h('button', { class: 'btn small', onClick: () => act(b.id, 'restore') }, icon('undo', 16), t('modRestore')),
            h('button', { class: 'btn small danger', onClick: () => act(b.id, 'remove') }, icon('trash', 16), t('modRemove'))))));
    } catch (e) { fill(body, stateEl(e, load)); }
  }
  async function act(id, action) {
    try { await api('/api/admin/books/' + id, { method: 'POST', body: { action } }); toast(t(action === 'restore' ? 'modRestored' : 'modRemoved')); load(); }
    catch (e) { toast(errorText(e)); }
  }
  load();
  return s;
}
