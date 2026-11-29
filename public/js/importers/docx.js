import { openZip, ZipError } from './zip.js';
import { parseXml, byLocal, allByLocal } from './extract.js';

export async function parseDocx(buffer, fallbackTitle) {
  const zip = await openZip(buffer);
  const xml = await zip.text('word/document.xml');
  if (!xml) throw new ZipError('Not a Word document');
  const doc = parseXml(xml);
  if (!doc) throw new ZipError('Corrupted document');

  let title = fallbackTitle;
  const core = await zip.text('docProps/core.xml');
  if (core) {
    const c = parseXml(core);
    const ct = c && byLocal(c, 'title')?.textContent.trim();
    if (ct) title = ct;
  }

  const chapters = [];
  let cur = null;
  for (const p of allByLocal(doc, 'p')) {
    let text = '';
    const walk = (el) => {
      for (const n of el.children) {
        const tag = n.localName;
        if (tag === 't') text += n.textContent;
        else if (tag === 'tab') text += ' ';
        else if (tag === 'br' || tag === 'cr') text += ' ';
        else if (tag === 'p') continue; // вложенные абзацы (в текстовых полях) обрабатываются отдельно
        else if (tag === 'delText' || tag === 'instrText') continue;
        else walk(n);
      }
    };
    walk(p);
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const style = byLocal(p, 'pStyle')?.getAttribute('w:val') || byLocal(p, 'pStyle')?.getAttributeNS('*', 'val') || '';
    const isHeading = /^(heading|title|заголовок)\s*1?$/i.test(style) || /^Heading1$/i.test(style);
    if (isHeading) {
      if (cur && !cur.paras.length) cur.title += ' · ' + text;
      else { cur = { title: text.slice(0, 140), paras: [] }; chapters.push(cur); }
      continue;
    }
    if (!cur) { cur = { title, paras: [] }; chapters.push(cur); }
    cur.paras.push(text);
  }
  let cover = null;
  for (const name of ['docProps/thumbnail.jpeg', 'docProps/thumbnail.jpg', 'docProps/thumbnail.png']) {
    if (zip.has(name)) { cover = { bytes: await zip.read(name), type: name.endsWith('png') ? 'image/png' : 'image/jpeg' }; break; }
  }
  return { title, author: '', chapters: chapters.filter((c) => c.paras.length), cover };
}
