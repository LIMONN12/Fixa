const KEY = 'fixa.settings';
const defaults = {
  fixation: 0.45, dimRest: 0.25, fontSize: 19, lineHeight: 1.7, wpm: 350,
  bionic: true, theme: 'auto', font: 'sans', onboarded: false,
};

export const THEMES = {
  auto: { pro: false, label: 'Auto' },
  paper: { pro: false, label: 'Paper', bg: '#fdfdfc', fg: '#151515' },
  night: { pro: false, label: 'Night', bg: '#191b22', fg: '#e6e6e6' },
  sepia: { pro: true, label: 'Sepia', bg: '#f6eddb', fg: '#45331f' },
  oled: { pro: true, label: 'OLED', bg: '#000000', fg: '#d9d9d9' },
};

export const FONTS = {
  sans: { pro: false, label: 'Sans', css: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  serif: { pro: true, label: 'Serif', css: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", ui-serif, serif' },
  rounded: { pro: true, label: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", system-ui, sans-serif' },
  mono: { pro: true, label: 'Mono', css: 'ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace' },
};

function load() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...defaults }; }
}

export const settings = load();
const listeners = new Set();
export const onSettings = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export function setSetting(key, value) {
  if (!(key in defaults)) return;
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  listeners.forEach((fn) => fn(key, value));
}

/** Эффективная тема/шрифт с учётом Pro (если подписка закончилась — откат на бесплатные) */
export function effectiveTheme(pro) { const t = THEMES[settings.theme] ? settings.theme : 'auto'; return THEMES[t].pro && !pro ? 'auto' : t; }
export function effectiveFont(pro) { const f = FONTS[settings.font] ? settings.font : 'sans'; return FONTS[f].pro && !pro ? 'sans' : f; }
