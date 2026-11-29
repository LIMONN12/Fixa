// Общий серверный код (среда Cloudflare Workers)

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
  });

export const fail = (status, error) => json({ error }, status);

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Только POST + JSON с нашего же сайта (защита от CSRF и использования с чужих сайтов) */
export async function readJson(request, maxBytes = 8192) {
  const origin = request.headers.get('Origin');
  const self = new URL(request.url).origin;
  if (!origin || origin !== self) throw new HttpError(403, 'Forbidden origin');
  const ct = request.headers.get('Content-Type') || '';
  if (!ct.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'JSON expected');
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'Too large');
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Too large');
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0;
    return v;
  } catch { throw new HttpError(400, 'Bad JSON'); }
}

/** Единообразные ошибки без утечки деталей */
export const handler = (fn) => async (ctx) => {
  try {
    return await fn(ctx);
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error('Unhandled', e?.stack || e);
    return fail(500, 'Server error');
  }
};

// Лимит запросов в пределах инстанса (глобальный лимит — правило WAF Cloudflare)
const buckets = new Map();
export function rateLimit(request, key, limit = 20, windowMs = 60_000) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const id = key + ':' + ip;
  const now = Date.now();
  const b = buckets.get(id);
  if (!b || now - b.start > windowMs) buckets.set(id, { start: now, n: 1 });
  else if (++b.n > limit) throw new HttpError(429, 'Too many requests');
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start > windowMs) buckets.delete(k);
}
