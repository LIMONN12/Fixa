import { openZip, ZipError } from './zip.js';
import { parseXml, parseHtml, extractBlocks, byLocal, allByLocal } from './extract.js';
import { subjectGenre, yearOf, langOf, seriesNo } from './meta.js';

function resolvePath(base, href) {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0]);
  if (clean.startsWith('/')) return clean.slice(1);
  const parts = (base ? base.split('/') : []);
  for (const seg of clean.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export async function parseEpub(buffer, fallbackTitle) {
  let zip;
  try { zip = await openZip(buffer); } catch (e) { throw e instanceof ZipError ? e : new ZipError('Corrupted EPUB'); }

  const container = parseXml(await zip.text('META-INF/container.xml') || '');
  const opfPath = container && byLocal(container, 'rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new ZipError('Not a valid EPUB');
  const opf = parseXml(await zip.text(opfPath) || '');
  if (!opf) throw new ZipError('Not a valid EPUB');
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

  // DRM: зашифрованные главы (обфускация шрифтов — допустима)
  const enc = await zip.text('META-INF/encryption.xml');
  if (enc) {
    const encDoc = parseXml(enc);
    const refs = encDoc ? allByLocal(encDoc, 'CipherReference').map((r) => r.getAttribute('URI') || '') : [];
    if (refs.some((u) => /\.(x?html?|xml)$/i.test(u))) throw new ZipError('DRM');
  }
  if (zip.has('META-INF/rights.xml')) throw new ZipError('DRM');

  const title = byLocal(opf, 'title')?.textContent.trim() || fallbackTitle;
  const author = allByLocal(opf, 'creator').map((c) => c.textContent.trim()).filter(Boolean).slice(0, 3).join(', ');

  const manifest = new Map();
  for (const item of allByLocal(opf, 'item')) {
    manifest.set(item.getAttribute('id'), { id: item.getAttribute('id') || '', href: item.getAttribute('href') || '', type: item.getAttribute('media-type') || '', props: item.getAttribute('properties') || '' });
  }
  const spine = allByLocal(opf, 'itemref')
    .filter((r) => r.getAttribute('linear') !== 'no')
    .map((r) => manifest.get(r.getAttribute('idref')))
    .filter((m) => m && /html|xml/i.test(m.type));

  // Названия глав из оглавления (EPUB3 nav или EPUB2 NCX)
  const tocTitles = await readToc(zip, opf, manifest, base);

  const chapters = [];
  let n = 0;
  for (const item of spine) {
    const path = resolvePath(base, item.href);
    const src = await zip.text(path);
    if (!src) continue;
    const doc = parseXml(src, 'application/xhtml+xml') || parseHtml(src);
    const body = byLocal(doc, 'body') || doc.documentElement;
    const blocks = extractBlocks(body);
    if (!blocks.length) continue;
    n++;
    // Одна глава = один файл спайна. Название — из оглавления или первого заголовка.
    let chTitle = tocTitles.get(path);
    const paras = [];
    for (const b of blocks) {
      if (!chTitle && b.heading && paras.length === 0) { chTitle = b.text.slice(0, 140); continue; }
      if (chTitle && b.heading && paras.length === 0 && b.text === chTitle) continue;
      paras.push(b.text);
    }
    if (paras.length) chapters.push({ title: chTitle || String(n), paras });
  }
  const cover = await readCover(zip, opf, manifest, base).catch(() => null);
  return { title, author, chapters, cover, ...readMeta(opf) };
}

/**
 * Жанр (dc:subject), серия (calibre:series или EPUB3 belongs-to-collection), язык и год.
 * Год берём только если он помечен как год создания или первой публикации: обычно dc:date — дата этого издания.
 */
function readMeta(opf) {
  const metas = allByLocal(opf, 'meta');
  const named = (n) => metas.find((m) => m.getAttribute('name') === n)?.getAttribute('content') || '';
  let series = named('calibre:series'), no = named('calibre:series_index');
  if (!series) {
    const col = metas.find((m) => m.getAttribute('property') === 'belongs-to-collection');
    if (col) {
      series = col.textContent;
      const id = col.getAttribute('id');
      no = metas.find((m) => id && m.getAttribute('refines') === '#' + id && m.getAttribute('property') === 'group-position')?.textContent || '';
    }
  }
  const dates = allByLocal(opf, 'date');
  const original = dates.find((d) => /original|creation|created/i.test(d.getAttribute('opf:event') || d.getAttribute('event') || ''));
  const origMeta = metas.find((m) => /original-publication|dcterms:created/i.test(m.getAttribute('property') || ''));
  return {
    genre: subjectGenre(allByLocal(opf, 'subject').map((s) => s.textContent)),
    series: String(series || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    seriesNo: seriesNo(no),
    year: yearOf(original?.textContent || origMeta?.textContent || ''),
    lang: langOf(byLocal(opf, 'language')?.textContent),
  };
}

async function readToc(zip, opf, manifest, base) {
  const map = new Map();
  try {
    let navItem = null, ncxItem = null;
    for (const item of allByLocal(opf, 'item')) {
      const props = item.getAttribute('properties') || '';
      if (/\bnav\b/.test(props)) navItem = item.getAttribute('href');
      if ((item.getAttribute('media-type') || '').includes('dtbncx')) ncxItem = item.getAttribute('href');
    }
    if (navItem) {
      const navPath = resolvePath(base, navItem);
      const navBase = navPath.includes('/') ? navPath.slice(0, navPath.lastIndexOf('/')) : '';
      const doc = parseXml(await zip.text(navPath) || '', 'application/xhtml+xml');
      if (doc) for (const a of allByLocal(doc, 'a')) {
        const href = a.getAttribute('href');
        const p = href && resolvePath(navBase, href);
        if (p && !map.has(p)) map.set(p, a.textContent.trim().slice(0, 140));
      }
    } else if (ncxItem) {
      const ncxPath = resolvePath(base, ncxItem);
      const ncxBase = ncxPath.includes('/') ? ncxPath.slice(0, ncxPath.lastIndexOf('/')) : '';
      const doc = parseXml(await zip.text(ncxPath) || '');
      if (doc) for (const np of allByLocal(doc, 'navPoint')) {
        const label = byLocal(np, 'text')?.textContent.trim();
        const src = byLocal(np, 'content')?.getAttribute('src');
        const p = src && resolvePath(ncxBase, src);
        if (p && label && !map.has(p)) map.set(p, label.slice(0, 140));
      }
    }
  } catch {}
  return map;
}

/** Обложка EPUB: properties="cover-image" (EPUB3), <meta name="cover"> (EPUB2) или страница обложки */
async function readCover(zip, opf, manifest, base) {
  const items = [...manifest.values()];
  let item = items.find((m) => /\bcover-image\b/.test(m.props));
  if (!item) {
    const meta = allByLocal(opf, 'meta').find((m) => (m.getAttribute('name') || '').toLowerCase() === 'cover');
    const id = meta?.getAttribute('content');
    if (id && manifest.get(id)?.type.startsWith('image/')) item = manifest.get(id);
  }
  if (!item) item = items.find((m) => m.type.startsWith('image/') && /cover/i.test(m.id + ' ' + m.href));
  let path = item ? resolvePath(base, item.href) : null;
  let type = item?.type;
  if (!path) {
    // Страница обложки из <guide> или первый файл спайна с одной картинкой
    const ref = allByLocal(opf, 'reference').find((r) => (r.getAttribute('type') || '').toLowerCase() === 'cover');
    const pagePath = ref ? resolvePath(base, ref.getAttribute('href') || '') : null;
    if (pagePath) {
      const pageBase = pagePath.includes('/') ? pagePath.slice(0, pagePath.lastIndexOf('/')) : '';
      const doc = parseXml(await zip.text(pagePath) || '', 'application/xhtml+xml') || parseHtml(await zip.text(pagePath) || '');
      const img = doc && (byLocal(doc, 'img') || byLocal(doc, 'image'));
      const src = img && (img.getAttribute('src') || img.getAttribute('xlink:href') || img.getAttribute('href') || img.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
      if (src) { path = resolvePath(pageBase, src); type = /\.png$/i.test(src) ? 'image/png' : /\.svg$/i.test(src) ? 'image/svg+xml' : /\.gif$/i.test(src) ? 'image/gif' : /\.webp$/i.test(src) ? 'image/webp' : 'image/jpeg'; }
    }
  }
  if (!path || !zip.has(path)) return null;
  const bytes = await zip.read(path);
  return bytes && bytes.length < 15 * 1024 * 1024 ? { bytes, type: type || 'image/jpeg' } : null;
}
