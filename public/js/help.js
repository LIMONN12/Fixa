// «Как устроена Fixa» (Профиль → ⚙): коротко о двух видах книг, цели и серии, Огоньке и Мире,
// опыте, украшениях и полках, профиле и приватности. И «Что нового» — один раз для тех, кто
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

// ---------------- Что нового ----------------
// Один раз: кто видел «Что нового в 2.0» — коротко о 2.1 (друзья, профиль, подборки); кто пользовался Fixa
// ещё до 2.0 — большое обновление целиком (2.1 сверху). Из настроек — всё сразу.
const SEEN = 'fixa.whatsnew';
const CUR = '2.1';
const NEWS = [['palette', 'wn1'], ['lantern', 'wn2'], ['paper', 'wn3'], ['shelves', 'wn4'], ['trophy', 'wn5'], ['gear', 'wn6']];
const NEWS21 = [['users', 'wn21a'], ['user', 'wn21b'], ['lock', 'wn21c'], ['books', 'wn21d']];
const seenVal = () => { try { return localStorage.getItem(SEEN) || ''; } catch { return CUR; } };

/** Показано ли «Что нового» этой версии */
export function whatsNewSeen() { return seenVal() === CUR; }
export function markWhatsNew() { try { localStorage.setItem(SEEN, CUR); } catch {} }

export function whatsNewSheet(ctx, { all = false } = {}) {
  const only21 = !all && seenVal() === '2';
  markWhatsNew();
  const item = ([ic, k]) => h('section', { class: 'hp-item' },
    h('span', { class: 'hp-ic', 'aria-hidden': 'true' }, icon(ic, 20)),
    h('div', {}, h('strong', { text: t(k + 't') }), h('p', { text: t(k + 'x') })));
  const people = () => { s.close(); try { sessionStorage.setItem('fixa.ptab', 'people'); } catch {} setTimeout(() => ctx.go('#/portal'), 220); };
  const s = sheet(h('div', { class: 'wn' + (only21 ? ' wn-21' : '') },
    h('div', { class: 'wn-hero' },
      h('div', { class: 'wn-sky', 'aria-hidden': 'true' }, ogonyok({ stage: 3, mood: 'joy', size: 110, hat: only21 ? 'beanie' : 'none', neck: only21 ? 'scarf' : 'none' })),
      h('small', { class: 'wn-kicker', text: only21 ? t('wn21Kicker') : t('wnKicker') }),
      h('h3', { class: 'sheet-title', text: only21 ? t('wn21Title') : t('wnTitle') }),
      h('p', { class: 'muted', text: only21 ? t('wn21Lead') : t('wnLead') })),
    only21 ? null : h('h4', { class: 'wn-h', text: t('wn21Kicker') }),
    NEWS21.map(item),
    only21 ? null : h('h4', { class: 'wn-h', text: t('wnKicker') }),
    only21 ? null : NEWS.map(item),
    h('p', { class: 'wn-safe small' }, icon('shield', 15), t('wnSafe')),
    only21
      ? h('button', { class: 'btn primary big', onClick: people }, icon('users', 18), t('wn21Go'))
      : h('button', { class: 'btn primary big', onClick: () => { s.close(); setTimeout(() => ctx.go('#/world'), 220); } }, icon('lantern', 18), t('wnGo')),
    h('button', { class: 'btn', onClick: () => s.close() }, t('wnLater'))),
  { tall: true, label: only21 ? t('wn21Title') : t('wnTitle') });
  return s;
}
