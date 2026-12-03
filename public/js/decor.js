// Картинки украшений: постоянные SVG-шаблоны (в разметку попадают только наши числа и цвета).
// itemIcon(id) — значок вещи для плиток выбора и для полок.
import { SKINS } from './ogonyok.js';

const ICON = {
  // ----- Украшения для полок (40×40) -----
  candle: '<circle class="fx-tw" cx="20" cy="12" r="9" fill="#FFD27A" opacity=".35"/><rect x="15" y="17" width="10" height="19" rx="2" fill="#F6EBDA" stroke="#E2CFB2"/><ellipse cx="20" cy="36" rx="9" ry="2.5" fill="#C98B4E"/><path d="M20 6C23 11 23 14 20 16C17 14 17 11 20 6Z" fill="#FFB347"/>',
  cocoa: '<path d="M15 15q3-4 0-8M21 14q3-4 0-8" fill="none" stroke="#B9A38E" stroke-width="1.6" stroke-linecap="round"/><path d="M10 20h18v6a8 8 0 0 1-8 8h-2a8 8 0 0 1-8-8Z" fill="#F6EBDA" stroke="#E2CFB2"/><path d="M28 22a4 4 0 0 1 0 8" fill="none" stroke="#E2CFB2" stroke-width="2.5"/><ellipse cx="19" cy="20.5" rx="8.5" ry="2" fill="#8A5A3C"/>',
  globe: '<circle cx="20" cy="17" r="11" fill="#6FA8C9"/><path d="M13 13c3-3 7-1 6 2-1 3-5 3-6 5-2-2-2-5 0-7Z" fill="#7E9F7A"/><path d="M8 17a12 12 0 0 0 24 0" fill="none" stroke="#B07D50" stroke-width="2"/><path d="M20 29V35M13 37H27" stroke="#8A5A35" stroke-width="3" stroke-linecap="round"/>',
  fern: '<path d="M13 38L15 26H25L27 38Z" fill="#C46A4A"/><rect x="12" y="23" width="16" height="4" rx="1.5" fill="#D98563"/><path d="M20 23C18 14 19 8 21 3C24 10 23 17 20 23Z" fill="#6E9F6A"/><path d="M20 23C12 19 9 12 11 8C16 13 19 17 20 23Z" fill="#4F7D63"/><path d="M20 23C28 19 31 13 29 9C24 14 21 17 20 23Z" fill="#5E8F63"/>',
  cat: '<ellipse cx="22" cy="29" rx="13" ry="7" fill="#E8B98A"/><circle cx="11" cy="25" r="6" fill="#E8B98A"/><path d="M7 21L8 15L12 20ZM12 20L15 15L16 21Z" fill="#E8B98A"/><path d="M34 31C40 28 38 22 33 22" fill="none" stroke="#E8B98A" stroke-width="3.5" stroke-linecap="round"/><path d="M9 26q1.5 1.5 3 0" fill="none" stroke="#5A4A38" stroke-width="1.2" stroke-linecap="round"/>',
  hourglass: '<rect x="12" y="5" width="16" height="3" rx="1" fill="#8A5A35"/><rect x="12" y="32" width="16" height="3" rx="1" fill="#8A5A35"/><path d="M14 8L26 8L20 20L26 32L14 32L20 20Z" fill="#DDEBF7" stroke="#B9CBDD"/><path d="M16 32L24 32L20 25ZM16 10L24 10L20 15Z" fill="#E3B04B"/>',
  snowglobe: '<circle cx="20" cy="17" r="12" fill="#DDEBF7" stroke="#B9CBDD"/><rect x="16" y="19" width="8" height="6" fill="#B4573F"/><path d="M14 20l6-5 6 5Z" fill="#EADCC2"/><circle cx="14" cy="13" r="1" fill="#FFFFFF"/><circle cx="25" cy="11" r=".9" fill="#FFFFFF"/><path d="M8 29h24l-3 8h-18Z" fill="#8A5A35"/>',
  firtree: '<path d="M20 5L30 18H25L32 28H8L15 18H10Z" fill="#4F7D63"/><circle cx="20" cy="5" r="2.6" fill="#FFD95A"/><rect x="16" y="28" width="8" height="8" rx="1" fill="#C46A4A"/><circle cx="16" cy="22" r="1.8" fill="#D9566A"/><circle cx="24" cy="15" r="1.6" fill="#FFD95A"/><circle cx="25" cy="24" r="1.6" fill="#FFFFFF"/>',
  owl: '<path d="M10 12L13 6L16 12ZM24 12L27 6L30 12Z" fill="#A67C52"/><ellipse cx="20" cy="23" rx="11" ry="13" fill="#A67C52"/><ellipse cx="20" cy="27" rx="7" ry="8" fill="#E8D2B0"/><circle cx="16" cy="18" r="4" fill="#FFFFFF"/><circle cx="24" cy="18" r="4" fill="#FFFFFF"/><circle cx="16" cy="18" r="1.8" fill="#3A2210"/><circle cx="24" cy="18" r="1.8" fill="#3A2210"/><path d="M19 21L21 21L20 24Z" fill="#E3B04B"/>',
  telescope: '<path d="M7 21L27 11L30 17L10 27Z" fill="#5E7FA6"/><circle cx="29" cy="14" r="3" fill="#DDEBF7"/><path d="M18 22L13 36M18 22L23 36M18 22L18 36" stroke="#8A5A35" stroke-width="2" stroke-linecap="round"/>',
  gem: '<path d="M20 4L30 14L20 36L10 14Z" fill="#B8D4FF"/><path d="M10 14H30M20 4L16 14L20 36L24 14Z" fill="none" stroke="#7F98C8" stroke-width="1.4" stroke-linejoin="round"/>',
  pumpkin: '<ellipse cx="13" cy="25" rx="7" ry="9" fill="#E58A3A"/><ellipse cx="27" cy="25" rx="7" ry="9" fill="#E58A3A"/><ellipse cx="20" cy="25" rx="7" ry="10" fill="#F0A04B"/><path d="M20 15q1-5 4-6" fill="none" stroke="#6E8B5A" stroke-width="2.5" stroke-linecap="round"/>',
  // ----- Голова, шея, очки (52×52 → рисуем в 40×40 c небольшим масштабом) -----
  beanie: '<g transform="scale(.77)"><path d="M10 38C10 20 18 11 26 11C34 11 42 20 42 38Z" fill="#D9566A"/><path d="M18 34V21M26 34V15M34 34V21" stroke="#B8455A" stroke-width="1.6" stroke-linecap="round"/><rect x="8" y="33" width="36" height="9" rx="4.5" fill="#F2E6D8"/><circle cx="26" cy="9" r="6" fill="#F2E6D8"/></g>',
  beret: '<g transform="scale(.77)"><ellipse cx="26" cy="30" rx="20" ry="8" fill="#3F4A7A" transform="rotate(-10 26 30)"/><circle cx="28" cy="20.5" r="3.2" fill="#2E3760"/></g>',
  wreath: '<g transform="scale(.77)"><path d="M8 33C16 19 36 19 44 33" fill="none" stroke="#7E9F7A" stroke-width="3" stroke-linecap="round"/><circle cx="10" cy="31" r="4" fill="#FF8FB1"/><circle cx="18" cy="24" r="4" fill="#FFFFFF" stroke="#E6D8E0"/><circle cx="26" cy="21" r="4.6" fill="#FFD95A"/><circle cx="34" cy="24" r="4" fill="#FF8FB1"/><circle cx="42" cy="31" r="4" fill="#FFFFFF" stroke="#E6D8E0"/></g>',
  wizard: '<g transform="scale(.77)"><path d="M12 40L29 5L40 40Z" fill="#3F4A7A"/><ellipse cx="26" cy="40" rx="20" ry="5" fill="#33406B"/><path d="M26 18l1.4 3 3.2.4-2.3 2.2.6 3.2-2.9-1.5-2.9 1.5.6-3.2-2.3-2.2 3.2-.4Z" fill="#FFD95A"/></g>',
  crown: '<g transform="scale(.77)"><path d="M10 38L10 18L19 27L26 12L33 27L42 18L42 38Z" fill="#FFD95A" stroke="#C98B2E" stroke-width="1.8" stroke-linejoin="round"/><circle cx="26" cy="31" r="3" fill="#D9566A"/></g>',
  scarf: '<g transform="scale(.77)"><path d="M8 16C20 22 32 22 44 16L44 26C32 32 20 32 8 26Z" fill="#D9566A"/><path d="M15 20v9M22 22v9M29 22v9M36 20v9" stroke="#B8455A" stroke-width="1.6"/><path d="M30 28L38 44L31 45L26 30Z" fill="#D9566A"/></g>',
  stripes: '<g transform="scale(.77)"><path d="M8 16C20 22 32 22 44 16L44 26C32 32 20 32 8 26Z" fill="#7E9F7A"/><path d="M13 18v10M21 20v10M29 20v10M37 18v10" stroke="#FFF4D6" stroke-width="3"/><path d="M30 28L38 44L31 45L26 30Z" fill="#7E9F7A"/><path d="M28 34l8-3M31 40l7-3" stroke="#FFF4D6" stroke-width="2.6"/></g>',
  bow: '<g transform="scale(.77)"><path d="M8 17L24 26L8 35ZM44 17L28 26L44 35Z" fill="#8C5A9E"/><circle cx="26" cy="26" r="4.4" fill="#6E4380"/></g>',
  glasses: '<g transform="scale(.77)"><circle cx="17" cy="28" r="8" fill="#DDEBF7" fill-opacity=".6" stroke="#3A2B22" stroke-width="2.4"/><circle cx="35" cy="28" r="8" fill="#DDEBF7" fill-opacity=".6" stroke="#3A2B22" stroke-width="2.4"/><path d="M25 27Q26 24.5 27 27M9 26L5 23M43 26L47 23" fill="none" stroke="#3A2B22" stroke-width="2.2" stroke-linecap="round"/></g>',
  none: '<circle cx="20" cy="20" r="11" fill="none" stroke="currentColor" stroke-width="2" opacity=".5"/><path d="M12 28L28 12" stroke="currentColor" stroke-width="2" opacity=".5"/>',
  // ----- Свет -----
  'l-warm': '<path d="M3 10Q20 28 37 10" fill="none" stroke="#5A4A38" stroke-width="1.5"/><circle cx="9" cy="15" r="3.2" fill="#FFD27A"/><circle cx="20" cy="19" r="3.2" fill="#FFB36B"/><circle cx="31" cy="15" r="3.2" fill="#FFD27A"/>',
  'l-color': '<path d="M3 10Q20 28 37 10" fill="none" stroke="#5A4A38" stroke-width="1.5"/><circle cx="9" cy="15" r="3.2" fill="#FF8FB1"/><circle cx="20" cy="19" r="3.2" fill="#9BE0C0"/><circle cx="31" cy="15" r="3.2" fill="#8FB8FF"/>',
  'l-none': '<path d="M3 10Q20 28 37 10" fill="none" stroke="#5A4A38" stroke-width="1.5" opacity=".6"/><circle cx="9" cy="15" r="3" fill="none" stroke="#8C7B70"/><circle cx="20" cy="19" r="3" fill="none" stroke="#8C7B70"/><circle cx="31" cy="15" r="3" fill="none" stroke="#8C7B70"/>',
  // ----- Домик: уют -----
  armchair: '<path d="M10 16C10 11 13 9 17 9H23C27 9 30 11 30 16V26H10Z" fill="#B4573F"/><rect x="8" y="22" width="24" height="9" rx="3" fill="#C8664C"/><rect x="5" y="18" width="7" height="15" rx="3" fill="#A44E38"/><rect x="28" y="18" width="7" height="15" rx="3" fill="#A44E38"/>',
  lamp: '<circle class="fx-tw" cx="20" cy="14" r="10" fill="#FFD27A" opacity=".3"/><path d="M20 12V34" stroke="#5A4A38" stroke-width="2"/><ellipse cx="20" cy="35" rx="7" ry="2" fill="#5A4A38"/><path d="M13 12H27L24 4H16Z" fill="#F2C98F"/>',
  rug: '<ellipse cx="20" cy="22" rx="17" ry="8" fill="#D9826F"/><ellipse cx="20" cy="22" rx="13" ry="5.5" fill="none" stroke="#F6E3CF" stroke-width="1.5" stroke-dasharray="3 2"/>',
  plant: '<path d="M13 37L15 27H25L27 37Z" fill="#C46A4A"/><path d="M20 27C16 17 18 9 21 4C25 12 24 20 20 27Z" fill="#6E9F6A"/><path d="M20 27C12 22 9 15 11 11C16 15 19 21 20 27Z" fill="#4F7D63"/>',
  picture: '<rect x="7" y="9" width="26" height="22" rx="2" fill="#B07D50"/><rect x="10" y="12" width="20" height="16" fill="#23224A"/><circle cx="15" cy="24" r="1.5" fill="#FFD27A"/><circle cx="21" cy="21" r="1.5" fill="#FFD27A"/><circle cx="26" cy="18" r="1.5" fill="#FFD27A"/>',
  kitty: '<ellipse cx="22" cy="28" rx="12" ry="6" fill="#8C7B70"/><circle cx="11" cy="25" r="5.5" fill="#8C7B70"/><path d="M7 21L8 15L12 20ZM12 20L15 15L16 21Z" fill="#8C7B70"/><path d="M33 30C39 27 37 21 32 21" fill="none" stroke="#8C7B70" stroke-width="3.5" stroke-linecap="round"/>',
};

