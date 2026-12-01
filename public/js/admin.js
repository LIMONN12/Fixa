// Панель модератора (#/admin): обзор, очередь, люди, книги, комментарии, сессии, журнал, сайт.
// Загружается только у модераторов — отдельным модулем.
import { h, icon, sheet, toast, confirmSheet, debounce, fill, haptic } from './ui.js';
import { nf, lang } from './i18n.js';
import { api, cachedMe, errorText } from './api.js';
import { avatarEl } from './auth.js';
import { bookSheet, ago } from './portal.js';
import { AT } from './admin-i18n.js';
import { setRefresh } from './bounce.js';
import { coverEl, coverSrc } from './covers.js';

const a = (key, vars = {}) => String((AT[lang] || AT.en)[key] ?? AT.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const FOREVER = 4102444800;
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1).replace(/\.0$/, '') + ' ' + a('mb') : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' ' + a('kb'));
const date = (s) => new Date(s * 1000).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = (s) => new Date(s * 1000).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const seen = (s) => (s ? ago(s * 1000) : a('never'));
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) + ' ' + cc : '');
const untilText = (t) => (t >= FOREVER ? a('forever') : a('until', { d: date(t) }));
const spinner = () => h('div', { class: 'pbook-loading' }, h('span', { class: 'spinner' }));
const errEl = (e, retry) => h('div', { class: 'pstate' }, h('h2', { text: errorText(e) }), h('button', { class: 'btn', onClick: retry }, icon('refresh', 18), a('retry')));
const chip = (text, cls = '') => h('span', { class: 'chip mini ' + cls, text });
const isAdmin = () => cachedMe()?.role === 'admin';

async function act(path, body, okText, method = 'POST') {
  try { await api(path, { method, body }); toast(okText || a('done')); haptic(8); return true; }
  catch (e) { toast(e.code === 'own_address' ? a('ownAddress') : errorText(e)); return false; }
}

/** Ряд фильтров-кнопок: одна активна */
function chipsRow(items, value, onPick) {
  const row = h('div', { class: 'gchips' }, items.map(([k, label]) => h('button', { class: 'gchip', 'aria-pressed': String(k === value), dataset: { k }, onClick: () => {
    row.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    onPick(k);
  } }, label)));
  return row;
}
const selectEl = (items, value, onPick, label) => {
  const el = h('select', { class: 'gchip gsel', 'aria-label': label }, items.map(([k, text]) => h('option', { value: k, text, selected: k === value })));
  el.addEventListener('change', () => onPick(el.value));
  return el;
};

/** Список с подгрузкой: url(offset) → { items, next } */
function pagedList(url, row, emptyText) {
  const listEl = h('div', { class: 'adm-list' });
  const more = h('button', { class: 'btn more', hidden: true, onClick: () => load(false) }, a('showMore'));
  const box = h('div', { class: 'adm-paged' }, listEl, more);
  let next = 0, seq = 0;
  async function load(reset = true) {
    const my = ++seq;
    if (reset) { next = 0; fill(listEl, spinner()); more.hidden = true; }
    try {
      const d = await api(url(next || 0));
      if (my !== seq) return;
      if (reset) fill(listEl, );
      listEl.append(...d.items.map((x) => row(x, () => load(true))));
      next = d.next; more.hidden = d.next == null;
      if (!listEl.children.length) fill(listEl, h('p', { class: 'muted center adm-empty', text: emptyText || a('empty') }));
    } catch (e) { if (my === seq) fill(listEl, errEl(e, () => load(true))); }
  }
  return { el: box, load };
}

/** Выбор срока: 1 день, 7, 30, бессрочно (+ причина) */
function durationSheet({ title, text, reason = false, ok }) {
  return new Promise((resolve) => {
    let days = 7, done = false;
    const why = reason ? h('input', { class: 'input', type: 'text', maxlength: 200, placeholder: a('reasonPh'), 'aria-label': a('reasonPh') }) : null;
    const seg = h('div', { class: 'segmented', role: 'radiogroup' }, [[1, a('d1')], [7, a('d7')], [30, a('d30')], [0, a('forever')]].map(([k, label]) =>
      h('button', { role: 'radio', 'aria-checked': String(k === days), onClick: (e) => { days = k; seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); } }, label)));
    const s = sheet(h('div', { class: 'adm-form' }, h('h3', { class: 'sheet-title', text: title }), text ? h('p', { class: 'muted small', text }) : null, seg, why,
      h('button', { class: 'btn primary big danger-btn', onClick: () => { done = true; resolve({ days, reason: why?.value || '' }); s.close(); } }, ok)), { label: title, onClose: () => { if (!done) resolve(null); } });
  });
}

// ---------------- Экран ----------------
const TABS = [['overview', 'chart'], ['queue', 'flag'], ['users', 'users'], ['books', 'book'], ['comments', 'chat'], ['sessions', 'device'], ['log', 'list'], ['site', 'sliders']];

