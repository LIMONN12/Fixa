// Запросы к API портала и состояние входа
import { t } from './i18n.js';

export class ApiError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

let me; // undefined — ещё не знаем, null — не вошёл, объект — профиль
const listeners = new Set();
export const onAuth = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export function setMe(user) {
  me = user || null;
  try {
    if (me) { localStorage.setItem('fixa.me', JSON.stringify(me)); localStorage.setItem('fixa.hadAccount', '1'); }
    else localStorage.removeItem('fixa.me');
  } catch {}
  listeners.forEach((fn) => { try { fn(me); } catch (e) { console.warn(e); } });
}

/** Профиль из памяти (без сети) — чтобы интерфейс не мигал при запуске */
export function cachedMe() {
  if (me !== undefined) return me;
  try { const s = localStorage.getItem('fixa.me'); return s ? JSON.parse(s) : null; } catch { return null; }
}

// Подписка на изменения в портале (публикация, лайк, правка, модерация) — чтобы сбрасывать сохранённые списки
const mutateListeners = new Set();
export const onMutate = (fn) => (mutateListeners.add(fn), () => mutateListeners.delete(fn));
const MUTATES = /^\/api\/(books|comments|users|admin|auth|me$)/;

export async function api(path, { method = 'GET', body, headers = {}, raw = false, keepalive = false } = {}) {
  const h = { ...headers };
  if (method !== 'GET') h['X-Fixa'] = '1';
  let payload = body;
  if (body !== undefined && !(body instanceof Uint8Array) && !(body instanceof Blob)) {
    payload = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(path, { method, headers: h, body: payload, credentials: 'same-origin', cache: 'no-store', keepalive });
  } catch {
    throw new ApiError(0, 'offline');
  }
  if (method !== 'GET' && res.ok && MUTATES.test(path)) mutateListeners.forEach((fn) => { try { fn(path); } catch {} });
  if (raw && res.ok) return res;
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && cachedMe()) setMe(null);
    throw new ApiError(res.status, data?.error || 'http_' + res.status);
  }
  return data;
}

/** Обновить профиль с сервера; без сети — вернуть сохранённый */
export async function refreshMe() {
  try {
    // status отвечает 200 и без входа — без лишних ошибок 401 в консоли
    const d = await api('/api/portal/status');
    setMe(d.user);
    return d.user;
  } catch (e) {
    if (e.status === 401) { setMe(null); return null; }
    return cachedMe();
  }
}

/** Понятный текст ошибки */
export function errorText(e) {
  const code = e?.code || e?.name || '';
  const known = {
    offline: 'errOffline', portal_unavailable: 'errPortalOff', handle_taken: 'errHandleTaken', bad_handle: 'errBadHandle',
    bad_input: 'errBadInput', rate_limited: 'errRateLimited', quota: 'errQuota', server_full: 'errServerFull', too_large: 'errTooLarge', bad_content: 'errBadContent', auth_required: 'errAuth',
    challenge_expired: 'errExpired', unknown_credential: 'errUnknownKey', auth_failed: 'errAuthFailed', not_found: 'errNotFound',
    banned: 'errBanned', muted: 'errMuted', blocked: 'errBlocked', readonly: 'errReadonly', comments_closed: 'errCommentsClosed',
    signups_closed: 'errSignupsClosed', publishing_closed: 'errPublishingClosed', bad_image: 'errBadImage', cover_blocked: 'errCoverBlocked',
    NotAllowedError: 'errCancelled', InvalidStateError: 'errKeyExists', credential_exists: 'errKeyExists', forbidden: 'errForbidden',
  };
  return t(known[code] || 'errGeneric');
}
