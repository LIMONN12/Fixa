// Заголовки картинок для тестов обложек (сервер читает только их)
export function jpeg(w = 120, h = 180, pad = 600) {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xdb, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  const out = new Uint8Array(head.length + pad + 2);
  out.set(head);
  out[out.length - 2] = 0xff; out[out.length - 1] = 0xd9;
  return out;
}
export function png(w, h) {
  const out = new Uint8Array(64);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(out.buffer).setUint32(16, w); new DataView(out.buffer).setUint32(20, h);
  return out;
}
export function webp(kind, w, h) {
  const out = new Uint8Array(64);
  out.set([...Buffer.from('RIFF'), 56, 0, 0, 0, ...Buffer.from('WEBP'), ...Buffer.from(kind)]);
  if (kind === 'VP8 ') { out.set([0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8], 23); }
  if (kind === 'VP8L') { const v = (w - 1) | ((h - 1) << 14); out.set([0x2f, v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255], 20); }
  if (kind === 'VP8X') { out.set([(w - 1) & 255, ((w - 1) >> 8) & 255, 0, (h - 1) & 255, ((h - 1) >> 8) & 255, 0], 24); }
  return out;
}
