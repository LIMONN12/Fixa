// «Мир» (Fixa 2.0): Огонёк, свет (опыт), поручения, Книжный край, «Зимние вечера»,
// домик и наряды Огонька. Огонёк растёт с уровнем, а уровень — от чтения (в Fixa и без файла).
import { h, icon, sheet, haptic, stagger, fill, toast } from './ui.js';
import { t, nf, pl, lang } from './i18n.js';
import { stats, dayKey, onStats } from './stats.js';
import { journey, onJourney, allReads, markVisited } from './journey.js';
import { dayNum, keyOf, questsFor, weeklyFor, weekOf, questValue, weeklyValue, QUESTS, WEEKLY, RULES } from './journey-rules.js';
import { ogonyok, stageOf, moodOf, STAGES } from './ogonyok.js';
import { look, setLook, ogName, itemsOf, isUnlocked, condText, isNew, markSeen, markStart, seasonDays, byId, PLACES, newIn, takeNew } from './cosmetics.js';
import { itemIcon } from './decor.js';

const PARSER = () => new DOMParser();
function art(markup, cls = '') {
  const svg = document.importNode(PARSER().parseFromString(markup, 'image/svg+xml').documentElement, true);
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  return svg;
}
const dayMs = (d) => (+d?.ms || 0) + (+d?.pm || 0);

/** Сколько дней назад читали (0 — сегодня, null — ни разу) */
export function lastReadAgo() {
  const today = dayNum(dayKey());
  let best = null;
  for (const [k, d] of Object.entries(stats.days || {})) {
    if (dayMs(d) < 60000 || !/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const ago = today - dayNum(k);
    if (ago >= 0 && (best === null || ago < best)) best = ago;
  }
  return best;
}

/** Огонёк с текущим обликом, стадией и настроением */
export function myOgonyok(size = 120, opts = {}) {
  const j = journey();
  const l = look();
  return ogonyok({ stage: opts.stage ?? stageOf(j.level || 1), mood: opts.mood ?? moodOf(lastReadAgo()), hat: l.hat, neck: l.neck, glasses: l.glasses, skin: l.skin, size, label: opts.label ?? ogName(t('ogName')) });
}

// ---------------- Земли Книжного края ----------------
export const LANDS = [
  { id: 'crossroads', genres: ['business', 'other', ''], x: 200, y: 1080 },
  { id: 'forest', genres: ['fantasy', 'kids'], x: 104, y: 965 },
  { id: 'town', genres: ['classics', 'fiction'], x: 288, y: 852 },
  { id: 'harbor', genres: ['detective', 'horror'], x: 104, y: 740 },
  { id: 'garden', genres: ['romance', 'poetry'], x: 288, y: 628 },
  { id: 'valley', genres: ['history', 'nonfiction'], x: 104, y: 516 },
  { id: 'observatory', genres: ['scifi'], x: 288, y: 404 },
  { id: 'mountains', genres: ['adventure'], x: 104, y: 292 },
  { id: 'tower', genres: ['philosophy', 'psychology', 'science', 'education'], x: 288, y: 180 },
];
export const LANTERNS = 6;
/** Сколько фонарей горит в каждой земле: по одному за каждую дочитанную книгу её жанров (до шести) */
export function landState() {
  const counts = Object.fromEntries(LANDS.map((l) => [l.id, 0]));
  for (const r of allReads()) {
    if ((r.n | 0) !== 1) continue;
    const land = LANDS.find((l) => l.genres.includes(r.genre || '')) || LANDS[0];
    counts[land.id]++;
  }
  const lit = Object.fromEntries(LANDS.map((l) => [l.id, Math.min(LANTERNS, counts[l.id])]));
  const total = Object.values(lit).reduce((a, b) => a + b, 0);
  return { lit, total, open: LANDS.filter((l) => lit[l.id] > 0).length };
}

// ---------------- Экран «Мир» ----------------
export function renderWorld(root, ctx, { animate = false, sub = '' } = {}) {
  markVisited();
  if (sub === 'home') return renderHome(root, ctx);
  if (sub === 'wardrobe') return renderWardrobe(root, ctx);
  if (sub === 'map') return renderMap(root, ctx);
  const main = h('main', { class: 'world-main' });
  const page = h('div', { class: 'page world' }, main, ctx.tabBar('world'));
  fill(root, page);
  let alive = true, timer = 0;
  const paint = () => {
    const j = journey();
    fill(main, scene(j, ctx), info(j, ctx), quickRow(ctx), questsCard(), eventBanner(ctx), mapCard(ctx));
  };
  paint();
  if (animate) stagger(main.children, 8);
  const offJ = onJourney((type) => { if (!alive || !['change', 'reads', 'look'].includes(type)) return; clearTimeout(timer); timer = setTimeout(() => alive && paint(), 500); });
  const offS = onStats(() => { if (!alive) return; clearTimeout(timer); timer = setTimeout(() => alive && paint(), 800); });
  return { cleanup: () => { alive = false; clearTimeout(timer); offJ(); offS(); } };
}

/** Небо, холмы, домик и Огонёк */
function scene(j, ctx) {
  const sky = art(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 300" preserveAspectRatio="xMidYMax slice">
<rect width="390" height="300" fill="#2E2C63"/>
<path d="M0 118C70 100 130 128 200 114C270 100 330 124 390 108V300H0Z" fill="#5A4B8C"/>
<path d="M0 182C60 166 140 192 210 178C280 164 340 186 390 174V300H0Z" fill="#C9879A"/>
<path d="M0 222C80 208 150 230 230 216C300 204 350 222 390 212V300H0Z" fill="#F2B88E"/>
<g fill="#FFF4D6"><circle class="fx-tw" cx="40" cy="40" r="1.4"/><circle class="fx-tw fx-d1" cx="120" cy="70" r="1.1"/><circle class="fx-tw fx-d2" cx="186" cy="32" r="1.5"/><circle class="fx-tw fx-d3" cx="236" cy="86" r="1"/><circle class="fx-tw fx-d4" cx="352" cy="68" r="1.3"/><circle class="fx-tw fx-d2" cx="92" cy="98" r="1"/></g>
<circle cx="236" cy="52" r="18" fill="#FFE7A8"/><circle cx="245" cy="46" r="16" fill="#2E2C63"/>
<path d="M0 252C60 230 140 226 200 240C260 254 320 230 390 224V300H0Z" fill="#6F8F72"/>
<circle cx="250" cy="216" r="14" fill="#4F6E55"/><rect x="248" y="224" width="4" height="16" fill="#4F6E55"/>
<path d="M300 226L322 206L344 226Z" fill="#B4573F"/><rect x="304" y="225" width="36" height="24" fill="#E8C9A0"/><rect x="330" y="202" width="6" height="14" fill="#8A5A3C"/><rect x="312" y="231" width="10" height="10" rx="2" fill="#FFC85C"/><rect x="326" y="234" width="9" height="15" rx="2" fill="#8A5A3C"/>
<path d="M0 280C80 264 170 264 240 274C300 282 350 274 390 268V300H0Z" fill="#8DAE8A"/>
<g fill="#FFD27A"><circle class="fx-ff" cx="60" cy="202" r="2"/><circle class="fx-ff fx-d2" cx="272" cy="180" r="2.2"/><circle class="fx-ff fx-d4" cx="356" cy="254" r="1.8"/></g>
</svg>`, 'world-sky fx-anim');
  const og = h('button', { class: 'world-og', 'aria-label': t('ogTap', { name: ogName(t('ogName')) }), onClick: (e) => {
    haptic(10);
    const el = e.currentTarget;
    el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
    toast(phrase());
  } }, myOgonyok(150));
  const now = new Date();
  const ev = now.getMonth() === 11 ? h('button', { class: 'world-chip', onClick: () => eventSheet() }, icon('snowflake', 14), t('evWinterChip', { n: nf(seasonDays(now.getFullYear()).winterNow) })) : null;
  return h('section', { class: 'world-scene' }, sky, h('h1', { class: 'world-title', text: t('world') }), ev, og,
    art(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 30" preserveAspectRatio="none"><path d="M0 16C50 4 100 24 150 14C200 4 240 22 290 12C330 4 360 16 390 8V30H0Z" fill="currentColor"/></svg>`, 'world-edge'));
}