export function renderAdmin(root, ctx, { sub = '' } = {}) {
  let alive = true, tab = TABS.some(([k]) => k === sub) ? sub : 'overview';
  const main = h('main', { class: 'lib-main adm-main' });
  const tabsEl = h('div', { class: 'adm-tabs', role: 'tablist' }, TABS.map(([k, ic]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), dataset: { k }, onClick: () => pick(k) }, icon(ic, 17), a('tab_' + k), k === 'queue' ? h('span', { class: 'count', hidden: true }) : null)));
  const page = h('div', { class: 'page admin' },
    h('header', { class: 'lib-bar' },
      h('button', { class: 'icon-btn tinted', 'aria-label': a('back'), onClick: () => ctx.go('#/me') }, icon('back')),
      h('h1', { class: 'small-title', text: a('title') }),
      h('button', { class: 'icon-btn tinted', 'aria-label': a('refresh'), onClick: () => paint() }, icon('refresh'))),
    tabsEl, main, ctx.tabBar('me'));
  fill(root, page);
  const env = { ctx, isAlive: () => alive, go: pick, setQueue: (n) => { const el = tabsEl.querySelector('.count'); el.hidden = !n; el.textContent = String(n); }, user: (id, onChange) => userCard(id, ctx, onChange) };

  function pick(k, state) {
    tab = k;
    tabsEl.querySelectorAll('button').forEach((b) => { const on = b.dataset.k === k; b.setAttribute('aria-selected', String(on)); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
    if (location.hash !== '#/admin/' + k) history.replaceState(history.state, '', '#/admin/' + k);
    paint(state);
  }
  let lastState = {};
  function paint(state, keepScroll = false) {
    if (!keepScroll) window.scrollTo(0, 0);
    lastState = state || {};
    fill(main, VIEWS[tab](env, lastState));
  }
  paint();
  // Потянуть вниз — перезагрузить текущую вкладку
  setRefresh(main, () => new Promise((r) => { paint(lastState, true); setTimeout(r, 500); }));
  return { cleanup: () => { alive = false; }, onSub: (s) => { if (TABS.some(([k]) => k === s) && s !== tab) pick(s); } };
}

// ---------------- Обзор ----------------
const METRICS = ['uv', 'new', 'reg', 'pub', 'cmt', 'dl', 'req', 'rl', 'err'];

function chartCard(series) {
  let metric = 'uv';
  const bars = h('div', { class: 'adm-bars', role: 'img' });
  const total = h('strong', { class: 'adm-total' });
  const hint = h('small', { class: 'muted' });
  function paint() {
    const max = Math.max(1, ...series.map((d) => d[metric]));
    const sum = series.reduce((n, d) => n + d[metric], 0);
    total.textContent = nf(metric === 'uv' ? series[series.length - 1].uv : sum);
    hint.textContent = metric === 'uv' ? a('todayLabel') : a('days14');
    bars.setAttribute('aria-label', a('m_' + metric));
    fill(bars, series.map((d, i) => {
      const day = new Date(d.day * 86400000);
      const bar = h('button', { class: 'adm-bar' + (i === series.length - 1 ? ' today' : ''), 'aria-label': `${day.toLocaleDateString(lang, { day: 'numeric', month: 'short' })}: ${d[metric]}`, onClick: () => {
        total.textContent = nf(d[metric]);
        hint.textContent = day.toLocaleDateString(lang, { day: 'numeric', month: 'long' });
        bars.querySelectorAll('.adm-bar').forEach((b) => b.classList.toggle('picked', b === bar));
      } }, h('span', { style: { height: Math.max(d[metric] ? 6 : 2, Math.round((d[metric] / max) * 100)) + '%' } }), h('small', { text: String(day.getUTCDate()) }));
      return bar;
    }));
  }
  const pickRow = chipsRow(METRICS.map((k) => [k, a('m_' + k)]), metric, (k) => { metric = k; paint(); });
  paint();
  return h('section', { class: 'adm-card' }, h('div', { class: 'adm-card-head' }, h('div', {}, total, hint)), bars, pickRow, h('p', { class: 'muted small', text: a('chartNote') }));
}

function overviewView(env) {
  const box = h('div', { class: 'adm-view' }, spinner());
  (async function load() {
    try {
      const d = await api('/api/admin/overview');
      if (!env.isAlive()) return;
      env.setQueue(d.queue);
      const stat = (label, value, sub, onClick) => h(onClick ? 'button' : 'div', { class: 'adm-stat', onClick }, h('small', { class: 'muted', text: label }), h('strong', { text: value }), sub ? h('span', { class: 'muted', text: sub }) : null);
      const today = d.series[d.series.length - 1];
      const pct = Math.min(1, d.storage.used / d.storage.cap);
      const site = d.site;
      const flags = [
        site.readonly ? a('flagReadonly') : null, !site.signups ? a('flagSignups') : null, !site.comments ? a('flagComments') : null,
        site.publishing === 'review' ? a('flagReview') : site.publishing === 'closed' ? a('flagPubClosed') : null, site.notice ? a('flagNotice') : null,
      ].filter(Boolean);
      fill(box,
        flags.length ? h('button', { class: 'adm-flags', onClick: () => env.go('site') }, icon('sliders', 18), h('span', { text: flags.join(' · ') }), h('span', { class: 'chev', text: '›' })) : null,
        h('div', { class: 'adm-stats' },
          stat(a('sQueue'), nf(d.queue), d.queue ? a('needsLook') : a('allClear'), () => env.go('queue')),
          stat(a('sPeople'), nf(d.people.today), a('peopleSub', { y: nf(d.people.yesterday), w: nf(d.people.week), m: nf(d.people.month) })),
          stat(a('sUsers'), nf(d.users.total), a('plusDay', { n: d.users.d1 }) + ' · ' + a('plusWeek', { n: d.users.d7 }), () => env.go('users')),
          stat(a('sActive'), nf(d.users.a1), a('activeSub', { h: d.users.h1, w: d.users.a7 }), () => env.go('users', { sort: 'seen' })),
          stat(a('sBooks'), nf(d.books.total), a('booksSub', { p: d.books.pub, n: d.books.d1 }), () => env.go('books')),
          stat(a('sComments'), nf(d.comments.total), a('plusDay', { n: d.comments.d1 }), () => env.go('comments')),
          stat(a('sDownloads'), nf(d.books.downloads), a('likesSub', { n: nf(d.books.likes) })),
          stat(a('sSessions'), nf(d.sessions), a('bannedSub', { b: d.users.banned, k: d.blocks }), () => env.go('sessions'))),
        chartCard(d.series),
        mixCard(d.mix || {}, d.people),
        h('section', { class: 'adm-card' },
          h('h4', { class: 'ap-title', text: a('storage') }),
          h('div', { class: 'cloud-bar' + (pct > 0.85 ? ' hot' : '') }, h('span', { style: { transform: `scaleX(${pct})` } })),
          h('p', { class: 'small', text: a('storageLine', { a: mb(d.storage.used), b: mb(d.storage.cap), p: Math.round(pct * 100) }) }),
          h('p', { class: 'muted small', text: a('storageNote', { q: mb(d.storage.quota) }) }),
          d.topStorage.length ? h('div', { class: 'adm-list' }, d.topStorage.map((u) => h('button', { class: 'adm-row', onClick: () => env.user(u.id, load) }, avatarEl(u, 32), h('span', { class: 'adm-row-main' }, h('strong', { text: u.name }), h('small', { class: 'muted', text: '@' + u.handle })), h('span', { class: 'muted', text: mb(u.storage) })))) : null),
        h('section', { class: 'adm-card' },
          h('h4', { class: 'ap-title', text: a('budget') }),
          h('div', { class: 'cloud-bar' + (today.req > 80000 ? ' hot' : '') }, h('span', { style: { transform: `scaleX(${Math.min(1, today.req / 100000)})` } })),
          h('p', { class: 'small', text: a('budgetLine', { n: nf(today.req) }) }),
          h('p', { class: 'muted small', text: a('budgetNote', { rl: nf(today.rl), err: nf(today.err) }) })),
        d.topBooks.length ? h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('topBooks') }),
          h('div', { class: 'adm-list' }, d.topBooks.map((b) => h('button', { class: 'adm-row', onClick: () => bookSheet(b.id, env.ctx, { onChange: load }) }, h('span', { class: 'adm-row-main' }, h('strong', { text: b.title }), h('small', { class: 'muted', text: '@' + b.owner.handle })), h('span', { class: 'muted adm-nums' }, icon('download', 13), nf(b.downloads), icon('heart', 13), nf(b.likes)))))) : null);
    } catch (e) { fill(box, errEl(e, load)); }
  })();
  return box;
}

