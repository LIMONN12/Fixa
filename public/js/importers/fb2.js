import { openZip, decodeText, ZipError } from './zip.js';
import { parseXml, byLocal, allByLocal } from './extract.js';
import { fb2Genre, yearOf, langOf, seriesNo } from './meta.js';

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

  return { title, author: authors.slice(0, 3).join(', '), chapters: chapters.filter((c) => c.paras.length), cover: readCover(doc, ti), ...readMeta(ti) };
}

/** Жанр, серия, год написания и язык из <title-info> (год издания из <publish-info> — не то: нужен год самой книги) */
function readMeta(ti) {
  if (!ti) return {};
  const direct = (name) => [...ti.children].filter((c) => c.localName === name);
  const seq = direct('sequence')[0];
  const date = direct('date')[0];
  return {
    genre: fb2Genre(direct('genre').map((g) => g.textContent)),
    series: norm(seq?.getAttribute('name') || '').slice(0, 200),
    seriesNo: seriesNo(seq?.getAttribute('number')),
    year: yearOf(date?.getAttribute('value') || date?.textContent),
    lang: langOf(direct('lang')[0]?.textContent),
  };
}

/** Обложка FB2: <coverpage><image l:href="#id"/> → <binary id="id"> в base64 */
function readCover(doc, ti) {
  try {
    const cp = ti && byLocal(ti, 'coverpage');
    const img = cp && byLocal(cp, 'image');
    if (!img) return null;
    let href = '';
    for (const a of img.attributes) if (a.localName === 'href') href = a.value;
    const id = href.replace(/^#/, '');
    if (!id) return null;
    const bin = allByLocal(doc, 'binary').find((b) => b.getAttribute('id') === id);
    if (!bin) return null;
    const b64 = bin.textContent.replace(/\s+/g, '');
    if (b64.length > 20 * 1024 * 1024) return null;
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { bytes, type: bin.getAttribute('content-type') || 'image/jpeg' };
  } catch { return null; }
}
