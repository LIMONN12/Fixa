// Общий серверный код для Cloudflare Pages Functions (среда Workers: WebCrypto, fetch).

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
  });

export const fail = (status, error) => json({ error }, status);

/** Принимаем только POST с JSON с нашего же сайта (защита от CSRF и чужих сайтов) */
export async function readJson(request, maxBytes = 8192) {
  const origin = request.headers.get('Origin');
  const self = new URL(request.url).origin;
  if (origin && origin !== self) throw new HttpError(403, 'Forbidden origin');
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

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Обёртка: единообразные ошибки без утечки внутренних деталей */
export const handler = (fn) => async (ctx) => {
  try {
    return await fn(ctx);
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error('Unhandled', e?.stack || e);
    return fail(500, 'Server error');
  }
};

// ---------- Простой лимит запросов (в пределах одного инстанса; основной лимит — правило WAF Cloudflare) ----------
const buckets = new Map();
export function rateLimit(request, key, limit = 20, windowMs = 60_000) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const id = key + ':' + ip;
  const now = Date.now();
  const b = buckets.get(id);
  if (!b || now - b.start > windowMs) { buckets.set(id, { start: now, n: 1 }); }
  else if (++b.n > limit) throw new HttpError(429, 'Too many requests');
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start > windowMs) buckets.delete(k);
}

// ---------- Токены лицензий: ECDSA P-256 / SHA-256 ----------
const enc = new TextEncoder();
const b64u = {
  enc(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

let keyCache;
async function keys(env) {
  if (keyCache && keyCache.raw === env.LICENSE_PRIVATE_JWK) return keyCache;
  if (!env.LICENSE_PRIVATE_JWK) throw new HttpError(500, 'License key is not configured');
  const jwk = JSON.parse(env.LICENSE_PRIVATE_JWK);
  const priv = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const { d, key_ops, ...pubJwk } = jwk; // публичная часть = приватный JWK без d
  const pub = await crypto.subtle.importKey('jwk', { ...pubJwk, key_ops: ['verify'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  keyCache = { raw: env.LICENSE_PRIVATE_JWK, priv, pub };
  return keyCache;
}

export async function signToken(env, payload) {
  const { priv } = await keys(env);
  const p = b64u.enc(enc.encode(JSON.stringify({ v: 1, iat: Date.now(), ...payload })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, enc.encode(p)));
  return `${p}.${b64u.enc(sig)}`;
}

/** Проверка подписи. Срок действия проверяет вызывающий код. */
export async function verifyToken(env, token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  try {
    const { pub } = await keys(env);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64u.dec(parts[1]), enc.encode(parts[0]));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64u.dec(parts[0])));
    return payload?.v === 1 ? payload : null;
  } catch { return null; }
}

// ---------- Paddle Billing API ----------
export function paddleBase(env) {
  return env.PADDLE_ENV === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com';
}

export async function paddle(env, path, init = {}) {
  if (!env.PADDLE_API_KEY) throw new HttpError(500, 'Payments are not configured');
  const res = await fetch(paddleBase(env) + path, {
    ...init,
    headers: { Authorization: `Bearer ${env.PADDLE_API_KEY}`, 'Content-Type': 'application/json', 'Paddle-Version': '1', ...(init.headers || {}) },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) throw new HttpError(404, 'Not found');
  if (!res.ok) {
    console.error('Paddle error', res.status, (await res.text()).slice(0, 500));
    throw new HttpError(502, 'Payment provider error');
  }
  return (await res.json()).data;
}

export const ID_RE = { txn: /^txn_[a-z0-9]{26}$/, sub: /^sub_[a-z0-9]{26}$/, ctm: /^ctm_[a-z0-9]{26}$/ };

export function planForPrice(env, priceId) {
  if (priceId && priceId === env.PRICE_YEARLY) return 'yearly';
  if (priceId && priceId === env.PRICE_MONTHLY) return 'monthly';
  if (priceId && priceId === env.PRICE_LIFETIME) return 'lifetime';
  return null;
}

const DAY = 86_400_000;
export const GRACE_MS = 3 * DAY;
export const LIFETIME_MS = 60 * DAY; // токен «навсегда» тоже периодически обновляется — так ловим возвраты
export const MAX_SUB_TOKEN_MS = 35 * DAY; // токен подписки живёт не дольше 35 дней — потом обновление

/** Выдаёт токен по подписке Paddle, если она активна */
export async function tokenForSubscription(env, subId, base) {
  if (!ID_RE.sub.test(subId)) throw new HttpError(400, 'Bad subscription');
  const sub = await paddle(env, `/subscriptions/${subId}`);
  if (!['active', 'trialing', 'past_due'].includes(sub.status)) throw new HttpError(403, 'Subscription is not active');
  const plan = planForPrice(env, sub.items?.[0]?.price?.id) || base.plan;
  if (!plan || plan === 'lifetime') throw new HttpError(403, 'Unknown product');
  const ends = Date.parse(sub.current_billing_period?.ends_at || '') || Date.now();
  const exp = Math.min(ends + GRACE_MS, Date.now() + MAX_SUB_TOKEN_MS);
  return signToken(env, { plan, cus: sub.customer_id, sub: sub.id, txn: base.txn, exp });
}

/** Проверка транзакции «навсегда»: оплачена и не возвращена */
export async function tokenForLifetime(env, txnId) {
  if (!ID_RE.txn.test(txnId || '')) throw new HttpError(400, 'Invalid transaction ID');
  const txn = await paddle(env, `/transactions/${txnId}`);
  if (txn.status !== 'paid' && txn.status !== 'completed') throw new HttpError(403, 'Transaction is not paid');
  if (!(txn.items || []).some((i) => planForPrice(env, i.price?.id || i.price_id) === 'lifetime')) throw new HttpError(403, 'Unknown product');
  const total = Number(txn.details?.totals?.grand_total);
  const adjusted = txn.details?.adjusted_totals ? Number(txn.details.adjusted_totals.grand_total) : total;
  if (total > 0 && adjusted <= 0) throw new HttpError(403, 'Transaction was refunded');
  return signToken(env, { plan: 'lifetime', cus: txn.customer_id, txn: txn.id, exp: Date.now() + LIFETIME_MS });
}
