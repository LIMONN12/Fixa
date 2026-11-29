// PDF через локальную копию pdf.js (без CDN). Только извлечение текста, без рендера и без eval.
let pdfjsP;
async function pdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('/vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      return m;
    });
  }
  return pdfjsP;
}

export class PdfError extends Error {}

export async function parsePdf(buffer, fallbackTitle, onProgress) {
  const lib = await pdfjs();
  let pdf, task;
  try {
    task = lib.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
      stopAtErrors: false,
    });
    pdf = await task.promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new PdfError('DRM');
    throw new PdfError('Corrupted PDF');
  }

  let title = fallbackTitle, author = '';
  try {
    const meta = await pdf.getMetadata();
    if (meta?.info?.Title && String(meta.info.Title).trim().length > 2) title = String(meta.info.Title).trim();
    if (meta?.info?.Author) author = String(meta.info.Author).trim();
  } catch {}

  // Обложка — первая страница, отрисованная в картинку
  let cover = null;
  try {
    const p1 = await pdf.getPage(1);
    const vp0 = p1.getViewport({ scale: 1 });
    const scale = Math.min(2, 480 / vp0.width);
    const vp = p1.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const c2d = canvas.getContext('2d');
    c2d.fillStyle = '#fff'; c2d.fillRect(0, 0, canvas.width, canvas.height);
    await p1.render({ canvasContext: c2d, viewport: vp, intent: 'display' }).promise;
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (blob) cover = { blob, type: 'image/jpeg' };
    p1.cleanup();
  } catch {}

  // Страницы → строки → абзацы
  const pageParas = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    let line = '';
    const lines = [];
    let lastY = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = it.transform?.[5];
      if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2 && line) { lines.push(line); line = ''; }
      line += it.str;
      if (it.hasEOL) { lines.push(line); line = ''; lastY = null; } else if (y !== undefined) lastY = y;
    }
    if (line) lines.push(line);
    pageParas.push(joinLines(lines));
    page.cleanup();
    onProgress?.(i / pdf.numPages);
  }

  // Главы из оглавления PDF, если есть
  const starts = [];
  try {
    const outline = await pdf.getOutline();
    for (const item of outline || []) {
      let dest = item.dest;
      if (typeof dest === 'string') dest = await pdf.getDestination(dest);
      if (Array.isArray(dest) && dest[0]) {
        const idx = await pdf.getPageIndex(dest[0]);
        starts.push({ page: idx, title: String(item.title || '').trim().slice(0, 140) });
      }
    }
  } catch {}
  starts.sort((a, b) => a.page - b.page);

  const chapters = [];
  if (starts.length >= 2) {
    if (starts[0].page > 0) starts.unshift({ page: 0, title });
    for (let s = 0; s < starts.length; s++) {
      const from = starts[s].page, to = s + 1 < starts.length ? starts[s + 1].page : pdf.numPages;
      const paras = pageParas.slice(from, to).flat();
      if (paras.length) chapters.push({ title: starts[s].title || `${from + 1}`, paras });
    }
  } else {
    // Без оглавления — главы по 20 страниц, чтобы удобнее навигировать
    for (let from = 0; from < pageParas.length; from += 20) {
      const to = Math.min(pageParas.length, from + 20);
      const paras = pageParas.slice(from, to).flat();
      if (paras.length) chapters.push({ title: pageParas.length > 20 ? `${from + 1}–${to}` : title, paras });
    }
  }
  await task.destroy().catch(() => {});
  return { title, author, chapters, cover };
}

/** Склеивает строки PDF в абзацы, убирая переносы слов */
export function joinLines(lines) {
  const paras = [];
  let cur = '';
  for (const raw of lines) {
    const l = raw.replace(/\s+/g, ' ').trim();
    if (!l) { if (cur) { paras.push(cur); cur = ''; } continue; }
    if (/^\d{1,4}$/.test(l)) continue; // номер страницы
    if (!cur) { cur = l; continue; }
    if (/[-‐­]$/.test(cur) && /^[\p{Ll}]/u.test(l)) cur = cur.replace(/[-‐­]$/, '') + l;
    else if (/[.!?…:»"”)]$/.test(cur) && /^[\p{Lu}«"“—–-]/u.test(l) && l.length < 400) { paras.push(cur); cur = l; }
    else cur += ' ' + l;
  }
  if (cur) paras.push(cur);
  return paras;
}