/** Чем пользуются: устройства, установлено ли приложение, языки (доли за 30 дней) */
function mixCard(mix, people) {
  const days = mix.hello || 0;
  if (!days) return h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('mixTitle') }), h('p', { class: 'muted small', text: a('mixEmpty') }));
  const share = (n) => Math.round(((n || 0) / days) * 100);
  const bar = (label, n) => h('div', { class: 'mix-row' },
    h('span', { class: 'mix-label', text: label }),
    h('span', { class: 'mix-bar' }, h('span', { style: { transform: `scaleX(${Math.min(1, (n || 0) / days)})` } })),
    h('strong', { text: share(n) + '%' }));
  return h('section', { class: 'adm-card' },
    h('h4', { class: 'ap-title', text: a('mixTitle') }),
    h('div', { class: 'adm-facts' },
      h('div', {}, h('dt', { text: a('mixMonth') }), h('dd', { text: nf(people.month) })),
      h('div', {}, h('dt', { text: a('mixNew') }), h('dd', { text: nf(mix.new || 0) }))),
    h('div', { class: 'mix' },
      bar('iPhone / iPad', mix.os_ios), bar('Android', mix.os_android), bar(a('mixDesktop'), mix.os_desktop),
      h('hr'),
      bar(a('mixInstalled'), mix.app),
      h('hr'),
      bar('Русский', mix.lg_ru), bar('Українська', mix.lg_uk), bar('English', mix.lg_en)),
    h('p', { class: 'muted small', text: a('mixNote') }));
}

