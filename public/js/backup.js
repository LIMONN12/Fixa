// Сохранность книг: резервная копия в файл, восстановление, корзина, состояние хранилища
import { h, icon, sheet, toast, haptic, confirmSheet, fill } from './ui.js';
import { t, nf, lang } from './i18n.js';
import { listDocs, getContent, getCover, addDoc, putCover, putDoc, deleteDoc } from './db.js';
import { settings, setSetting, DEFAULTS } from './settings.js';
import { stats, mergeStats } from './stats.js';
import { gunzipText, compressionSupported } from './cloud.js';
import { b64uEnc, b64uDec } from './bytes.js';
import { forgetCover, coverEl } from './covers.js';
import { cachedMe } from './api.js';
import { exportReads, importReads, state as jstate, touch } from './journey.js';
import { exportTracks, importTracks } from './tracks.js';

const TRASH_DAYS = 30;
const DOC_FIELDS = ['id', 'title', 'author', 'source', 'createdAt', 'lastOpenedAt', 'wordCount', 'chapterCount', 'pos', 'progress', 'favorite', 'sample', 'preview', 'finishedAt', 'posAt', 'cloudId', 'cloudOwn', 'publishedAt', 'genre', 'lang', 'series', 'seriesNo', 'year'];

/** Файл с книгами, обложками, местами чтения, настройками и статистикой */
export async function makeBackup(onProgress) {
  const docs = (await listDocs()).filter((d) => !d.deletedAt);
  // «Путь читателя»: прочтения тоже в копии — без профиля это единственное место, где они хранятся вне устройства
  const reads = await exportReads().catch(() => []);
  // Fixa 2.0: книги без файла, облик Огонька и полки библиотеки
  const tracks = await exportTracks().catch(() => []);
  const extra = { look: jstate.look || {}, lib: jstate.lib || [] };
  const parts = [`{"app":"fixa","v":1,"exportedAt":${Date.now()},"settings":${JSON.stringify(settings)},"stats":${JSON.stringify(stats)},"reads":${JSON.stringify(reads)},"tracks":${JSON.stringify(tracks)},"v2":${JSON.stringify(extra)},"books":[`];
  let n = 0;
  for (const d of docs) {
    const content = await getContent(d.id).catch(() => null);
    if (!content?.chapters) continue;
    let cover = null, coverType = null;
    if (d.cover) {
      const blob = await getCover(d.id).catch(() => null);
      if (blob) { cover = b64uEnc(new Uint8Array(await blob.arrayBuffer())); coverType = blob.type || 'image/jpeg'; }
    }
    parts.push((n ? ',' : '') + JSON.stringify({ doc: d, content: { chapters: content.chapters }, cover, coverType }));
    n++;
    onProgress?.(n / docs.length);
  }
  parts.push(']}');
  let blob = new Blob(parts, { type: 'application/json' });
  if (compressionSupported()) blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return { file: new File([blob], `fixa-backup-${new Date().toISOString().slice(0, 10)}.fixa`, { type: 'application/octet-stream' }), count: n };
}