// Образцы стен, пола, вида из окна, дерева и тем — прямоугольные плитки (64×48)
const SWATCH = {
  'w-stars': '<rect width="64" height="48" fill="#2F3A66"/><path d="M16 12l1.5 3.2 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5Z" fill="#FFE7A8" opacity=".7"/><circle cx="46" cy="32" r="1.6" fill="#FFF4D6"/><path d="M42 8a5 5 0 1 0 6 6 4 4 0 1 1-6-6Z" fill="#FFF4D6" opacity=".5"/>',
  'w-flowers': '<rect width="64" height="48" fill="#E3EDDC"/><g fill="#F2A7B5"><circle cx="16" cy="13" r="3"/><circle cx="19" cy="16" r="3"/><circle cx="16" cy="19" r="3"/><circle cx="13" cy="16" r="3"/><circle cx="46" cy="32" r="3"/><circle cx="49" cy="35" r="3"/><circle cx="46" cy="38" r="3"/><circle cx="43" cy="35" r="3"/></g><circle cx="16" cy="16" r="2" fill="#FFD95A"/><circle cx="46" cy="35" r="2" fill="#FFD95A"/>',
  'w-stripes': '<rect width="64" height="48" fill="#F6E3CF"/><g fill="#EFCFB0"><rect x="4" width="8" height="48"/><rect x="26" width="8" height="48"/><rect x="48" width="8" height="48"/></g>',
  'w-plain': '<rect width="64" height="48" fill="#E9DCC8"/>',
  'r-flowers': '<rect width="64" height="48" fill="#DCE8D2"/><g fill="#F6C1CB"><circle cx="16" cy="13" r="3"/><circle cx="19" cy="16" r="3"/><circle cx="16" cy="19" r="3"/><circle cx="13" cy="16" r="3"/><circle cx="46" cy="32" r="3"/><circle cx="49" cy="35" r="3"/><circle cx="46" cy="38" r="3"/><circle cx="43" cy="35" r="3"/></g><circle cx="16" cy="16" r="2" fill="#FFD95A"/><circle cx="46" cy="35" r="2" fill="#FFD95A"/>',
  'r-stars': '<rect width="64" height="48" fill="#2F3A66"/><path d="M16 12l1.5 3.2 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5Z" fill="#FFE7A8" opacity=".7"/><circle cx="46" cy="32" r="1.6" fill="#FFF4D6"/>',
  'r-stripes': '<rect width="64" height="48" fill="#F6E3CF"/><g fill="#EFCFB0"><rect x="4" width="8" height="48"/><rect x="26" width="8" height="48"/><rect x="48" width="8" height="48"/></g>',
  'r-plaid': '<rect width="64" height="48" fill="#F6EBDA"/><g fill="#D9566A" opacity=".35"><rect y="8" width="64" height="7"/><rect y="32" width="64" height="7"/><rect x="10" width="7" height="48"/><rect x="40" width="7" height="48"/></g>',
  'f-wood': '<rect width="64" height="48" fill="#C99A6B"/><path d="M0 12H64M0 24H64M0 36H64M20 0V12M44 12V24M12 24V36M36 36V48" stroke="#B9875A" stroke-width="1.5"/>',
  'f-light': '<rect width="64" height="48" fill="#E8D2B0"/><path d="M0 12H64M0 24H64M0 36H64M20 0V12M44 12V24M12 24V36M36 36V48" stroke="#D4B88F" stroke-width="1.5"/>',
  'f-checker': '<rect width="64" height="48" fill="#F3E3C8"/><g fill="#C9A77E"><rect width="16" height="12"/><rect x="32" width="16" height="12"/><rect x="16" y="12" width="16" height="12"/><rect x="48" y="12" width="16" height="12"/><rect y="24" width="16" height="12"/><rect x="32" y="24" width="16" height="12"/><rect x="16" y="36" width="16" height="12"/><rect x="48" y="36" width="16" height="12"/></g>',
  'v-night': '<rect width="64" height="48" fill="#2E2C63"/><circle cx="46" cy="14" r="7" fill="#FFE7A8"/><circle cx="49" cy="12" r="6" fill="#2E2C63"/><circle cx="14" cy="10" r="1.2" fill="#FFF4D6"/><circle cx="24" cy="30" r="1" fill="#FFF4D6"/>',
  'v-dawn': '<rect width="64" height="48" fill="#F6C9A8"/><rect y="24" width="64" height="24" fill="#F2B88E"/><circle cx="32" cy="30" r="9" fill="#FFE7A8"/><path d="M0 40C16 34 30 40 64 34V48H0Z" fill="#8DAE8A"/>',
  'v-snow': '<rect width="64" height="48" fill="#3E5C86"/><g fill="#FFFFFF"><circle cx="10" cy="10" r="1.5"/><circle cx="26" cy="18" r="1.3"/><circle cx="44" cy="8" r="1.5"/><circle cx="54" cy="24" r="1.2"/><circle cx="16" cy="30" r="1.4"/><circle cx="38" cy="34" r="1.3"/></g><path d="M0 42C20 36 40 44 64 38V48H0Z" fill="#FFFFFF"/>',
  'v-rain': '<rect width="64" height="48" fill="#5C6B80"/><path d="M10 6l-3 8M24 12l-3 8M40 4l-3 8M54 14l-3 8M16 26l-3 8M34 28l-3 8M50 32l-3 8" stroke="#BFD3E8" stroke-width="1.5" stroke-linecap="round"/>',
  oak: '<rect width="64" height="48" fill="#B07D50"/><rect y="38" width="64" height="10" fill="#8A5A35"/>',
  birchwood: '<rect width="64" height="48" fill="#E2CDA6"/><rect y="38" width="64" height="10" fill="#B89A6E"/>',
  cherry: '<rect width="64" height="48" fill="#A84B3A"/><rect y="38" width="64" height="10" fill="#74291F"/>',
  nightwood: '<rect width="64" height="48" fill="#45428A"/><rect y="38" width="64" height="10" fill="#2A2858"/><circle cx="20" cy="16" r="1.4" fill="#FFF4D6"/><circle cx="44" cy="24" r="1.2" fill="#FFF4D6"/>',
};