// ---------------- Очередь ----------------
function commentRow(m, env, reload, { restore = false } = {}) {
  return h('div', { class: 'mod-item' },
    h('div', { class: 'adm-row-head' }, avatarEl(m.user, 28), h('span', { class: 'adm-row-main' }, h('strong', { text: m.user.name }), h('small', { class: 'muted', text: `@${m.user.handle} · ${ago(m.created * 1000)}` })),
      m.status === 'hidden' ? chip(a('hidden'), 'warn') : null, m.reports ? chip(a('reportsN', { n: m.reports }), 'warn') : null),
    h('p', { class: 'cmt-body', text: m.body }),
    h('small', { class: 'muted', text: a('onBook', { t: m.book.title }) }),
    h('div', { class: 'row wrap' },
      restore ? h('button', { class: 'btn small', onClick: async () => { if (await act('/api/admin/comments/' + m.id, { action: 'restore' })) reload(); } }, icon('undo', 16), a('keep')) : null,
      h('button', { class: 'btn small danger', onClick: async () => { if (await act('/api/admin/comments/' + m.id, { action: 'remove' }, a('removed'))) reload(); } }, icon('trash', 16), a('remove')),
      h('button', { class: 'btn small', onClick: () => bookSheet(m.book.id, env.ctx, { onChange: reload }) }, icon('book', 16), a('book')),
      h('button', { class: 'btn small', onClick: () => env.user(m.user.id, reload) }, icon('user', 16), a('author'))));
}

function queueView(env) {
  const box = h('div', { class: 'adm-view' }, spinner());
  async function load() {
    try {
      const d = await api('/api/admin/queue');
      if (!env.isAlive()) return;
      env.setQueue(d.books.length + d.comments.length);
      const bookAct = async (id, action, okText) => { if (await act('/api/admin/books/' + id, { action }, okText)) load(); };
      fill(box,
        !d.books.length && !d.comments.length ? h('div', { class: 'pstate' }, h('div', { class: 'empty-ic' }, icon('check', 36)), h('h2', { text: a('queueEmpty') }), h('p', { class: 'muted', text: a('queueEmptyText') })) : null,
        d.books.length ? h('h4', { class: 'ap-title', text: `${a('qBooks')} · ${d.books.length}` }) : null,
        ...d.books.map((b) => h('div', { class: 'mod-item' },
          h('button', { class: 'mod-open has-cover', onClick: () => bookSheet(b.id, env.ctx, { onChange: load }) }, admCover(b, 'cover-xs'),
            h('span', {}, h('strong', { text: b.title }), h('small', { class: 'muted block', text: `@${b.owner.handle} · ${mb(b.size)} · ${ago(b.created * 1000)}` }))),
          h('div', { class: 'row wrap' },
            b.status === 'pending' ? chip(a('pending'), 'warn') : null, b.status === 'hidden' ? chip(a('hidden'), 'warn') : null,
            b.reports ? chip(a('reportsN', { n: b.reports }), 'warn') : null, b.visibility === 'private' ? chip(a('private')) : null),
          b.reportList.length ? h('ul', { class: 'adm-reports' }, b.reportList.slice(0, 6).map((r) => h('li', {},
            h('strong', { text: a('reason_' + r.reason) }), r.details ? h('span', { text: ' — ' + r.details }) : null,
            h('small', { class: 'muted', text: ` · ${r.by ? '@' + r.by : a('guest')} · ${ago(r.created * 1000)}` })))) : null,
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn small', onClick: () => bookAct(b.id, 'restore', a('restored')) }, icon(b.status === 'pending' ? 'check' : 'undo', 16), a(b.status === 'pending' ? 'approve' : 'keep')),
            b.status === 'ok' ? h('button', { class: 'btn small', onClick: () => bookAct(b.id, 'hide') }, icon('eye', 16), a('hide')) : null,
            h('button', { class: 'btn small danger', onClick: async () => { if (await confirmSheet({ title: a('removeBook'), text: b.title, ok: a('remove'), cancel: a('cancel'), danger: true })) bookAct(b.id, 'remove', a('removed')); } }, icon('trash', 16), a('remove')),
            b.cover ? h('button', { class: 'btn small', onClick: async () => { if (await confirmSheet({ title: a('uncover'), text: a('uncoverText'), ok: a('remove'), cancel: a('cancel'), danger: true })) bookAct(b.id, 'uncover', a('uncovered')); } }, icon('image', 16), a('uncover')) : null,
            h('button', { class: 'btn small', onClick: () => env.user(b.ownerId, load) }, icon('user', 16), a('author'))))),
        d.comments.length ? h('h4', { class: 'ap-title', text: `${a('qComments')} · ${d.comments.length}` }) : null,
        ...d.comments.map((m) => commentRow(m, env, load, { restore: true })));
    } catch (e) { fill(box, errEl(e, load)); }
  }
  load();
  return box;
}

// ---------------- Люди ----------------
function userRow(u, onOpen) {
  return h('button', { class: 'adm-row', onClick: onOpen },
    avatarEl(u, 36),
    h('span', { class: 'adm-row-main' },
      h('strong', {}, u.name, u.role !== 'user' ? chip(a('role_' + u.role), 'accent') : null, u.banned ? chip(a('banned'), 'warn') : null, u.muted ? chip(a('muted'), 'warn') : null),
      h('small', { class: 'muted', text: `@${u.handle} · ${a('booksN', { n: u.books })} · ${mb(u.storage)} · ${seen(u.lastSeen)}` })),
    h('span', { class: 'chev', text: '›' }));
}

