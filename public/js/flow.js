import { h, icon, haptic } from './ui.js';
import { t, nf } from './i18n.js';
import { orpIndex } from './bionic.js';
import { settings, setSetting, FONTS, effectiveFont } from './settings.js';
import { isPro } from './license.js';

/** Flow-режим (RSVP): слова по одному, буква фокуса всегда в центре */
export function openFlow(words, onClose) {
  if (!words.length) return;
  let i = 0, playing = false, timer = null;

  const left = h('span', { class: 'fl-left' });
  const pivot = h('span', { class: 'fl-pivot' });
  const right = h('span', { class: 'fl-right' });
  const word = h('div', { class: 'fl-word', style: { fontFamily: FONTS[effectiveFont(isPro())].css } }, left, pivot, right);
  const stage = h('div', { class: 'fl-stage', onClick: toggle }, h('div', { class: 'fl-tick' }), word, h('div', { class: 'fl-tick' }));
  const timeEl = h('span', { class: 'fl-time' });
  const playBtn = h('button', { class: 'fl-play', 'aria-label': 'Play', onClick: toggle }, icon('play', 30));
  const progress = h('input', { type: 'range', min: 0, max: Math.max(0, words.length - 1), value: 0, class: 'fl-progress', 'aria-label': 'Position', onInput: (e) => { i = Number(e.target.value); show(); } });
  const wpmLabel = h('span', { class: 'fl-wpm' });
  const wpm = h('input', { type: 'range', min: 150, max: 900, step: 25, value: settings.wpm, 'aria-label': 'WPM', onInput: (e) => { setSetting('wpm', Number(e.target.value)); show(); } });

  const el = h('div', { class: 'flow', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('flow') },
    h('div', { class: 'fl-top' },
      h('button', { class: 'icon-btn round', 'aria-label': t('back'), onClick: close }, icon('close')), timeEl),
    stage,
    h('div', { class: 'fl-panel' },
      progress,
      h('div', { class: 'fl-controls' },
        h('button', { class: 'icon-btn', 'aria-label': '-10', onClick: () => step(-10) }, icon('rewind')),
        playBtn,
        h('button', { class: 'icon-btn', 'aria-label': '+10', onClick: () => step(10) }, icon('forward'))),
      wpmLabel, wpm));
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));

  function show() {
    const w = words[i] || '';
    const chars = Array.from(w);
    const o = Math.min(orpIndex(chars.length), Math.max(0, chars.length - 1));
    left.textContent = chars.slice(0, o).join('');
    pivot.textContent = chars[o] || '';
    right.textContent = chars.slice(o + 1).join('');
    progress.value = i;
    const mins = (words.length - i) / settings.wpm;
    timeEl.textContent = mins < 1 ? '<1 min' : t('minLeft', { n: nf(Math.ceil(mins)) });
    wpmLabel.textContent = t('wpm', { n: settings.wpm });
  }

  function delay(w) {
    let d = 60000 / settings.wpm;
    if (/[.!?…]["»”)]?$/.test(w)) d *= 2.2;
    else if (/[,;:—–]$/.test(w)) d *= 1.5;
    if (w.length > 9) d *= 1.3;
    return d;
  }

  function tick() {
    if (!playing) return;
    if (i >= words.length - 1) { setPlaying(false); return; }
    timer = setTimeout(() => { i++; show(); tick(); }, delay(words[i]));
  }

  function setPlaying(v) {
    playing = v;
    clearTimeout(timer);
    playBtn.replaceChildren(icon(v ? 'pause' : 'play', 30));
    playBtn.setAttribute('aria-label', v ? 'Pause' : 'Play');
    if (v) tick();
  }

  function toggle() { haptic(); setPlaying(!playing); }
  function step(n) { i = Math.min(Math.max(0, i + n), words.length - 1); show(); }

  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === ' ') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft') step(-10);
    else if (e.key === 'ArrowRight') step(10);
  };
  document.addEventListener('keydown', onKey);

  function close() {
    setPlaying(false);
    document.removeEventListener('keydown', onKey);
    el.classList.remove('open');
    setTimeout(() => el.remove(), 200);
    onClose?.(i);
  }

  show();
  return { close };
}
