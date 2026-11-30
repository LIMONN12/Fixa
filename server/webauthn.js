// Проверка passkeys (WebAuthn) без внешних библиотек: CBOR, authenticatorData, подписи ES256 / EdDSA / RS256.
// Аттестацию не проверяем (attestation: 'none') — для входа по ключу она не нужна.

const enc = new TextEncoder();
const dec = new TextDecoder();

export class AuthError extends Error {}

export const b64u = {
  enc(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    if (typeof str !== 'string' || !/^[\w-]*$/.test(str)) throw new AuthError('base64');
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export async function sha256(data) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
}

const equal = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
};

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** Минимальный CBOR-декодер: числа, байты, строки, массивы, словари, теги, true/false/null */
export function cborDecode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const need = (n) => { if (pos + n > bytes.length) throw new AuthError('cbor: truncated'); };
  function len(info) {
    if (info < 24) return info;
    if (info === 24) { need(1); return view.getUint8(pos++); }
    if (info === 25) { need(2); const v = view.getUint16(pos); pos += 2; return v; }
    if (info === 26) { need(4); const v = view.getUint32(pos); pos += 4; return v; }
    if (info === 27) { need(8); const v = view.getUint32(pos) * 2 ** 32 + view.getUint32(pos + 4); pos += 8; return v; }
    throw new AuthError('cbor: unsupported length');
  }
  function item(depth) {
    if (depth > 12) throw new AuthError('cbor: too deep');
    need(1);
    const b = view.getUint8(pos++);
    const major = b >> 5, info = b & 31;
    switch (major) {
      case 0: return len(info);
      case 1: return -1 - len(info);
      case 2: { const n = len(info); need(n); const v = bytes.subarray(pos, pos + n); pos += n; return v; }
      case 3: { const n = len(info); need(n); const v = dec.decode(bytes.subarray(pos, pos + n)); pos += n; return v; }
      case 4: { const n = len(info); if (n > 1000) throw new AuthError('cbor: big'); const a = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a; }
      case 5: { const n = len(info); if (n > 1000) throw new AuthError('cbor: big'); const m = new Map(); for (let i = 0; i < n; i++) { const k = item(depth + 1); m.set(k, item(depth + 1)); } return m; }
      case 6: len(info); return item(depth + 1);
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22 || info === 23) return null;
        throw new AuthError('cbor: unsupported simple');
      default: throw new AuthError('cbor');
    }
  }
  const value = item(0);
  return { value, length: pos };
}

/** Разбор authenticatorData */
export function parseAuthData(ad) {
  if (!(ad instanceof Uint8Array) || ad.length < 37) throw new AuthError('authData');
  const flags = ad[32];
  const out = {
    rpIdHash: ad.subarray(0, 32),
    up: !!(flags & 0x01), uv: !!(flags & 0x04), at: !!(flags & 0x40),
    signCount: new DataView(ad.buffer, ad.byteOffset + 33, 4).getUint32(0),
  };
  if (out.at) {
    if (ad.length < 55) throw new AuthError('authData');
    const n = (ad[53] << 8) | ad[54];
    if (n < 1 || n > 1023 || ad.length < 55 + n) throw new AuthError('credId');
    out.credId = ad.subarray(55, 55 + n);
    out.cose = cborDecode(ad.subarray(55 + n)).value;
  }
  return out;
}

/** COSE-ключ → JWK для WebCrypto */
function coseToKey(cose) {
  if (!(cose instanceof Map)) throw new AuthError('cose');
  const kty = cose.get(1), alg = cose.get(3);
  if (kty === 2 && (alg === -7 || alg === undefined)) {
    if (cose.get(-1) !== 1) throw new AuthError('curve');
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64u.enc(cose.get(-2)), y: b64u.enc(cose.get(-3)), ext: true } };
  }
  if (kty === 1 && alg === -8) {
    if (cose.get(-1) !== 6) throw new AuthError('curve');
    return { alg: -8, jwk: { kty: 'OKP', crv: 'Ed25519', x: b64u.enc(cose.get(-2)), ext: true } };
  }
  if (kty === 3 && alg === -257) {
    return { alg: -257, jwk: { kty: 'RSA', n: b64u.enc(cose.get(-1)), e: b64u.enc(cose.get(-2)), alg: 'RS256', ext: true } };
  }
  throw new AuthError('alg');
}

