// Люди и друзья (Fixa 2.1): вкладка «Люди» в Клубе, кнопка дружбы в профиле, друзья и заявки, приватность.
// Друзья — как во ВКонтакте: заявка — это ещё и подписка на новые книги человека; отклонённая заявка
// оставляет в подписчиках. Что видно другим (Витрина, «Сейчас читаю», друзья), человек выбирает сам.
import { h, icon, sheet, toast, haptic, fill, debounce, confirmSheet } from './ui.js';
import { t, nf } from './i18n.js';
import { api, cachedMe, setMe, refreshMe, onAuth, errorText } from './api.js';
import { avatarEl } from './auth.js';
import { TITLES } from './journey-rules.js';
import { nameEl, requireSignIn } from './portal.js';
import './social-i18n.js';

/** Действие с дружбой: add (позвать или принять), decline, remove (отменить, убрать, отписаться) */
export function friendAct(handle, action) {
  return api(`/api/users/${encodeURIComponent(handle)}/friend`, { method: 'POST', body: { action } });
}

const DONE = {
  add: (rel) => (rel === 'friend' ? t('frNowFriends') : t('frSent')),
  decline: () => t('frDeclined'),
  remove: (rel, before) => (before === 'friend' ? t('frRemoved') : before === 'outgoing' ? t('frCanceled') : t('frUnfollowed')),
};

/** Меню у кнопки: что можно сделать при текущем отношении */
function relMenu(u, rel, run) {
  const item = (ic, label, action, danger) => h('button', { class: 'menu-item' + (danger ? ' danger' : ''), onClick: () => { s.close(); run(action); } }, icon(ic), label);
  const s = sheet(h('div', { class: 'menu' },
    h('div', { class: 'fr-menu-head' }, avatarEl(u, 44), h('span', {}, nameEl(u), h('small', { class: 'muted', text: '@' + u.handle }))),
    rel === 'friend' ? item('close', t('frRemove'), 'remove', true) : null,
    rel === 'outgoing' ? item('close', t('frCancel'), 'remove', true) : null,
    rel === 'subscribed' ? item('userPlus', t('frAddLegacy'), 'add') : null,
    rel === 'following' || rel === 'subscribed' ? item('close', t('frUnfollow'), 'remove', true) : null,
    h('button', { class: 'btn big ghost', onClick: () => s.close() }, t('cancel'))), { label: u.name });
}

/**
 * Кнопка дружбы. u: { handle, name, relation }. compact — для строк списка (короткие подписи).
 * onChange(relation, ответ сервера) — после любого изменения.
 */
export function friendButton(u, { compact = false, onChange } = {}) {
  const wrap = h('div', { class: 'fr-btns' + (compact ? ' compact' : '') });
  let rel = u.relation || 'none';
  let busy = false;
  const run = (action) => requireSignIn(t('ppSignIn'), async (me) => {
    if (busy || me?.handle === u.handle) return;
    if (action === 'remove' && rel === 'friend') {
      const ok = await confirmSheet({ title: t('frRemoveTitle', { name: u.name }), text: t('frRemoveText', { name: u.name }), ok: t('frRemove'), cancel: t('cancel'), danger: true });
      if (!ok) return;
    }
    busy = true;
    wrap.classList.add('busy');
    const before = rel;
    try {
      const r = await friendAct(u.handle, action);
      rel = r.relation;
      u.relation = rel;
      haptic(rel === 'friend' ? 18 : 10);
      toast(DONE[action](rel, before));
      paint();
      onChange?.(rel, r);
      if (before === 'incoming' || action === 'decline') refreshMe().catch(() => {});
    } catch (e) { toast(errorText(e)); }
    busy = false;
    wrap.classList.remove('busy');
  });
  function paint() {
    wrap.dataset.rel = rel;
    if (rel === 'self') return fill(wrap);
    if (rel === 'incoming') {
      return fill(wrap,
        h('button', { class: 'btn small primary fr-accept', onClick: () => run('add') }, icon('check', 16), t('frAccept')),
        h('button', { class: 'btn small fr-decline', 'aria-label': t('frDecline'), onClick: () => run('decline') }, compact ? icon('close', 16) : t('frDecline')));
    }
    if (rel === 'none') {
      return fill(wrap, h('button', { class: 'btn small primary fr-add', onClick: () => run('add') }, icon('userPlus', 16), compact ? t('frAddShort') : t('frAdd')));
    }
    const label = rel === 'friend' ? t('frFriends') : rel === 'outgoing' ? (compact ? t('frSentShort') : t('frSent')) : t('frFollowing');
    return fill(wrap, h('button', { class: 'btn small fr-state', 'aria-haspopup': 'dialog', onClick: () => requireSignIn(t('ppSignIn'), () => relMenu(u, rel, run)) },
      icon(rel === 'friend' ? 'userCheck' : rel === 'outgoing' ? 'clock' : 'check', 16), label));
  }
  paint();
  return wrap;
}