const THEME_PREVIEW = {
  fairy: ['#FBF3E4', '#262650', '#FFF9F0', '#E3972F'],
  night: ['#23224A', '#2E2C63', '#2E2C63', '#FFD27A'],
  winter: ['#EAF2FA', '#3E5C86', '#FFFFFF', '#C2405A'],
  spring: ['#F3F8EF', '#9CC59A', '#FFFFFF', '#E58FA5'],
  sea: ['#E7F3F2', '#2F8F8A', '#FFFFFF', '#F2A65A'],
  autumn: ['#F8EBDD', '#9C4A2A', '#FFF7EE', '#C0602E'],
};

let parser = null;
const NS = 'http://www.w3.org/2000/svg';
function svgOf(viewBox, inner, w, h, cls = '') {
  parser ||= new DOMParser();
  const doc = parser.parseFromString(`<svg xmlns="${NS}" viewBox="${viewBox}">${inner}</svg>`, 'image/svg+xml');
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', ('dc ' + cls).trim());
  return svg;
}

/** Значок фонаря нужного вида */
function lanternIcon(skin, size) {
  const k = SKINS[skin] || SKINS.brass;
  const snow = skin === 'snow' ? '<path d="M10 15C11 10 15 9 18 11C20 8 24 9 25 11C28 10 30 12 30 15Z" fill="#FFFFFF" stroke="#C9D6E6"/>' : '';
  const marks = skin === 'birch' ? '<path d="M15 12h3M22 11h3" stroke="#5A4A38" stroke-width="1.4" stroke-linecap="round"/>' : '';
  return svgOf('0 0 40 50', `<circle cx="20" cy="6" r="3.5" fill="none" stroke="${k.fc}" stroke-width="2.2"/><path d="M11 15L15 9H25L29 15Z" fill="${k.cc}"/>${marks}${snow}<rect x="9" y="15" width="22" height="26" rx="5" fill="${k.gf}" stroke="${k.fc}" stroke-width="2.5"/><path d="M20 22C24 27 24 31 20 34C16 31 16 27 20 22Z" fill="#FFB347"/><rect x="7" y="40" width="26" height="5" rx="2.5" fill="${k.fc}"/>`, size * 0.8, size, 'fx-anim');
}

