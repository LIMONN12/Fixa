// Правила «Пути читателя»: опыт, уровни, звания и достижения.
// Чистые функции без DOM и без хранилищ: модуль подключают и приложение (journey.js), и сервер
// (server/journey.js) — поэтому опыт на телефоне и в профиле считается одинаково.
// Всё считается заново из фактов (статистика по дням + прочтения), поэтому повторная отправка
// одного и того же ничего не добавляет.

export const RULES = {
  curve: { a: 500, b: 100 },  // порог уровня L: a·(L−1) + b·(L−1)(L−2)/2 → 0, 500, 1100, 1800…
  maxLevel: 200,
  wordsPerPage: 275,
  readingXpWords: 500,        // 1 опыт за столько новых (не перечитанных) слов
  readingXpDay: 100,          // не больше за день
  goalXp: 10,                 // за выполненную цель дня
  maxWpm: 1500,               // быстрее не читают: слова сверх этого за потраченное время не засчитываются
  bookBase: 100,              // за дочитанную книгу
  bookFullWords: 20000,       // полная базовая награда — с ~70 страниц, короче — пропорционально
  pagesPerXp: 4,
  pagesXpMax: 150,
  minShare: 0.2,              // опыт за книгу — если в Fixa прочитано хотя бы 20%
  booksPerDay: 10,            // больше в день — без опыта
  oneSittingWords: 15000,     // «На одном дыхании»: книга не короче ~55 страниц за сутки
  rereadShare: 0.25,          // перечитывание — четверть базовой награды…
  rereadMinShare: 0.5,        // …если заново прочитана хотя бы половина книги…
  rereadGapDays: 30,          // …и не чаще раза в 30 дней для одной книги
  comebackXp: 50,             // бонус за дочитанную отложенную книгу («Рукописи не горят»)
  bookWords: 2500,            // книга — от ~9 страниц; короче — заметка, а не книга
  pastedBookWords: 20000,     // вставленный текст и статья по ссылке — книга, только если очень длинные
  // Книги, дочитанные до «Пути» (о них известно меньше), — только с датой до этого дня и не больше 300
  legacyBefore: Date.UTC(2027, 0, 15),
  legacyMax: 300,
  rarityXp: { common: 25, uncommon: 50, rare: 100, epic: 250, legendary: 500 },
  // Fixa 2.0: чтение без файла (бумажная книга, аудио, другое приложение) — опыт вдвое меньше и с лимитом
  paperPagesPerXp: 8,         // 1 опыт за столько отмеченных страниц (в Fixa — за 4)
  paperXpDay: 40,             // не больше за день
  paperBookShare: 0.5,        // книга без файла — половина награды, по доле отмеченных страниц
  paperBooksPerDay: 2,        // больше в день — без опыта
  shelfXp: 10,                // книга, добавленная уже прочитанной, — 10 опыта…
  shelfMax: 30,               // …не больше 30 таких книг
  questsSince: Date.UTC(2026, 11, 4), // поручения считаются с выхода 2.0
};

// Жанры: те же, что в портале (server/core.js GENRES), плюс «Ужасы и мистика» и «Философия»
export const GENRES = ['fiction', 'classics', 'fantasy', 'scifi', 'detective', 'romance', 'horror', 'adventure', 'history', 'philosophy', 'psychology', 'science', 'nonfiction', 'business', 'education', 'kids', 'poetry', 'other'];