function usersView(env, state) {
  let q = '', filter = state.filter || '', sort = state.sort || 'new', ip = state.ip || '';
  const list = pagedList((o) => `/api/admin/users?offset=${o}&q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}${ip ? '&ip=' + ip : ''}`, (u, reload) => userRow(u, () => env.user(u.id, reload)), a('noUsers'));
  const input = h('input', { type: 'search', placeholder: a('searchUsers'), 'aria-label': a('searchUsers') });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); list.load(); }, 300));
  const ipBar = ip ? h('div', { class: 'adm-flags' }, icon('device', 18), h('span', { text: a('sameIp', { ip: ip.slice(0, 8) }) }), h('button', { class: 'icon-btn', 'aria-label': a('cancel'), onClick: () => env.go('users') }, icon('close', 16))) : null;
  list.load();
  return h('div', { class: 'adm-view' }, h('label', { class: 'search' }, icon('search', 18), input), ipBar,
    h('div', { class: 'adm-filters' },
      selectEl([['new', a('sortNew')], ['seen', a('sortSeen')], ['storage', a('sortStorage')], ['followers', a('sortFollowers')]], sort, (v) => { sort = v; list.load(); }, a('sort')),
      chipsRow([['', a('all')], ['new', a('fNew')], ['active', a('fActive')], ['banned', a('fBanned')], ['muted', a('fMuted')], ['staff', a('fStaff')]], filter, (k) => { filter = k; list.load(); })),
    list.el);
}

/** Карточка человека: всё о профиле и действия */
export function userCard(id, ctx, onChange) {
  const body = h('div', { class: 'adm-user' }, spinner());
  const s = sheet(body, { tall: true, label: a('profile') });
  const post = async (payload, okText) => { if (await act('/api/admin/users/' + id, payload, okText)) { onChange?.(); load(); return true; } return false; };

  async function load() {
    try {
      const d = await api('/api/admin/users/' + id);
      const u = d.user, admin = isAdmin(), staff = u.role !== 'user', me = !!d.self;
      const row = (ic, label, onClick, cls = '') => h('button', { class: 'group-row ' + cls, onClick }, icon(ic), label);
      const facts = [
        [a('joined'), date(u.created)], [a('lastSeen'), seen(u.lastSeen)], [a('books'), nf(u.books)], [a('commentsN'), nf(d.counts.comments)],
        [a('likesGiven'), nf(d.counts.likes)], [a('inLibrary'), nf(d.counts.library)], [a('followers'), nf(u.followers)], [a('reportsOnBooks'), nf(d.counts.reports)],
        [a('space'), `${mb(u.storage)} / ${mb(d.quota)}`], [a('passkeys'), nf(d.passkeys.length)],
      ];
      const note = h('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: a('notePh'), 'aria-label': a('note') });
      note.value = u.note || '';
      const quotaIn = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 0, max: 2000, value: u.quotaMb || '', placeholder: a('quotaPh'), 'aria-label': a('quota') });
      const blockIp = async (ip) => {
        const r = await durationSheet({ title: a('blockTitle'), text: a('blockText'), reason: true, ok: a('block') });
        if (r && await act('/api/admin/blocks', { ip, days: r.days, reason: r.reason }, a('blocked'))) load();
      };
      fill(body,
        h('div', { class: 'adm-user-head' }, avatarEl(u, 64),
          h('div', {}, h('h3', { text: u.name }), h('p', { class: 'muted', text: '@' + u.handle }),
            h('div', { class: 'row wrap' }, staff ? chip(a('role_' + u.role), 'accent') : null, me ? chip(a('you')) : null, u.banned ? chip(`${a('banned')} · ${untilText(u.banned)}`, 'warn') : null, u.muted ? chip(`${a('muted')} · ${untilText(u.muted)}`, 'warn') : null))),
        u.banReason ? h('p', { class: 'small', text: a('reasonLine', { r: u.banReason }) }) : null,
        u.bio ? h('p', { class: 'muted small', text: u.bio }) : null,
        h('dl', { class: 'adm-facts' }, facts.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))),
        h('section', { class: 'group' },
          row('eye', a('publicPage'), () => { s.close(); setTimeout(() => ctx.go('#/u/' + u.handle), 200); }),
          !staff && !me ? (u.banned
            ? row('undo', a('unban'), () => post({ action: 'unban' }))
            : row('ban', a('ban'), async () => { const r = await durationSheet({ title: a('banTitle', { name: u.name }), text: a('banText'), reason: true, ok: a('ban') }); if (r) post({ action: 'ban', days: r.days, reason: r.reason }, a('bannedOk')); }, 'danger')) : null,
          !staff && !me ? (u.muted
            ? row('chat', a('unmute'), () => post({ action: 'unmute' }))
            : row('chat', a('mute'), async () => { const r = await durationSheet({ title: a('muteTitle', { name: u.name }), text: a('muteText'), ok: a('mute') }); if (r) post({ action: 'mute', days: r.days }); })) : null,
          (!staff || admin || me) && u.sessions ? row('logout', a('endSessions', { n: u.sessions }), async () => { if (await confirmSheet({ title: a('endSessionsTitle'), text: a('endSessionsText'), ok: a('end'), cancel: a('cancel'), danger: true })) post({ action: 'logout' }); }) : null,
          admin && !me && u.role !== 'admin' ? row('shield', a(u.role === 'mod' ? 'unmod' : 'makeMod'), async () => {
            if (u.role === 'mod' || await confirmSheet({ title: a('makeModTitle', { name: u.name }), text: a('makeModText'), ok: a('makeMod'), cancel: a('cancel') })) post({ action: 'role', role: u.role === 'mod' ? 'user' : 'mod' });
          }) : null,
          admin && !staff && !me ? row('trash', a('deleteUser'), async () => {
            if (await confirmSheet({ title: a('deleteUserTitle', { name: u.name }), text: a('deleteUserText'), ok: a('remove'), cancel: a('cancel'), danger: true }) && await act('/api/admin/users/' + id, { action: 'delete' }, a('removed'))) { onChange?.(); s.close(); }
          }, 'danger') : null),
        admin ? h('section', { class: 'adm-inline' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: a('quota') }), quotaIn),
          h('button', { class: 'btn small', onClick: () => post({ action: 'quota', mb: Number(quotaIn.value) || 0 }, a('saved')) }, a('save'))) : null,
        h('section', { class: 'adm-inline' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: a('note') }), note),
          h('button', { class: 'btn small', onClick: () => post({ action: 'note', note: note.value }, a('saved')) }, a('save'))),
        d.sessions.length ? h('h4', { class: 'ap-title', text: `${a('tab_sessions')} · ${d.sessions.length}` }) : null,
        ...d.sessions.map((x) => sessionRow(x, { onEnd: async () => { if (await act('/api/admin/sessions/' + x.sid, undefined, a('ended'), 'DELETE')) { onChange?.(); load(); } }, onBlock: admin || !staff ? () => blockIp(x.ip) : null, showUser: false })),
        d.sameAddress.length ? h('h4', { class: 'ap-title', text: a('sameAddress') }) : null,
        d.sameAddress.length ? h('div', { class: 'adm-list' }, d.sameAddress.map((o) => h('button', { class: 'adm-row', onClick: () => userCard(o.id, ctx, onChange) }, avatarEl(o, 32), h('span', { class: 'adm-row-main' }, h('strong', { text: o.name }), h('small', { class: 'muted', text: '@' + o.handle })), h('span', { class: 'chev', text: '›' })))) : null,
        d.books.length ? h('h4', { class: 'ap-title', text: `${a('books')} · ${u.books}` }) : null,
        d.books.length ? h('div', { class: 'adm-list' }, d.books.map((b) => bookRow(b, ctx, load))) : null,
        d.log.length ? h('h4', { class: 'ap-title', text: a('tab_log') }) : null,
        d.log.length ? h('div', { class: 'adm-list' }, d.log.map((l) => logRow(l))) : null);
    } catch (e) { fill(body, errEl(e, load)); }
  }
  load();
  return s;
}

