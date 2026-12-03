// Статистика чтения: время, слова, страницы по дням, цель дня, серии и достижения.
// Хранится на устройстве (localStorage); с профилем — ещё и в профиле (cloud.js: syncStats).

const KEY = 'fixa.stats';
const DAY_MS = 864e5;
const IDLE_MS = 3 * 60 * 1000; // без касаний дольше 3 минут — не считаем время

const DEF = () => ({ v: 1, days: {}, goalMin: 15, booksFinished: 0, unlocked: {}, tests: [], flowBest: 0, flags: {}, bestStreak: 0, librarySize: 0 });

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || raw.v !== 1 || typeof raw.days !== 'object') return DEF();
    return { ...DEF(), ...raw };
  } catch { return DEF(); }
}

export const stats = load();
const listeners = new Set();
export const onStats = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (type, payload) => listeners.forEach((fn) => { try { fn(type, payload); } catch (e) { console.warn(e); } });

let saveTimer = 0;
function save(now = false) {
  clearTimeout(saveTimer);
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch {} };
  if (now) write(); else saveTimer = setTimeout(write, 2000);
}
addEventListener('pagehide', () => save(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(true); });

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const keyToDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const goalMs = () => stats.goalMin * 60000;

export function today() {
  return stats.days[dayKey()] || { ms: 0, words: 0, pages: 0, flow: 0 };
}
/** Всё время чтения за день: в Fixa и с книгой без файла (бумажной, аудио) */
export const dayTotalMs = (d) => (+d?.ms || 0) + (+d?.pm || 0);
/** Все страницы за день: в Fixa и отмеченные вручную */
export const dayTotalPages = (d) => Math.round((+d?.pages || 0) + (+d?.pp || 0));

/**
 * Добавить прочитанное к сегодняшнему дню. xw — сколько из этих слов прочитано впервые
 * (перечитанное не в счёт): по ним начисляется опыт «Пути читателя».
 */
export function addReading({ ms = 0, words = 0, pages = 0, flow = 0, xw = 0, session = false } = {}) {
  if (!(ms > 0 || words > 0 || pages > 0)) return;
  const k = dayKey();
  const d = stats.days[k] || (stats.days[k] = { ms: 0, words: 0, pages: 0, flow: 0, xw: 0 });
  d.ms += Math.max(0, Math.round(ms));
  d.words += Math.max(0, Math.round(words));
  d.pages += Math.max(0, pages);
  d.flow += Math.max(0, Math.round(flow));
  // Дробные слова копим точно — округляем при показе
  d.xw = Math.round(((d.xw || 0) + Math.max(0, xw)) * 100) / 100;
  const hour = new Date().getHours();
  // Сессии за день и любимые часы чтения — для статистики «Пути читателя»
  if (session) d.s = (d.s || 0) + 1;
  if (ms > 0) {
    if (!Array.isArray(stats.hours) || stats.hours.length !== 24) stats.hours = Array(24).fill(0);
    stats.hours[hour] = Math.round(stats.hours[hour] + ms);
  }
  if (ms > 0 && hour >= 0 && hour < 4) { stats.flags.nightOwl = true; d.night = 1; }
  if (ms > 0 && hour >= 5 && hour < 7) stats.flags.earlyBird = true;
  markMet(d);
  checkBadges();
  save();
  emit('change');
}

// Цель дня: минуты в Fixa плюс минуты с бумажной книгой (таймер «читаю»)
const dayMsTotal = (d) => (d?.ms || 0) + (d?.pm || 0);
function markMet(d) {
  if (d.met || dayMsTotal(d) < goalMs()) return;
  d.met = true;
  const s = streak();
  if (s.current > stats.bestStreak) stats.bestStreak = s.current;
  emit('goal', { streak: s.current });
}

/**
 * Чтение без файла (бумажная книга, аудио, другое приложение): минуты по таймеру и отмеченные страницы.
 * Идут в цель дня, серию и поручения; опыт за страницы — вдвое меньше (правила в journey-rules.js).
 */
export function addPaper({ ms = 0, pages = 0, session = false } = {}) {
  if (!(ms > 0 || pages > 0)) return;
  const k = dayKey();
  const d = stats.days[k] || (stats.days[k] = { ms: 0, words: 0, pages: 0, flow: 0, xw: 0 });
  d.pm = Math.round((d.pm || 0) + Math.max(0, Math.min(ms, 12 * 3600000)));
  d.pp = Math.round((d.pp || 0) + Math.max(0, Math.min(pages, 2000)));
  if (session) d.s = (d.s || 0) + 1;
  markMet(d);
  checkBadges();
  save(true);
  emit('change');
}

export function setGoal(min) {
  stats.goalMin = Math.max(1, Math.min(240, Math.round(min)));
  // Цель могла стать меньше — отмечаем сегодняшний день, если уже выполнили
  const d = stats.days[dayKey()];
  if (d && !d.met && dayMsTotal(d) >= goalMs()) d.met = true;
  save(true);
  emit('change');
}

