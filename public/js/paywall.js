import { h, icon, sheet, toast, haptic } from './ui.js';
import { t, lang } from './i18n.js';
import { bionicFragment } from './bionic.js';
import { CONFIG } from './config.js';
import { checkout, localizedPrices, paymentsConfigured, isPro } from './license.js';

let pricesCache = null;

export function openPaywall({ reason = 'generic', feature } = {}) {
  if (isPro()) return;
  const headline = reason === 'limit' ? t('pwHeadlineLimit') : feature ? t('pwHeadlineFeature', { f: feature }) : t('pwHeadlineGeneric');
  let plan = 'yearly';
  let busy = false;

  const demo = h('p', { class: 'pw-demo' });
  let fx = 0.25;
  const paintDemo = () => demo.replaceChildren(bionicFragment(t('pwDemo'), fx, true));
  paintDemo();
  const demoTimer = setInterval(() => { fx = fx < 0.4 ? 0.6 : 0.25; paintDemo(); }, 1400);

  const features = [
    ['book', 'fUnlimited', 'fUnlimitedSub'], ['play', 'fFlow', 'fFlowSub'], ['file', 'fBooks', 'fBooksSub'],
    ['link', 'fWeb', 'fWebSub'], ['textsize', 'fLook', 'fLookSub'],
  ].map(([ic, a, b]) => h('li', {}, h('span', { class: 'pw-ic' }, icon(ic, 20)),
    h('div', {}, h('strong', { text: t(a) }), h('small', { text: t(b) }))));

  const prices = { ...CONFIG.paddle.fallbackPrices, ...(pricesCache || {}) };
  const planDefs = [
    { key: 'yearly', name: t('yearly'), badge: t('bestValue'), sub: CONFIG.paddle.trialDays.yearly ? `${t('trialN', { n: CONFIG.paddle.trialDays.yearly })} · ${t('billedYearly')}` : t('billedYearly') },
    { key: 'monthly', name: t('monthly'), sub: t('billedMonthly') },
    { key: 'lifetime', name: t('lifetime'), badge: t('oneTime'), sub: t('payOnce') },
  ].filter((p) => !paymentsConfigured() || CONFIG.paddle.prices[p.key]);

  const priceEls = {};
  const cards = planDefs.map((p) => {
    priceEls[p.key] = h('span', { class: 'plan-price', text: prices[p.key] || '' });
    return h('button', { class: 'plan', role: 'radio', 'aria-checked': String(p.key === plan), dataset: { k: p.key }, onClick: () => select(p.key) },
      h('span', { class: 'plan-radio' }, icon('check', 16)),
      h('span', { class: 'plan-main' },
        h('span', { class: 'plan-name' }, p.name, p.badge ? h('em', { class: 'badge', text: p.badge }) : null),
        h('small', { text: p.sub })),
      priceEls[p.key]);
  });

  const cta = h('button', { class: 'btn primary big', onClick: buy });
  const legal = h('p', { class: 'pw-legal' });
  const status = h('p', { class: 'pw-status', role: 'status' });

  function select(k) {
    plan = k;
    haptic();
    cards.forEach((c) => c.setAttribute('aria-checked', String(c.dataset.k === k)));
    cta.textContent = k === 'lifetime' ? t('unlockForever') : (k === 'yearly' && CONFIG.paddle.trialDays.yearly ? t('startTrial') : t('continue'));
    legal.textContent = k === 'lifetime' ? t('legalOnce') : t('legalSub');
  }

  async function buy() {
    if (busy) return;
    if (!paymentsConfigured()) { status.textContent = t('checkoutUnavailable'); return; }
    busy = true; cta.disabled = true;
    try {
      await checkout(plan, {
        locale: lang,
        theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        onStatus: () => { status.textContent = t('thanks'); },
        onDone: (ok, txn, err) => {
          if (ok) { toast(t('restored')); s.close(); }
          else status.textContent = (err?.message || 'Error') + (txn ? ` (${txn})` : '');
        },
      });
    } catch (e) {
      status.textContent = e.message === 'not-configured' ? t('checkoutUnavailable') : (e.message || 'Error');
    } finally { busy = false; cta.disabled = false; }
  }

  const body = h('div', { class: 'paywall' },
    h('div', { class: 'pw-hero' }, h('div', { class: 'app-badge' }, icon('bolt', 34)),
      h('span', { class: 'eyebrow', text: 'Fixa Pro' }), h('h2', { text: headline }), demo),
    h('div', { class: 'plans', role: 'radiogroup' }, cards),
    h('div', { class: 'pw-footer' }, cta, status, legal),
    h('ul', { class: 'pw-features' }, features),
    h('div', { class: 'pw-footer' },
      h('div', { class: 'pw-links' },
        h('a', { href: CONFIG.termsUrl, target: '_blank', rel: 'noopener', text: t('terms') }),
        h('a', { href: CONFIG.privacyUrl, target: '_blank', rel: 'noopener', text: t('privacy') }),
        h('a', { href: '#/settings/restore', onClick: () => s.close(), text: t('restore') }))));

  const s = sheet(body, { tall: true, label: 'Fixa Pro', onClose: () => clearInterval(demoTimer) });
  select(plan);

  // Подгружаем локализованные цены (валюта страны покупателя)
  if (paymentsConfigured()) {
    localizedPrices().then((lp) => {
      if (!lp) return;
      pricesCache = lp;
      for (const [k, v] of Object.entries(lp)) if (priceEls[k] && v) priceEls[k].textContent = v;
    });
  }
  return s;
}
