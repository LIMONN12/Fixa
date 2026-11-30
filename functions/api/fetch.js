// POST /api/fetch { url } → { html, url }
// Загружает статью для импорта по ссылке. Ограничен: только наш Origin, лимит частоты, только HTML до 3 МБ.
// Защита от SSRF: только http(s), стандартные порты, без IP-адресов и внутренних имён, повторная проверка при редиректах.
import { handler, readJson, json, HttpError, rateLimit } from '../../server/lib.js';

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 4;

export function checkUrl(raw, selfHosts = []) {
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'Invalid URL'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'Only http(s) links');
  if (u.username || u.password) throw new HttpError(400, 'Credentials in URL are not allowed');
  if (u.port && u.port !== '80' && u.port !== '443') throw new HttpError(400, 'Port not allowed');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost') || host === 'localhost') {
    throw new HttpError(400, 'Host not allowed');
  }
  // Свой сайт не загружаем — иначе запросы ходили бы по кругу
  if (selfHosts.some((h) => host === h || host.endsWith('.' + h))) throw new HttpError(400, 'Host not allowed');
  // Любые IP-литералы (IPv4, IPv6, десятичные/шестнадцатеричные формы) запрещены
  if (/^\[.*\]$/.test(host) || /^[\d.]+$/.test(host) || /^0x[0-9a-f.]+$/i.test(host) || /^[0-9a-f:]+$/i.test(host)) {
    throw new HttpError(400, 'IP addresses are not allowed');
  }
  u.hash = '';
  return u;
}

export const onRequestPost = handler(async ({ request, env }) => {
  rateLimit(request, 'fetch', 10);
  const { url } = await readJson(request);
  if (typeof url !== 'string' || url.length > 2048) throw new HttpError(400, 'Invalid URL');

  const self = [new URL(request.url).hostname, env?.HOME_HOST || 'fixareading.com'];
  let target = checkUrl(url, self);
  let res;
  for (let i = 0; ; i++) {
    res = await fetch(target.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FixaReader/1.1; +https://fixareading.com)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'Accept-Language': request.headers.get('Accept-Language')?.slice(0, 100) || 'en',
      },
      signal: AbortSignal.timeout(10_000),
      cf: { cacheTtl: 300 },
    }).catch(() => { throw new HttpError(502, 'Could not load the page'); });
    if (res.status >= 300 && res.status < 400 && res.headers.get('Location')) {
      if (i >= MAX_REDIRECTS) throw new HttpError(502, 'Too many redirects');
      target = checkUrl(new URL(res.headers.get('Location'), target).toString(), self);
      continue;
    }
    break;
  }
  if (!res.ok) throw new HttpError(502, `The site answered ${res.status}`);
  const type = (res.headers.get('Content-Type') || '').toLowerCase();
  if (!type.includes('text/html') && !type.includes('application/xhtml')) throw new HttpError(415, 'Not a web page');
  const declared = Number(res.headers.get('Content-Length') || 0);
  if (declared > MAX_BYTES) throw new HttpError(413, 'Page is too large');

  // Читаем потоком с ограничением размера
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); throw new HttpError(413, 'Page is too large'); }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  const charset = /charset=([\w-]+)/.exec(type)?.[1] || 'utf-8';
  let html;
  try { html = new TextDecoder(charset).decode(buf); } catch { html = new TextDecoder().decode(buf); }

  // Отдаём как JSON-строку: браузер разбирает её DOMParser'ом, скрипты не выполняются
  return json({ html, url: target.toString() });
});
