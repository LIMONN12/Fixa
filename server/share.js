// Страница-ссылка на книгу: /b/ID. Это обычное приложение (index.html), но с названием, описанием и обложкой
// книги в метатегах — их читают Telegram, Threads, Facebook, iMessage и поисковики, чтобы показать превью ссылки.
// Сама страница сразу открывает книгу в портале (это делает app.js), так что человеку она не видна.
import { ensureSchema } from './schema.js';
import { now } from './core.js';

export const BOOK_PATH = /^\/b\/([A-Za-z0-9_-]{6,32})\/?$/;
// Те же заголовки безопасности, что у статики в public/_headers (тест следит, чтобы они совпадали):
// ответ воркера их сам не получает
export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const READ_FREE = { ru: 'Читайте бесплатно в Fixa.', uk: 'Читайте безкоштовно у Fixa.', en: 'Read it for free in Fixa.' };

/** index.html с метатегами книги вместо общих */
export function withBookMeta(html, b, origin) {
  const lang = /^(ru|uk)/.test(b.lang || '') ? b.lang.slice(0, 2) : 'en';
  const title = b.author ? `${b.title} — ${b.author}` : b.title;
  const desc = String(b.description || '').replace(/\s+/g, ' ').trim().slice(0, 220) || `«${b.title}»${b.author ? ', ' + b.author : ''}. ${READ_FREE[lang]}`;
  const url = `${origin}/b/${b.id}`;
  const cover = b.cover > 0;
  const tags = [
    ['name', 'description', desc],
    ['property', 'og:type', 'book'], ['property', 'og:site_name', 'Fixa'], ['property', 'og:url', url],
    ['property', 'og:title', title], ['property', 'og:description', desc],
    ['property', 'og:image', cover ? `${origin}/api/books/${b.id}/cover?v=${b.cover}` : `${origin}/icons/og.jpg`],
    ...(cover ? [] : [['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630']]),
    ['property', 'og:image:alt', title],
    // Обложка вертикальная: маленькая карточка смотрится лучше, чем обрезанная широкая
    ['name', 'twitter:card', cover ? 'summary' : 'summary_large_image'],
  ];
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} · Fixa</title>`)
    .replace(/[ \t]*<meta (?:name="description"|property="og:[^"]+"|name="twitter:[^"]+")[^>]*>\r?\n?/g, '')
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${esc(url)}">`)
    .replace('</head>', tags.map(([k, n, v]) => `  <meta ${k}="${n}" content="${esc(v)}">\n`).join('') + '</head>');
}

export async function bookPage(request, env) {
  const url = new URL(request.url);
  const id = BOOK_PATH.exec(url.pathname)?.[1];
  // Без заголовков запроса: условный запрос (If-None-Match) вернул бы 304 без текста страницы
  const asset = await env.ASSETS.fetch(new Request(new URL('/', url)));
  let html = await asset.text();
  let found = false;
  try {
    if (id && env.DB) {
      await ensureSchema(env.DB);
      const b = await env.DB.prepare('SELECT b.id, b.title, b.author, b.description, b.lang, b.cover, b.visibility, b.status, u.banned FROM books b JOIN users u ON u.id = b.owner WHERE b.id = ?1').bind(id).first();
      if (b && b.visibility === 'public' && b.status === 'ok' && !(b.banned > now())) { html = withBookMeta(html, b, url.origin); found = true; }
    }
  } catch (e) { console.error('book page', e); }
  const headers = new Headers(asset.headers);
  for (const k of ['Content-Length', 'Content-Encoding', 'ETag', 'Last-Modified']) headers.delete(k);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', found ? 'public, max-age=600' : 'no-store');
  return new Response(html, { status: 200, headers });
}
