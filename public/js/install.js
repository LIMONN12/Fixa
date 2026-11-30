// Установка Fixa как приложения: определение браузера, системная кнопка установки (Android, ПК)
// и пошаговая инструкция для iOS Safari и браузеров Android.
import { h, icon, sheet, toast } from './ui.js';
import { t } from './i18n.js';

const ua = navigator.userAgent;
export const IS_IOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_ANDROID = /android/i.test(ua);

/** Уже открыто как установленное приложение */
export const isStandalone = () => ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;

/** Какой браузер — от этого зависят шаги инструкции */
export function browserKind() {
  if (IS_IOS) {
    if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|GSA\/|DuckDuckGo/i.test(ua)) return 'ios-other';
    // С iOS 26 Safari прячет «Поделиться» за кнопкой «⋯»; версия Safari — в Version/NN
    return Number(/Version\/(\d+)/.exec(ua)?.[1] || 0) >= 26 ? 'ios-safari26' : 'ios-safari';
  }
  if (IS_ANDROID) {
    if (/SamsungBrowser/i.test(ua)) return 'android-samsung';
    if (/Firefox/i.test(ua)) return 'android-firefox';
    return 'android-chrome'; // Chrome и браузеры на его основе
  }
  return 'desktop';
}

// Системное предложение установки (Chrome на Android и ПК, Edge, Samsung Internet)
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  window.dispatchEvent(new Event('fixa-installable'));
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  window.dispatchEvent(new Event('fixa-installed'));
});
export const canPrompt = () => !!deferred;

/** Показать системное окно установки. true — человек согласился */
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  try {
    await e.prompt();
    const choice = await e.userChoice;
    return choice?.outcome === 'accepted';
  } catch { return false; }
}

/** Нужна ли инструкция: на телефоне в браузере (не в установленном приложении) или когда есть системная установка */
export const shouldOfferInstall = () => !isStandalone() && (IS_IOS || IS_ANDROID || canPrompt());

const STEPS = {
  'ios-safari26': [['dots', 'instIos26a'], ['share', 'instIos26b'], ['addSquare', 'instIos26c'], ['check', 'instIos26d']],
  'ios-safari': [['share', 'instIosA'], ['addSquare', 'instIosB'], ['check', 'instIosC']],
  'ios-other': [['share', 'instIosOtherA'], ['addSquare', 'instIosB'], ['check', 'instAdd']],
  'android-chrome': [['dotsV', 'instChromeA'], ['download', 'instChromeB'], ['check', 'instChromeC']],
  'android-samsung': [['menu', 'instSamsungA'], ['addSquare', 'instSamsungB'], ['check', 'instAdd']],
  'android-firefox': [['dotsV', 'instFirefoxA'], ['addSquare', 'instFirefoxB'], ['check', 'instAdd']],
};

function stepIcon(name) {
  const el = icon(name === 'dotsV' ? 'dots' : name, 20);
  if (name === 'dotsV') el.classList.add('rot90');
  return h('span', { class: 'inst-ic' }, el);
}

/** Блок с инструкцией (и кнопкой установки, если браузер её даёт). onInstalled — после успешной установки */
export function installGuide({ onInstalled } = {}) {
  const kind = browserKind();
  const wrap = h('div', { class: 'inst' });
  function paint() {
    const steps = STEPS[kind] || [];
    const button = canPrompt() ? h('button', { class: 'btn primary big', onClick: async () => {
      if (await promptInstall()) { toast(t('installed')); onInstalled?.(); }
      paint();
    } }, icon('download', 20), t('installNow')) : null;
    wrap.replaceChildren(
      button || '',
      steps.length && button ? h('p', { class: 'muted small inst-or', text: t('instOrMenu') }) : '',
      steps.length ? h('ol', { class: 'inst-steps' }, steps.map(([ic, key], i) =>
        h('li', {}, h('span', { class: 'inst-num', text: String(i + 1) }), h('span', { class: 'inst-text', text: t(key) }), stepIcon(ic)))) : '',
      kind === 'ios-other' ? h('p', { class: 'muted small', text: t('instSafariBest') }) : '');
  }
  paint();
  const onAvail = () => { if (wrap.isConnected) paint(); else window.removeEventListener('fixa-installable', onAvail); };
  window.addEventListener('fixa-installable', onAvail);
  return wrap;
}

export const installTitle = () => t(IS_IOS ? 'obInstallTitleIos' : 'obInstallTitle');
export const installText = () => t(IS_IOS ? 'obInstallTextIos' : 'obInstallText');

/** Лист с инструкцией — из плашки в библиотеке */
export function installSheet() {
  const s = sheet(h('div', { class: 'inst-sheet' },
    h('div', { class: 'auth-hero' }, h('div', { class: 'auth-badge' }, icon('download', 28)),
      h('h3', { class: 'sheet-title', text: installTitle() }), h('p', { class: 'muted', text: installText() })),
    installGuide({ onInstalled: () => s.close() })), { label: installTitle() });
  return s;
}
