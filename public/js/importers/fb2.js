import { openZip, decodeText, ZipError } from './zip.js';
import { parseXml, byLocal, allByLocal } from './extract.js';

const PARA_TAGS = new Set(['p', 'v', 'subtitle', 'text-author']);
const norm = (s) => s.replace(/[\s ]+/g, ' ').trim();

export async function parseFb2Zip(buffer, fallbackTitle) {
  const zip = await openZip(buffer);
  const name = zip.names.find((n) => n.toLowerCase().endsWith('.fb2'));
  if (!name) throw new ZipError('No FB2 inside archive');
  return parseFb2(await zip.read(name), fallbackTitle);
}

export function parseFb2(bytes, fallbackTitle) {
  // Кодировка указана в XML-декларации (часто windows-1251)
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, 200));
  const enc = /encoding=["']([\w-]+)["']/i.exec(head)?.[1];
  const xml = decodeText(bytes, enc);
  const doc = parseXml(xml);
  if (!doc) throw new ZipError('Corrupted FB2');

  const ti = byLocal(doc, 'title-info');
  const title = (ti && byLocal(ti, 'book-title')?.textContent.trim()) || fallbackTitle;
  const authors = ti ? allByLocal(ti, 'author').map((a) =>
    ['first-name', 'middle-name', 'last-name'].map((f) => byLocal(a, f)?.textContent.trim()).filter(Boolean).join(' ')
  ).filter(Boolean) : [];

  const chapters = [];
  let cur = null;
  const ensure = () => { if (!cur) { cur = { title, paras: [] }; chapters.push(cur); } return cur; };

  const walk = (el) => {
    for (const child of el.children) {
      const tag = child.localName;
      if (tag === 'section') {
        const tEl = [...child.children].find((c) => c.localName === 'title');
        if (tEl) {
          const tText = norm([...tEl.children].map((c) => c.textContent).join('. ') || tEl.textContent);
          if (cur && cur.paras.length === 0) cur.title = (cur.title + ' · ' + tText).slice(0, 140);
          else { cur = { title: tText.slice(0, 140) || title, paras: [] }; chapters.push(cur); }
        }
        walk(child);
      } else if (tag === 'title' || tag === 'image' || tag === 'binary') {
        continue;
      } else if (PARA_TAGS.has(tag)) {
        const t = norm(child.textContent);
        if (t) ensure().paras.push(t);
      } else if (tag === 'empty-line') {
        continue;
      } else {
        walk(child); // epigraph, cite, poem, stanza, table…
      }
    }
  };

  for (const body of allByLocal(doc, 'body')) {
    const nameAttr = body.getAttribute('name');
    if (nameAttr === 'notes' || nameAttr === 'comments') continue;
    walk(body);
  }

  return { title, author: authors.slice(0, 3).join(', '), chapters: chapters.filter((c) => c.paras.length) };
}
