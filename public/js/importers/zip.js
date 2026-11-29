// Минимальный безопасный ZIP-ридер (нужен для EPUB, FB2.ZIP и DOCX).
// Защита от zip-бомб: ограничения на число файлов и реальный (а не заявленный) объём распаковки.

export const ZIP_LIMITS = { maxEntries: 5000, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 256 * 1024 * 1024 };

export class ZipError extends Error {}

export async function openZip(buffer, limits = ZIP_LIMITS) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Ищем End Of Central Directory (с конца, комментарий до 64 КБ)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('Not a ZIP archive');
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count > limits.maxEntries) throw new ZipError('Too many files in archive');
  if (cdOffset + cdSize > bytes.length) throw new ZipError('Corrupted archive');

  const entries = new Map();
  const dec = new TextDecoder();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new ZipError('Corrupted archive');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, { name, flags, method, compSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }

  let total = 0;
  async function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.flags & 1) throw new ZipError('ENCRYPTED');
    const lo = e.localOffset;
    if (lo + 30 > bytes.length || view.getUint32(lo, true) !== 0x04034b50) throw new ZipError('Corrupted archive');
    const start = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
    const end = start + e.compSize;
    if (end > bytes.length) throw new ZipError('Corrupted archive');
    const data = bytes.subarray(start, end);
    let out;
    if (e.method === 0) out = data.slice();
    else if (e.method === 8) out = await inflateLimited(data, Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total));
    else throw new ZipError('Unsupported compression');
    total += out.length;
    if (total > limits.maxTotalBytes) throw new ZipError('Archive is too large');
    return out;
  }

  async function text(name) {
    const b = await read(name);
    return b ? decodeText(b) : null;
  }

  return { names: [...entries.keys()], has: (n) => entries.has(n), read, text };
}

async function inflateLimited(data, max) {
  const ds = new DecompressionStream('deflate-raw');
  const reader = new Blob([data]).stream().pipeThrough(ds).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw new ZipError('Archive is too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** UTF-8 (с BOM/без), UTF-16, а для старых русских файлов — windows-1251 */
export function decodeText(bytes, hint) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (hint) {
    try { return new TextDecoder(hint).decode(bytes); } catch {}
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {}
  return new TextDecoder('windows-1251').decode(bytes);
}