// Звания — данные, а не код: новые добавляются строкой (название — ключ ti_<id> в journey-i18n.js)
export const TITLES = [
  { id: 'curious', level: 1, icon: '🌱' },
  { id: 'reader', level: 3, icon: '📖' },
  { id: 'bookworm', level: 5, icon: '🐛' },
  { id: 'explorer', level: 8, icon: '🧭' },
  { id: 'wanderer', level: 11, icon: '🥾' },
  { id: 'seeker', level: 14, icon: '🔭' },
  { id: 'scholar', level: 18, icon: '🎓' },
  { id: 'storykeeper', level: 22, icon: '🗝️' },
  { id: 'librarian', level: 26, icon: '🏛️' },
  { id: 'archivist', level: 30, icon: '📜' },
  { id: 'sage', level: 35, icon: '🦉' },
  { id: 'storyteller', level: 40, icon: '🔥' },
];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Дочитанный текст — это книга для «Пути»? Короткие заметки и статьи — нет (их не записываем и не празднуем) */
export const isBookDoc = (doc) => !!doc && !doc.sample && num(doc.wordCount) >= (['paste', 'web'].includes(doc.source) ? RULES.pastedBookWords : RULES.bookWords);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 864e5;

/** Номер дня по ключу «ГГГГ-ММ-ДД» (UTC, без летнего времени) и обратно */
export function dayNum(key) { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); }
export function keyOf(n) { return new Date(n * DAY).toISOString().slice(0, 10); }

export const pagesOf = (words) => Math.max(1, Math.round(num(words) / RULES.wordsPerPage));

export function threshold(level) {
  const L = Math.max(1, Math.floor(level));
  const { a, b } = RULES.curve;
  return a * (L - 1) + (b * (L - 1) * (L - 2)) / 2;
}

export function levelOf(xp) {
  let L = 1;
  while (L < RULES.maxLevel && threshold(L + 1) <= xp) L++;
  return L;
}

export const titleFor = (level) => [...TITLES].reverse().find((x) => x.level <= level) || TITLES[0];

/** Ключ книги: одна и та же книга из разных файлов (или скачанная заново) — один ключ */
export function bookKey(title, author, words) {
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const s = `${norm(title)}|${norm(author)}|${Math.round(num(words) / 1000)}`;
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return 'h' + x.toString(16).padStart(8, '0');
}

/**
 * Сколько слов книги действительно прочитано в Fixa — не больше, чем можно прочитать за потраченное время
 * (а время чтения не может быть больше, чем прошло от начала книги до конца).
 */
export function readShare(r) {
  const words = num(r.words);
  if (!words) return 0;
  const elapsed = num(r.finished) && num(r.started) ? Math.max(0, r.finished - r.started) : num(r.readMs);
  const ms = Math.min(num(r.readMs), elapsed);
  const plausible = Math.min(num(r.readWords), (ms / 60000) * RULES.maxWpm, words);
  return plausible / words;
}

/**
 * Опыт за прочтение (без лимитов «книг в день», старых книг и перерыва между перечитываниями —
 * их учитывает computeJourney). Повторное прочтение — четверть базы, если заново прочитана половина книги:
 * просто открыть дочитанную книгу ещё раз недостаточно.
 */
export function readXP(r) {
  if (!r || r.deleted || (r.n | 0) < 1) return 0;
  if (r.kind === 2) return (r.n | 0) === 1 ? RULES.shelfXp : 0;
  if (r.kind === 1) {
    // Без файла: половина награды по доле отмеченных страниц (страницы = words / wordsPerPage)
    if ((r.n | 0) > 1) return 0;
    const words = num(r.words);
    const share = words ? Math.min(1, num(r.readWords) / words) : 0;
    if (share < RULES.minShare) return 0;
    const base = RULES.bookBase * Math.min(1, words / RULES.bookFullWords);
    const pages = Math.min(RULES.pagesXpMax, pagesOf(words) / RULES.pagesPerXp);
    return Math.round((base + pages * share) * RULES.paperBookShare);
  }
  const words = num(r.words);
  const base = RULES.bookBase * Math.min(1, words / RULES.bookFullWords);
  if (r.legacy) return (r.n | 0) === 1 && num(r.finished) < RULES.legacyBefore ? Math.round(base) : 0;
  const share = readShare(r);
  if ((r.n | 0) > 1) return share >= RULES.rereadMinShare ? Math.round(base * RULES.rereadShare) : 0;
  if (share < RULES.minShare) return 0;
  const pages = Math.min(RULES.pagesXpMax, pagesOf(words) / RULES.pagesPerXp);
  return Math.round(base + pages * share + (r.comeback ? RULES.comebackXp : 0));
}