const PHRASES = ['ogSay1', 'ogSay2', 'ogSay3', 'ogSay4', 'ogSay5', 'ogSay6'];
let lastPhrase = -1;
function phrase() {
  const ago = lastReadAgo();
  if (ago === null) return t('ogSayFirst');
  if (ago >= 3) return t('ogSaySleepy');
  let i;
  do i = Math.floor(Math.random() * PHRASES.length); while (i === lastPhrase && PHRASES.length > 1);
  lastPhrase = i;
  return t(PHRASES[i]);
}

function info(j, ctx) {
  const stage = stageOf(j.level || 1);
  const span = j.next - j.cur;
  const pct = span > 0 ? Math.min(1, (j.xp - j.cur) / span) : 1;
  const ago = lastReadAgo();
  const todayMin = Math.floor(dayMs(stats.days[dayKey()]) / 60000);
  const mood = ago === null ? t('moodFirst') : ago === 0 ? t('moodJoy', { n: nf(todayMin) }) : ago <= 2 ? t('moodHappy') : t('moodSleepy');
  const nextStage = STAGES[stage];
  return h('section', { class: 'world-info' },
    h('div', { class: 'world-name' },
      h('h2', { text: ogName(t('ogName')) }),
      h('button', { class: 'icon-btn', 'aria-label': t('ogRename'), onClick: () => renameSheet() }, icon('pencil', 18)),
      h('span', { class: 'world-stage', text: `${t('st_' + STAGES[stage - 1].id)} · ${t('jLevel', { n: nf(j.level) })}` })),
    h('p', { class: 'world-mood' }, icon(ago === 0 ? 'sun' : ago !== null && ago > 2 ? 'clock' : 'sparkle', 16), mood),
    h('div', { class: 'world-light' },
      h('div', { class: 'world-light-head' }, h('strong', { text: t('lightXp') }),
        h('small', { text: j.level >= RULES.maxLevel ? t('jMaxLevel') : t('lightToNext', { a: nf(j.xp - j.cur), b: nf(span), l: nf(j.level + 1) }) })),
      h('div', { class: 'world-bar', role: 'progressbar', 'aria-label': t('lightXp'), 'aria-valuemin': '0', 'aria-valuemax': String(span), 'aria-valuenow': String(Math.max(0, j.xp - j.cur)) },
        h('span', { style: { transform: `scaleX(${pct.toFixed(4)})` } })),
      nextStage ? h('small', { class: 'muted', text: t('stageNext', { s: t('st_' + nextStage.id), l: nf(nextStage.level) }) }) : null));
}

function quickRow(ctx) {
  const b = (ic, label, hash, dot) => h('button', { class: 'world-quick', onClick: () => ctx.go(hash) }, icon(ic, 21), h('span', { text: label }), dot ? h('i', { class: 'tab-dot', 'aria-hidden': 'true' }) : null);
  const newWard = newIn(PLACES.wardrobe).length > 0;
  const newDeco = newIn(PLACES.showcase).length > 0;
  const newHome = newIn(PLACES.home).length > 0;
  return h('nav', { class: 'world-quicks', 'aria-label': t('world') },
    b('house', t('home'), '#/world/home', newHome), b('hanger', t('wardrobe'), '#/world/wardrobe', newWard),
    b('books', t('showcase'), '#/world/showcase', newDeco), b('route', t('path'), '#/world/path'));
}