/** ECDSA-подпись из DER (так её отдают браузеры) в «сырой» формат r||s для WebCrypto */
export function derToRaw(der, n = 32) {
  let p = 0;
  if (der[p++] !== 0x30) throw new AuthError('sig');
  let l = der[p++];
  if (l & 0x80) p += l & 0x7f;
  const int = () => {
    if (der[p++] !== 0x02) throw new AuthError('sig');
    const len = der[p++];
    let v = der.subarray(p, p + len);
    p += len;
    while (v.length > n && v[0] === 0) v = v.subarray(1);
    if (v.length > n) throw new AuthError('sig');
    const out = new Uint8Array(n);
    out.set(v, n - v.length);
    return out;
  };
  return concat(int(), int());
}

async function verifySignature(alg, jwk, data, sig) {
  if (alg === -7) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(sig), data);
  }
  if (alg === -8) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, false, ['verify']);
    return crypto.subtle.verify({ name: 'Ed25519' }, key, sig, data);
  }
  if (alg === -257) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sig, data);
  }
  throw new AuthError('alg');
}

function clientData(raw, type, challenge, origin) {
  let cd;
  try { cd = JSON.parse(dec.decode(raw)); } catch { throw new AuthError('clientData'); }
  if (cd.type !== type) throw new AuthError('type');
  if (typeof cd.challenge !== 'string' || !equal(enc.encode(cd.challenge), enc.encode(challenge))) throw new AuthError('challenge');
  if (cd.origin !== origin) throw new AuthError('origin');
  if (cd.crossOrigin === true) throw new AuthError('crossOrigin');
  return cd;
}

/** Регистрация нового ключа */
export async function verifyRegistration({ credential, challenge, origin, rpId }) {
  const r = credential?.response;
  if (!r || typeof r.clientDataJSON !== 'string' || typeof r.attestationObject !== 'string') throw new AuthError('shape');
  clientData(b64u.dec(r.clientDataJSON), 'webauthn.create', challenge, origin);
  const att = cborDecode(b64u.dec(r.attestationObject)).value;
  if (!(att instanceof Map) || !(att.get('authData') instanceof Uint8Array)) throw new AuthError('attestation');
  const ad = parseAuthData(att.get('authData'));
  if (!equal(ad.rpIdHash, await sha256(rpId))) throw new AuthError('rpId');
  if (!ad.up) throw new AuthError('presence');
  if (!ad.at || !ad.credId) throw new AuthError('credential');
  const credId = b64u.enc(ad.credId);
  if (typeof credential.id === 'string' && credential.id !== credId) throw new AuthError('credId');
  const key = coseToKey(ad.cose);
  return { credId, alg: key.alg, jwk: key.jwk, signCount: ad.signCount };
}

/** Вход: проверка подписи сохранённым публичным ключом */
export async function verifyAssertion({ credential, challenge, origin, rpId, stored }) {
  const r = credential?.response;
  if (!r || typeof r.clientDataJSON !== 'string' || typeof r.authenticatorData !== 'string' || typeof r.signature !== 'string') throw new AuthError('shape');
  const cdRaw = b64u.dec(r.clientDataJSON);
  clientData(cdRaw, 'webauthn.get', challenge, origin);
  const adRaw = b64u.dec(r.authenticatorData);
  const ad = parseAuthData(adRaw);
  if (!equal(ad.rpIdHash, await sha256(rpId))) throw new AuthError('rpId');
  if (!ad.up) throw new AuthError('presence');
  const ok = await verifySignature(stored.alg, JSON.parse(stored.jwk), concat(adRaw, await sha256(cdRaw)), b64u.dec(r.signature));
  if (!ok) throw new AuthError('signature');
  // Счётчик не проверяем строго: синхронизируемые passkeys (iCloud, Google) и копии ключа на разных
  // устройствах ведут свои счётчики — строгая проверка заблокировала бы честного владельца.
  return { signCount: Math.max(ad.signCount, stored.sign_count || 0), counterWarning: stored.sign_count > 0 && ad.signCount > 0 && ad.signCount <= stored.sign_count };
}