/** Строка человека: аватар, имя, ник, уровень и кнопка дружбы. onChange(relation, ответ, человек) */
export function personRow(u, ctx, { onChange, onOpen } = {}) {
  const ti = TITLES.find((x) => x.id === u.title) || TITLES[0];
  return h('div', { class: 'pp-row', dataset: { handle: u.handle } },
    h('button', { class: 'pp-open', onClick: () => (onOpen ? onOpen(u) : ctx.go('#/u/' + u.handle)) },
      avatarEl(u, 46),
      h('span', { class: 'pp-text' }, nameEl(u),
        h('small', { class: 'muted', text: '@' + u.handle }),
        h('small', { class: 'pp-level' }, h('span', { 'aria-hidden': 'true', text: ti.icon + ' ' }), t('ppLevel', { n: nf(u.level || 1), t: t('ti_' + ti.id) })))),
    friendButton(u, { compact: true, onChange: (rel, r) => onChange?.(rel, r, u) }));
}

const empty = (ic, title, text, action) => h('div', { class: 'pstate pp-empty' }, h('div', { class: 'empty-ic' }, icon(ic, 34)), h('h2', { text: title }), text ? h('p', { class: 'muted', text }) : null, action || null);

// ---------------- Вкладка «Люди» в Клубе ----------------
// Списка «всех людей» нет: человека находят только по нику целиком. Здесь — заявки, мои друзья
// и свой ник, чтобы отправить его друзьям.
const NICK = /^[a-z0-9_]{3,20}$/;