// ---------------- Книги ----------------
// Обложка в панели: маленькая настоящая (если загружена) или сгенерированная
const admCover = (b, cls) => coverEl({ id: 'p:' + b.id, title: b.title, author: b.author, src: b.visibility === 'public' ? coverSrc(b) : null }, cls);

function bookRow(b, ctx, reload) {
  return h('button', { class: 'adm-row', onClick: () => bookSheet(b.id, ctx, { onChange: reload }) }, admCover(b, 'cover-mini'),
    h('span', { class: 'adm-row-main' },
      h('strong', {}, b.title, b.visibility === 'private' ? chip(a('private')) : null, b.status === 'hidden' ? chip(a('hidden'), 'warn') : null, b.status === 'pending' ? chip(a('pending'), 'warn') : null,
        b.reports ? chip(a('reportsN', { n: b.reports }), 'warn') : null, b.featured ? chip('★', 'accent') : null),
      h('small', { class: 'muted', text: `@${b.owner.handle} · ${mb(b.size)} · ${date(b.created)}` })),
    h('span', { class: 'muted adm-nums' }, icon('download', 13), nf(b.downloads), icon('heart', 13), nf(b.likes)));
}

function booksView(env) {
  let q = '', filter = '', sort = 'new';
  const list = pagedList((o) => `/api/admin/books?offset=${o}&q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}`, (b, reload) => bookRow(b, env.ctx, reload), a('noBooks'));
  const input = h('input', { type: 'search', placeholder: a('searchBooks'), 'aria-label': a('searchBooks') });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); list.load(); }, 300));
  list.load();
  return h('div', { class: 'adm-view' }, h('label', { class: 'search' }, icon('search', 18), input),
    h('div', { class: 'adm-filters' },
      selectEl([['new', a('sortNew')], ['size', a('sortSize')], ['downloads', a('sortDownloads')], ['likes', a('sortLikes')]], sort, (v) => { sort = v; list.load(); }, a('sort')),
      chipsRow([['', a('all')], ['public', a('fPublic')], ['private', a('fPrivate')], ['pending', a('pending')], ['hidden', a('hidden')], ['reported', a('fReported')], ['featured', a('fFeatured')]], filter, (k) => { filter = k; list.load(); })),
    h('p', { class: 'muted small', text: a('booksNote') }),
    list.el);
}

// ---------------- Комментарии ----------------
function commentsView(env) {
  let q = '', filter = '';
  const list = pagedList((o) => `/api/admin/comments?offset=${o}&q=${encodeURIComponent(q)}&filter=${filter}`, (m, reload) => commentRow(m, env, reload, { restore: m.status === 'hidden' || m.reports > 0 }), a('noComments'));
  const input = h('input', { type: 'search', placeholder: a('searchComments'), 'aria-label': a('searchComments') });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); list.load(); }, 300));
  list.load();
  return h('div', { class: 'adm-view' }, h('label', { class: 'search' }, icon('search', 18), input),
    chipsRow([['', a('all')], ['flagged', a('fReported')]], filter, (k) => { filter = k; list.load(); }), list.el);
}

