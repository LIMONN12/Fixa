// «Как устроена Fixa» (Профиль → ⚙): коротко о двух видах книг, цели и серии, Огоньке и Мире,
// опыте, украшениях и полках, профиле и приватности. И «Что нового в 2.0» — один раз для тех, кто
// пользовался Fixa раньше (новые видят знакомство).
import { h, icon, sheet, leaveSheetRoute } from './ui.js';
import { t } from './i18n.js';
import { ogonyok } from './ogonyok.js';

const HELP = [
  ['book', 'hp1'], ['flame', 'hp2'], ['lantern', 'hp3'], ['sparkle', 'hp4'], ['gift', 'hp5'], ['shelves', 'hp6'], ['cloud', 'hp7'],
];

export function helpSheet(ctx) {
  const s = sheet(h('div', { class: 'hp' },
    h('div', { class: 'hp-head' }, ogonyok({ stage: 2, mood: 'joy', size: 84 }),
      h('div', {}, h('h3', { class: 'sheet-title', text: t('helpTitle') }), h('p', { class: 'muted', text: t('hpLead') }))),
    HELP.map(([ic, k]) => h('section', { class: 'hp-item' },
      h('span', { class: 'hp-ic', 'aria-hidden': 'true' }, icon(ic, 20)),
      h('div', {}, h('strong', { text: t(k + 't') }), h('p', { text: t(k + 'x') })))),
    h('button', { class: 'btn primary big', onClick: () => s.close() }, t('cbGotIt'))),
  { tall: true, label: t('helpTitle'), onClose: () => { if (location.hash === '#/me/help') leaveSheetRoute('#/me'); } });
  return s;
}

// ---------------- Что нового в 2.0 ----------------
const SEEN = 'fixa.whatsnew';
const NEWS = [['palette', 'wn1'], ['lantern', 'wn2'], ['paper', 'wn3'], ['shelves', 'wn4'], ['trophy', 'wn5'], ['gear', 'wn6']];

/** Показать «Что нового» один раз (тем, кто пользовался Fixa до 2.0) */
export function whatsNewSeen() { try { return localStorage.getItem(SEEN) === '2'; } catch { return true; } }
export function markWhatsNew() { try { localStorage.setItem(SEEN, '2'); } catch {} }

export function whatsNewSheet(ctx) {
  markWhatsNew();
  const s = sheet(h('div', { class: 'wn' },
    h('div', { class: 'wn-hero' },
      h('div', { class: 'wn-sky', 'aria-hidden': 'true' }, ogonyok({ stage: 3, mood: 'joy', size: 110 })),
      h('small', { class: 'wn-kicker', text: t('wnKicker') }),
      h('h3', { class: 'sheet-title', text: t('wnTitle') }),
      h('p', { class: 'muted', text: t('wnLead') })),
    NEWS.map(([ic, k]) => h('section', { class: 'hp-item' },
      h('span', { class: 'hp-ic', 'aria-hidden': 'true' }, icon(ic, 20)),
      h('div', {}, h('strong', { text: t(k + 't') }), h('p', { text: t(k + 'x') })))),
    h('p', { class: 'wn-safe small' }, icon('shield', 15), t('wnSafe')),
    h('button', { class: 'btn primary big', onClick: () => { s.close(); setTimeout(() => ctx.go('#/world'), 220); } }, icon('lantern', 18), t('wnGo')),
    h('button', { class: 'btn', onClick: () => s.close() }, t('wnLater'))),
  { tall: true, label: t('wnTitle') });
  return s;
}
