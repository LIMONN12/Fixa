// Извлечение абзацев из HTML/XHTML-документа. Используется только textContent —
// скрипты и обработчики из файлов никогда не выполняются и не попадают на страницу.

const BLOCK = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BLOCKQUOTE', 'LI', 'UL', 'OL', 'DL', 'DT', 'DD', 'PRE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TR', 'TD', 'TH', 'TBODY', 'THEAD', 'FIGURE', 'FIGCAPTION',
  'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'BODY', 'HR', 'ADDRESS', 'CENTER', 'POEM', 'STANZA',
]);
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'HEAD', 'IFRAME', 'OBJECT', 'BUTTON', 'FORM', 'SELECT', 'INPUT']);
const HEAD = /^H[1-6]$/;

const norm = (s) => s.replace(/[\s ​]+/g, ' ').trim();

/**
 * Возвращает [{text, heading:0|1..6}] в порядке документа (heading — уровень заголовка)
 * @param {Element} root
 * @param {{skipNav?: boolean}} opts
 */
export function extractBlocks(root, opts = {}) {
  const out = [];
  let buf = '';
  const emit = (heading) => {
    const t = norm(buf);
    buf = '';
    if (t) out.push({ text: t, heading });
  };
  const walk = (node) => {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 || n.nodeType === 4) { buf += n.nodeValue; continue; }
      if (n.nodeType !== 1) continue;
      const tag = (n.localName || n.nodeName).toUpperCase();
      if (SKIP.has(tag)) continue;
      if (opts.skipNav && (tag === 'NAV' || tag === 'FOOTER' || tag === 'ASIDE' || tag === 'HEADER')) continue;
      if (tag === 'BR') { buf += ' '; continue; }
      if (BLOCK.has(tag)) {
        emit(0);
        walk(n);
        emit(HEAD.test(tag) ? Number(tag[1]) : 0);
      } else {
        walk(n);
      }
    }
  };
  walk(root);
  emit(0);
  return out;
}

/** Группирует блоки в главы: новая глава начинается с заголовка h1/h2 */
export function blocksToChapters(blocks, fallbackTitle, maxLevel = 2) {
  const chapters = [];
  let cur = null;
  for (const b of blocks) {
    const isChapter = b.heading > 0 && b.heading <= maxLevel;
    if (isChapter) {
      if (cur && cur.paras.length === 0) { cur.title = (cur.title + ' · ' + b.text).slice(0, 140); continue; }
      cur = { title: b.text.slice(0, 140), paras: [] };
      chapters.push(cur);
      continue;
    }
    if (!cur) { cur = { title: fallbackTitle, paras: [] }; chapters.push(cur); }
    cur.paras.push(b.text);
  }
  return chapters.filter((c) => c.paras.length > 0);
}

export function parseXml(text, type = 'application/xml') {
  const doc = new DOMParser().parseFromString(text, type);
  if (doc.getElementsByTagName('parsererror').length) return null;
  return doc;
}

export function parseHtml(text) {
  return new DOMParser().parseFromString(text, 'text/html');
}

/** Первый элемент с данным localName (без учёта namespace) */
export function byLocal(root, name) {
  return root.getElementsByTagNameNS('*', name)[0] || root.getElementsByTagName(name)[0] || null;
}

export function allByLocal(root, name) {
  const a = root.getElementsByTagNameNS('*', name);
  return a.length ? [...a] : [...root.getElementsByTagName(name)];
}