// ---------------- Сессии ----------------
function sessionRow(x, { onEnd, onBlock, onUser, onIp, showUser = true }) {
  return h('div', { class: 'mod-item ses' },
    h('div', { class: 'adm-row-head' },
      showUser && x.user ? avatarEl(x.user, 28) : h('span', { class: 'note-ic small' }, icon('device', 16)),
      h('span', { class: 'adm-row-main' },
        h('strong', {}, showUser && x.user ? x.user.name : (x.device || a('unknownDevice')), x.current ? chip(a('thisSession'), 'accent') : null),
        h('small', { class: 'muted', text: [showUser ? (x.device || a('unknownDevice')) : null, flag(x.country), a('seenAt', { t: seen(x.lastSeen) }), a('since', { d: date(x.created) })].filter(Boolean).join(' · ') }))),
    h('div', { class: 'row wrap' },
      x.ip ? h('button', { class: 'chip mini mono', title: a('ipHint'), onClick: onIp || null, disabled: !onIp }, '#' + x.ip.slice(0, 8)) : null,
      showUser && x.user ? h('button', { class: 'btn small', onClick: onUser }, icon('user', 16), a('profile')) : null,
      x.current ? null : h('button', { class: 'btn small', onClick: onEnd }, icon('logout', 16), a('end')),
      x.current || x.yours || !x.ip || !onBlock ? null : h('button', { class: 'btn small danger', onClick: onBlock }, icon('ban', 16), a('block')),
      x.yours && !x.current ? h('small', { class: 'muted', text: a('yourAddress') }) : null));
}

function sessionsView(env, state) {
  let ip = state.ip || '';
  const blockIp = async (x, reload) => {
    const r = await durationSheet({ title: a('blockTitle'), text: a('blockText'), reason: true, ok: a('block') });
    if (r && await act('/api/admin/blocks', { ip: x.ip, days: r.days, reason: r.reason }, a('blocked'))) reload();
  };
  const list = pagedList((o) => `/api/admin/sessions?offset=${o}${ip ? '&ip=' + ip : ''}`, (x, reload) => sessionRow(x, {
    onEnd: async () => { if (await act('/api/admin/sessions/' + x.sid, undefined, a('ended'), 'DELETE')) reload(); },
    onBlock: () => blockIp(x, reload), onUser: () => env.user(x.user.id, reload), onIp: () => env.go('sessions', { ip: x.ip }),
  }), a('noSessions'));
  list.load();
  return h('div', { class: 'adm-view' },
    ip ? h('div', { class: 'adm-flags' }, icon('device', 18), h('span', { text: a('sameIp', { ip: ip.slice(0, 8) }) }),
      h('button', { class: 'btn small', onClick: () => env.go('users', { ip }) }, a('tab_users')),
      h('button', { class: 'icon-btn', 'aria-label': a('cancel'), onClick: () => env.go('sessions') }, icon('close', 16))) : null,
    h('p', { class: 'muted small', text: a('sessionsNote') }), list.el);
}

// ---------------- Журнал ----------------
function logRow(l) {
  const who = l.actor ? '@' + l.actor : l.kind.startsWith('mod.') ? '—' : a('guest');
  return h('div', { class: 'adm-log' + (l.kind.startsWith('mod.') ? ' mod' : l.kind === 'limit' || l.kind === 'admin_key_fail' ? ' warn' : '') },
    h('small', { class: 'muted', text: dateTime(l.t) }),
    h('span', {}, h('strong', { text: a('k_' + l.kind) === 'k_' + l.kind ? l.kind : a('k_' + l.kind) }), ` · ${who}`, l.target ? ` → @${l.target}` : '', l.info ? h('span', { class: 'muted', text: ' · ' + l.info }) : null));
}

function logView() {
  let group = '', next = 0, seq = 0;
  const listEl = h('div', { class: 'adm-list' });
  const more = h('button', { class: 'btn more', hidden: true, onClick: () => load(false) }, a('showMore'));
  async function load(reset = true) {
    const my = ++seq;
    if (reset) { next = 0; fill(listEl, spinner()); more.hidden = true; }
    try {
      const d = await api(`/api/admin/log?group=${group}${next ? '&before=' + next : ''}`);
      if (my !== seq) return;
      if (reset) fill(listEl, );
      listEl.append(...d.items.map(logRow));
      next = d.next; more.hidden = !d.next;
      if (!listEl.children.length) fill(listEl, h('p', { class: 'muted center adm-empty', text: a('empty') }));
    } catch (e) { if (my === seq) fill(listEl, errEl(e, () => load(true))); }
  }
  load();
  return h('div', { class: 'adm-view' },
    chipsRow([['', a('all')], ['mod', a('gMod')], ['auth', a('gAuth')], ['content', a('gContent')], ['limits', a('gLimits')]], group, (k) => { group = k; load(); }),
    h('p', { class: 'muted small', text: a('logNote') }), listEl, more);
}

