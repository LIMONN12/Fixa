// Лицензии Pro: оплата через Paddle, сервер выдаёт подписанный токен (ECDSA P-256),
// браузер проверяет подпись публичным ключом — подделать токен без приватного ключа нельзя.
import { CONFIG } from './config.js';

const KEY = 'fixa.license';
const b64u = {
  dec(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

let state = { pro: false, plan: null, exp: 0, token: null };
const listeners = new Set();
export const onLicenseChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(state));

export const license = () => state;
export const isPro = () => state.pro;

let pubKeyP;
function publicKey() {
  if (!CONFIG.licensePublicKey) return Promise.resolve(null);
  pubKeyP ||= crypto.subtle.importKey('jwk', CONFIG.licensePublicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return pubKeyP;
}

/** Проверяет подпись токена и возвращает payload или null */
export async function verifyToken(token) {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const [p, s] = token.split('.');
    if (!p || !s) return null;
    const key = await publicKey();
    if (!key) return null;
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64u.dec(s), new TextEncoder().encode(p));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64u.dec(p)));
    if (payload?.v !== 1 || typeof payload.exp !== 'number') return null;
    return payload;
  } catch { return null; }
}

async function applyToken(token) {
  const payload = await verifyToken(token);
  if (!payload) return false;
  state = { pro: payload.exp > Date.now(), plan: payload.plan, exp: payload.exp, token };
  try { localStorage.setItem(KEY, token); } catch {}
  emit();
  return state.pro;
}

/** Загрузка при старте + фоновое обновление подписки */
export async function initLicense() {
  let token = null;
  try { token = localStorage.getItem(KEY); } catch {}
  if (token) await applyToken(token);
  if (token && navigator.onLine && state.exp - Date.now() < 5 * 864e5) {
    refresh().catch(() => {});
  }
}

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

export async function refresh() {
  if (!state.token) return false;
  try {
    const { token } = await api('/api/license/refresh', { token: state.token });
    return applyToken(token);
  } catch (e) {
    if (e.status === 403) { // подписка закончилась
      state = { pro: false, plan: null, exp: 0, token: null };
      try { localStorage.removeItem(KEY); } catch {}
      emit();
    }
    return false;
  }
}

/** Активирует Pro по ID транзакции Paddle (после оплаты или для восстановления) */
export async function claim(transactionId, attempts = 6) {
  const id = String(transactionId || '').trim();
  if (!/^txn_[a-z0-9]{26}$/.test(id)) throw new Error('Invalid transaction ID');
  for (let i = 0; i < attempts; i++) {
    try {
      const { token } = await api('/api/license/claim', { transactionId: id });
      return applyToken(token);
    } catch (e) {
      // Сразу после оплаты транзакция может ещё обрабатываться — ждём и повторяем
      if (e.status !== 409 || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  return false;
}

export async function portalUrl() {
  const { url } = await api('/api/license/portal', { token: state.token });
  return url;
}

// ---------- Paddle.js (загружается только при открытии оплаты) ----------

let paddleP;
export const paymentsConfigured = () => !!(CONFIG.paddle.clientToken && CONFIG.paddle.prices.yearly && CONFIG.licensePublicKey);

function loadPaddle(onEvent) {
  if (paddleP) return paddleP;
  paddleP = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    s.async = true;
    s.onload = () => {
      const P = window.Paddle;
      if (!P) return reject(new Error('Paddle failed to load'));
      if (CONFIG.paddle.environment === 'sandbox') P.Environment.set('sandbox');
      P.Initialize({ token: CONFIG.paddle.clientToken, eventCallback: (ev) => onEvent?.(ev) });
      resolve(P);
    };
    s.onerror = () => { paddleP = null; reject(new Error('Paddle failed to load')); };
    document.head.append(s);
  });
  return paddleP;
}

let checkoutHandler = null;
const paddleEvent = (ev) => checkoutHandler?.(ev);

/** Локализованные цены из Paddle (с учётом страны и валюты покупателя) */
export async function localizedPrices() {
  if (!paymentsConfigured()) return null;
  try {
    const P = await loadPaddle(paddleEvent);
    const ids = Object.entries(CONFIG.paddle.prices).filter(([, id]) => id);
    const res = await P.PricePreview({ items: ids.map(([, priceId]) => ({ priceId, quantity: 1 })) });
    const out = {};
    for (const li of res?.data?.details?.lineItems || []) {
      const key = ids.find(([, id]) => id === li.price?.id)?.[0];
      if (key) out[key] = li.formattedTotals?.total || li.formattedUnitTotals?.total;
    }
    return out;
  } catch { return null; }
}

/** Открывает оверлей оплаты. onDone(success) вызывается после активации. */
export async function checkout(plan, { locale, theme, onDone, onStatus } = {}) {
  const priceId = CONFIG.paddle.prices[plan];
  if (!paymentsConfigured() || !priceId) throw new Error('not-configured');
  const P = await loadPaddle(paddleEvent);
  checkoutHandler = async (ev) => {
    if (ev?.name === 'checkout.completed') {
      const txn = ev.data?.transaction_id;
      onStatus?.('activating');
      try {
        const ok = await claim(txn);
        setTimeout(() => P.Checkout.close(), 1200);
        onDone?.(ok, txn);
      } catch (e) {
        onDone?.(false, txn, e);
      }
    }
  };
  P.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    settings: { displayMode: 'overlay', theme: theme === 'dark' ? 'dark' : 'light', locale: locale || 'en', allowLogout: false },
  });
}
