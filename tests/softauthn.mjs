// Программный «ключ» (passkey) для тестов: создаёт ответы WebAuthn как настоящее устройство (ES256, attestation none)
const subtle = globalThis.crypto.subtle;
const utf8 = (s) => new TextEncoder().encode(s);
export const b64u = (u8) => Buffer.from(u8).toString('base64url');
const unb64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const concat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const u16 = (n) => new Uint8Array([n >> 8, n & 255]);
const u32 = (n) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

function head(major, n) {
  if (n < 24) return new Uint8Array([(major << 5) | n]);
  if (n < 256) return new Uint8Array([(major << 5) | 24, n]);
  if (n < 65536) return new Uint8Array([(major << 5) | 25, n >> 8, n & 255]);
  return concat(new Uint8Array([(major << 5) | 26]), u32(n));
}
export function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const b = utf8(v); return concat(head(3, b.length), b); }
  if (v instanceof Uint8Array) return concat(head(2, v.length), v);
  if (Array.isArray(v)) return concat(head(4, v.length), ...v.map(cbor));
  if (v instanceof Map) return concat(head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)]));
  throw new Error('cbor type');
}
function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let v = b.subarray(i); if (v[0] & 0x80) v = concat(new Uint8Array([0]), v); return concat(new Uint8Array([2, v.length]), v); };
  const body = concat(int(raw.subarray(0, 32)), int(raw.subarray(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

export async function softAuthenticator({ rpId, origin }) {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await subtle.exportKey('jwk', kp.publicKey);
  const credId = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const rpIdHash = new Uint8Array(await subtle.digest('SHA-256', utf8(rpId)));
  let counter = 0;
  return {
    id: b64u(credId),
    async create(pk, over = {}) {
      const cd = utf8(JSON.stringify({ type: 'webauthn.create', challenge: pk.challenge, origin: over.origin || origin }));
      const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, unb64u(jwk.x)], [-3, unb64u(jwk.y)]]);
      const authData = concat(over.rpIdHash || rpIdHash, new Uint8Array([0x45]), u32(counter), new Uint8Array(16), u16(credId.length), credId, cbor(cose));
      const att = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(cd), attestationObject: b64u(att) } };
    },
    async get(pk, over = {}) {
      counter++;
      const cd = utf8(JSON.stringify({ type: 'webauthn.get', challenge: pk.challenge, origin: over.origin || origin }));
      const authData = concat(rpIdHash, new Uint8Array([0x05]), u32(counter));
      const data = concat(authData, new Uint8Array(await subtle.digest('SHA-256', cd)));
      let sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, data));
      if (over.badSig) sig[5] ^= 1;
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', response: { clientDataJSON: b64u(cd), authenticatorData: b64u(authData), signature: b64u(rawToDer(sig)), userHandle: null } };
    },
  };
}