/** Опыт за чтение в конкретный день: только новые слова и не быстрее maxWpm */
export function dayXP(d) {
  if (!d) return 0;
  const words = Math.min(num(d.xw ?? d.words), plausibleWords(d));
  return Math.min(RULES.readingXpDay, Math.floor(words / RULES.readingXpWords)) + paperXP(d);
}

/** Опыт за страницы, отмеченные без файла: вдвое меньше, чем в Fixa, и не больше paperXpDay в день */
export function paperXP(d) {
  return Math.min(RULES.paperXpDay, Math.floor(Math.min(num(d?.pp), 2000) / RULES.paperPagesPerXp));
}

/** Слова за день, которые можно было прочитать за записанное время (в сутках не больше 24 часов) */
const plausibleWords = (d) => Math.min(num(d.words), (Math.min(num(d.ms), DAY) / 60000) * RULES.maxWpm);

// ---------------- Что прочитано в книге ----------------
// Прочитанные места книги — отрезки [от, до) в словах. Опыт даётся только за то, что ещё не покрыто:
// перелистали назад и прочитали снова — нового опыта нет.

/** Добавить отрезок; вернуть, сколько в нём было новых слов */
export function coverRange(jr, from, to) {
  const a = Math.max(0, Math.round(from)), b = Math.round(to);
  if (!(b > a)) return 0;
  const list = Array.isArray(jr.r) ? jr.r : [];
  let covered = 0;
  for (const [x, y] of list) covered += Math.max(0, Math.min(b, y) - Math.max(a, x));
  const all = [...list, [a, b]].sort((p, q) => p[0] - q[0]);
  const merged = [];
  for (const [x, y] of all) {
    const last = merged[merged.length - 1];
    if (last && x <= last[1] + 1) last[1] = Math.max(last[1], y);
    else merged.push([x, y]);
  }
  jr.r = merged;
  return Math.max(0, b - a - covered);
}

export const isCovered = (jr, w) => (Array.isArray(jr?.r) ? jr.r : []).some(([x, y]) => w >= x && w < y);

/** Две копии учёта одной книги (с разных экранов или устройств) — объединяем, ничего не теряя */
export function mergeJr(p, q) {
  if (!p) return q;
  if (!q) return p;
  const out = { r: [], w: Math.max(num(p.w), num(q.w)), ms: Math.max(num(p.ms), num(q.ms)), s: Math.min(num(p.s) || Infinity, num(q.s) || Infinity), l: Math.max(num(p.l), num(q.l)) };
  if (!Number.isFinite(out.s)) out.s = 0;
  for (const [x, y] of [...(p.r || []), ...(q.r || [])]) coverRange(out, x, y);
  if (p.rv || q.rv) out.rv = 1;
  // Повторное прочтение, которое идёт сейчас (p), и начало последнего засчитанного (pd):
  // засчитанное уже не возвращается из старой копии
  const pd = Math.max(num(p.pd), num(q.pd));
  if (pd) out.pd = pd;
  const pass = [p.p, q.p].filter((x) => x && num(x.s) > pd).sort((a, b) => num(b.s) - num(a.s) || num(b.w) - num(a.w))[0];
  if (pass) out.p = { s: num(pass.s), w: num(pass.w), ms: num(pass.ms) };
  return out;
}