/** Значок вещи (украшение, наряд, свет, уют) или образец (стена, пол, окно, дерево) */
export function itemIcon(id, size = 40) {
  if (SKINS[id]) return lanternIcon(id, size);
  if (ICON[id]) return svgOf('0 0 40 40', ICON[id], size, size, 'fx-anim');
  if (SWATCH[id]) return svgOf('0 0 64 48', SWATCH[id], Math.round(size * 1.33), size, 'swatch');
  if (THEME_PREVIEW[id]) return themePreview(id, size);
  return svgOf('0 0 40 40', ICON.none, size, size);
}

/** Мини-экран темы приложения */
export function themePreview(id, height = 88) {
  const [bg, band, card, acc] = THEME_PREVIEW[id] || THEME_PREVIEW.fairy;
  const stars = id === 'night' || id === 'fairy' ? '<circle cx="30" cy="10" r="1" fill="#FFF4D6"/><circle cx="120" cy="8" r="1" fill="#FFF4D6"/>' : '';
  const snow = id === 'winter' ? '<g fill="#FFFFFF"><circle cx="20" cy="12" r="1.6"/><circle cx="52" cy="20" r="1.3"/><circle cx="96" cy="10" r="1.6"/><circle cx="138" cy="18" r="1.3"/></g>' : '';
  const bloom = id === 'spring' ? '<g fill="#F6C1CB"><circle cx="22" cy="14" r="4"/><circle cx="64" cy="10" r="3"/><circle cx="110" cy="16" r="4"/></g>' : '';
  const waves = id === 'sea' ? '<path d="M0 22q10-6 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0" fill="none" stroke="#BFE6E2" stroke-width="2"/>' : '';
  const leaves = id === 'autumn' ? '<g fill="#E3B04B"><ellipse cx="24" cy="14" rx="5" ry="2.6" transform="rotate(-30 24 14)"/><ellipse cx="80" cy="12" rx="5" ry="2.6" transform="rotate(20 80 12)"/><ellipse cx="134" cy="16" rx="5" ry="2.6" transform="rotate(-15 134 16)"/></g>' : '';
  return svgOf('0 0 160 88', `<rect width="160" height="88" fill="${bg}"/><rect width="160" height="28" fill="${band}"/>${stars}${snow}${bloom}${waves}${leaves}<rect x="12" y="36" width="136" height="18" rx="6" fill="${card}" stroke="rgba(0,0,0,.06)"/><rect x="12" y="58" width="96" height="18" rx="6" fill="${card}" stroke="rgba(0,0,0,.06)"/><rect x="114" y="60" width="34" height="14" rx="7" fill="${acc}"/>`, Math.round(height * 160 / 88), height, 'theme-prev');
}

export const hasArt = (id) => !!(ICON[id] || SWATCH[id] || SKINS[id] || THEME_PREVIEW[id]);
