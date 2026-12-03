// Маленький безопасный DOM-хелпер: текст всегда через textContent, HTML-строки не используются.
import { retint } from './look.js';
import { settings } from './settings.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else el.style[sk] = sv; } }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
// Иконки — фиксированные пути, не пользовательские данные
const ICONS = {
  plus: 'M12 5v14M5 12h14',
  quote: 'M5.5 7h5v4.6c0 3-1.6 5-4.6 6M13.5 7h5v4.6c0 3-1.6 5-4.6 6',
  image: 'M5 4h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 4ZM3.5 16l5-5 4 4 2.5-2.5 5.5 5.5M15.5 9.5a1.5 1.5 0 1 0 0-.01',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
  addSquare: 'M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5ZM12 8v8M8 12h8',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  back: 'M15 18l-6-6 6-6',
  close: 'M18 6 6 18M6 6l12 12',
  crown: 'M3 8l4 4 5-7 5 7 4-4-2 11H5L3 8Z',
  play: 'M7 4v16l13-8L7 4Z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  textsize: 'M4 7V5h10v2M9 5v14M7 19h4M14 12v-1h7v1M17.5 11v8M16 19h3',
  bold: 'M6 4h7a4 4 0 0 1 0 8H6zM6 12h8a4 4 0 0 1 0 8H6z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14ZM20 17v4H6.5a2.5 2.5 0 0 1 0-5',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6ZM14 3v6h6M12 18v-6M9 15h6',
  pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  star: 'M12 2l3 6.9 7.5.7-5.7 5 1.7 7.4L12 18.1 5.5 22l1.7-7.4L1.5 9.6 9 8.9 12 2Z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  check: 'M20 6 9 17l-5-5',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  rewind: 'M11 19 2 12l9-7v14ZM22 19l-9-7 9-7v14Z',
  forward: 'M13 19l9-7-9-7v14ZM2 19l9-7-9-7v14Z',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9l1-8Z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3',
  dots: 'M6.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM13.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM20.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  rows: 'M4 4.5h16v6H4zM4 13.5h16v6H4z',
  shelf: 'M3 20.5h18M5.5 20.5V6h3.5v14.5M10.5 20.5V3.5H14v17M15.5 20.5l2.2-13.8 3.3.6-2.2 13.2',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  carousel: 'M8 4.5h8v15H8zM3 7v10M21 7v10',
  share: 'M12 3v12M7.5 7.5 12 3l4.5 4.5M5 13v7h14v-7',
  chart: 'M4 20V11M10 20V5M16 20v-6M2 20h20',
  mail: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm0 1 8 6.5L20 6',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8Z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8H7Z',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  key: 'M14 10a4 4 0 1 0-1.2 2.8L20 20M17 17l2-2M15 15l2-2',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3',
  shield: 'M12 3 4 6v6c0 5 3.4 8.5 8 9 4.6-.5 8-4 8-9V6l-8-3Z',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  scroll: 'M12 4v13M7 12l5 5 5-5M5 21h14',
  minus: 'M5 12h14',
  refresh: 'M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  bookmark: 'M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.6L5 21V4.5A1.5 1.5 0 0 1 6.5 3Z',
  bell: 'M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2.2 2.2 0 0 0 4 0',
  dice: 'M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5ZM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01',
  chat: 'M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12Z',
  send: 'M4 12l16-8-6 16-3-7-7-1Z',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.7 5.7l12.6 12.6',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  userPlus: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21a7 7 0 0 1 11.5-5.4M19 14v6M16 17h6',
  userCheck: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21a7 7 0 0 1 11.5-5.4M15.5 18l2 2 4-4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  device: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3ZM11 18h2',
  sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5 5.5-2.1Z',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H5.5a2.5 2.5 0 0 0 2.6 4M16 6h2.5a2.5 2.5 0 0 1-2.6 4M12 13v4M8.5 20.5h7M10 17h4',
  // Fixa 2.0
  lantern: 'M9.5 4.5h5M12 2.5v2M8.5 6.5h7a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 17.5V8a1.5 1.5 0 0 1 1.5-1.5ZM12 10.2c1.3 1.2 1.9 2.2 1.9 3.2a1.9 1.9 0 0 1-3.8 0c0-1 .6-2 1.9-3.2ZM8.5 21.5h7',
  campfire: 'M12 3.5c2.6 2.7 3.6 4.7 3.6 6.6a3.6 3.6 0 0 1-7.2 0c0-1.7 1.3-3.6 3.6-6.6ZM4.5 20.5l15-4M4.5 16.5l15 4',
  books: 'M4.5 4h3.5v16H4.5ZM10 4h3.5v16H10ZM15.6 5.6l3.4-.9 3.1 14.6-3.4.9Z',
  house: 'M4 11.5 12 4.5l8 7M6 10v9.5h12V10M10 19.5v-5h4v5',
  hanger: 'M12 7.5a2.2 2.2 0 1 1 2.2-2.2c0 1.2-2.2 1.5-2.2 3.2L3.5 15a1.2 1.2 0 0 0 .7 2.2h15.6a1.2 1.2 0 0 0 .7-2.2L12 8.5',
  route: 'M6 20.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM18 8.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8',
  gift: 'M3.5 8.5h17v4h-17ZM5 12.5v8h14v-8M12 8.5v12M12 8.5c-1.5-3.5-5.5-4-5.5-1.5S10 8.5 12 8.5ZM12 8.5c1.5-3.5 5.5-4 5.5-1.5S14 8.5 12 8.5Z',
  snowflake: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  palette: 'M12 21a9 9 0 1 1 9-9c0 2.5-2 3.5-4 3.5h-1.5a1.5 1.5 0 0 0-1 2.6c.6.6.5 2.9-2.5 2.9ZM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01',
  timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 2M9.5 2.5h5',
  shelves: 'M3 10h18M3 20h18M6 10V4.5M9 10V5.5M13 10l1.5-5M7 20v-6M10.5 20v-5M15 20v-6.5M18 20v-4',
  map: 'M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20ZM9 4v13.5M15 6.5V20',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z',
  camera: 'M4 7.5h3l1.5-2.5h7L17 7.5h3a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1ZM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  pencil: 'M4 20l4.5-1 10-10-3.5-3.5-10 10ZM13.5 6.5 17 10',
  paper: 'M6 3h12v18l-6-4-6 4ZM12 7v6M9 10h6',
  headphones: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2v-3ZM20 15a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2v-3Z',
  leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z',
  feather: 'M20 4c-7 0-12 5-12 12v4M8 16h6M10.5 12.5H16M20 4c0 6-3 11-9 12',
  cup: 'M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5ZM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.6 1 .6 2 0 3M11.5 3.5c-.6 1 .6 2 0 3',
  flame: 'M12 3c3 3.2 5.5 6 5.5 10a5.5 5.5 0 0 1-11 0c0-2.4 1.2-4.2 2.6-5.6.4 1.6 1.2 2.6 2.4 3C11 7.8 11.2 5.3 12 3Z',
  gem: 'M7 4h10l4 5-9 11L3 9ZM3 9h18M9.5 4 8 9l4 11M14.5 4 16 9l-4 11',
  clipboard: 'M9 4h6v3H9zM7 5.5H5.5v15h13v-15H17M8.5 11h7M8.5 15h5',
  minusc: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8 12h8',
  plusc: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8 12h8M12 8v8',
};