const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, n) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Восстановление: новые книги добавляются, у существующих берётся более свежее место чтения */
export async function restoreBackup(file, onProgress) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text;
  try { text = buf[0] === 0x1f && buf[1] === 0x8b ? await gunzipText(buf, 1.5e9) : new TextDecoder().decode(buf); } catch { throw new Error('bad_backup'); }
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('bad_backup'); }
  if (data?.app !== 'fixa' || !Array.isArray(data.books)) throw new Error('bad_backup');
  const local = await listDocs();
  const existing = new Map(local.map((d) => [d.id, d]));
  const hasSample = local.some((d) => d.sample);
  let added = 0, updated = 0;
  for (const [i, item] of data.books.entries()) {
    onProgress?.((i + 1) / data.books.length);
    const src = item?.doc;
    if (!src || typeof src.id !== 'string' || !/^[\w-]{8,64}$/.test(src.id) || !Array.isArray(item.content?.chapters)) continue;
    const cur = existing.get(src.id);
    if (!cur && src.sample && hasSample) continue; // приветственная книга уже есть
    if (cur) {
      let changed = false;
      if (cur.deletedAt) { delete cur.deletedAt; cur.restoredAt = Date.now(); changed = true; }
      if (num(src.posAt) > num(cur.posAt) && src.pos) { cur.pos = { ch: num(src.pos.ch) | 0, p: num(src.pos.p) | 0 }; cur.progress = num(src.progress); cur.posAt = src.posAt; changed = true; }
      if (changed) { await putDoc(cur); updated++; }
      continue;
    }
    const chapters = item.content.chapters
      .filter((c) => c && Array.isArray(c.paras))
      .slice(0, 5000)
      .map((c) => ({ title: str(c.title, 160), paras: c.paras.filter((p) => typeof p === 'string').map((p) => str(p, 20000)).filter(Boolean) }))
      .filter((c) => c.paras.length);
    if (!chapters.length) continue;
    const doc = {};
    for (const k of DOC_FIELDS) if (k in src) doc[k] = src[k];
    doc.title = str(src.title, 200) || 'Untitled';
    doc.author = str(src.author, 200);
    doc.preview = str(src.preview, 200);
    doc.pos = { ch: num(src.pos?.ch) | 0, p: num(src.pos?.p) | 0 };
    doc.progress = Math.min(1, Math.max(0, num(src.progress)));
    doc.createdAt = num(src.createdAt) || Date.now();
    const jr = cleanJr(src.jr);
    if (jr) doc.jr = jr;
    doc.cover = false;
    if (typeof item.cover === 'string' && item.cover.length < 3e6) {
      try { await putCover(doc.id, new Blob([b64uDec(item.cover)], { type: /^image\/(jpeg|png|webp)$/.test(item.coverType) ? item.coverType : 'image/jpeg' })); doc.cover = true; } catch {}
    }
    await addDoc(doc, { chapters });
    added++;
  }
  if (data.stats) mergeStats(data.stats);
  if (Array.isArray(data.reads)) await importReads(data.reads).catch(() => {});
  if (Array.isArray(data.tracks)) await importTracks(data.tracks).catch(() => {});
  // Облик и полки — только если тут ещё ничего не настроено
  if (data.v2 && typeof data.v2 === 'object') {
    const { cleanLook, cleanLib } = await import('./items.js');
    const look = cleanLook(data.v2.look);
    if (look && !Object.keys(jstate.look || {}).length) { const { at, ...l } = look; jstate.look = l; touch('look'); }
    const lib = cleanLib({ list: data.v2.lib, at: 1 });
    if (lib && lib.list.length && !(jstate.lib || []).length) { jstate.lib = lib.list; touch('lib'); }
  }
  if (data.settings && typeof data.settings === 'object') {
    for (const k of Object.keys(DEFAULTS)) if (k !== 'onboarded' && typeof data.settings[k] === typeof DEFAULTS[k]) setSetting(k, data.settings[k]);
  }
  return { added, updated };
}

/** Учёт прочитанного в книге из файла копии — только правдоподобные числа */
function cleanJr(jr) {
  if (!jr || typeof jr !== 'object') return null;
  const r = Array.isArray(jr.r) ? jr.r.filter((x) => Array.isArray(x) && x.length === 2 && x.every((v) => typeof v === 'number' && v >= 0 && v < 1e8) && x[1] > x[0]).slice(0, 500).map(([a, b]) => [Math.round(a), Math.round(b)]) : [];
  return { r, w: Math.min(1e8, Math.max(0, num(jr.w))), ms: Math.min(1e11, Math.max(0, num(jr.ms))), s: num(jr.s), l: num(jr.l), ...(jr.rv ? { rv: 1 } : {}) };
}

/** Удалить навсегда то, что лежит в корзине дольше 30 дней */
export async function purgeTrash() {
  const old = (await listDocs()).filter((d) => d.deletedAt && Date.now() - d.deletedAt > TRASH_DAYS * 864e5);
  for (const d of old) { await deleteDoc(d.id); forgetCover(d.id); }
}

async function storageInfo() {
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  return { persisted: !!persisted, usage: est?.usage || 0 };
}

const mb = (n) => `${(n / 1048576).toFixed(n > 1e7 ? 0 : 1)} ${t('mb')}`;

