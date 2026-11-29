// Ядро: выделение начала слов. Работает только через DOM-узлы (никакого innerHTML) — XSS невозможен.

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const WORD_RE = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}]+)*/gu;

/** Сколько первых символов слова выделить */
export function boldCount(len, fixation) {
  if (len <= 0) return 0;
  if (len <= 3) return 1;
  return Math.max(1, Math.min(len - 1, Math.round(len * fixation)));
}

/** Разбивает строку на куски [{text, word:boolean}] */
export function tokenize(text) {
  const out = [];
  if (segmenter) {
    for (const s of segmenter.segment(text)) out.push({ text: s.segment, word: !!s.isWordLike });
    return out;
  }
  let last = 0;
  for (const m of text.matchAll(WORD_RE)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), word: false });
    out.push({ text: m[0], word: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), word: false });
  return out;
}

/** Возвращает DocumentFragment с <b> на началах слов */
export function bionicFragment(text, fixation, enabled = true) {
  const frag = document.createDocumentFragment();
  if (!enabled) { frag.append(text); return frag; }
  let buf = '';
  for (const tok of tokenize(text)) {
    if (!tok.word) { buf += tok.text; continue; }
    const chars = Array.from(tok.text); // корректно для эмодзи и составных символов
    const n = boldCount(chars.length, fixation);
    if (buf) { frag.append(buf); buf = ''; }
    const b = document.createElement('b');
    b.textContent = chars.slice(0, n).join('');
    frag.append(b);
    buf = chars.slice(n).join('');
  }
  if (buf) frag.append(buf);
  return frag;
}

/** Невидимые символы из книг: мягкий перенос, нулевые пробелы. В Flow они дают «дыры» внутри слова */
export const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;

/** Буква фокуса с учётом пунктуации: «Привет» → считаем только буквы */
export function orpOf(word) {
  const chars = Array.from(word);
  const isL = (c) => /[\p{L}\p{N}]/u.test(c);
  let first = chars.findIndex(isL);
  if (first < 0) return Math.floor((chars.length - 1) / 2);
  let last = chars.length - 1;
  while (last > first && !isL(chars[last])) last--;
  return Math.min(last, first + orpIndex(last - first + 1));
}

/** Склеивает отдельно стоящие знаки (тире, кавычки, многоточия) с соседними словами */
export function mergeTokens(words) {
  const out = [];
  let pending = '';
  for (const w of words) {
    const hasLetter = /[\p{L}\p{N}]/u.test(w);
    if (!hasLetter) {
      if (/^[«„“"(\[]+$/.test(w)) { pending += w; continue; }
      if (out.length) { out[out.length - 1] += ' ' + w; continue; }
      pending += w;
      continue;
    }
    out.push(pending + w);
    pending = '';
  }
  if (pending) { if (out.length) out[out.length - 1] += ' ' + pending; else out.push(pending); }
  return out;
}

/** Optimal Recognition Point для Flow-режима */
export function orpIndex(len) {
  if (len <= 1) return 0;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  if (len <= 13) return 3;
  return 4;
}

export function countWords(text) {
  let n = 0;
  for (const _ of text.matchAll(WORD_RE)) n++;
  return n;
}

export function splitWords(text) {
  return text.split(/\s+/).filter(Boolean);
}

/** Нормализует произвольный текст в массив абзацев */
export function toParagraphs(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}|\n(?=\s*[-–—•])|\n(?=[A-ZА-ЯЁІЇЄҐ0-9«"“])/u)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/[ \t ]{2,}/g, ' ').trim())
    .filter(Boolean);
}