export function icon(name, size = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ic');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

/**
 * Закрытие листа, у которого есть свой адрес (#/settings, #/stats, #/portal/b/…).
 * Если лист открыли внутри приложения — шаг назад по истории (иначе на Android кнопка «Назад»
 * потом «ничего не делает»), если пришли по прямой ссылке — просто заменить адрес.
 */
export function leaveSheetRoute(fallback) {
  if (history.state?.fxSheet === location.hash) history.back();
  else history.replaceState(null, '', fallback);
}

/** Нижний лист (bottom sheet) на базе <dialog> */
export function sheet(content, { onClose, tall = false, peek = false, label } = {}) {
  const dlg = h('dialog', { class: 'sheet' + (tall ? ' tall' : '') + (peek ? ' peek' : ''), 'aria-label': label || null });
  const grabber = h('div', { class: 'grabber-zone', 'aria-hidden': 'true' }, h('div', { class: 'grabber' }));
  // autofocus на панели: иначе браузер ставит фокус (и рамку) на первую кнопку листа
  const panel = h('div', { class: 'sheet-panel', tabindex: '-1', autofocus: true }, grabber, content);
  dlg.append(panel);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => {
    // Подсказки, показанные поверх листа, переживают его закрытие
    dlg.querySelectorAll(':scope > .toast, :scope > .toast-action, :scope > .badge-toast, :scope > .confetti').forEach((el) => document.body.append(el));
    dlg.remove(); onClose?.(); retint(30);
  });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  let closing = false;
  function close() {
    if (closing) return;
    closing = true;
    if (panel.style.transform) {
      // Закрываем с того места, куда лист уже утянули пальцем
      panel.style.transition = 'transform .22s cubic-bezier(.4,0,1,1)';
      panel.style.transform = 'translateY(105%)';
      dlg.classList.add('closing-drag');
      setTimeout(() => dlg.close(), 220);
      return;
    }
    dlg.classList.add('closing');
    setTimeout(() => dlg.close(), 180);
  }
  enableDragToClose(dlg, panel, grabber, close);
  document.body.append(dlg);
  dlg.showModal();
  return { el: dlg, close };
}

/**
 * Свайп вниз закрывает лист, как в iOS:
 * — за «ручку» и заголовок можно тянуть всегда;
 * — за содержимое — когда оно прокручено к самому верху.
 */
