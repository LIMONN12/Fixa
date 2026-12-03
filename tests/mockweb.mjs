import { deflateSync, crc32 } from 'node:zlib';

// Фейковые сайты для теста импорта по ссылке (хосты *.example) и Open Library (поиск по названию, обложки)
export const OL_BOOKS = [
  { key: '/works/OL1001W', title: 'Le Petit Prince', author_name: ['Antoine de Saint-Exupéry'], first_publish_year: 1943, number_of_pages_median: 112, cover_i: 501, language: ['fre', 'rus', 'eng', 'ukr'], edition_count: 900,
    subjects: ['juvenile fiction', 'fantasy', 'classic literature'], ed: { rus: 'Маленький принц', ukr: 'Маленький принц', eng: 'The Little Prince' } },
  { key: '/works/OL1002W', title: 'The Hobbit', author_name: ['J.R.R. Tolkien'], first_publish_year: 1937, number_of_pages_median: 310, cover_i: 502, language: ['eng', 'rus'], edition_count: 600,
    subjects: ['fantasy', 'adventure stories', 'juvenile fiction'], ed: { rus: 'Хоббит, или Туда и обратно', eng: 'The Hobbit' } },
  { key: '/works/OL1003W', title: 'Сто лет одиночества', author_name: ['Gabriel García Márquez'], first_publish_year: 1967, number_of_pages_median: 448, cover_i: 503, language: ['spa', 'rus', 'eng'], edition_count: 300,
    subjects: ['classic literature', 'love stories'], ed: { rus: 'Сто лет одиночества', eng: 'One Hundred Years of Solitude' } },
  { key: '/works/OL1004W', title: 'Мастер и Маргарита', author_name: ['Михаил Булгаков'], first_publish_year: 1967, number_of_pages_median: 480, cover_i: 504, language: ['rus', 'eng', 'ukr'], edition_count: 200,
    subjects: ['classic literature', 'fantasy', 'love stories'], ed: { rus: 'Мастер и Маргарита', ukr: 'Майстер і Маргарита', eng: 'The Master and Margarita' } },
  { key: '/works/OL1005W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, number_of_pages_median: 604, cover_i: 0, language: ['eng', 'rus'], edition_count: 250,
    subjects: ['science fiction', 'adventure stories'], ed: { rus: 'Дюна', eng: 'Dune' } },
  { key: '/works/OL1006W', title: 'A Wizard of Earthsea', author_name: ['Ursula K. Le Guin'], first_publish_year: 1968, number_of_pages_median: 205, cover_i: 506, language: ['eng'], edition_count: 150,
    subjects: ['fantasy', 'juvenile fiction'], ed: { eng: 'A Wizard of Earthsea' } },
];
export const olQueries = [];
const LANG3 = { ru: 'rus', uk: 'ukr', en: 'eng' };
const fold = (s) => s.toLowerCase().replace(/ё/g, 'е');

/** Настоящая картинка PNG (полосатая обложка), чтобы браузер мог её показать */
export function coverPng(seed = 1, w = 60, h = 90) {
  const hue = (seed * 67) % 360;
  const rgb = (l) => { const c = (1 - Math.abs(2 * l - 1)) * 0.55, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2; const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x]; return [r + m, g + m, b + m].map((v) => Math.round(v * 255)); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    const col = y > h * 0.62 && y < h * 0.7 ? rgb(0.85) : rgb(y < h * 0.15 ? 0.3 : 0.45);
    for (let x = 0; x < w; x++) raw.set(x < 4 ? rgb(0.25) : col, y * (w * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function installMockWeb(realFetch = globalThis.fetch) {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname === 'openlibrary.org' && url.pathname === '/search.json') {
      const q = fold(url.searchParams.get('q') || '');
      const lang = url.searchParams.get('lang') || 'en';
      olQueries.push({ q, lang, sort: url.searchParams.get('sort') || '', ua: new Headers(init.headers || {}).get('User-Agent') || '' });
      if (q.includes('ошибка') || q.includes('subject:poetry')) return new Response('oops', { status: 500 });
      // Подборки по теме: subject:"…" [and language:xxx], самые издаваемые — первыми
      const sm = /^subject:(?:"([^"]+)"|(\S+))(?: and language:(\w{3}))?$/.exec(q);
      const found = sm
        ? OL_BOOKS.filter((b) => b.subjects.includes(sm[1] || sm[2]) && (!sm[3] || b.language.includes(sm[3]))).sort((a, b) => b.edition_count - a.edition_count)
        : OL_BOOKS.filter((b) => [b.title, ...Object.values(b.ed), ...b.author_name].some((x) => fold(x).includes(q) || q.split(' ').every((w) => fold(x).includes(w))));
      const docs = found.map(({ ed, subjects, ...b }) => ({ ...b, editions: { numFound: 1, start: 0, docs: [{ key: '/books/' + b.key.slice(7, -1) + 'M', title: ed[LANG3[lang]] || b.title, language: [ed[LANG3[lang]] ? LANG3[lang] : b.language[0]] }] } }));
      return new Response(JSON.stringify({ numFound: docs.length, start: 0, docs }), { headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'covers.openlibrary.org') {
      const m = /^\/b\/id\/(\d+)-M\.jpg$/.exec(url.pathname);
      if (!m || +m[1] === 404) return new Response('not found', { status: 404 });
      return new Response(coverPng(+m[1]), { headers: { 'Content-Type': 'image/png' } });
    }
    if (url.hostname.endsWith('.example')) {
      return new Response(`<html><head><title>Test article</title><meta property="og:title" content="Статья для теста"></head><body>
        <nav><a href="/">Menu</a> Home News Sport</nav>
        <article><h1>Статья для теста</h1><p>Первый абзац статьи достаточно длинный, чтобы пройти фильтр мусора.</p>
        <p>Второй абзац статьи <script>window.__pwned=9</script> тоже длинный и содержательный.</p></article>
        <footer>© 2026 Footer text that should be skipped by reader mode.</footer></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return realFetch(input, init);
  };
}