// ---------------- Сайт: настройки, блокировки адресов, обслуживание ----------------
function siteView(env) {
  const box = h('div', { class: 'adm-view' }, spinner());
  async function load() {
    try {
      const [ov, bl] = await Promise.all([api('/api/admin/overview'), api('/api/admin/blocks')]);
      if (!env.isAlive()) return;
      const site = ov.site, admin = ov.role === 'admin';
      const put = async (patch, okText) => { if (await act('/api/admin/settings', patch, okText || a('saved'), 'PUT')) load(); };
      const sw = (key, label, hintText, danger) => {
        const input = h('input', { type: 'checkbox', role: 'switch', checked: !!site[key], disabled: !admin, onChange: async (e) => {
          const on = e.target.checked;
          if (danger && on && !(await confirmSheet({ title: label, text: hintText, ok: a('turnOn'), cancel: a('cancel'), danger: true }))) { e.target.checked = false; return; }
          put({ [key]: on });
        } });
        return h('label', { class: 'switch-row adm-switch' }, h('span', {}, h('strong', { text: label }), h('small', { class: 'muted', text: hintText })), input);
      };
      const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': a('publishing') }, [['open', a('pubOpen')], ['review', a('pubReview')], ['closed', a('pubClosed')]].map(([k, label]) =>
        h('button', { role: 'radio', 'aria-checked': String(site.publishing === k), disabled: !admin, onClick: () => { if (site.publishing !== k) put({ publishing: k }); } }, label)));
      const cap = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 0, value: site.signupCap || '', placeholder: a('noLimit'), disabled: !admin, 'aria-label': a('signupCap') });
      const quota = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 0, max: 2000, value: site.quotaMb || '', placeholder: String(Math.round(ov.storage.quota / 1048576)), disabled: !admin, 'aria-label': a('defaultQuota') });
      const notice = h('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: a('noticePh'), disabled: !admin, 'aria-label': a('notice') });
      notice.value = site.notice || '';
      fill(box,
        admin ? null : h('p', { class: 'adm-flags' }, icon('lock', 18), h('span', { text: a('adminOnly') })),
        h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('access') }),
          sw('signups', a('signups'), a('signupsHint')),
          sw('comments', a('commentsOn'), a('commentsHint')),
          h('div', { class: 'field' }, h('span', { class: 'field-label', text: a('publishing') }), seg, h('small', { class: 'muted', text: a('pub_' + site.publishing) })),
          sw('readonly', a('readonly'), a('readonlyHint'), true)),
        h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('limits') }),
          h('label', { class: 'field' }, h('span', { class: 'field-label', text: a('signupCap') }), cap, h('small', { class: 'muted', text: a('signupCapHint') })),
          h('label', { class: 'field' }, h('span', { class: 'field-label', text: a('defaultQuota') }), quota, h('small', { class: 'muted', text: a('defaultQuotaHint') })),
          admin ? h('button', { class: 'btn small', onClick: () => put({ signupCap: Number(cap.value) || 0, quotaMb: Number(quota.value) || 0 }) }, a('save')) : null),
        h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('notice') }),
          notice, h('small', { class: 'muted', text: a('noticeHint') }),
          admin ? h('div', { class: 'row wrap' }, h('button', { class: 'btn small', onClick: () => put({ notice: notice.value }, a(notice.value.trim() ? 'noticeOn' : 'saved')) }, a('publish')),
            site.notice ? h('button', { class: 'btn small', onClick: () => put({ notice: '' }) }, a('takeDown')) : null) : null),
        h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: `${a('blocks')} · ${bl.items.length}` }),
          h('p', { class: 'muted small', text: a('blocksNote') }),
          ...bl.items.map((k) => h('div', { class: 'mod-item' },
            h('div', { class: 'adm-row-head' }, h('span', { class: 'note-ic small' }, icon('ban', 16)), h('span', { class: 'adm-row-main' },
              h('strong', { class: 'mono', text: '#' + k.ip.slice(0, 8) }),
              h('small', { class: 'muted', text: [k.reason, k.expires ? a('until', { d: date(k.expires) }) : a('forever'), k.by ? '@' + k.by : null, a('profilesN', { n: k.profiles })].filter(Boolean).join(' · ') }))),
            h('div', { class: 'row wrap' },
              h('button', { class: 'btn small', onClick: async () => { if (await act('/api/admin/blocks/' + k.ip, undefined, a('unblocked'), 'DELETE')) load(); } }, icon('undo', 16), a('unblock')),
              k.profiles ? h('button', { class: 'btn small', onClick: () => env.go('users', { ip: k.ip }) }, icon('users', 16), a('tab_users')) : null)))),
        admin ? h('section', { class: 'adm-card' }, h('h4', { class: 'ap-title', text: a('maintenance') }),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn small', onClick: () => act('/api/admin/maintenance', { action: 'cleanup' }) }, icon('trash', 16), a('cleanup')),
            h('button', { class: 'btn small', onClick: () => act('/api/admin/maintenance', { action: 'recount' }) }, icon('refresh', 16), a('recount'))),
          h('p', { class: 'muted small', text: a('maintenanceNote') })) : null);
    } catch (e) { fill(box, errEl(e, load)); }
  }
  load();
  return box;
}

const VIEWS = { overview: overviewView, queue: queueView, users: usersView, books: booksView, comments: commentsView, sessions: sessionsView, log: logView, site: siteView };