/** Поделиться ссылкой на свой профиль (или скопировать её) */
async function shareMe(me) {
  const url = `${location.origin}/#/u/${me.handle}`;
  const text = t('ppShareText', { nick: '@' + me.handle });
  if (navigator.share) {
    try { await navigator.share({ title: 'Fixa', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t('ppCopied')); } catch { toast(url, 4000); }
}

export function peoplePane(ctx) {
  const input = h('input', { type: 'search', placeholder: t('ppSearchPh'), 'aria-label': t('ppSearch'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const result = h('section', { class: 'pp-sec pp-result', hidden: true, 'aria-live': 'polite' });
  const requests = h('section', { class: 'pp-sec pp-requests', hidden: true });
  const friends = h('section', { class: 'pp-sec pp-friends', hidden: true });
  const intro = h('section', { class: 'pp-sec pp-intro', hidden: true });
  const meBox = h('section', { class: 'pp-sec pp-me', hidden: true });
  const pane = h('div', { class: 'pp-pane' }, h('label', { class: 'search' }, icon('search', 18), input), result, requests, friends, intro, meBox);
  let q = '', seq = 0, mine = null;

  // Изменилась дружба в одной строке — тот же человек в других разделах получает новую кнопку,
  // «мои» (заявки, друзья) перечитываются
  const changed = (rel, r, u) => {
    pane.querySelectorAll('.pp-row').forEach((row) => {
      if (row.dataset.handle !== u.handle) return;
      const btns = row.querySelector('.fr-btns');
      if (btns && btns.dataset.rel !== rel) btns.replaceWith(friendButton({ ...u, relation: rel }, { compact: true, onChange: (r2, rr) => changed(r2, rr, u) }));
    });
    loadMine();
  };

  async function loadMine() {
    if (!cachedMe()) { mine = null; paintMine(); return; }
    try { mine = await api('/api/me/friends'); } catch { mine = null; }
    if (pane.isConnected) paintMine();
  }
  function paintMine() {
    const searching = !!q;
    const me = cachedMe();
    const inc = mine?.incoming || [];
    const fr = mine?.friends || [];
    requests.hidden = searching || !inc.length;
    if (inc.length) fill(requests, h('h3', { class: 'cb-h' }, t('ppRequests'), h('span', { class: 'count', text: nf(inc.length) })), h('div', { class: 'pp-rows' }, inc.map((u) => personRow(u, ctx, { onChange: changed }))));
    friends.hidden = searching || !fr.length;
    if (fr.length) {
      fill(friends, h('div', { class: 'cb-h-row' }, h('h3', { class: 'cb-h', text: `${t('ppFriends')} · ${nf(fr.length)}` }),
        h('button', { class: 'link-btn', onClick: () => friendsSheet(ctx, { onFind: () => input.focus() }) }, t('ppAll'))),
      h('div', { class: 'pp-strip' }, fr.slice(0, 20).map((u) => h('button', { class: 'pp-face', onClick: () => ctx.go('#/u/' + u.handle) }, avatarEl(u, 54), h('small', { text: u.name })))));
    }
    // Пока друзей и заявок нет — как найти друга
    intro.hidden = searching || inc.length > 0 || fr.length > 0;
    if (!intro.hidden) fill(intro, h('div', { class: 'pstate pp-empty' }, h('div', { class: 'empty-ic' }, icon('users', 34)), h('h2', { text: t('ppFindTitle') }), h('p', { class: 'muted', text: t('ppFindText') })));
    meBox.hidden = searching || !me;
    if (me) {
      fill(meBox, h('div', { class: 'pp-me-card' },
        h('span', { class: 'pp-me-text' }, h('small', { class: 'muted', text: t('ppMyNick') }), h('strong', { text: '@' + me.handle })),
        h('button', { class: 'btn small primary', onClick: () => shareMe(me) }, icon('share', 16), t('ppShare'))));
    }
  }

  async function find() {
    const my = ++seq;
    paintMine();
    if (!q) { result.hidden = true; fill(result); return; }
    result.hidden = false;
    if (!NICK.test(q)) { fill(result, h('p', { class: 'muted small pp-none', text: t('ppBadNick') })); return; }
    fill(result, h('div', { class: 'ab-loading' }, h('span', { class: 'spinner small' })));
    let d;
    try { d = await api('/api/people?q=' + encodeURIComponent(q)); }
    catch (e) { if (my === seq) fill(result, h('p', { class: 'muted small pp-none', text: errorText(e) })); return; }
    if (my !== seq || !pane.isConnected) return;
    fill(result, d.users.length
      ? h('div', { class: 'pp-rows' }, d.users.map((u) => personRow(u, ctx, { onChange: changed })))
      : h('p', { class: 'muted small pp-none', text: t('ppNoNick', { nick: q }) }));
  }

  input.addEventListener('input', debounce(() => {
    const v = input.value.trim().toLowerCase().replace(/^@+/, '');
    if (v === q) return;
    q = v;
    find();
  }, 350));
  const refreshAll = () => Promise.all([loadMine(), find()]);
  const offAuth = onAuth(() => { if (pane.isConnected) refreshAll(); });
  pane.refresh = refreshAll;
  pane.cleanup = offAuth;
  paintMine();
  loadMine();
  return pane;
}

// ---------------- Мои друзья, заявки и подписки ----------------
export function friendsSheet(ctx, { tab = '', onFind } = {}) {
  const body = h('div', { class: 'menu fs' }, h('h3', { class: 'sheet-title', text: t('frFriends') }), h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const s = sheet(body, { tall: true, label: t('frFriends') });
  let data = null;
  const open = (u) => { s.close(); setTimeout(() => ctx.go('#/u/' + u.handle), 200); };
  async function load() {
    try { data = await api('/api/me/friends'); } catch (e) { fill(body, h('h3', { class: 'sheet-title', text: t('frFriends') }), h('p', { class: 'muted', text: errorText(e) })); return; }
    if (!tab) tab = data.incoming.length ? 'incoming' : 'friends';
    paint();
  }
  function paint() {
    const tabs = [['friends', t('fsFriends'), data.friends.length], ['incoming', t('fsRequests'), data.incoming.length], ['following', t('fsFollowing'), data.following.length]];
    const seg = h('div', { class: 'segmented fs-tabs', role: 'tablist' }, tabs.map(([k, label, n]) => h('button', { role: 'tab', 'aria-selected': String(tab === k), 'aria-checked': String(tab === k), onClick: () => { tab = k; haptic(); paint(); } },
      label, n ? h('span', { class: 'fs-n' + (k === 'incoming' ? ' hot' : ''), text: nf(n) }) : null)));
    const list = data[tab] || [];
    const onChange = () => load();
    let content;
    if (list.length) content = h('div', { class: 'pp-rows' }, list.map((u) => personRow(u, ctx, { onChange, onOpen: open })));
    else if (tab === 'friends') content = empty('users', t('fsNoFriends'), t('fsNoFriendsText'), h('button', { class: 'btn primary', onClick: () => { s.close(); if (onFind) onFind(); else { sessionStorage.setItem('fixa.ptab', 'people'); setTimeout(() => ctx.go('#/portal'), 200); } } }, icon('search', 18), t('fsFind')));
    else if (tab === 'incoming') content = empty('userPlus', t('fsNoRequests'));
    else content = empty('users', t('fsNoFollowing'), t('fsFollowingText'));
    fill(body, h('h3', { class: 'sheet-title', text: t('frFriends') }), seg,
      tab === 'following' && list.length ? h('p', { class: 'muted small', text: t('fsFollowingText') }) : null, content);
  }
  load();
  return s;
}

/** Друзья другого человека (если он их показывает) */
export function userFriendsSheet(u, ctx) {
  const title = `${t('frFriends')} · ${u.name}`;
  const body = h('div', { class: 'menu fs' }, h('h3', { class: 'sheet-title', text: title }), h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' })));
  const s = sheet(body, { tall: true, label: title });
  api(`/api/users/${encodeURIComponent(u.handle)}/friends`).then((d) => {
    fill(body, h('h3', { class: 'sheet-title', text: title }),
      d.users.length ? h('div', { class: 'pp-rows' }, d.users.map((x) => personRow(x, ctx, { onOpen: (p) => { s.close(); setTimeout(() => ctx.go('#/u/' + p.handle), 200); } }))) : empty('users', t('fsNoFriends')));
  }).catch((e) => fill(body, h('h3', { class: 'sheet-title', text: title }), h('p', { class: 'muted', text: e.code === 'private' ? t('pwLockFriends') : errorText(e) })));
  return s;
}

// ---------------- Приватность ----------------
export function privacySheet() {
  const me = cachedMe();
  if (!me) return null;
  const p = { shelf: 'friends', reading: 'friends', friends: 'friends', find: true, ...(me.privacy || {}) };
  let saving = Promise.resolve();
  const save = (patch) => {
    Object.assign(p, patch);
    haptic();
    saving = saving.then(async () => {
      try {
        const r = await api('/api/me', { method: 'PATCH', body: { privacy: patch } });
        setMe({ ...cachedMe(), ...r.user, unread: cachedMe()?.unread, requests: cachedMe()?.requests });
        toast(t('saved'), 1200);
      } catch (e) { toast(errorText(e)); }
    });
  };
  const row = (k, label) => {
    const seg = h('div', { class: 'segmented pv-seg', role: 'radiogroup', 'aria-label': label }, [['all', t('pvAll')], ['friends', t('pvFriendsOnly')], ['me', t('pvMe')]].map(([v, l]) =>
      h('button', { role: 'radio', 'aria-checked': String(p[k] === v), dataset: { v }, onClick: () => {
        if (p[k] === v) return;
        seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === v)));
        save({ [k]: v });
      } }, l)));
    return h('div', { class: 'pv-row', dataset: { k } }, h('strong', { text: label }), seg);
  };
  const find = h('input', { type: 'checkbox', role: 'switch', checked: p.find !== false, onChange: (e) => save({ find: e.target.checked }) });
  const s = sheet(h('div', { class: 'pv' },
    h('h3', { class: 'sheet-title', text: t('pvTitle') }),
    h('p', { class: 'muted small', text: t('pvIntro') }),
    row('shelf', t('pvShelf')), row('reading', t('pvReading')), row('friends', t('pvFriends')),
    h('label', { class: 'switch-row pv-find' }, h('span', {}, h('strong', { text: t('pvFind') }), h('small', { class: 'muted', text: t('pvFindText') })), find),
    h('p', { class: 'muted small pv-never' }, icon('lock', 14), t('pvNever')),
    h('button', { class: 'btn big primary', onClick: () => s.close() }, t('done'))), { label: t('pvTitle') });
  return s;
}