/** Лист «Резервная копия и хранилище» */
export function backupSheet(ctx) {
  const body = h('div', { class: 'backup' });
  const s = sheet(body, { tall: true, label: t('backupTitle') });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  async function paint() {
    const [info, docs] = await Promise.all([storageInfo(), listDocs()]);
    const books = docs.filter((d) => !d.deletedAt && !d.sample).length;
    const last = Number(localStorage.getItem('fixa.lastBackup') || 0);
    const me = cachedMe();
    const fileInput = h('input', { type: 'file', class: 'visually-hidden', onChange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      toast(t('restoring'), 60000);
      try {
        const r = await restoreBackup(f);
        toast(t('restoreDone', { a: nf(r.added), b: nf(r.updated) }), 3200);
        haptic(12);
        ctx.refresh();
        paint();
      } catch { toast(t('badBackup')); }
    } });
    fill(body, 
      h('h3', { class: 'sheet-title', text: t('backupTitle') }),
      h('section', { class: 'storage-card' + (info.persisted ? ' ok' : ' warn') },
        h('span', { class: 'storage-ic' }, icon(info.persisted ? 'shield' : 'lock', 22)),
        h('span', {},
          h('strong', { text: info.persisted ? t('storageSafe') : t('storageRisk') }),
          h('small', { class: 'muted', text: info.persisted ? t('storageSafeText', { n: nf(books), s: mb(info.usage) }) : standalone ? t('storageRiskApp') : t('storageRiskText') })),
        info.persisted ? null : h('button', { class: 'btn small', onClick: async () => {
          const ok = await navigator.storage?.persist?.().catch(() => false);
          toast(ok ? t('storageSafe') : t('storageRiskText'));
          paint();
        } }, t('protect'))),
      h('section', { class: 'group' },
        h('button', { class: 'group-row', onClick: async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            const { file, count } = await makeBackup();
            localStorage.setItem('fixa.lastBackup', String(Date.now()));
            if (navigator.canShare?.({ files: [file] })) {
              try { await navigator.share({ files: [file], title: 'Fixa' }); } catch (err) { if (err?.name !== 'AbortError') throw err; }
            } else {
              const url = URL.createObjectURL(file);
              const a = h('a', { href: url, download: file.name });
              document.body.append(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 5000);
            }
            toast(t('backupMade', { n: nf(count) }));
            paint();
          } catch { toast(t('errGeneric')); }
          btn.disabled = false;
        } }, icon('download'), h('span', {}, h('strong', { text: t('backupSave') }), h('small', { class: 'block muted', text: last ? t('backupLast', { d: new Date(last).toLocaleDateString(lang) }) : t('backupNever') }))),
        h('label', { class: 'group-row' }, icon('upload'), h('span', {}, h('strong', { text: t('backupRestore') }), h('small', { class: 'block muted', text: t('backupRestoreText') })), fileInput)),
      h('section', { class: 'group' },
        h('button', { class: 'group-row', onClick: () => { s.close(); setTimeout(() => ctx.go('#/me'), 220); } }, icon('cloud'),
          h('span', {}, h('strong', { text: t('cloudTitle') }), h('small', { class: 'block muted', text: me ? (settings.cloudSync ? t('cloudOn') : t('cloudOff')) : t('cloudPitch') })),
          h('span', { class: 'chev', text: '›' }))),
      h('p', { class: 'muted small', text: t('backupNote') }));
  }
  paint();
  return s;
}

/** Корзина: недавно удалённые книги */
export async function trashSheet(ctx) {
  const body = h('div', { class: 'menu' });
  const s = sheet(body, { tall: true, label: t('trash') });
  async function paint() {
    const docs = (await listDocs()).filter((d) => d.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
    fill(body, 
      h('h3', { class: 'sheet-title', text: t('trash') }),
      h('p', { class: 'muted small', text: t('trashNote', { n: TRASH_DAYS }) }),
      docs.length ? null : h('p', { class: 'muted center', text: t('trashEmpty') }),
      ...docs.map((d) => h('div', { class: 'trash-row' },
        coverEl(d, 'cover-mini'),
        h('span', { class: 'pick-text' }, h('strong', { text: d.title }), h('small', { class: 'muted', text: t('deletedOn', { d: new Date(d.deletedAt).toLocaleDateString(lang) }) })),
        h('button', { class: 'btn small', onClick: async () => { delete d.deletedAt; d.restoredAt = Date.now(); await putDoc(d); toast(t('bookRestored')); ctx.refresh(); paint(); } }, icon('undo', 16), t('restoreBook')))),
      docs.length ? h('button', { class: 'btn big danger', onClick: async () => {
        if (!(await confirmSheet({ title: t('emptyTrash'), text: t('emptyTrashText'), ok: t('delete'), cancel: t('cancel'), danger: true }))) return;
        for (const d of docs) { await deleteDoc(d.id); forgetCover(d.id); }
        toast(t('trashCleared')); paint();
      } }, icon('trash', 18), t('emptyTrash')) : null);
  }
  paint();
  return s;
}