/** Язык текста по самому тексту (если в файле не указан) */
export function detectLang(text) {
  const s = String(text || '').slice(0, 6000).toLowerCase();
  const cyr = (s.match(/[а-яёіїєґ]/g) || []).length;
  const lat = (s.match(/[a-z]/g) || []).length;
  if (cyr > lat) return /[їєґ]/.test(s) || (/і/.test(s) && !/[ыэъ]/.test(s)) ? 'uk' : 'ru';
  if (lat < 20) return '';
  const words = s.split(/[^\p{L}]+/u);
  const sets = {
    en: ['the', 'and', 'of', 'to', 'was', 'that', 'with'], de: ['der', 'die', 'und', 'das', 'nicht', 'ich', 'ist'],
    fr: ['le', 'les', 'et', 'est', 'une', 'des', 'dans'], es: ['el', 'los', 'que', 'las', 'una', 'por', 'con'],
    it: ['il', 'che', 'di', 'non', 'una', 'per', 'della'], pl: ['się', 'że', 'nie', 'jest', 'jak', 'na', 'był'],
    pt: ['não', 'uma', 'com', 'os', 'para', 'que', 'da'],
  };
  let best = '', score = 2;
  for (const [code, list] of Object.entries(sets)) {
    const set = new Set(list);
    let n = 0;
    for (const w of words) if (set.has(w)) n++;
    if (n > score) { best = code; score = n; }
  }
  return best;
}

// ---------------- Сводка фактов ----------------
export function summarize(f = {}) {
  const days = f.days && typeof f.days === 'object' ? f.days : {};
  const keys = Object.keys(days).filter((k) => DAY_RE.test(k) && days[k] && typeof days[k] === 'object').sort();
  let words = 0, metDays = 0, maxDayMs = 0, nights = 0;
  const met = [], sat = [];
  for (const k of keys) {
    const d = days[k];
    words += plausibleWords(d);
    maxDayMs = Math.max(maxDayMs, num(d.ms));
    if (d.night) nights++;
    const n = dayNum(k);
    if (d.met) { metDays++; met.push(n); }
    if (num(d.ms) >= 600000 && (n + 4) % 7 === 6) sat.push(n); // суббота (1 января 1970 — четверг)
  }
  const run = (arr, step) => { let best = 0, cur = 0, prev = null; for (const n of arr) { cur = prev !== null && n - prev === step ? cur + 1 : 1; best = Math.max(best, cur); prev = n; } return best; };
  const reads = (Array.isArray(f.reads) ? f.reads : []).filter((r) => r && !r.deleted && r.kind !== 2);
  const first = reads.filter((r) => (r.n | 0) === 1);
  const genres = new Map();
  const langs = new Set();
  let oneSitting = 0, longHaul = 0, oldSchool = 0, comeback = 0, oneStar = 0;
  for (const r of first) {
    if (GENRES.includes(r.genre) && r.genre !== 'other') genres.set(r.genre, (genres.get(r.genre) || 0) + 1);
    if (typeof r.lang === 'string' && /^[a-z]{2}$/.test(r.lang)) langs.add(r.lang);
    if (!r.legacy && num(r.started) && num(r.finished) - num(r.started) <= DAY && num(r.words) >= RULES.oneSittingWords && readShare(r) >= 0.5) oneSitting = 1;
    if (pagesOf(r.words) > 700) longHaul = 1;
    if (num(r.year) && r.year < 1900) oldSchool = 1;
    if (r.comeback) comeback = 1;
  }
  for (const r of reads) if (r.rating === 1) oneStar = 1;
  return {
    words, metDays, maxDayMs, nights,
    bestStreak: Math.max(run(met, 1), num(f.bestStreak)),
    saturdayRun: run(sat, 7),
    books: Math.max(num(f.booksFinished), first.length),
    genreCount: genres.size,
    genreMax: Math.max(0, ...genres.values()),
    langCount: langs.size,
    oneSitting, longHaul, oldSchool, comeback, oneStar,
    flowBest: num(f.flowBest),
    tests: Array.isArray(f.tests) ? f.tests.length : num(f.tests),
    librarySize: Math.max(num(f.librarySize), num(f.libraryMax)),
    nightOwl: f.flags?.nightOwl ? 1 : 0,
    earlyBird: f.flags?.earlyBird ? 1 : 0,
  };
}

