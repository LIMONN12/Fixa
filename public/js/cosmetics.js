// Украшения Fixa 2.0: наряды и фонари Огонька, украшения для полок, обои, дерево и свет,
// домик Огонька и темы приложения. Ничего не продаётся — всё открывается чтением, поручениями,
// достижениями и событиями. Открытое считается заново из фактов (уровень, прочтения, дни чтения),
// поэтому на любом устройстве открыто одно и то же; надетое (look) синхронизируется с профилем.
import { stats } from './stats.js';
import { journey, state, allReads, touch, saveLocal, onJourney } from './journey.js';
import { cachedMe } from './api.js';
import { settings } from './settings.js';

// cond: free | level | books | genre+n | streak | ach | winter (вечеров в «Зимних вечерах») | start (шаг «С чего начать»)
//       | season ('december' | 'autumn') | any: [условия]
export const ITEMS = [
  // Голова
  { id: 'beanie', cat: 'hat', cond: { level: 2 } },
  { id: 'beret', cat: 'hat', cond: { level: 8 } },
  { id: 'wreath', cat: 'hat', cond: { streak: 7 } },
  { id: 'wizard', cat: 'hat', cond: { genre: 'scifi', n: 3 } },
  { id: 'crown', cat: 'hat', cond: { level: 60 } },
  // Шея
  { id: 'scarf', cat: 'neck', cond: { books: 1 } },
  { id: 'stripes', cat: 'neck', cond: { genres: 5 } },
  { id: 'bow', cat: 'neck', cond: { books: 10 } },
  // Очки
  { id: 'glasses', cat: 'glasses', cond: { ach: 'speed_test' } },
  // Фонарь
  { id: 'brass', cat: 'skin', cond: { free: 1 }, def: 1 },
  { id: 'silver', cat: 'skin', cond: { level: 15 } },
  { id: 'birch', cat: 'skin', cond: { books: 20 } },
  { id: 'crystal', cat: 'skin', cond: { books: 50 } },
  { id: 'snow', cat: 'skin', cond: { winter: 10 } },
  // Украшения для полок
  { id: 'candle', cat: 'deco', cond: { start: 'name' } },
  { id: 'cocoa', cat: 'deco', cond: { start: 'goal' } },
  { id: 'globe', cat: 'deco', cond: { start: 'book' } },
  { id: 'fern', cat: 'deco', cond: { start: 'read' } },
  { id: 'cat', cat: 'deco', cond: { start: 'nick' } },
  { id: 'hourglass', cat: 'deco', cond: { streak: 3 } },
  { id: 'snowglobe', cat: 'deco', cond: { winter: 3 } },
  { id: 'firtree', cat: 'deco', cond: { any: [{ winter: 7 }, { season: 'december' }] } },
  { id: 'owl', cat: 'deco', cond: { genre: 'history', n: 5 } },
  { id: 'telescope', cat: 'deco', cond: { genre: 'scifi', n: 3 } },
  { id: 'gem', cat: 'deco', cond: { streak: 30 } },
  { id: 'pumpkin', cat: 'deco', cond: { season: 'autumn' } },
  // Витрина: стена, дерево полок, гирлянда
  { id: 'w-stars', cat: 'wall', cond: { free: 1 }, def: 1 },
  { id: 'w-stripes', cat: 'wall', cond: { free: 1 } },
  { id: 'w-plain', cat: 'wall', cond: { free: 1 } },
  { id: 'w-flowers', cat: 'wall', cond: { level: 4 } },
  { id: 'oak', cat: 'wood', cond: { free: 1 }, def: 1 },
  { id: 'birchwood', cat: 'wood', cond: { free: 1 } },
  { id: 'cherry', cat: 'wood', cond: { level: 6 } },
  { id: 'nightwood', cat: 'wood', cond: { ach: 'night_owl' } },
  { id: 'l-warm', cat: 'lights', cond: { free: 1 }, def: 1 },
  { id: 'l-color', cat: 'lights', cond: { level: 10 } },
  { id: 'l-none', cat: 'lights', cond: { free: 1 } },
  // Домик
  { id: 'r-flowers', cat: 'rwall', cond: { free: 1 }, def: 1 },
  { id: 'r-stars', cat: 'rwall', cond: { free: 1 } },
  { id: 'r-stripes', cat: 'rwall', cond: { free: 1 } },
  { id: 'r-plaid', cat: 'rwall', cond: { any: [{ winter: 5 }, { season: 'december' }] } },
  { id: 'f-wood', cat: 'floor', cond: { free: 1 }, def: 1 },
  { id: 'f-light', cat: 'floor', cond: { free: 1 } },
  { id: 'f-checker', cat: 'floor', cond: { level: 7 } },
  { id: 'v-night', cat: 'window', cond: { free: 1 }, def: 1 },
  { id: 'v-dawn', cat: 'window', cond: { free: 1 } },
  { id: 'v-snow', cat: 'window', cond: { any: [{ winter: 1 }, { season: 'december' }] } },
  { id: 'v-rain', cat: 'window', cond: { free: 1 } },
  { id: 'armchair', cat: 'room', cond: { free: 1 } },
  { id: 'lamp', cat: 'room', cond: { free: 1 } },
  { id: 'rug', cat: 'room', cond: { free: 1 } },
  { id: 'plant', cat: 'room', cond: { free: 1 } },
  { id: 'picture', cat: 'room', cond: { books: 3 } },
  { id: 'kitty', cat: 'room', cond: { streak: 5 } },
  // Темы приложения
  { id: 'fairy', cat: 'theme', cond: { free: 1 }, def: 1 },
  { id: 'night', cat: 'theme', cond: { free: 1 } },
  { id: 'spring', cat: 'theme', cond: { free: 1 } },
  { id: 'winter', cat: 'theme', cond: { any: [{ winter: 5 }, { season: 'december' }] } },
  { id: 'sea', cat: 'theme', cond: { genre: 'adventure', n: 10 } },
  { id: 'autumn', cat: 'theme', cond: { any: [{ autumn: 10 }, { season: 'autumn' }] } },
];
export const byId = (id) => ITEMS.find((x) => x.id === id) || null;
export const itemsOf = (cat) => ITEMS.filter((x) => x.cat === cat);

