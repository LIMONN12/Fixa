import { decodeText, ZipError } from './zip.js';
import { parseHtml, extractBlocks, blocksToChapters } from './extract.js';
import { toParagraphs } from '../bionic.js';

export const MAX_FILE_MB = 100;
export const ACCEPT = '.epub,.fb2,.zip,.pdf,.docx,.txt,.md,.markdown,.html,.htm,.xhtml,text/plain,application/epub+zip,application/pdf';

export class ImportError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/**
 * Файл → { title, author, source, chapters:[{title, paras}] }
 */
export async function importFile(file, onProgress) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new ImportError('tooBig');
  const name = file.name || 'file';
  const base = name.replace(/\.(fb2\.zip|[a-z0-9]+)$/i, '').replace(/[_]+/g, ' ').trim() || name;
  const ext = (/\.fb2\.zip$/i.test(name) ? 'fb2.zip' : (name.split('.').pop() || '')).toLowerCase();
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  let res;
  try {
    if (ext === 'epub' || file.type === 'application/epub+zip') {
      res = await (await import('./epub.js')).parseEpub(buf, base);
      res.source = 'epub';
    } else if (ext === 'fb2') {
      res = (await import('./fb2.js')).parseFb2(bytes, base);
      res.source = 'fb2';
    } else if (ext === 'fb2.zip' || ext === 'zip') {
      res = await (await import('./fb2.js')).parseFb2Zip(buf, base);
      res.source = 'fb2';
    } else if (ext === 'pdf' || file.type === 'application/pdf') {
      res = await (await import('./pdf.js')).parsePdf(buf, base, onProgress);
      res.source = 'pdf';
    } else if (ext === 'docx') {
      res = await (await import('./docx.js')).parseDocx(buf, base);
      res.source = 'docx';
    } else if (ext === 'html' || ext === 'htm' || ext === 'xhtml') {
      res = htmlToBook(decodeText(bytes), base);
      res.source = 'file';
    } else if (ext === 'txt' || ext === 'md' || ext === 'markdown' || file.type.startsWith('text/')) {
      let text = decodeText(bytes);
      if (ext === 'md' || ext === 'markdown') text = stripMarkdown(text);
      res = textToBook(text, base);
      res.source = 'file';
    } else {
      throw new ImportError('unsupported');
    }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    if (e?.message === 'DRM' || e?.message === 'ENCRYPTED') throw new ImportError('drm');
    if (e?.message === 'Archive is too large') throw new ImportError('tooBig');
    console.warn('Import failed', e);
    throw new ImportError(e instanceof ZipError ? 'emptyFile' : 'emptyFile');
  }
  if (!res.chapters?.length || !res.chapters.some((c) => c.paras.length)) throw new ImportError('emptyFile');
  return sanitizeBook(res);
}

export function textToBook(text, title) {
  const paras = toParagraphs(text);
  // Длинные тексты делим на главы по ~150 абзацев
  const chapters = [];
  const size = 150;
  for (let i = 0; i < paras.length; i += size) {
    chapters.push({ title: paras.length > size ? `${i / size + 1}` : title, paras: paras.slice(i, i + size) });
  }
  return { title, author: '', chapters };
}

export function htmlToBook(html, fallbackTitle) {
  const doc = parseHtml(html);
  const title = doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
    || doc.querySelector('h1')?.textContent.trim()
    || doc.title?.trim() || fallbackTitle;
  const root = pickMainContent(doc);
  const blocks = extractBlocks(root, { skipNav: true })
    .filter((b) => b.heading || b.text.length > 30 || /[.!?…:]$/.test(b.text));
  const chapters = blocksToChapters(blocks, title, 1);
  return { title: title.slice(0, 200), author: doc.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() || '', chapters };
}

/** Упрощённый «режим чтения»: ищем элемент с наибольшим количеством текста в <p> */
function pickMainContent(doc) {
  const direct = doc.querySelector('article') || doc.querySelector('main') || doc.querySelector('[role="main"]');
  if (direct && direct.textContent.length > 500) return direct;
  let best = doc.body || doc.documentElement, bestScore = 0;
  const scores = new Map();
  for (const p of doc.querySelectorAll('p')) {
    const len = p.textContent.trim().length;
    if (len < 40) continue;
    for (let el = p.parentElement, depth = 0; el && depth < 3; el = el.parentElement, depth++) {
      const s = (scores.get(el) || 0) + len / (depth + 1);
      scores.set(el, s);
      if (s > bestScore) { bestScore = s; best = el; }
    }
  }
  return best;
}

function stripMarkdown(s) {
  return s
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '\n')
    .replace(/^\s*[-*+]\s+/gm, '— ')
    .replace(/(\*\*|__|\*|_|`)/g, '');
}

/** Ограничиваем длины, чтобы испорченный файл не «подвесил» интерфейс */
function sanitizeBook(b) {
  const clip = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, n);
  return {
    title: clip(b.title, 200) || 'Untitled',
    author: clip(b.author, 200),
    source: b.source,
    cover: b.cover || null,
    genre: typeof b.genre === 'string' ? clip(b.genre, 20) : '',
    series: clip(b.series, 200),
    seriesNo: Number.isFinite(b.seriesNo) && b.seriesNo > 0 && b.seriesNo < 10000 ? b.seriesNo : 0,
    year: Number.isInteger(b.year) && b.year > 0 && b.year <= 2100 ? b.year : 0,
    lang: typeof b.lang === 'string' && /^[a-z]{2}$/.test(b.lang) ? b.lang : '',
    chapters: b.chapters.slice(0, 5000).map((c) => ({
      title: clip(c.title, 160),
      paras: c.paras.map((p) => clip(p, 20000)).filter(Boolean),
    })).filter((c) => c.paras.length),
  };
}

export { sanitizeBook };