// ---------------- Достижения ----------------
// id старых значков не меняются: у людей сохраняются даты получения. Название — a_<id> / описание — ad_<id>.
const A = (id, icon, cat, rarity, goal, value, hidden = false) => ({ id, icon, cat, rarity, goal, value, hidden });
export const ACHIEVEMENTS = [
  A('first_book', '📗', 'books', 'common', 1, (s) => s.books),
  A('books_5', '📚', 'books', 'uncommon', 5, (s) => s.books),
  A('books_10', '🗄️', 'books', 'uncommon', 10, (s) => s.books),
  A('books_20', '⚓', 'books', 'rare', 20, (s) => s.books),
  A('books_50', '🏠', 'books', 'epic', 50, (s) => s.books),
  A('books_100', '💯', 'books', 'legendary', 100, (s) => s.books),
  A('goal_first', '🎯', 'habit', 'common', 1, (s) => s.metDays),
  A('streak_3', '🔥', 'habit', 'common', 3, (s) => s.bestStreak),
  A('streak_7', '⚡', 'habit', 'uncommon', 7, (s) => s.bestStreak),
  A('streak_30', '🏆', 'habit', 'rare', 30, (s) => s.bestStreak),
  A('marathon', '⏱️', 'habit', 'uncommon', 60, (s) => Math.floor(s.maxDayMs / 60000)),
  A('ultramarathon', '🏃', 'habit', 'rare', 120, (s) => Math.floor(s.maxDayMs / 60000)),
  A('words_10k', '📖', 'habit', 'common', 10000, (s) => Math.round(s.words)),
  A('words_100k', '🚀', 'habit', 'uncommon', 100000, (s) => Math.round(s.words)),
  A('night_owl', '🦉', 'time', 'common', 1, (s) => s.nightOwl),
  A('night_watch', '🌙', 'time', 'rare', 10, (s) => s.nights),
  A('early_bird', '🌅', 'time', 'common', 1, (s) => s.earlyBird),
  A('saturdays', '📅', 'time', 'rare', 4, (s) => s.saturdayRun, true),
  A('genres_5', '🧭', 'genres', 'uncommon', 5, (s) => s.genreCount),
  A('genres_10', '🌍', 'genres', 'epic', 10, (s) => s.genreCount),
  A('deep_dive', '🤿', 'genres', 'rare', 5, (s) => s.genreMax),
  A('polyglot', '🗣️', 'genres', 'epic', 3, (s) => s.langCount),
  A('one_sitting', '🌬️', 'feats', 'rare', 1, (s) => s.oneSitting),
  A('long_haul', '🏔️', 'feats', 'rare', 1, (s) => s.longHaul),
  A('old_school', '🏺', 'feats', 'uncommon', 1, (s) => s.oldSchool),
  A('comeback', '📜', 'feats', 'rare', 1, (s) => s.comeback, true),
  A('no_way_back', '🥀', 'feats', 'rare', 1, (s) => s.oneStar, true),
  A('flow_500', '💨', 'fixa', 'rare', 500, (s) => s.flowBest),
  A('speed_test', '🧪', 'fixa', 'common', 1, (s) => s.tests),
  A('collector', '🗂️', 'fixa', 'common', 10, (s) => s.librarySize),
];
export const achievementById = (id) => ACHIEVEMENTS.find((a) => a.id === id) || null;

// ---------------- Итог ----------------
/**
 * Опыт, уровень и достижения из фактов:
 * f = { days, booksFinished, bestStreak, flowBest, tests, flags, librarySize, reads: [...] }
 */