/** Что надето и расставлено (с умолчаниями) */
export const LOOK_DEFAULT = {
  name: '', hat: 'none', neck: 'none', glasses: false, skin: 'brass',
  vit: { wall: 'w-stars', wood: 'oak', lights: 'l-warm', deco: {} },
  room: { wall: 'r-flowers', floor: 'f-wood', window: 'v-night', items: ['armchair', 'lamp', 'rug', 'plant'] },
};
export function look() {
  const l = state.look && typeof state.look === 'object' ? state.look : {};
  return {
    ...LOOK_DEFAULT, ...l,
    vit: { ...LOOK_DEFAULT.vit, ...(l.vit || {}), deco: { ...((l.vit && l.vit.deco) || {}) } },
    room: { ...LOOK_DEFAULT.room, ...(l.room || {}) },
  };
}
/** Изменить облик: patch — поля верхнего уровня; vit/room — частично */
export function setLook(patch) {
  const cur = look();
  const next = { ...cur, ...patch };
  if (patch.vit) next.vit = { ...cur.vit, ...patch.vit };
  if (patch.room) next.room = { ...cur.room, ...patch.room };
  state.look = next;
  touch('look');
}
/** Имя Огонька (пустое — «Огонёк» на языке интерфейса) */
export const ogName = (fallback) => (look().name || '').trim() || fallback;

// ---------------- Факты для условий ----------------
const DAY_MIN = 10 * 60000; // вечер «Зимних вечеров» засчитан — 10 минут чтения (в Fixa или с бумажной книгой)
const dayMs = (d) => (+d?.ms || 0) + (+d?.pm || 0);

/** Дни декабря (по годам) и осени с чтением от 10 минут */
export function seasonDays(year = null) {
  const winter = new Map(), autumn = new Map();
  for (const [k, d] of Object.entries(stats.days || {})) {
    if (dayMs(d) < DAY_MIN) continue;
    const y = k.slice(0, 4), m = k.slice(5, 7);
    if (m === '12') winter.set(y, (winter.get(y) || 0) + 1);
    if (m === '09' || m === '10' || m === '11') autumn.set(y, (autumn.get(y) || 0) + 1);
  }
  const best = (map) => Math.max(0, ...map.values());
  return { winterBest: best(winter), autumnBest: best(autumn), winterNow: year ? winter.get(String(year)) || 0 : 0 };
}

let factsCache = null, factsAt = 0;
function facts() {
  if (factsCache && Date.now() - factsAt < 1500) return factsCache;
  const j = journey();
  const genres = {};
  const first = allReads().filter((r) => (r.n | 0) === 1);
  for (const r of first) if (r.genre) genres[r.genre] = (genres[r.genre] || 0) + 1;
  const s = seasonDays();
  const now = new Date();
  factsCache = {
    level: j.level || 1, unlocked: new Set(j.unlocked || []), books: Math.max(j.summary?.books || 0, first.length),
    genres, genreCount: Object.keys(genres).filter((g) => g !== 'other').length, streak: j.summary?.bestStreak || 0,
    winter: s.winterBest, autumn: s.autumnBest, month: now.getMonth() + 1, start: startSteps(),
  };
  factsAt = Date.now();
  return factsCache;
}
onJourney(() => { factsCache = null; });