/** Серия: дни подряд с выполненной целью. Сегодня ещё можно успеть — серия не сгорает до полуночи */
export function streak() {
  const met = (k) => !!stats.days[k]?.met;
  let cur = new Date();
  let current = 0;
  if (met(dayKey(cur))) current = 1;
  cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 1);
  while (met(dayKey(cur))) { current++; cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 1); }
  // Лучшая серия по всей истории
  let best = 0, run = 0, prev = null;
  for (const k of Object.keys(stats.days).sort()) {
    if (!stats.days[k].met) { run = 0; prev = k; continue; }
    const contiguous = prev && keyToDate(k) - keyToDate(prev) <= DAY_MS + 3600e3 && stats.days[prev]?.met;
    run = contiguous ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  best = Math.max(best, stats.bestStreak || 0, current);
  return { current, best, todayMet: met(dayKey()) };
}

export function totals() {
  let ms = 0, all = 0, words = 0, pages = 0, flow = 0, days = 0;
  for (const d of Object.values(stats.days)) { ms += d.ms; all += dayTotalMs(d); words += d.words; pages += dayTotalPages(d); flow += d.flow; if (dayTotalMs(d) > 60000) days++; }
  // Скорость — только по чтению в Fixa (страницы без файла отмечают вручную)
  const minutes = ms / 60000;
  return { ms, all, words, pages, flow, days, books: stats.booksFinished, wpm: minutes >= 2 ? Math.round(words / minutes) : 0 };
}

/** Последние n дней (от старых к новым) */
export function lastDays(n) {
  const out = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const k = dayKey(d);
    out.push({ key: k, date: d, ...(stats.days[k] || { ms: 0, words: 0, pages: 0, flow: 0 }) });
  }
  return out;
}

export function bookFinished(doc) {
  if (doc?.sample) return;
  stats.booksFinished++;
  checkBadges();
  save(true);
  emit('change');
}

/** Для старых пользователей: учесть уже дочитанные книги */
export function syncLibrary(docs) {
  const done = docs.filter((d) => d.finishedAt && !d.sample).length;
  let changed = false;
  if (done > stats.booksFinished) { stats.booksFinished = done; changed = true; }
  const size = docs.filter((d) => !d.sample).length;
  if (size !== stats.librarySize) { stats.librarySize = size; changed = true; }
  // Самая большая библиотека за всё время — чтобы «Коллекционер» не пропадал после уборки
  if (size > (stats.libraryMax || 0)) { stats.libraryMax = size; changed = true; }
  if (changed) { checkBadges(); save(); }
}

export function recordFlow(wpm, words) {
  if (words >= 200 && wpm > stats.flowBest) { stats.flowBest = wpm; checkBadges(); save(); }
}

export function recordTest(result) {
  stats.tests.push({ ...result, at: Date.now() });
  if (stats.tests.length > 20) stats.tests.shift();
  checkBadges();
  save(true);
  emit('change');
}

export const lastTest = () => stats.tests[stats.tests.length - 1] || null;

// ---------------- Достижения ----------------
// Сами достижения и их условия — в «Пути читателя» (journey-rules.js): там же учитываются прочтения.
// Статистика только сообщает, что что-то поменялось, а journey.js проверяет и отмечает полученное.
let badgeCheck = null;
export function setBadgeCheck(fn) { badgeCheck = fn; }
function checkBadges() { try { badgeCheck?.(); } catch (e) { console.warn(e); } }

/** Показать всплывающее «Новое достижение» ({ id, icon }) */
export const announce = (badge) => emit('badge', badge);
/** Сохранить сразу (например, после отметки нового достижения) */
export const saveStats = () => save(true);

// ---------------- Учёт времени чтения ----------------
// Слова засчитываются не быстрее, чем их можно прочитать. «Копилка» пополняется по времени чтения со скоростью
// maxWpm и вмещает не больше двух экранов текста: так быстрая прокрутка и пролистывание не дают нереальных цифр,
// а обычное чтение (и чтение рывками: прочитали экран — прокрутили) засчитывается полностью.
const WORD_BANK = 600;
// Страница засчитывается, если была на экране хотя бы столько (и только при листании вперёд)
const MIN_PAGE_MS = 2500;

/**
 * Сессия чтения: считает время, только пока экран открыт и человек недавно что-то делал
 * (листал, касался экрана). Возвращает { activity, words(n), page(dir), stop() }.
 */