export function computeJourney(f = {}) {
  const s = summarize(f);
  const days = f.days && typeof f.days === 'object' ? f.days : {};
  let reading = 0;
  for (const [k, d] of Object.entries(days)) if (DAY_RE.test(k)) reading += dayXP(d);
  const goals = s.metDays * RULES.goalXp;

  const reads = (Array.isArray(f.reads) ? f.reads : []).filter((r) => r && !r.deleted);
  let books = 0, legacy = 0, shelf = 0;
  const perDay = new Map(), paperPerDay = new Map();
  const lastByKey = new Map();
  for (const r of [...reads].sort((a, b) => num(a.finished) - num(b.finished))) {
    let x = readXP(r);
    // Перечитывание той же книги — не чаще раза в rereadGapDays
    const prev = lastByKey.get(r.key);
    if (x > 0 && (r.n | 0) > 1 && prev !== undefined && num(r.finished) - prev < RULES.rereadGapDays * DAY) x = 0;
    if (r.key) lastByKey.set(r.key, num(r.finished));
    if (x > 0 && r.kind === 2) { if (++shelf > RULES.shelfMax) x = 0; }
    else if (x > 0 && r.kind === 1) {
      const day = Math.floor(num(r.finished) / DAY);
      const c = (paperPerDay.get(day) || 0) + 1;
      paperPerDay.set(day, c);
      if (c > RULES.paperBooksPerDay) x = 0;
    } else if (x > 0 && r.legacy && ++legacy > RULES.legacyMax) x = 0;
    else if (x > 0 && !r.legacy) {
      const day = Math.floor(num(r.finished) / DAY);
      const c = (perDay.get(day) || 0) + 1;
      perDay.set(day, c);
      if (c > RULES.booksPerDay) x = 0;
    }
    books += x;
  }
  const quests = questXP(days);
  // Опыт — только за записанные прочтения: число дочитанных книг из статистики (его нельзя проверить)
  // идёт лишь в счёт достижений, которые и раньше по нему открывались

  const progress = {};
  const unlocked = [];
  let achievements = 0;
  for (const a of ACHIEVEMENTS) {
    let v = 0;
    try { v = num(a.value(s)); } catch {}
    progress[a.id] = v;
    if (v >= a.goal) { unlocked.push(a.id); achievements += RULES.rarityXp[a.rarity] || 0; }
  }
  const xp = Math.round(reading + goals + books + achievements + quests);
  const level = levelOf(xp);
  return {
    xp, level,
    cur: threshold(level), next: threshold(level + 1),
    title: titleFor(level).id,
    titles: TITLES.filter((x) => x.level <= level).map((x) => x.id),
    unlocked, progress,
    breakdown: { reading, goals, books, achievements, quests },
    summary: s,
  };
}

/** «Ритм»: дни с чтением за последние 7 дней и за неделю до них */
export function momentum(days = {}, todayKey) {
  const t = dayNum(todayKey);
  const on = (n) => num(days[keyOf(n)]?.ms) + num(days[keyOf(n)]?.pm) >= 60000;
  const week = [];
  let cur = 0, prev = 0;
  for (let i = 6; i >= 0; i--) { const k = keyOf(t - i); const x = on(t - i); week.push({ key: k, on: x, met: !!days[k]?.met }); if (x) cur++; }
  for (let i = 13; i >= 7; i--) if (on(t - i)) prev++;
  return { days: cur, prev, week };
}

/** Достижения, к которым ближе всего (для «Ближайших целей») */
export function nearest(j, unlockedIds, n = 3) {
  return ACHIEVEMENTS
    .filter((a) => !a.hidden && !unlockedIds.has(a.id) && !j.unlocked.includes(a.id))
    .map((a) => ({ a, value: j.progress[a.id] || 0, p: Math.min(0.999, (j.progress[a.id] || 0) / a.goal) }))
    .filter((x) => x.p > 0)
    .sort((x, y) => y.p - x.p)
    .slice(0, n);
}


