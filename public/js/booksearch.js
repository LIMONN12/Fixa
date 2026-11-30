// Поиск по тексту книги: без учёта регистра и разницы «ё/е», совпадения — в порядке чтения.
// Текст не покидает устройство: ищем прямо по абзацам, которые уже лежат в памяти читалки.
const INV = /[­​-‍⁠﻿]/;
const INV_G = /[­​-‍⁠﻿]/g;
export const MAX_HITS = 300;

/** «Свёртка» той же длины, что и исходная строка: нижний регистр, ё → е, любой пробел → обычный */
export function fold(s) {
  let l = s.toLowerCase();
  if (l.length !== s.length) {
    // Редкие буквы меняют длину при смене регистра (İ) — тогда по одному символу, чтобы позиции совпадали
    l = '';
    for (let i = 0; i < s.length; i++) { const c = s[i].toLowerCase(); l += c.length === 1 ? c : s[i]; }
  }
  return l.replace(/ё/g, 'е').replace(/\s/g, ' ');
}

export const cleanPara = (text) => (INV.test(text) ? text.replace(INV_G, '') : text);
export const foldQuery = (q) => fold(String(q || '').trim().replace(/\s+/g, ' '));

// Свёрнутые абзацы считаются один раз на книгу (при первом поиске)
const cache = new WeakMap();
function folded(chapters) {
  let f = cache.get(chapters);
  if (!f) { f = chapters.map((c) => c.paras.map((p) => fold(cleanPara(p)))); cache.set(chapters, f); }
  return f;
}
/** Есть ли запрос в абзаце — быстрая проверка перед подсветкой */
export const paraHas = (chapters, ch, p, q) => !!folded(chapters)[ch]?.[p]?.includes(q);

/**
 * Все совпадения в книге. Возвращает null, если запрос короче двух символов.
 * hit: { ch, p, i — позиция в абзаце, n — номер совпадения внутри абзаца }
 */
export function searchBook(chapters, query, max = MAX_HITS) {
  const q = foldQuery(query);
  if (q.length < 2) return null;
  const f = folded(chapters);
  const hits = [];
  let total = 0;
  for (let ci = 0; ci < f.length; ci++) {
    const paras = f[ci];
    for (let pi = 0; pi < paras.length; pi++) {
      const text = paras[pi];
      let from = 0, n = 0, i;
      while ((i = text.indexOf(q, from)) >= 0) {
        total++;
        if (hits.length < max) hits.push({ ch: ci, p: pi, i, n });
        n++;
        from = i + q.length;
      }
    }
  }
  return { q, hits, total };
}

/** Кусочек текста вокруг совпадения: { before, match, after } — по целым словам, с многоточиями */
export function snippet(chapters, hit, qLen, around = 46) {
  const text = cleanPara(chapters[hit.ch].paras[hit.p]);
  let a = Math.max(0, hit.i - around), b = Math.min(text.length, hit.i + qLen + around * 2);
  if (a > 0) { const sp = text.indexOf(' ', a); if (sp >= 0 && sp < hit.i) a = sp + 1; }
  if (b < text.length) { const sp = text.lastIndexOf(' ', b); if (sp > hit.i + qLen) b = sp; }
  return {
    before: (a > 0 ? '…' : '') + text.slice(a, hit.i),
    match: text.slice(hit.i, hit.i + qLen),
    after: text.slice(hit.i + qLen, b) + (b < text.length ? '…' : ''),
  };
}

/**
 * Совпадения внутри отрисованного абзаца в виде Range — для подсветки без изменения разметки.
 * Текст абзаца разбит на много узлов (жирные начала слов), поэтому собираем его и помним,
 * какому узлу и смещению соответствует каждая позиция.
 */
export function rangesIn(el, q) {
  const parts = [];
  let joined = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.data;
    if (!raw) continue;
    let map = null, text = raw;
    if (INV.test(raw)) {
      // Невидимые символы (мягкие переносы) в поиске не участвуют — запоминаем настоящие смещения
      map = []; text = '';
      for (let i = 0; i < raw.length; i++) if (!INV.test(raw[i])) { map.push(i); text += raw[i]; }
    }
    if (!text) continue;
    parts.push({ node, start: joined.length, len: text.length, map });
    joined += fold(text);
  }
  const out = [];
  if (!parts.length) return out;
  const locate = (pos, end) => {
    // end: позиция «после последнего символа» принадлежит узлу, где этот символ лежит
    let lo = 0, hi = parts.length - 1, k = 0;
    const at = end ? pos - 1 : pos;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (parts[mid].start <= at) { k = mid; lo = mid + 1; } else hi = mid - 1; }
    const part = parts[k];
    const local = at - part.start;
    const off = part.map ? part.map[local] : local;
    return [part.node, end ? off + 1 : off];
  };
  let from = 0, i;
  while ((i = joined.indexOf(q, from)) >= 0) {
    const r = document.createRange();
    r.setStart(...locate(i, false));
    r.setEnd(...locate(i + q.length, true));
    out.push(r);
    from = i + q.length;
  }
  return out;
}
