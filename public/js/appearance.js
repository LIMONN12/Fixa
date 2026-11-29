import { h, icon, sheet, haptic } from './ui.js';
import { t } from './i18n.js';
import { bionicFragment } from './bionic.js';
import { settings, setSetting, onSettings, THEMES, FONTS, effectiveTheme, effectiveFont } from './settings.js';
import { isPro } from './license.js';

function slider(label, key, min, max, step, low, high) {
  const input = h('input', { type: 'range', min, max, step, value: settings[key], 'aria-label': label,
    onInput: (e) => setSetting(key, Number(e.target.value)) });
  return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }),
    h('div', { class: 'slider-row' }, h('small', { text: low }), input, h('small', { text: high })));
}

export function appearanceSheet(ctx) {
  const preview = h('p', { class: 'preview' });
  const paint = () => {
    preview.replaceChildren(bionicFragment(t('sample'), settings.fixation, settings.bionic));
    preview.style.fontSize = settings.fontSize + 'px';
    preview.style.lineHeight = settings.lineHeight;
    preview.style.fontFamily = FONTS[effectiveFont(isPro())].css;
    toggle.checked = settings.bionic;
    fontRow.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('selected', b.dataset.k === effectiveFont(isPro())));
    themeRow.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('selected', b.dataset.k === effectiveTheme(isPro())));
  };

  const toggle = h('input', { type: 'checkbox', role: 'switch', checked: settings.bionic, onChange: (e) => { setSetting('bionic', e.target.checked); haptic(); } });

  const pick = (kind, key, item) => {
    if (item.pro && !isPro()) { s.close(); setTimeout(() => ctx.paywall({ feature: t('fontsThemes') }), 200); return; }
    setSetting(kind, key);
    haptic();
  };

  const fontRow = h('div', { class: 'chips' }, Object.entries(FONTS).map(([k, f]) =>
    h('button', { class: 'choice', dataset: { k }, onClick: () => pick('font', k, f) },
      h('span', { class: 'choice-aa', style: { fontFamily: f.css }, text: 'Aa' }),
      h('small', { text: f.label }), f.pro && !isPro() ? h('span', { class: 'lock' }, icon('lock', 11)) : null)));

  const themeRow = h('div', { class: 'chips' }, Object.entries(THEMES).map(([k, th]) =>
    h('button', { class: 'choice', dataset: { k }, onClick: () => pick('theme', k, th) },
      h('span', { class: 'swatch swatch-' + k, text: 'A' }),
      h('small', { text: th.label }), th.pro && !isPro() ? h('span', { class: 'lock' }, icon('lock', 11)) : null)));

  const body = h('div', { class: 'appearance' },
    h('h3', { class: 'sheet-title', text: t('appearance') }),
    preview,
    h('label', { class: 'switch-row' }, h('span', { text: t('bionic') }), toggle),
    slider(t('fixation'), 'fixation', 0.2, 0.7, 0.01, t('light'), t('strong')),
    slider(t('fade'), 'dimRest', 0, 0.6, 0.01, t('none'), t('soft')),
    slider(t('textSize'), 'fontSize', 14, 32, 1, 'A', 'A'),
    slider(t('lineSpacing'), 'lineHeight', 1.3, 2.3, 0.05, t('tight'), t('airy')),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('font') }), fontRow),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('theme') }), themeRow));

  const off = onSettings(paint);
  const s = sheet(body, { tall: true, label: t('appearance'), onClose: off });
  paint();
  return s;
}
