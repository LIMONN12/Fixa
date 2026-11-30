// Поддержка проекта: ссылка на Patreon и ненавязчивые напоминания.
import { h, icon, sheet } from './ui.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';

const KEY = 'fixa.support';
const DAY = 864e5;

function state() {
  try { return { last: 0, opens: 0, first: Date.now(), dismissedBanner: 0, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { last: 0, opens: 0, first: Date.now(), dismissedBanner: 0 }; }
}
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }

export function openPatreon() {
  window.open(CONFIG.patreonUrl, '_blank', 'noopener');
}

export function supportSheet() {
  const s0 = state(); s0.last = Date.now(); save(s0);
  const s = sheet(h('div', { class: 'support' },
    h('div', { class: 'support-heart' }, icon('heart', 34)),
    h('h2', { text: t('supportTitle') }),
    h('p', { class: 'muted', text: t('supportText') }),
    h('button', { class: 'btn primary big', onClick: () => { openPatreon(); s.close(); } }, icon('heart', 18), t('supportBtn')),
    h('button', { class: 'btn big ghost', onClick: () => s.close() }, t('later')),
    h('p', { class: 'muted small support-mail' }, t('supportMail') + ' ', h('a', { href: 'mailto:' + CONFIG.supportEmail, text: CONFIG.supportEmail }))), { label: t('supportTitle') });
  return s;
}

/** Считаем запуски приложения */
export function countOpen() {
  const s = state();
  s.opens = (s.opens || 0) + 1;
  if (!s.first) s.first = Date.now();
  save(s);
  return s.opens;
}

/**
 * Показывает напоминание не чаще раза в N дней и не в первые сутки.
 * trigger: 'finish' — дочитан текст, 'open' — каждый 6-й запуск
 */
export function maybeRemind(trigger) {
  const s = state();
  const now = Date.now();
  if (now - s.first < DAY) return false;
  if (now - s.last < CONFIG.supportReminderDays * DAY) return false;
  if (trigger === 'open' && (s.opens % 6 !== 0)) return false;
  setTimeout(supportSheet, trigger === 'finish' ? 1200 : 600);
  return true;
}

/** Небольшая карточка в библиотеке (можно скрыть на 30 дней) */
export function supportBanner() {
  const s = state();
  if (Date.now() - s.dismissedBanner < 30 * DAY) return null;
  const el = h('div', { class: 'support-banner' },
    h('span', { class: 'support-banner-ic' }, icon('heart', 18)),
    h('button', { class: 'support-banner-text', onClick: openPatreon },
      h('strong', { text: t('freeForever') }), h('small', { text: t('supportShort') })),
    h('button', { class: 'icon-btn', 'aria-label': t('later'), onClick: () => { const st = state(); st.dismissedBanner = Date.now(); save(st); el.remove(); } }, icon('close', 16)));
  return el;
}
