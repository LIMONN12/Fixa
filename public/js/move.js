// Переезд на основной адрес (fixareading.com): библиотека и вход переносятся одним кодом.
// Старый адрес загружает резервную копию на сервер и получает код на 24 часа,
// новый адрес скачивает её по коду и восстанавливает (а если был профиль — входит в него).
import { h, icon, sheet, toast, haptic, fill } from './ui.js';
import { t, nf } from './i18n.js';
import { CONFIG } from './config.js';
import { api, errorText, refreshMe } from './api.js';
import { makeBackup, restoreBackup } from './backup.js';
import { addPasskeySheet } from './auth.js';

const HOME = CONFIG.homeHost;
export const homeUrl = `https://${HOME}`;
/** Мы на старом адресе (*.workers.dev), а основной — другой */
export const isOldHost = () => !!HOME && location.hostname !== HOME && location.hostname.endsWith('.workers.dev');
const pretty = (code) => code.slice(0, 5) + '-' + code.slice(5);

/** Плашка в библиотеке на старом адресе */
export function moveBanner(ctx) {
  if (!isOldHost()) return null;
  return h('div', { class: 'install move-banner' },
    h('span', { class: 'install-ic' }, icon('globe', 20)),
    h('span', { class: 'install-text' }, h('strong', { text: t('moveTitle', { host: HOME }) }), h('small', { text: t('moveShort') })),
    h('button', { class: 'btn small', onClick: () => moveSheet(ctx) }, t('moveBtn')));
}

/** Старый адрес: подготовить перенос и показать код */
export function moveSheet() {
  const body = h('div', { class: 'auth move' });
  const s = sheet(body, { label: t('moveTitle', { host: HOME }) });
  const err = h('p', { class: 'auth-err', role: 'alert' });
  const start = h('button', { class: 'btn primary big', onClick: prepare }, icon('upload', 20), t('movePrepare'));
  fill(body,
    h('div', { class: 'auth-hero' }, h('div', { class: 'auth-badge' }, icon('globe', 28)),
      h('h3', { class: 'sheet-title', text: t('moveTitle', { host: HOME }) }), h('p', { class: 'muted', text: t('moveText', { host: HOME }) })),
    start, err);

  async function prepare() {
    start.disabled = true; err.textContent = '';
    try {
      start.lastChild.textContent = t('movePreparing');
      const { file, count } = await makeBackup();
      const r = await api('/api/transfer', { method: 'POST', body: file });
      haptic(12);
      const link = `${homeUrl}/#/move/${r.code}`;
      fill(body,
        h('div', { class: 'auth-hero' }, h('div', { class: 'auth-badge' }, icon('check', 28)),
          h('h3', { class: 'sheet-title', text: t('moveReady', { n: nf(count) }) }),
          h('p', { class: 'muted', text: r.withProfile ? t('moveReadyProfile') : t('moveReadyText') })),
        h('div', { class: 'move-code', 'aria-label': t('moveCode') }, pretty(r.code)),
        h('a', { class: 'btn primary big', href: link, target: '_blank', rel: 'noopener' }, icon('globe', 20), t('moveOpen', { host: HOME })),
        h('button', { class: 'btn big', onClick: async () => {
          try { await navigator.clipboard.writeText(pretty(r.code)); toast(t('moveCopied')); } catch { toast(pretty(r.code)); }
        } }, t('moveCopy')),
        h('p', { class: 'muted small', text: t('moveHomeScreen', { host: HOME }) }));
    } catch (e) {
      start.disabled = false;
      start.lastChild.textContent = t('movePrepare');
      err.textContent = errorText(e);
    }
  }
  return s;
}

/** Новый адрес: ввести код (или он пришёл в ссылке) и забрать библиотеку */
export function claimSheet(ctx, code = '') {
  const input = h('input', { class: 'input move-input', type: 'text', maxlength: 11, value: code ? pretty(code) : '', placeholder: 'XXXXX-XXXXX',
    autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', 'aria-label': t('moveCode') });
  input.addEventListener('input', () => {
    const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    input.value = v.length > 5 ? pretty(v) : v;
  });
  const err = h('p', { class: 'auth-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary big', onClick: run }, icon('download', 20), t('moveClaim'));
  const body = h('div', { class: 'auth move' },
    h('div', { class: 'auth-hero' }, h('div', { class: 'auth-badge' }, icon('download', 28)),
      h('h3', { class: 'sheet-title', text: t('moveClaimTitle') }), h('p', { class: 'muted', text: t('moveClaimText') })),
    input, btn, err);
  const s = sheet(body, { label: t('moveClaimTitle') });

  async function run() {
    const value = input.value.replace(/[^A-Z0-9]/gi, '');
    if (value.length !== 10) { err.textContent = t('moveBadCode'); return; }
    btn.disabled = true; err.textContent = '';
    btn.lastChild.textContent = t('restoring');
    try {
      const res = await api('/api/transfer/claim', { method: 'POST', body: { code: value }, raw: true });
      const signed = res.headers.get('X-Fixa-Session') === '1';
      const blob = await res.blob();
      const r = await restoreBackup(new File([blob], 'move.fixa'));
      api('/api/transfer/done', { method: 'POST', body: { code: value } }).catch(() => {});
      haptic(12);
      toast(t('restoreDone', { a: nf(r.added), b: nf(r.updated) }), 3200);
      ctx.refresh();
      s.close();
      if (signed && await refreshMe()) {
        // Ключи со старого адреса здесь не работают — предлагаем сразу создать новый
        setTimeout(() => addPasskeySheet({ title: t('moveKeyTitle'), text: t('moveKeyText') }), 400);
      }
    } catch (e) {
      btn.disabled = false;
      btn.lastChild.textContent = t('moveClaim');
      err.textContent = e?.code === 'bad_code' ? t('moveBadCode') : e?.message === 'bad_backup' ? t('badBackup') : errorText(e);
    }
  }
  return s;
}
