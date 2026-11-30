// Копия места чтения в localStorage: записывается мгновенно и переживает внезапное закрытие приложения,
// даже если IndexedDB не успела сохранить последнюю страницу.
const KEY = 'fixa.pos';
let cache = null;
const load = () => {
  if (!cache) { try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { cache = {}; } }
  return cache;
};

export function mirrorPos(doc) {
  const m = load();
  m[doc.id] = [doc.pos?.ch | 0, doc.pos?.p | 0, Math.round((doc.progress || 0) * 1e5) / 1e5, doc.posAt || Date.now()];
  const ids = Object.keys(m);
  if (ids.length > 400) ids.sort((a, b) => m[a][3] - m[b][3]).slice(0, ids.length - 400).forEach((id) => delete m[id]);
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch {}
}

/** Если копия свежее того, что в базе, — подставляем её. true — документ изменён */
export function applyMirror(doc) {
  const e = load()[doc.id];
  if (!Array.isArray(e) || !(e[3] > (doc.posAt || 0))) return false;
  doc.pos = { ch: e[0], p: e[1] };
  doc.progress = e[2];
  doc.posAt = e[3];
  return true;
}