// ---------------- Поручения ----------------
function questsCard() {
  const key = dayKey();
  const n = dayNum(key);
  const d = stats.days[key] || {};
  const before = n < Math.floor(RULES.questsSince / 864e5);
  const left = new Date(); left.setHours(24, 0, 0, 0);
  const hours = Math.max(1, Math.ceil((left - Date.now()) / 3600000));
  const row = (id, q, value, label, sub) => {
    const done = value >= q.n;
    const pct = Math.min(1, value / q.n);
    return h('div', { class: 'quest' + (done ? ' done' : '') },
      h('span', { class: 'quest-check', 'aria-hidden': 'true' }, done ? icon('check', 15) : null),
      h('span', { class: 'quest-text' },
        h('strong', { text: label }),
        done ? h('small', { text: sub }) : h('span', { class: 'quest-progress' }, h('span', { class: 'mini-bar' }, h('span', { style: { transform: `scaleX(${pct.toFixed(3)})` } })), h('small', { text: t('qOf', { a: nf(Math.min(value, q.n)), b: nf(q.n) }) }))),
      h('span', { class: 'quest-xp', text: t('qXp', { n: nf(q.xp) }) }));
  };
  const daily = questsFor(n).map((id) => row(id, QUESTS[id], questValue(id, d), t('q_' + id, { n: QUESTS[id].n }), t('qDone')));
  const wid = weeklyFor(weekOf(n));
  const wv = weeklyValue(wid, stats.days, n);
  return h('section', { class: 'jr-card world-quests' },
    h('div', { class: 'jr-card-head' }, h('h3', { text: t('questsTitle') }), h('small', { class: 'muted', text: t('questsLeft', { n: hours }) })),
    before ? h('p', { class: 'muted small', text: t('questsSoon') }) : null,
    ...daily,
    h('div', { class: 'quest-week' }, row(wid, WEEKLY[wid], wv, t('w_' + wid, { n: WEEKLY[wid].n }), t('qDone'))),
    h('p', { class: 'muted small world-note', text: t('questsNote') }));
}

// ---------------- «Зимние вечера» ----------------
const WINTER_GIFTS = [['v-snow', 1], ['snowglobe', 3], ['r-plaid', 5], ['winter', 5], ['firtree', 7], ['snow', 10]];
function eventBanner(ctx) {
  const now = new Date();
  if (now.getMonth() !== 11) return null;
  const n = seasonDays(now.getFullYear()).winterNow;
  return h('button', { class: 'world-event', onClick: () => eventSheet() },
    h('span', { class: 'world-event-ic', 'aria-hidden': 'true' }, icon('snowflake', 22)),
    h('span', { class: 'world-event-text' }, h('strong', { text: t('evWinter') }), h('small', { text: t('evWinterText', { n: nf(n) }) })),
    h('span', { class: 'chev', text: '›' }));
}
export function eventSheet() {
  const now = new Date();
  const y = now.getFullYear();
  const days = new Date(y, 12, 0).getDate();
  const first = (new Date(y, 11, 1).getDay() + 6) % 7; // понедельник — 0
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(h('span', { class: 'ev-cell empty', 'aria-hidden': 'true' }));
  let count = 0;
  for (let d = 1; d <= days; d++) {
    const k = `${y}-12-${String(d).padStart(2, '0')}`;
    const lit = dayMs(stats.days[k]) >= 10 * 60000;
    if (lit) count++;
    const isToday = now.getDate() === d;
    cells.push(h('span', { class: 'ev-cell' + (lit ? ' lit' : '') + (isToday ? ' today' : ''), 'aria-label': `${d}${lit ? ' ✓' : ''}` }, lit ? icon('snowflake', 14) : h('small', { text: String(d) })));
  }
  const gifts = WINTER_GIFTS.map(([id, need]) => {
    const it = byId(id);
    const got = count >= need;
    return h('li', { class: 'ev-gift' + (got ? ' got' : '') }, itemIcon(id, 34),
      h('span', {}, h('strong', { text: t('it_' + id) }), h('small', { class: 'muted', text: got ? t('evGot') : t('evNeed', { n: nf(need), d: pl(need, 'evenings') }) })),
      got ? icon('check', 18) : null);
  });
  sheet(h('div', { class: 'ev-sheet' },
    h('h3', { class: 'sheet-title', text: t('evWinter') }),
    h('p', { class: 'muted', text: t('evWinterAbout') }),
    h('div', { class: 'ev-count' }, h('strong', { text: nf(count) }), h('span', { text: ' ' + pl(count, 'evenings') })),
    h('div', { class: 'ev-cal' }, cells),
    h('h4', { text: t('evGifts') }),
    h('ul', { class: 'ev-gifts' }, gifts),
    h('p', { class: 'muted small', text: t('evKeep') })), { tall: true, label: t('evWinter') });
}