export function startSession({ always = () => false, maxWpm = () => 900, onCount = null } = {}) {
  let last = performance.now();
  let lastActive = Date.now();
  let pendingWords = 0, pendingFresh = 0, pendingPages = 0;
  let sessionMs = 0, sessionDay = ''; // длительность этой сессии; день, в который она уже посчитана
  let paused = false;
  let bank = 0;
  let pageAt = performance.now();
  const tick = () => {
    const now = performance.now();
    const dt = Math.min(now - last, 15000);
    last = now;
    const active = !paused && document.visibilityState === 'visible' && (always() || Date.now() - lastActive < IDLE_MS);
    if (active) bank = Math.min(WORD_BANK, bank + (dt * Math.max(300, maxWpm())) / 60000);
    const words = Math.min(pendingWords, bank);
    bank -= words;
    // Из засчитанных слов «новые» — в той же доле, что и среди всех пролистанных
    const xw = pendingWords > 0 ? pendingFresh * (words / pendingWords) : 0;
    const ms = active ? dt : 0;
    const day = ms > 0 ? dayKey() : '';
    const fresh = ms > 0 && day !== sessionDay;
    if (fresh) sessionDay = day;
    addReading({ ms, words, xw, pages: pendingPages, session: fresh });
    if (ms > 0) { sessionMs += ms; if (sessionMs > (stats.longestMs || 0)) stats.longestMs = Math.round(sessionMs); }
    if (ms > 0 || words > 0) { try { onCount?.({ ms, words, xw }); } catch (e) { console.warn(e); } }
    pendingWords = 0; pendingFresh = 0; pendingPages = 0;
  };
  const timer = setInterval(tick, 5000);
  const activity = () => { lastActive = Date.now(); };
  // Уходим в фон: досчитываем и сразу записываем (обычная запись отложена на 2 с, а iOS может приостановить приложение)
  const onVis = () => { if (document.visibilityState === 'hidden') { tick(); save(true); } else last = performance.now(); };
  document.addEventListener('visibilitychange', onVis);
  document.addEventListener('pointerdown', activity, true);
  document.addEventListener('keydown', activity, true);
  document.addEventListener('wheel', activity, { capture: true, passive: true });
  return {
    activity,
    /** n слов пролистано вперёд, из них fresh — впервые */
    words(n, fresh = 0) { if (n > 0) { pendingWords += n; pendingFresh += Math.min(n, Math.max(0, fresh)); activity(); } },
    page(dir = 1) {
      const now = performance.now();
      if (dir > 0 && now - pageAt >= MIN_PAGE_MS) pendingPages++;
      pageAt = now;
      activity();
    },
    pause(v) { tick(); paused = !!v; last = performance.now(); },
    stop() {
      tick();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('pointerdown', activity, true);
      document.removeEventListener('keydown', activity, true);
      document.removeEventListener('wheel', activity, { capture: true });
      save(true);
    },
  };
}

/** Объединить со статистикой из резервной копии (берём большее) */
export function mergeStats(o) {
  if (!o || typeof o !== 'object' || !o.days || typeof o.days !== 'object') return;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
  for (const [k, d] of Object.entries(o.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !d || typeof d.ms !== 'number') continue;
    const cur = stats.days[k];
    if (!cur || cur.ms < d.ms) {
      stats.days[k] = { ms: n(d.ms), words: n(d.words), pages: n(d.pages), flow: n(d.flow), ...('xw' in d ? { xw: n(d.xw) } : {}), ...(d.s ? { s: n(d.s) } : {}), ...(d.met || cur?.met ? { met: true } : {}), ...(d.night || cur?.night ? { night: 1 } : {}),
        ...(cur?.pm ? { pm: cur.pm } : {}), ...(cur?.pp ? { pp: cur.pp } : {}) };
    } else if (d.night && !cur.night) cur.night = 1;
    // Чтение без файла: берём большее
    const day = stats.days[k];
    if (n(d.pm) > (day.pm || 0)) day.pm = n(d.pm);
    if (n(d.pp) > (day.pp || 0)) day.pp = n(d.pp);
    if (d.met) day.met = true;
  }
  for (const [k, v] of Object.entries(o.unlocked || {})) if (!stats.unlocked[k] && typeof v === 'number') stats.unlocked[k] = v;
  stats.booksFinished = Math.max(stats.booksFinished, n(o.booksFinished));
  stats.bestStreak = Math.max(stats.bestStreak || 0, n(o.bestStreak));
  stats.flowBest = Math.max(stats.flowBest || 0, n(o.flowBest));
  stats.libraryMax = Math.max(stats.libraryMax || 0, n(o.libraryMax));
  stats.longestMs = Math.max(stats.longestMs || 0, n(o.longestMs));
  if (Array.isArray(o.hours) && o.hours.length === 24) {
    if (!Array.isArray(stats.hours) || stats.hours.length !== 24) stats.hours = Array(24).fill(0);
    stats.hours = stats.hours.map((v, i) => Math.max(v, n(o.hours[i])));
  }
  if (Array.isArray(o.tests)) {
    const seen = new Set(stats.tests.map((x) => x.at));
    const extra = o.tests.filter((x) => x && typeof x.normal === 'number' && typeof x.at === 'number' && !seen.has(x.at));
    if (extra.length) stats.tests = stats.tests.concat(extra).sort((a, b) => a.at - b.at).slice(-20);
  }
  if (o.flags && typeof o.flags === 'object') for (const [k, v] of Object.entries(o.flags)) if (v && !stats.flags[k]) stats.flags[k] = v;
  save(true);
  emit('change');
}

/** Для тестов и отладки */
export function _resetStats() { Object.assign(stats, DEF()); save(true); }
