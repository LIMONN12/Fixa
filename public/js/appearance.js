import { h, icon, sheet, haptic } from './ui.js';
import { IS_ANDROID } from './install.js';
import { t } from './i18n.js';
import { bionicFragment } from './bionic.js';
import { settings, setSetting, onSettings, resetLook, THEMES, FONTS } from './settings.js';

/** Сегментированный переключатель */
function segmented(key, options, label) {
  const el = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    options.map(([value, text]) => h('button', { role: 'radio', dataset: { v: String(value) }, onClick: () => { setSetting(key, value); haptic(); } }, text)));
  el.sync = () => el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === String(settings[key]))));
  return el;
}

function slider(label, key, min, max, step, low, high, fmt) {
  const val = h('span', { class: 'field-val' });
  const input = h('input', { type: 'range', min, max, step, value: settings[key], 'aria-label': label, onInput: (e) => setSetting(key, Number(e.target.value)) });
  const el = h('div', { class: 'field' },
    h('div', { class: 'field-head' }, h('span', { class: 'field-label', text: label }), val),
    h('div', { class: 'slider-row' }, h('small', { text: low }), input, h('small', { text: high })));
  el.sync = () => { input.value = settings[key]; val.textContent = fmt ? fmt(settings[key]) : ''; };
  return el;
}

function toggle(label, key) {
  const input = h('input', { type: 'checkbox', role: 'switch', onChange: (e) => { setSetting(key, e.target.checked); haptic(); } });
  const el = h('label', { class: 'switch-row' }, h('span', { text: label }), input);
  el.sync = () => { input.checked = settings[key]; };
  return el;
}

const group = (title, ...children) => h('section', { class: 'ap-group' }, h('h4', { class: 'ap-title', text: title }), ...children);

export function appearanceSheet() {
  const inReader = !!document.querySelector('.reader-view');
  const preview = h('p', { class: 'preview rd-text', hidden: inReader });

  // Перелистывание
  const turn = segmented('pageTurn', [['slide', t('turnSlide')], ['curl', t('turnCurl')], ['scroll', t('turnScroll')]], t('pageTurn'));

  // Фон
  const themes = h('div', { class: 'swatches' }, Object.entries(THEMES).map(([k, th]) =>
    h('button', { class: 'swatch-btn', dataset: { k }, 'aria-label': th.label, onClick: () => { setSetting('theme', k); haptic(); } },
      k === 'auto'
        ? h('span', { class: 'swatch swatch-auto' }, h('span', { class: 'swatch-auto-text', text: 'Aa' }))
        : h('span', { class: 'swatch swatch-' + k, style: th.bg ? { background: th.bg, color: `rgb(${th.fg})` } : null, text: 'Aa' }),
      h('small', { text: th.label }))));
  const bright = slider(t('brightness'), 'brightness', 0.4, 1, 0.01, '☾', '☀', (v) => Math.round(v * 100) + '%');

  // Шрифт
  const fonts = h('div', { class: 'font-grid' }, Object.entries(FONTS).filter(([, f]) => !(IS_ANDROID && f.appleOnly)).map(([k, f]) =>
    h('button', { class: 'font-btn', dataset: { k }, onClick: () => { setSetting('font', k); haptic(); } },
      h('span', { class: 'font-aa', style: { fontFamily: f.css }, text: 'Aa' }), h('small', { text: IS_ANDROID && f.android ? f.android : f.label }))));
  const sizeVal = h('span', { class: 'size-val' });
  const size = h('div', { class: 'stepper' },
    h('button', { 'aria-label': 'A−', onClick: () => setSetting('fontSize', Math.max(13, settings.fontSize - 1)) }, h('span', { class: 'a-small', text: 'A' })),
    sizeVal,
    h('button', { 'aria-label': 'A+', onClick: () => setSetting('fontSize', Math.min(34, settings.fontSize + 1)) }, h('span', { class: 'a-big', text: 'A' })));
  size.sync = () => { sizeVal.textContent = settings.fontSize + ' pt'; };
  const weight = segmented('weight', [[600, t('wMedium')], [700, t('wBold')], [800, t('wHeavy')]], t('anchorWeight'));

  // Выделение
  const bionic = toggle(t('bionic'), 'bionic');
  const fix = slider(t('fixation'), 'fixation', 0.2, 0.7, 0.01, t('light'), t('strong'), (v) => Math.round(v * 100) + '%');
  const fade = slider(t('fade'), 'dimRest', 0, 0.6, 0.01, t('none'), t('soft'), (v) => Math.round(v * 100) + '%');

  // Макет
  const margins = segmented('margins', [['narrow', t('narrow')], ['normal', t('normal')], ['wide', t('wide')]], t('margins'));
  const align = segmented('align', [['left', t('alignLeft')], ['justify', t('alignJustify')]], t('align'));
  const lh = slider(t('lineSpacing'), 'lineHeight', 1.2, 2.3, 0.05, t('tight'), t('airy'), (v) => v.toFixed(2));
  const ps = slider(t('paraSpacing'), 'paraSpacing', 0, 2, 0.05, t('none'), t('airy'), (v) => v.toFixed(1));
  const ls = slider(t('letterSpacing'), 'letterSpacing', -0.03, 0.12, 0.005, '−', '+', (v) => (v >= 0 ? '+' : '') + Math.round(v * 1000) / 10 + '%');
  const ws = slider(t('wordSpacing'), 'wordSpacing', 0, 0.5, 0.02, '−', '+', (v) => '+' + Math.round(v * 100) + '%');
  const hyph = toggle(t('hyphens'), 'hyphens');

  const syncers = [turn, bright, size, weight, bionic, fix, fade, margins, align, lh, ps, ls, ws, hyph];
  const paint = () => {
    preview.replaceChildren(bionicFragment(t('sample'), settings.fixation, settings.bionic));
    syncers.forEach((s) => s.sync());
    themes.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('selected', b.dataset.k === settings.theme));
    fonts.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('selected', b.dataset.k === settings.font));
    fix.classList.toggle('disabled', !settings.bionic);
    fade.classList.toggle('disabled', !settings.bionic);
    weight.classList.toggle('disabled', !settings.bionic);
  };

  const body = h('div', { class: 'appearance' },
    h('h3', { class: 'sheet-title', text: t('appearance') }),
    preview,
    group(t('pageTurn'), turn),
    group(t('background'), themes, bright),
    group(t('font'), fonts, size),
    group(t('bionic'), bionic, fix, fade, h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('anchorWeight') }), weight)),
    group(t('layout'),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('margins') }), margins),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('align') }), align),
      lh, ps, ls, ws, hyph),
    h('button', { class: 'btn ghost reset', onClick: () => { resetLook(); haptic(); } }, icon('reset', 18), t('resetLook')));

  const off = onSettings(paint);
  const s = sheet(body, { tall: !inReader, peek: inReader, label: t('appearance'), onClose: off });
  paint();
  return s;
}
