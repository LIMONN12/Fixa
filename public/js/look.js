// Применение оформления: CSS-переменные для читалки и светлый/тёмный интерфейс
import { settings, THEMES, FONTS, MARGINS } from './settings.js';

/** Тёмный ли сейчас интерфейс: тема «Звёздная ночь» или вечер (с 21:00 до 7:00) / тёмный режим системы */
export function uiDark(now = new Date()) {
  if (settings.uiTheme === 'night') return true;
  if (!settings.nightAuto) return false;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) return true;
  const h = now.getHours();
  return h >= 21 || h < 7;
}

export function applyLook() {
  const r = document.documentElement;
  const th = THEMES[settings.theme] || THEMES.auto;
  // В читалке тёмная или светлая страница задаёт и цвет панелей; везде остальное — тема приложения
  const reading = /^#\/read\//.test(location.hash);
  const dark = reading && th.dark !== null ? th.dark : uiDark();
  r.dataset.ui = dark ? 'dark' : 'light';
  r.dataset.skin = dark ? 'night' : settings.uiTheme;
  r.dataset.anim = settings.anim ? 'on' : 'off';
  r.dataset.bg = settings.libBg;
  r.dataset.reading = reading ? '1' : '0';
  r.dataset.theme = settings.theme;
  const set = (k, v) => r.style.setProperty(k, String(v));
  if (th.bg) { set('--r-bg', th.bg); set('--r-fg', th.fg); }
  else { r.style.removeProperty('--r-bg'); r.style.removeProperty('--r-fg'); }
  set('--rd-size', settings.fontSize + 'px');
  set('--rd-lh', settings.lineHeight);
  set('--rd-font', FONTS[settings.font]?.css || FONTS.serif.css);
  set('--rd-dim', settings.bionic ? 1 - settings.dimRest : 1);
  set('--rd-weight', settings.bionic ? settings.weight : 'inherit');
  set('--rd-ls', settings.letterSpacing + 'em');
  set('--rd-ws', settings.wordSpacing + 'em');
  set('--rd-ps', settings.paraSpacing + 'em');
  set('--rd-align', settings.align);
  set('--rd-hyph', settings.hyphens ? 'auto' : 'manual');
  set('--rd-px', (MARGINS[settings.margins] || 28) + 'px');
  set('--rd-dimmer', (1 - settings.brightness).toFixed(2));
  syncThemeColor();
}

// Вечер наступил (или закончился), пока приложение открыто, — меняем тему без перезапуска
let lastDark = null;
function recheck() {
  if (typeof document === 'undefined' || !document.documentElement.dataset.ui) return;
  const d = uiDark();
  if (lastDark !== null && d !== lastDark) applyLook();
  lastDark = d;
}
if (typeof window !== 'undefined') {
  setInterval(recheck, 60000);
  window.addEventListener('hashchange', () => { if (/^#\/read\//.test(location.hash) !== (document.documentElement.dataset.reading === '1')) { document.documentElement.dataset.reading = /^#\/read\//.test(location.hash) ? '1' : '0'; applyLook(); } });
}

/**
 * Цвет полосы статус-бара (установленное приложение) и панелей Safari.
 *
 * С iOS 26 Safari и веб-приложения на экране «Домой» больше не используют <meta name="theme-color">:
 * цвет берётся из фона <body>/<html> или из закреплённого (fixed/sticky) элемента у верхнего края
 * шириной ≥ 80% экрана. И перечитывается он, когда такой слой появляется или исчезает, а не когда
 * просто меняется цвет. Поэтому:
 *  1) фон <html> и <body> всегда равен цвету верхней части текущего экрана;
 *  2) у верхнего края лежит невидимая «проба» нужного цвета; при смене цвета мы её пересоздаём —
 *     iOS видит новый слой и перекрашивает полосу сразу;
 *  3) meta theme-color обновляем для Android/Chrome и старых iOS (15–18).
 */
let probe = null;
let lastColor = '';
let retintTimer = 0;
let flashTimer = 0;

export function syncThemeColor() {
  const r = document.documentElement;
  const cs = getComputedStyle(r);
  // Цвет верхней части текущего экрана: онбординг, читалка/Flow/тест или интерфейс
  const top = document.querySelector('.onboarding:not(.closing)') ? '--surface'
    : document.querySelector('.flow, .reader-view, .speedtest') ? '--r-bg' : '--bg';
  const color = (cs.getPropertyValue(top).trim() || (r.dataset.ui === 'dark' ? '#0e0e11' : '#f4f4f6'));

  r.style.backgroundColor = color;
  if (document.body) document.body.style.backgroundColor = color;

  // Первый (и единственный) meta theme-color: для веб-приложений на экране «Домой» iOS берёт цвет отсюда
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (!(metas.length === 1 && metas[0].getAttribute('content') === color)) {
    metas.forEach((m) => m.remove());
    const m = document.createElement('meta');
    m.name = 'theme-color';
    m.content = color;
    document.head.prepend(m);
  }

  if (!document.body || (color === lastColor && probe?.isConnected)) return;
  lastColor = color;
  // Новый слой — сразу и ещё раз после анимаций перехода (на случай, если iOS сэмплировал в середине)
  requestAnimationFrame(() => freshProbe(color));
  clearTimeout(retintTimer);
  retintTimer = setTimeout(() => { if (lastColor === color) freshProbe(color); }, 400);
}

/**
 * Проба: полоса нужного цвета у верхнего края. На 160 мс она поверх всего (iOS видит новый слой
 * и перечитывает цвет), потом уходит за содержимое — визуально ничего не меняется.
 */
function freshProbe(color) {
  if (!document.body) return;
  const p = document.createElement('div');
  p.className = 'tint-probe flash';
  p.setAttribute('aria-hidden', 'true');
  p.style.backgroundColor = color;
  probe?.remove();
  document.body.append(p);
  probe = p;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => p.classList.remove('flash'), 160);
}

/** Перечитать цвет заново (например, после закрытия листа или возврата в приложение) */
export function retint(delay = 0) {
  setTimeout(() => { lastColor = ''; syncThemeColor(); }, delay);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retint(60); });
  addEventListener('pageshow', (e) => { if (e.persisted) retint(60); });
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