function enableDragToClose(dlg, panel, grabber, close) {
  let g = null;
  const isControl = (el) => el.closest('input, textarea, select, .segmented, .stepper');

  panel.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || isControl(e.target)) { g = null; return; }
    const t = e.touches[0];
    const handle = grabber.contains(e.target) || !!e.target.closest('.sheet-title');
    // «В самом верху» — и сам лист, и список внутри него, по которому ведут пальцем
    let top = panel.scrollTop <= 0;
    for (let el = e.target; top && el && el !== panel; el = el.parentElement) if (el.scrollTop > 0) top = false;
    g = { y0: t.clientY, x0: t.clientX, t0: performance.now(), lastY: t.clientY, lastT: performance.now(), v: 0, handle, drag: false, top };
  }, { passive: true });

  panel.addEventListener('touchmove', (e) => {
    if (!g) return;
    const t = e.touches[0];
    const dy = t.clientY - g.y0, dx = t.clientX - g.x0;
    const now = performance.now();
    g.v = (t.clientY - g.lastY) / Math.max(1, now - g.lastT);
    g.lastY = t.clientY; g.lastT = now;
    if (!g.drag) {
      if (Math.abs(dy) < 6 || Math.abs(dx) > Math.abs(dy)) return;
      // Тянем вниз: с ручки — всегда, с содержимого — только если оно в самом верху
      if (dy > 0 && (g.handle || (g.top && panel.scrollTop <= 0))) {
        g.drag = true;
        g.y0 = t.clientY; // без рывка
      } else { g = null; return; }
    }
    e.preventDefault();
    const d = Math.max(0, t.clientY - g.y0);
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${d}px)`;
    dlg.style.setProperty('--bd', String(Math.max(0, 1 - d / (panel.offsetHeight || 600))));
  }, { passive: false });

  const end = () => {
    if (!g?.drag) { g = null; return; }
    const d = Math.max(0, g.lastY - g.y0);
    const fast = g.v > 0.5;
    g = null;
    if (d > Math.min(140, panel.offsetHeight * 0.3) || (fast && d > 20)) { close(); return; }
    panel.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)';
    panel.style.transform = '';
    dlg.style.removeProperty('--bd');
    setTimeout(() => { if (!closing()) panel.style.transition = ''; }, 300);
  };
  const closing = () => dlg.classList.contains('closing-drag');
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);

  // Мышь на компьютере: тянуть за ручку
  grabber.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    const y0 = e.clientY;
    grabber.setPointerCapture(e.pointerId);
    const move = (ev) => { const d = Math.max(0, ev.clientY - y0); panel.style.transition = 'none'; panel.style.transform = `translateY(${d}px)`; };
    const up = (ev) => {
      grabber.removeEventListener('pointermove', move);
      grabber.removeEventListener('pointerup', up);
      if (ev.clientY - y0 > 100) close();
      else { panel.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)'; panel.style.transform = ''; }
    };
    grabber.addEventListener('pointermove', move);
    grabber.addEventListener('pointerup', up);
  });
}

/**
 * Куда класть всплывающие подсказки: в открытый модальный лист (он в верхнем слое и иначе
 * закрыл бы их собой) или в body.
 */
export function overlayHost() {
  const open = document.querySelectorAll('dialog[open]:not(.closing):not(.closing-drag)');
  return open[open.length - 1] || document.body;
}

let toastTimer;
export function toast(msg, ms = 2600) {
  let el = document.querySelector('.toast');
  if (!el) el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  const host = overlayHost();
  if (el.parentNode !== host) { el.classList.remove('show'); host.append(el); void el.offsetWidth; }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function haptic(ms = 8) { if (settings.haptics === false) return; try { navigator.vibrate?.(ms); } catch {} }

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Подсказка с кнопкой действия (например, «Отменить» после удаления) */
let actionTimer;
export function toastAction(msg, label, onAction, ms = 5000) {
  document.querySelector('.toast-action')?.remove();
  clearTimeout(actionTimer);
  const el = h('div', { class: 'toast-action', role: 'status' },
    h('span', { text: msg }),
    h('button', { onClick: () => { el.remove(); clearTimeout(actionTimer); onAction(); } }, label));
  overlayHost().append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  actionTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

/** Лист-подтверждение. Возвращает Promise<boolean> */
export function confirmSheet({ title, text, ok, danger = false, cancel }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const s = sheet(h('div', { class: 'confirm' },
      h('h3', { class: 'sheet-title', text: title }),
      text ? h('p', { class: 'muted', text }) : null,
      h('button', { class: 'btn big ' + (danger ? 'danger' : 'primary'), onClick: () => { finish(true); s.close(); } }, ok),
      h('button', { class: 'btn big ghost', onClick: () => { finish(false); s.close(); } }, cancel)), { onClose: () => finish(false) });
  });
}

/** Задержка анимации для списков: --i у первых элементов */
export function stagger(items, max = 14) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...items].slice(0, max).forEach((el, i) => { el.style.setProperty('--i', i); el.classList.add('fx-rise'); });
}

/** replaceChildren без «null» в тексте: пропускает пустые элементы */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}
