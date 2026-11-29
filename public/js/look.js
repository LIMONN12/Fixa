// Применение оформления: CSS-переменные для читалки и светлый/тёмный интерфейс
import { settings, THEMES, FONTS, MARGINS, isDarkTheme } from './settings.js';

export function applyLook() {
  const r = document.documentElement;
  const th = THEMES[settings.theme] || THEMES.auto;
  const dark = isDarkTheme();
  r.dataset.ui = dark ? 'dark' : 'light';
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
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getComputedStyle(r).getPropertyValue('--bg').trim() || (dark ? '#0e0e11' : '#f4f4f6'));
}
