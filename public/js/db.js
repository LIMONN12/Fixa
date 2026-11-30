// Хранилище библиотеки в IndexedDB (всё остаётся на устройстве пользователя).
const DB_NAME = 'fixa';
const VERSION = 2;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('content')) db.createObjectStore('content', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // iOS может «потерять» соединение, пока приложение в фоне, — тогда откроем заново
      db.onclose = () => { dbp = null; };
      // Новая версия базы в другой вкладке: уступаем, иначе обновление зависнет
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}

// Ошибки «соединение с базой потеряно» (частая история в веб-приложениях на iPhone после фона)
const lostConnection = (e) => e && (e.name === 'InvalidStateError' || e.name === 'UnknownError' || /connection|closing|closed/i.test(e.message || ''));

function tx(stores, mode, fn, retry = true) {
  return open().then((db) => new Promise((resolve, reject) => {
    let t;
    try { t = db.transaction(stores, mode); } catch (e) { reject(e); return; }
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, () => {});
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  })).catch((e) => {
    if (retry && lostConnection(e)) { dbp = null; return tx(stores, mode, fn, false); }
    throw e;
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function listDocs() {
  const docs = await tx(['docs'], 'readonly', (t) => req2p(t.objectStore('docs').getAll()));
  return docs.sort((a, b) => b.createdAt - a.createdAt);
}

export function getDoc(id) {
  return tx(['docs'], 'readonly', (t) => req2p(t.objectStore('docs').get(id)));
}

export function getContent(id) {
  return tx(['content'], 'readonly', (t) => req2p(t.objectStore('content').get(id)));
}

/**
 * Сохранение карточки книги. В приложении бывает несколько копий одного документа в памяти
 * (читалка, библиотека, облако), поэтому при записи не теряем то, что записал другой:
 * облачные поля сохраняются, а место чтения берётся самое свежее.
 */
export function putDoc(doc) {
  return tx(['docs'], 'readwrite', async (t) => {
    const store = t.objectStore('docs');
    const cur = await req2p(store.get(doc.id));
    const next = { ...doc };
    if (cur) {
      for (const k of ['cloudId', 'cloudOwn', 'publishedAt', 'finishedAt']) if (next[k] == null && cur[k] != null) next[k] = cur[k];
      if ((cur.posAt || 0) > (next.posAt || 0)) { next.pos = cur.pos; next.progress = cur.progress; next.posAt = cur.posAt; }
      if ((cur.syncedPosAt || 0) > (next.syncedPosAt || 0)) next.syncedPosAt = cur.syncedPosAt;
    }
    store.put(next);
  });
}

export function addDoc(doc, content) {
  return tx(['docs', 'content'], 'readwrite', (t) => {
    t.objectStore('docs').put(doc);
    t.objectStore('content').put({ id: doc.id, ...content });
  });
}

export function deleteDoc(id) {
  return tx(['docs', 'content', 'covers'], 'readwrite', (t) => {
    t.objectStore('docs').delete(id);
    t.objectStore('content').delete(id);
    t.objectStore('covers').delete(id);
  });
}

export function putCover(id, blob) {
  return tx(['covers'], 'readwrite', (t) => { t.objectStore('covers').put({ id, blob }); });
}

export function getCover(id) {
  return tx(['covers'], 'readonly', (t) => req2p(t.objectStore('covers').get(id))).then((r) => r?.blob || null);
}

/** Просим браузер не удалять данные при нехватке места */
export async function persist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}
