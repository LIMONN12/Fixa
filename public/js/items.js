// Каталог украшений Fixa 2.0 и проверка того, что надето и расставлено.
// Общий для приложения и сервера: сервер хранит облик (look) и полки библиотеки (lib) только из известных вещей.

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

/** Что надето и расставлено (с умолчаниями) */
export const LOOK_DEFAULT = {
  name: '', hat: 'none', neck: 'none', glasses: false, skin: 'brass', libl: 'l-warm',
  vit: { wall: 'w-stars', wood: 'oak', lights: 'l-warm', deco: {} },
  room: { wall: 'r-flowers', floor: 'f-wood', window: 'v-night', items: ['armchair', 'lamp', 'rug', 'plant'] },
};

const ids = (cat) => new Set(ITEMS.filter((x) => x.cat === cat).map((x) => x.id));
const HAT = new Set(['none', ...ids('hat')]), NECK = new Set(['none', ...ids('neck')]), SKIN = ids('skin'), DECO = ids('deco');
const WALL = ids('wall'), WOOD = ids('wood'), LIGHTS = ids('lights'), RWALL = ids('rwall'), FLOOR = ids('floor'), WINDOW = ids('window'), ROOM = ids('room');
export const SHELF_ICONS = ['heart', 'star', 'snow', 'leaf', 'moon', 'sun', 'crown', 'key', 'cup', 'feather', 'flame', 'gem', 'check'];
// Встроенные полки библиотеки (собираются по статусу); их название можно не задавать — оно на языке приложения
export const BUILTIN_SHELVES = ['reading', 'want', 'done', 'paused'];
export const SHELF_BY = ['status', 'genre', 'author', 'series'];
const STATUS = ['want', 'reading', 'done', 'paused'];
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const str = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(CTRL, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const pick = (v, set, def) => (typeof v === 'string' && set.has(v) ? v : def);
const time = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, Date.now() + 864e5) : 0; };
const KEY = /^h[0-9a-f]{8}$/;

/** Облик Огонька, Витрина и домик: только известные вещи; украшения Витрины — по номерам полок 0–199 */
export function cleanLook(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const D = LOOK_DEFAULT;
  const v = x.vit && typeof x.vit === 'object' ? x.vit : {};
  const r = x.room && typeof x.room === 'object' ? x.room : {};
  const deco = {};
  if (v.deco && typeof v.deco === 'object' && !Array.isArray(v.deco)) {
    for (const [k, id] of Object.entries(v.deco).slice(0, 200)) if (/^\d{1,3}$/.test(k) && +k < 200 && DECO.has(id)) deco[k] = id;
  }
  const items = [...new Set((Array.isArray(r.items) ? r.items : D.room.items).filter((id) => ROOM.has(id)))];
  return {
    name: str(x.name, 24), hat: pick(x.hat, HAT, 'none'), neck: pick(x.neck, NECK, 'none'), glasses: !!x.glasses, skin: pick(x.skin, SKIN, D.skin),
    libl: pick(x.libl, LIGHTS, D.libl),
    vit: { wall: pick(v.wall, WALL, D.vit.wall), wood: pick(v.wood, WOOD, D.vit.wood), lights: pick(v.lights, LIGHTS, D.vit.lights), deco },
    room: { wall: pick(r.wall, RWALL, D.room.wall), floor: pick(r.floor, FLOOR, D.room.floor), window: pick(r.window, WINDOW, D.room.window), items },
    at: time(x.at),
  };
}

/** Одна полка библиотеки: название, значок, дерево, украшения; книги — вручную (ключи) или по правилу */
export function cleanLibShelf(s) {
  if (!s || typeof s !== 'object') return null;
  const id = typeof s.id === 'string' && /^[\w-]{3,24}$/.test(s.id) ? s.id : null;
  const name = str(s.name, 24);
  const auto = s.mode === 'auto';
  const builtin = auto && s.by === 'status' && BUILTIN_SHELVES.includes(id) && s.value === id;
  if (!id || (!name && !builtin)) return null;
  const by = pick(s.by, new Set(SHELF_BY), 'status');
  let value = str(s.value, 200);
  if (auto && by === 'status' && !STATUS.includes(value)) value = 'reading';
  return {
    id, name, icon: pick(s.icon, new Set(SHELF_ICONS), 'star'), mode: auto ? 'auto' : 'manual',
    by: auto ? by : '', value: auto ? value : '',
    keys: auto ? [] : [...new Set((Array.isArray(s.keys) ? s.keys : []).filter((k) => typeof k === 'string' && KEY.test(k)))].slice(0, 3000),
    wood: pick(s.wood, WOOD, 'oak'),
    deco: [...new Set((Array.isArray(s.deco) ? s.deco : []).filter((d) => DECO.has(d)))].slice(0, 4),
  };
}

/** Полки библиотеки целиком (до 30) и порядок встроенных полок */
export function cleanLib(x) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.list)) return null;
  const list = [];
  const seen = new Set();
  for (const s of x.list.slice(0, 30)) {
    const c = cleanLibShelf(s);
    if (c && !seen.has(c.id)) { seen.add(c.id); list.push(c); }
  }
  return { list, at: time(x.at) };
}