// ---------------- Мини-карта ----------------
function mapCard(ctx) {
  const s = landState();
  const next = LANDS.find((l) => s.lit[l.id] === 0);
  return h('section', { class: 'world-map-card' },
    h('button', { class: 'world-map-btn', onClick: () => ctx.go('#/world/map'), 'aria-label': t('mapTitle') }, miniMap(s)),
    h('div', { class: 'world-map-text' },
      h('h3', { text: t('mapTitle') }),
      h('span', { text: t('mapLit', { a: nf(s.total), b: nf(LANDS.length * LANTERNS) }) }),
      next ? h('small', { text: t('mapNext', { land: t('land_' + next.id) }) }) : h('small', { text: t('mapAll') }),
      h('button', { class: 'btn primary', onClick: () => ctx.go('#/world/map') }, t('mapOpen'))));
}
function miniMap(s) {
  const pts = LANDS.map((l, i) => ({ x: 20 + i * 39, y: 112 - (i % 2 ? 46 : 14) - i * 7, on: s.lit[l.id] > 0 }));
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ');
  return art(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 130" preserveAspectRatio="xMidYMid slice">
<rect width="350" height="130" fill="#23224A"/>
<g fill="#FFF4D6"><circle class="fx-tw" cx="30" cy="16" r="1.1"/><circle class="fx-tw fx-d2" cx="160" cy="10" r="1.3"/><circle class="fx-tw fx-d3" cx="300" cy="24" r="1"/></g>
<path d="${path}" fill="none" stroke="#FFE7A8" stroke-opacity=".5" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>
${pts.map((p) => p.on ? `<circle cx="${p.x}" cy="${p.y}" r="11" fill="#FFD27A" opacity=".28"/><circle cx="${p.x}" cy="${p.y}" r="4" fill="#FFD27A"/>` : `<ellipse cx="${p.x}" cy="${p.y}" rx="22" ry="10" fill="#E8E4FF" opacity=".12"/><circle cx="${p.x}" cy="${p.y}" r="3" fill="#6B6890"/>`).join('')}
</svg>`, 'mini-map fx-anim');
}

// ---------------- Переименовать Огонька ----------------
export function renameSheet(onDone) {
  const input = h('input', { class: 'input', maxlength: '16', value: look().name || '', placeholder: t('ogName'), 'aria-label': t('ogNameLabel'), autocomplete: 'off' });
  const save = () => {
    const v = input.value.replace(/\s+/g, ' ').trim().slice(0, 16);
    setLook({ name: v });
    markStart('name');
    s.close();
    onDone?.(v);
  };
  const s = sheet(h('form', { class: 'rename', onSubmit: (e) => { e.preventDefault(); save(); } },
    h('h3', { class: 'sheet-title', text: t('ogRename') }),
    h('div', { class: 'rename-og' }, myOgonyok(96)),
    h('label', { class: 'field' }, h('span', { text: t('ogNameLabel') }), input),
    h('button', { class: 'btn primary big', type: 'submit' }, t('save'))), { label: t('ogRename') });
  setTimeout(() => input.focus(), 250);
}

// ---------------- Шапка подэкранов ----------------
function subHeader(ctx, title, extra = null) {
  return h('header', { class: 'lib-bar' },
    h('button', { class: 'icon-btn tinted', 'aria-label': t('back'), onClick: () => ctx.go('#/world') }, icon('back')),
    h('h1', { class: 'small-title', text: title }), extra);
}

// Новое, показанное на этом экране: метка «Новое» держится, пока человек здесь (точки уже погасли)
let shown = new Set();
const freshIn = (cats) => [...shown].some((id) => cats.includes(byId(id)?.cat));
const newDot = () => h('i', { class: 'opt-dot', 'aria-hidden': 'true' });

/** Плитки выбора вещей одной категории */
function picker(cat, current, onPick, { none = false, multi = false } = {}) {
  const items = itemsOf(cat);
  const list = none ? [{ id: 'none', cat, cond: { free: 1 } }, ...items] : items;
  return h('div', { class: 'pick-grid pick-' + cat }, list.map((it) => {
    const open = it.id === 'none' || isUnlocked(it.id);
    const on = multi ? current.includes(it.id) : current === it.id;
    const c = open ? null : condText(it);
    const fresh = open && (isNew(it.id) || shown.has(it.id));
    return h('button', {
      class: 'pick' + (on ? ' on' : '') + (open ? '' : ' locked'), 'aria-pressed': String(on), 'aria-disabled': open ? null : 'true',
      onClick: () => {
        if (!open) { toast(c ? t(c.key, condVars(c)) : t('itemLocked')); return; }
        haptic(); markSeen(it.id); onPick(it.id);
      },
    }, fresh ? h('span', { class: 'pick-new', text: t('newItem') }) : null, open ? null : h('span', { class: 'pick-lock', 'aria-hidden': 'true' }, icon('lock', 13)),
      itemIcon(it.id, cat === 'skin' ? 46 : 40),
      h('span', { class: 'pick-name', text: t('it_' + it.id) }),
      c ? h('small', { class: 'pick-cond', text: t(c.key, condVars(c)) }) : null);
  }));
}
export function condVars(c) {
  const v = { ...c.vars };
  if ('n' in v) v.d = pl(v.n, c.key === 'cStreak' || c.key === 'cWinter' || c.key === 'cAutumn' ? (c.key === 'cStreak' ? 'days' : 'evenings') : 'books');
  if (v.g) v.g = t('g_' + v.g);
  if (v.a) v.a = t('b_' + v.a);
  return v;
}

// ---------------- Наряды ----------------
function renderWardrobe(root, ctx) {
  const main = h('main', { class: 'lib-main world-sub' });
  const page = h('div', { class: 'page world-page' }, subHeader(ctx, t('wardrobe'), h('button', { class: 'pill ghost', onClick: () => { setLook({ hat: 'none', neck: 'none', glasses: false }); paint(); } }, t('takeOff'))), main, ctx.tabBar('world'));
  fill(root, page);
  shown = takeNew(PLACES.wardrobe);
  const CLOTHES = ['hat', 'neck', 'glasses'];
  // Новое только у фонаря — сразу открываем вкладку «Фонарь»
  let tab = freshIn(['skin']) && !freshIn(CLOTHES) ? 'lantern' : 'clothes';
  function paint() {
    const l = look();
    const stage = h('div', { class: 'ward-stage' }, h('div', { class: 'ward-og' }, myOgonyok(150, { mood: 'joy' })),
      h('span', { class: 'ward-name', text: `${ogName(t('ogName'))} · ${t('st_' + STAGES[stageOf(journey().level || 1) - 1].id)}` }));
    const tabs = h('div', { class: 'seg', role: 'tablist' },
      ['clothes', 'lantern'].map((k) => h('button', { role: 'tab', 'aria-selected': String(tab === k), class: tab === k ? 'on' : '', onClick: () => { tab = k; paint(); } }, t('wt_' + k),
        freshIn(k === 'clothes' ? CLOTHES : ['skin']) ? newDot() : null)));
    const body = tab === 'clothes'
      ? [h('h3', { class: 'pick-h', text: t('wHead') }), picker('hat', l.hat, (id) => { setLook({ hat: id }); paint(); }, { none: true }),
        h('h3', { class: 'pick-h', text: t('wNeck') }), picker('neck', l.neck, (id) => { setLook({ neck: id }); paint(); }, { none: true }),
        h('h3', { class: 'pick-h', text: t('wGlasses') }), picker('glasses', l.glasses ? 'glasses' : 'none', (id) => { setLook({ glasses: id === 'glasses' }); paint(); }, { none: true })]
      : [h('h3', { class: 'pick-h', text: t('wLantern') }), picker('skin', l.skin, (id) => { setLook({ skin: id }); paint(); }),
        stageOf(journey().level || 1) < 3 ? h('p', { class: 'muted small', text: t('wLanternLater', { l: nf(STAGES[2].level) }) }) : null];
    fill(main, stage, tabs, ...body, h('p', { class: 'muted small world-note' }, icon('gift', 16), t('wardNote')));
  }
  paint();
  const off = onJourney((type) => { if (type === 'look') paint(); });
  return { cleanup: () => off() };
}

// ---------------- Домик ----------------
const ROOM_WALL = {
  'r-flowers': ['#DCE8D2', '<g fill="#F6C1CB"><circle cx="9" cy="6.5" r="2.4"/><circle cx="11.5" cy="9" r="2.4"/><circle cx="9" cy="11.5" r="2.4"/><circle cx="6.5" cy="9" r="2.4"/></g><circle cx="9" cy="9" r="1.6" fill="#FFD95A"/><ellipse cx="28" cy="28" rx="4" ry="1.8" fill="#B9D1AE" transform="rotate(-30 28 28)"/>'],
  'r-stars': ['#2F3A66', '<path d="M9 5l1.4 3 3.2.4-2.3 2.2.6 3.2-2.9-1.5-2.9 1.5.6-3.2-2.3-2.2 3.2-.4Z" fill="#FFE7A8" opacity=".6"/><circle cx="28" cy="27" r="1.3" fill="#FFF4D6" opacity=".7"/>'],
  'r-stripes': ['#F6E3CF', '<rect width="9" height="38" fill="#EFCFB0"/><circle cx="24" cy="10" r="1.3" fill="#E3B04B" opacity=".5"/>'],
  'r-plaid': ['#F6EBDA', '<g fill="#D9566A" opacity=".3"><rect y="6" width="38" height="5"/><rect y="25" width="38" height="5"/><rect x="6" width="5" height="38"/><rect x="25" width="5" height="38"/></g>'],
};
const FLOOR = { 'f-wood': ['#C99A6B', '#B9875A'], 'f-light': ['#E8D2B0', '#D4B88F'], 'f-checker': ['#F3E3C8', '#C9A77E'] };
const WINDOW = {
  'v-night': '<path d="M38 206V126A50 50 0 0 1 138 126V206Z" fill="#2E2C63"/><g fill="#FFF4D6"><circle class="fx-tw" cx="58" cy="128" r="1.3"/><circle class="fx-tw fx-d2" cx="74" cy="104" r="1.1"/><circle class="fx-tw fx-d3" cx="124" cy="140" r="1.2"/></g><circle cx="114" cy="110" r="10" fill="#FFE7A8"/><circle cx="119" cy="106" r="9" fill="#2E2C63"/>',
  'v-dawn': '<path d="M38 206V126A50 50 0 0 1 138 126V206Z" fill="#F6C9A8"/><path d="M38 160H138V206H38Z" fill="#F2B88E"/><circle cx="88" cy="166" r="16" fill="#FFE7A8"/><path d="M38 190C60 180 90 192 138 182V206H38Z" fill="#8DAE8A"/>',
  'v-snow': '<path d="M38 206V126A50 50 0 0 1 138 126V206Z" fill="#3E5C86"/><g fill="#FFFFFF"><circle class="fx-fall" cx="50" cy="150" r="1.5"/><circle class="fx-fall fx-d1" cx="66" cy="178" r="1.3"/><circle class="fx-fall fx-d2" cx="98" cy="140" r="1.4"/><circle class="fx-fall fx-d3" cx="126" cy="182" r="1.2"/><circle class="fx-fall fx-d4" cx="82" cy="196" r="1.3"/></g><path d="M38 196C70 188 100 198 138 190V206H38Z" fill="#FFFFFF"/>',
  'v-rain': '<path d="M38 206V126A50 50 0 0 1 138 126V206Z" fill="#5C6B80"/><path class="fx-fall" d="M56 140l-3 8M80 150l-3 8M104 136l-3 8M124 160l-3 8M66 176l-3 8M96 182l-3 8" stroke="#BFD3E8" stroke-width="1.6" stroke-linecap="round"/>',
};
function roomArt(l) {
  const r = l.room;
  const [wbg, wpat] = ROOM_WALL[r.wall] || ROOM_WALL['r-flowers'];
  const [fl, fl2] = FLOOR[r.floor] || FLOOR['f-wood'];
  const has = (id) => (r.items || []).includes(id);
  const checker = r.floor === 'f-checker' ? Array.from({ length: 30 }, (_, i) => `<rect x="${(i % 10) * 39 + ((Math.floor(i / 10) % 2) * 19.5)}" y="${294 + Math.floor(i / 10) * 36}" width="19.5" height="36" fill="${fl2}"/>`).join('') : `<path d="M0 320H390M0 348H390M0 376H390M70 294V320M210 320V348M120 348V376M300 294V320M330 348V376M40 376V400M250 376V400" stroke="${fl2}" stroke-width="1.5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 400" preserveAspectRatio="xMidYMid slice">
<defs><pattern id="rw" width="38" height="38" patternUnits="userSpaceOnUse"><rect width="38" height="38" fill="${wbg}"/>${wpat}</pattern></defs>
<rect width="390" height="290" fill="url(#rw)"/>
<rect x="12" y="54" width="152" height="5" rx="2.5" fill="#B07D50"/>
<path d="M28 214V124A60 60 0 0 1 148 124V214Z" fill="#FBF3E4"/>
${WINDOW[r.window] || WINDOW['v-night']}
<path d="M88 78V206M38 152H138" stroke="#FBF3E4" stroke-width="5"/>
<rect x="22" y="210" width="132" height="10" rx="3" fill="#EADCC2"/>
<path d="M18 58C30 92 22 150 34 214L18 214Z" fill="#E9E1F4"/><path d="M158 58C146 92 154 150 142 214L158 214Z" fill="#E9E1F4"/>
${has('picture') ? '<rect x="196" y="70" width="66" height="54" rx="3" fill="#B07D50"/><rect x="202" y="76" width="54" height="42" fill="#23224A"/><g fill="#FFD27A"><circle cx="212" cy="106" r="2.2"/><circle cx="232" cy="100" r="2.2"/><circle cx="246" cy="94" r="2.2"/></g>' : ''}
<rect x="282" y="104" width="78" height="6" rx="2" fill="#B07D50"/><rect x="288" y="80" width="9" height="24" rx="1.5" fill="#3E6B8A"/><rect x="298" y="84" width="8" height="20" rx="1.5" fill="#E3B04B"/><rect x="307" y="78" width="10" height="26" rx="1.5" fill="#C0504D"/>
<path d="M0 22Q100 50 195 30Q290 50 390 22" fill="none" stroke="#5A4A38" stroke-width="1.5"/>
<g fill="#FFD27A"><circle class="fx-tw" cx="40" cy="31" r="3.4"/><circle class="fx-tw fx-d1" cx="130" cy="38" r="3.4"/><circle class="fx-tw fx-d2" cx="240" cy="38" r="3.4"/><circle class="fx-tw fx-d3" cx="340" cy="34" r="3.4"/></g>
<rect y="286" width="390" height="8" fill="#EADCC2"/><rect y="294" width="390" height="106" fill="${fl}"/>${checker}
${has('lamp') ? '<g class="og-g"><circle cx="360" cy="140" r="64" fill="#FFD27A" opacity=".22"/></g><path d="M360 120V302" stroke="#5A4A38" stroke-width="3"/><ellipse cx="360" cy="303" rx="16" ry="4" fill="#5A4A38"/><path d="M342 120L378 120L370 96L350 96Z" fill="#F2C98F"/>' : ''}
${has('rug') ? '<ellipse cx="226" cy="352" rx="128" ry="32" fill="#D9826F"/><ellipse cx="226" cy="352" rx="106" ry="23" fill="none" stroke="#F6E3CF" stroke-width="2" stroke-dasharray="6 5"/>' : ''}
${has('armchair') ? '<rect x="244" y="298" width="8" height="18" rx="2" fill="#7A3E2C"/><rect x="314" y="298" width="8" height="18" rx="2" fill="#7A3E2C"/><path d="M240 214C240 200 250 192 262 192H304C316 192 326 200 326 214V272H240Z" fill="#B4573F"/><rect x="234" y="262" width="98" height="30" rx="9" fill="#C8664C"/><rect x="222" y="238" width="24" height="58" rx="11" fill="#A44E38"/><rect x="320" y="238" width="24" height="58" rx="11" fill="#A44E38"/><path d="M264 210L302 210L308 270L258 270Z" fill="#F2E6D8"/><path d="M263 224H303M261 240H305M259 256H306" stroke="#D9826F" stroke-width="3"/>' : ''}
<ellipse cx="190" cy="266" rx="22" ry="6" fill="#8A5A35"/><rect x="187" y="266" width="6" height="36" fill="#7A4E2E"/><ellipse cx="190" cy="304" rx="14" ry="4" fill="#7A4E2E"/>
<path d="M180 252h16v5a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7Z" fill="#F6EBDA"/><path d="M185 246q3-4 0-8M191 245q3-4 0-8" fill="none" stroke="#FFFFFF" stroke-opacity=".8" stroke-width="1.6" stroke-linecap="round"/>
${has('kitty') ? '<ellipse cx="150" cy="350" rx="21" ry="9" fill="#8C7B70"/><circle cx="132" cy="345" r="7.5" fill="#8C7B70"/><path d="M127 341L128 333L133 339ZM134 339L138 332L140 341Z" fill="#8C7B70"/><path d="M170 352C180 348 178 340 170 340" fill="none" stroke="#8C7B70" stroke-width="5" stroke-linecap="round"/>' : ''}
${has('plant') ? '<path d="M30 300L34 280H58L62 300Z" fill="#C46A4A"/><path d="M46 280C40 258 44 244 50 234C56 248 54 264 46 280Z" fill="#6E9F6A"/><path d="M46 280C30 270 26 256 30 248C38 258 44 268 46 280Z" fill="#4F7D63"/><path d="M46 280C62 272 68 260 66 252C58 260 50 268 46 280Z" fill="#5E8F63"/>' : ''}
</svg>`;
}
function renderHome(root, ctx) {
  const main = h('main', { class: 'world-sub home-sub' });
  const page = h('div', { class: 'page world-page' }, subHeader(ctx, look().name ? t('homeTitleNamed', { name: look().name }) : t('homeTitle'), h('button', { class: 'pill ghost', onClick: () => ctx.go('#/world/wardrobe') }, icon('hanger', 16), t('wardrobe'))), main, ctx.tabBar('world'));
  fill(root, page);
  shown = takeNew(PLACES.home);
  // Открываем тот раздел, где есть новое
  let cat = PLACES.home.find((c) => freshIn([c])) || 'rwall';
  function paint() {
    const l = look();
    const room = h('div', { class: 'room' }, art(roomArt(l), 'room-art fx-anim'), h('div', { class: 'room-og' }, myOgonyok(78)));
    const cats = h('div', { class: 'gchips', role: 'tablist' }, PLACES.home.map((c) => h('button', { class: 'gchip', role: 'tab', 'aria-pressed': String(cat === c), 'aria-selected': String(cat === c), onClick: () => { cat = c; paint(); } }, t('hc_' + c), freshIn([c]) ? newDot() : null)));
    const cur = cat === 'rwall' ? l.room.wall : cat === 'floor' ? l.room.floor : cat === 'window' ? l.room.window : l.room.items;
    const pick = picker(cat, cur, (id) => {
      if (cat === 'room') {
        const items = l.room.items.includes(id) ? l.room.items.filter((x) => x !== id) : [...l.room.items, id];
        setLook({ room: { items } });
      } else setLook({ room: { [cat === 'rwall' ? 'wall' : cat]: id } });
      paint();
    }, { multi: cat === 'room' });
    fill(main, room, h('div', { class: 'home-panel' }, cats, pick, h('p', { class: 'muted small world-note' }, icon('gift', 16), t('homeNote'))));
  }
  paint();
  const off = onJourney((type) => { if (type === 'look') paint(); });
  return { cleanup: () => off() };
}

// ---------------- Книжный край ----------------
const LAND_ART = {
  crossroads: '<path d="M-2 -30V18" stroke="#8A5A35" stroke-width="4"/><path d="M-2 -26H30L36 -20L30 -14H-2Z" fill="#C98B4E"/><path d="M-2 -10H-32L-38 -4L-32 2H-2Z" fill="#B07D50"/><path d="M-60 16C-20 6 20 26 60 14" fill="none" stroke="#7A6C9C" stroke-width="3" stroke-dasharray="3 5"/>',
  forest: '<g fill="#3E6B5A"><circle cx="-18" cy="-6" r="17"/><circle cx="12" cy="-20" r="14"/><circle cx="-40" cy="-28" r="12"/><circle cx="36" cy="0" r="12"/></g><g fill="#4F7D63"><circle cx="-4" cy="8" r="11"/><circle cx="-52" cy="4" r="9"/></g><g fill="#D9566A"><circle cx="20" cy="22" r="3"/><circle cx="-64" cy="22" r="2.5"/></g>',
  town: '<g fill="#5C5890"><path d="M-52 -2l14-12 14 12z"/><rect x="-50" y="-3" width="24" height="22"/><path d="M-22 -10l13-14 13 14z"/><rect x="-20" y="-11" width="22" height="30"/><rect x="10" y="-32" width="14" height="51"/><path d="M7 -30l10-16 10 16z"/><path d="M30 2l11-10 11 10z"/><rect x="32" y="1" width="18" height="18"/></g><g fill="#FFC85C"><rect x="-43" y="4" width="6" height="6" rx="1"/><rect x="-13" y="-2" width="6" height="6" rx="1"/><rect x="14" y="-20" width="6" height="6" rx="3"/><rect x="38" y="6" width="5" height="5" rx="1"/></g>',
  harbor: '<g fill="none" stroke="#4A4F8F" stroke-width="2" stroke-linecap="round"><path d="M-84 8q12-6 24 0t24 0t24 0"/><path d="M-74 22q12-6 24 0t24 0t24 0"/></g><path d="M16 -4h46M24 -4v14M54 -4v14" stroke="#7A6C9C" stroke-width="4" stroke-linecap="round"/><path d="M-40 -16q14 10 28 0z" fill="#7A6C9C"/><path d="M-26 -16V-38L-14 -20Z" fill="#E8E4FF" opacity=".7"/>',
  garden: '<path d="M-40 18V-14A40 40 0 0 1 40 -14V18" fill="none" stroke="#7E9F7A" stroke-width="5"/><g fill="#D9566A"><circle cx="-38" cy="-8" r="5"/><circle cx="-26" cy="-34" r="5"/><circle cx="0" cy="-46" r="5.5"/><circle cx="26" cy="-34" r="5"/><circle cx="38" cy="-8" r="5"/></g><g fill="#FF8FB1"><circle cx="-60" cy="14" r="4"/><circle cx="58" cy="12" r="4"/></g>',
  valley: '<g fill="#5C5890"><rect x="-46" y="-26" width="10" height="44"/><rect x="-26" y="-26" width="10" height="44"/><rect x="-6" y="-26" width="10" height="44"/><path d="M-52 -26H10L-21 -44Z"/></g><path d="M22 6c10-10 30-10 40 0v14H22Z" fill="#7A6C9C"/><path d="M28 2h28" stroke="#E8E4FF" stroke-width="2" opacity=".7"/>',
  observatory: '<g fill="#5C5890"><rect x="-10" y="-30" width="22" height="48"/><path d="M-14 -28a15 15 0 0 1 30 0z"/><path d="M8 -40l16-9" stroke="#5C5890" stroke-width="4"/></g><rect x="-4" y="-14" width="8" height="8" rx="4" fill="#FFC85C"/>',
  mountains: '<path d="M-60 18L-20 -42L20 18Z" fill="#4A477E"/><path d="M-20 -42L-32 -24H-8Z" fill="#E8E4FF"/><path d="M0 18L36 -30L72 18Z" fill="#433F74"/><path d="M36 -30L26 -16H46Z" fill="#E8E4FF"/>',
  tower: '<g fill="#5C5890"><rect x="-10" y="-46" width="20" height="64"/><path d="M-14 -44L0 -74L14 -44Z"/></g><rect x="-4" y="-30" width="8" height="10" rx="4" fill="#FFC85C"/><g fill="#5C5890" opacity=".8"><rect x="22" y="-8" width="30" height="26"/><path d="M18 -8L37 -24L56 -8Z"/></g>',
};
const LANTERN_SPOTS = [[-62, 30], [-30, 42], [0, 48], [30, 42], [62, 30], [-78, 2]];
function renderMap(root, ctx) {
  const s = landState();
  const main = h('main', { class: 'map-main' });
  const page = h('div', { class: 'page map-page' },
    h('header', { class: 'lib-bar map-bar' },
      h('button', { class: 'icon-btn', 'aria-label': t('back'), onClick: () => ctx.go('#/world') }, icon('back')),
      h('div', { class: 'map-head' }, h('h1', { class: 'small-title', text: t('mapTitle') }), h('small', { text: t('mapLitOpen', { a: nf(s.total), b: nf(LANDS.length * LANTERNS), c: nf(s.open), d: nf(LANDS.length) }) }))),
    main, ctx.tabBar('world'));
  fill(root, page);
  const path = 'M' + LANDS.map((l) => `${l.x} ${l.y}`).join(' L');
  const lands = LANDS.map((l) => {
    const lit = s.lit[l.id];
    const lanterns = LANTERN_SPOTS.map(([dx, dy], i) => {
      const x = l.x + dx, y = l.y + dy;
      return `<path d="M${x} ${y + 5}v11" stroke="#8A85BB" stroke-width="1.5"/>` + (i < lit
        ? `<circle class="og-g" cx="${x}" cy="${y}" r="13" fill="#FFD27A" opacity=".25"/><circle cx="${x}" cy="${y}" r="5" fill="#FFD27A"/>`
        : `<circle cx="${x}" cy="${y}" r="4" fill="#5E5A8E" stroke="#8A85BB" stroke-width="1.2"/>`);
    }).join('');
    const fog = lit ? '' : `<g class="fx-fog" filter="url(#fogBlur)"><ellipse cx="${l.x}" cy="${l.y - 6}" rx="104" ry="48" fill="#E8E4FF" opacity=".42"/></g>`;
    return `<g transform="translate(${l.x} ${l.y})" opacity="${lit ? 1 : 0.55}">${LAND_ART[l.id]}</g>${lanterns}${fog}`;
  }).join('');
  const svg = art(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 1180" preserveAspectRatio="xMidYMin meet">
<defs><filter id="fogBlur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="12"/></filter></defs>
<rect width="390" height="1180" fill="#23224A"/>
<g fill="#FFF4D6">${Array.from({ length: 26 }, (_, i) => `<circle class="fx-tw fx-d${i % 4 + 1}" cx="${(i * 97) % 380 + 6}" cy="${(i * 173) % 1150 + 12}" r="${1 + (i % 3) * 0.3}"/>`).join('')}</g>
<circle cx="330" cy="70" r="20" fill="#FFE7A8"/><circle cx="340" cy="63" r="18" fill="#23224A"/>
<path d="${path}" fill="none" stroke="#FFE7A8" stroke-opacity=".45" stroke-width="2.5" stroke-dasharray="2 7" stroke-linecap="round"/>
${lands}
</svg>`, 'map-art fx-anim');
  const labels = LANDS.map((l) => h('span', { class: 'map-label' + (s.lit[l.id] ? '' : ' fogged'), style: { left: (l.x / 390 * 100).toFixed(2) + '%', top: ((l.y + 62) / 1180 * 100).toFixed(2) + '%' } },
    t('land_' + l.id) + ' · ' + nf(s.lit[l.id]) + '/' + LANTERNS));
  const og = h('div', { class: 'map-og', style: { left: ((LANDS[0].x - 92) / 390 * 100).toFixed(2) + '%', top: ((LANDS[0].y - 58) / 1180 * 100).toFixed(2) + '%' } }, myOgonyok(54));
  fill(main, h('div', { class: 'map-wrap' }, svg, ...labels, og),
    h('section', { class: 'jr-card map-help' }, h('h3', { text: t('mapHowTitle') }), h('p', { class: 'muted', text: t('mapHow') })));
  requestAnimationFrame(() => { const wrap = main.querySelector('.map-wrap'); if (wrap) window.scrollTo(0, Math.max(0, wrap.scrollHeight - innerHeight + 140)); });
  return { cleanup: () => {} };
}