function met(c, f) {
  if (!c || c.free) return true;
  if (c.any) return c.any.some((x) => met(x, f));
  if (c.level) return f.level >= c.level;
  if (c.books) return f.books >= c.books;
  if (c.genre) return (f.genres[c.genre] || 0) >= c.n;
  if (c.genres) return f.genreCount >= c.genres;
  if (c.streak) return f.streak >= c.streak;
  if (c.ach) return f.unlocked.has(c.ach);
  if (c.winter) return f.winter >= c.winter;
  if (c.autumn) return f.autumn >= c.autumn;
  if (c.start) return !!f.start[c.start];
  if (c.season === 'december') return f.month === 12;
  if (c.season === 'autumn') return f.month >= 9 && f.month <= 11;
  return false;
}
export const isUnlocked = (id) => { const it = byId(id); return !!it && met(it.cond, facts()); };
export const unlockedIds = () => ITEMS.filter((x) => met(x.cond, facts())).map((x) => x.id);

/** Условие словами (для закрытых вещей): { key, vars } для t() */
export function condText(item) {
  const c = item?.cond;
  if (!c || c.free) return null;
  const one = (x) => {
    if (x.level) return { key: 'cLevel', vars: { n: x.level } };
    if (x.books) return { key: 'cBooks', vars: { n: x.books } };
    if (x.genre) return { key: 'cGenre', vars: { n: x.n, g: x.genre } };
    if (x.genres) return { key: 'cGenres', vars: { n: x.genres } };
    if (x.streak) return { key: 'cStreak', vars: { n: x.streak } };
    if (x.ach) return { key: 'cAch', vars: { a: x.ach } };
    if (x.winter) return { key: 'cWinter', vars: { n: x.winter } };
    if (x.autumn) return { key: 'cAutumn', vars: { n: x.autumn } };
    if (x.start) return { key: 'cStart_' + x.start, vars: {} };
    if (x.season) return { key: 'cSeason_' + x.season, vars: {} };
    return null;
  };
  // Из нескольких путей показываем сезонный (он понятнее) или первый
  if (c.any) return one(c.any.find((x) => x.season) || c.any[0]);
  return one(c);
}

// ---------------- «С чего начать» ----------------
// Шаги: назвать Огонька, поставить цель, добавить книгу, почитать 5 минут, придумать ник.
// Факты берём из данных (книги, дни чтения, профиль), «назвать» и «цель» — отметки на устройстве и облик.
export const START_STEPS = ['name', 'goal', 'book', 'read', 'nick'];
let libraryCount = 0;
export function setLibraryCount(n) { if (n !== libraryCount) { libraryCount = n; factsCache = null; } }
export function markStart(step) {
  state.start = state.start || {};
  if (state.start[step]) return;
  state.start[step] = Date.now();
  saveLocal();
  factsCache = null;
}
function startSteps() {
  const st = state.start || {};
  const anyRead = Object.values(stats.days || {}).some((d) => dayMs(d) >= 5 * 60000);
  return {
    name: !!(st.name || (look().name || '').trim()),
    goal: !!st.goal,
    book: !!(st.book || libraryCount > 0 || allReads().length),
    read: !!(st.read || anyRead),
    nick: !!(st.nick || cachedMe()?.handle),
  };
}
export const startState = () => startSteps();

// ---------------- Новые вещи ----------------
/** Открытые с прошлой проверки вещи (в первый раз — запоминаем всё без поздравлений) */
export function freshUnlocks() {
  const now = unlockedIds().filter((id) => !byId(id)?.def && byId(id)?.cond && !byId(id).cond.free);
  const known = Array.isArray(state.lookKnown) ? state.lookKnown : null;
  if (!known) { state.lookKnown = now; saveLocal(); return []; }
  const fresh = now.filter((id) => !known.includes(id));
  if (fresh.length) { state.lookKnown = [...known, ...fresh]; state.lookNew = [...new Set([...(state.lookNew || []), ...fresh])]; saveLocal(); }
  return fresh;
}
export const isNew = (id) => (state.lookNew || []).includes(id);
export function markSeen(ids) {
  const set = new Set(Array.isArray(ids) ? ids : [ids]);
  const before = (state.lookNew || []).length;
  state.lookNew = (state.lookNew || []).filter((x) => !set.has(x));
  if (state.lookNew.length !== before) saveLocal();
}

/** Тема приложения доступна? (закрытые темы нельзя выбрать, но выбранная остаётся, пока условие выполнено) */
export const themeOpen = (id) => isUnlocked(id);
export const currentThemeOk = () => isUnlocked(settings.uiTheme);