// ---------------- Поручения (Fixa 2.0) ----------------
// Три поручения на день и одно на неделю — одинаковые у всех (выбираются по номеру дня), поэтому опыт за них
// приложение и сервер считают одинаково по той же статистике дней. Считаются только дни с выхода 2.0.
export const QUESTS = {
  min10: { kind: 'minutes', n: 10, xp: 15 },
  min20: { kind: 'minutes', n: 20, xp: 25 },
  min30: { kind: 'minutes', n: 30, xp: 35 },
  pages20: { kind: 'pages', n: 20, xp: 15 },
  pages40: { kind: 'pages', n: 40, xp: 25 },
  sessions2: { kind: 'sessions', n: 2, xp: 15 },
  flow5: { kind: 'flow', n: 5, xp: 15 },
  goal: { kind: 'goal', n: 1, xp: 20 },
};
export const WEEKLY = {
  days5: { kind: 'days', n: 5, xp: 60 },
  pages150: { kind: 'pages', n: 150, xp: 60 },
  min120: { kind: 'minutes', n: 120, xp: 60 },
};
const mix = (n) => { let x = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822507) >>> 0; x ^= x >>> 13; return x >>> 0; };
/** Неделя с понедельника: номер по номеру дня (1 января 1970 — четверг) */
export const weekOf = (dayN) => Math.floor((dayN + 3) / 7);

/** Поручения дня (id) */
export function questsFor(dayN) {
  const h = mix(dayN);
  const a = ['min10', 'min20', 'min30'][h % 3];
  const b = ['pages20', 'pages40', 'sessions2'][(h >>> 4) % 3];
  let c = ['goal', 'flow5', 'sessions2', 'pages20'][(h >>> 8) % 4];
  if (c === b) c = 'goal';
  return [a, b, c];
}
/** Поручение недели (id) */
export const weeklyFor = (weekN) => ['days5', 'pages150', 'min120'][mix(weekN * 7 + 1) % 3];

const dayMinutes = (d) => Math.floor((num(d?.ms) + num(d?.pm)) / 60000);
const dayPages = (d) => Math.floor(num(d?.pages) + num(d?.pp));
/** Сколько сделано в поручении дня */
export function questValue(id, d) {
  const q = QUESTS[id];
  if (!q || !d) return 0;
  if (q.kind === 'minutes') return dayMinutes(d);
  if (q.kind === 'pages') return dayPages(d);
  if (q.kind === 'sessions') return num(d.s);
  if (q.kind === 'flow') return Math.floor(num(d.flow) / 60000);
  if (q.kind === 'goal') return d.met ? 1 : 0;
  return 0;
}
/** Сколько сделано в поручении недели: days — объект дней, dayN — любой день этой недели */
export function weeklyValue(id, days, dayN) {
  const q = WEEKLY[id];
  if (!q) return 0;
  const start = weekOf(dayN) * 7 - 3;
  let v = 0;
  for (let n = start; n < start + 7; n++) {
    const d = days?.[keyOf(n)];
    if (!d) continue;
    if (q.kind === 'days') v += num(d.ms) + num(d.pm) >= 5 * 60000 ? 1 : 0;
    else if (q.kind === 'pages') v += dayPages(d);
    else if (q.kind === 'minutes') v += dayMinutes(d);
  }
  return v;
}

/** Опыт за выполненные поручения (дни с выхода 2.0) */
export function questXP(days = {}) {
  const since = Math.floor(RULES.questsSince / DAY);
  let xp = 0;
  const weeks = new Set();
  for (const k of Object.keys(days || {})) {
    if (!DAY_RE.test(k)) continue;
    const n = dayNum(k);
    if (n < since) continue;
    const d = days[k];
    for (const id of questsFor(n)) if (questValue(id, d) >= QUESTS[id].n) xp += QUESTS[id].xp;
    weeks.add(weekOf(n));
  }
  for (const w of weeks) {
    const id = weeklyFor(w);
    const anyDay = Math.max(since, w * 7 - 3);
    if (weeklyValue(id, days, anyDay) >= WEEKLY[id].n) xp += WEEKLY[id].xp;
  }
  return xp;
}
