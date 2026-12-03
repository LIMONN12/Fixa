const KEY = 'fixa.settings';
export const DEFAULTS = {
  // Выделение
  bionic: true, fixation: 0.45, dimRest: 0.25, weight: 700,
  // Отклик вибрацией (работает на Android; на iPhone браузеру вибрация недоступна)
  haptics: true,
  // Текст
  font: 'serif', fontSize: 19, lineHeight: 1.6, letterSpacing: 0, wordSpacing: 0, paraSpacing: 0.9,
  align: 'justify', hyphens: true, margins: 'normal',
  // Страница
  theme: 'auto', brightness: 1, pageTurn: 'slide',
  // Прочее
  wpm: 350, onboarded: false, libraryView: 'list',
  // Автопрокрутка в «Ленте» (слов в минуту) и облако
  scrollWpm: 220, cloudSync: true,
  // Оформление приложения (2.0): тема, ночь по вечерам, светлячки и анимации, фон библиотеки, вид библиотеки
  uiTheme: 'fairy', nightAuto: true, anim: true, libBg: 'paper', libMode: 'list',
};

// Темы приложения (не путать с темами страницы в читалке). Некоторые открываются чтением — см. cosmetics.js
export const UI_THEMES = ['fairy', 'night', 'winter', 'spring', 'sea', 'autumn'];
export const LIB_BGS = ['paper', 'watercolor', 'stars', 'leaves', 'plain'];
// Настройки приложения, которые «Сбросить оформление читалки» не трогает
const KEEP_ON_RESET = ['onboarded', 'wpm', 'libraryView', 'uiTheme', 'nightAuto', 'anim', 'libBg', 'libMode'];

// Темы как в Apple Books: светлые и тёмные фоны
export const THEMES = {
  auto: { label: 'Auto', dark: null },
  paper: { label: 'Paper', bg: '#fdfdfc', fg: '21 21 23', dark: false },
  sepia: { label: 'Sepia', bg: '#f6eddb', fg: '69 51 31', dark: false },
  mint: { label: 'Mint', bg: '#e4efe6', fg: '28 48 36', dark: false },
  rose: { label: 'Rose', bg: '#f8eaea', fg: '74 40 44', dark: false },
  quiet: { label: 'Quiet', bg: '#47474c', fg: '222 222 226', dark: true },
  night: { label: 'Night', bg: '#191b22', fg: '230 230 232', dark: true },
  oled: { label: 'OLED', bg: '#000000', fg: '210 210 212', dark: true },
};

// Шрифты: на iPhone и Mac — системные книжные шрифты Apple, на Android/Windows — ближайшие замены
export const FONTS = {
  // android — как шрифт называется там, где системного нет и подгружается свой (Lora, Bitter, Montserrat из /fonts);
  // appleOnly — на Android такого шрифта нет и замены с кириллицей тоже, пункт там не показываем
  serif: { label: 'New York', android: 'Noto Serif', css: 'ui-serif, "New York", "Iowan Old Style", Georgia, "Noto Serif", "Times New Roman", serif' },
  sans: { label: 'San Francisco', android: 'Roboto', css: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  georgia: { label: 'Georgia', android: 'Lora', css: 'Georgia, "Fixa Lora", "Noto Serif", serif' },
  charter: { label: 'Charter', android: 'Bitter', css: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, "Fixa Bitter", serif' },
  palatino: { label: 'Palatino', appleOnly: true, css: 'Palatino, "Palatino Linotype", "Book Antiqua", "URW Palladio L", "Noto Serif", serif' },
  avenir: { label: 'Avenir', android: 'Montserrat', css: '"Avenir Next", Avenir, "Fixa Montserrat", "Segoe UI", "Helvetica Neue", Roboto, sans-serif' },
  rounded: { label: 'Rounded', appleOnly: true, css: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", system-ui, sans-serif' },
  mono: { label: 'Mono', css: 'ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", "Droid Sans Mono", monospace' },
};

export const MARGINS = { narrow: 16, normal: 28, wide: 46 };

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) out[k] = saved[k];
    if (!THEMES[out.theme]) out.theme = 'auto';
    if (!FONTS[out.font]) out.font = 'serif';
    if (!MARGINS[out.margins]) out.margins = 'normal';
    if (!['slide', 'curl', 'scroll'].includes(out.pageTurn)) out.pageTurn = 'slide';
    if (!['list', 'shelf', 'grid', 'carousel', 'compact'].includes(out.libraryView)) out.libraryView = 'list';
    if (!UI_THEMES.includes(out.uiTheme)) out.uiTheme = 'fairy';
    if (!LIB_BGS.includes(out.libBg)) out.libBg = 'paper';
    if (!['list', 'shelves'].includes(out.libMode)) out.libMode = 'list';
    // Обновление до 2.0: кто читал с тёмной страницей, получает и тёмное приложение
    if (!('uiTheme' in saved) && ['quiet', 'night', 'oled'].includes(out.theme)) out.uiTheme = 'night';
    return out;
  } catch { return { ...DEFAULTS }; }
}

export const settings = load();
const listeners = new Set();
export const onSettings = (fn) => (listeners.add(fn), () => listeners.delete(fn));

function persist() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }

export function setSetting(key, value) {
  if (!(key in DEFAULTS) || typeof value !== typeof DEFAULTS[key]) return;
  if (settings[key] === value) return;
  settings[key] = value;
  persist();
  listeners.forEach((fn) => fn(key, value));
}

/** Сброс оформления чтения (без сброса онбординга и скорости Flow) */
export function resetLook() {
  for (const k of Object.keys(DEFAULTS)) if (!KEEP_ON_RESET.includes(k)) settings[k] = DEFAULTS[k];
  persist();
  listeners.forEach((fn) => fn('*', null));
}

/** Тёмная ли сейчас тема (для auto — по системе) */
export function isDarkTheme() {
  const th = THEMES[settings.theme];
  if (th.dark === null) return matchMedia('(prefers-color-scheme: dark)').matches;
  return th.dark;
}
