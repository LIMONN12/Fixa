// Профиль: вход и регистрация по passkey (Face ID / Touch ID / Windows Hello), редактирование профиля
import { h, icon, sheet, toast, haptic, fill } from './ui.js';
import { t } from './i18n.js';
import { api, setMe, errorText } from './api.js';
import { b64uEnc, b64uDec } from './bytes.js';

export const AVATARS = ['📚', '📖', '🦉', '🦊', '🐱', '🐶', '🐼', '🦄', '🐧', '🐢', '🦋', '🐝', '🌙', '☀️', '🌿', '🌸', '🍀', '🌊', '🔥', '⚡', '🚀', '🎧', '☕', '🍵', '🎨', '🧠', '💡', '🎯', '🏔️', '👾'];
export const AV_COLORS = [
  ['#ff9a8b', '#ff6a88'], ['#fbc2eb', '#a18cd1'], ['#84fab0', '#2bb39b'], ['#8fd3f4', '#5b8def'], ['#fccb90', '#f5576c'], ['#a1c4fd', '#6f86d6'],
  ['#ffd36e', '#ff9f43'], ['#c2e9fb', '#81a4fd'], ['#d4fc79', '#64c587'], ['#f6d365', '#fda085'], ['#cfd9df', '#8e9eab'], ['#e0c3fc', '#8ec5fc'],
];

export const passkeysSupported = () => typeof window.PublicKeyCredential === 'function' && !!navigator.credentials?.create;

/** Круглая аватарка: эмодзи на градиенте */
export function avatarEl(user, size = 40) {
  const [a, b] = AV_COLORS[(user?.color | 0) % AV_COLORS.length];
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: { '--av1': a, '--av2': b, width: size + 'px', height: size + 'px', flex: '0 0 ' + size + 'px', fontSize: Math.round(size * 0.52) + 'px' } }, user?.avatar || '📚');
}

const creationOptions = (pk) => ({
  ...pk,
  challenge: b64uDec(pk.challenge),
  user: { ...pk.user, id: b64uDec(pk.user.id) },
  excludeCredentials: (pk.excludeCredentials || []).map((c) => ({ ...c, id: b64uDec(c.id) })),
});
const requestOptions = (pk) => ({ ...pk, challenge: b64uDec(pk.challenge), allowCredentials: (pk.allowCredentials || []).map((c) => ({ ...c, id: b64uDec(c.id) })) });

function serialize(cred) {
  const r = cred.response;
  const out = { id: cred.id, rawId: b64uEnc(cred.rawId), type: cred.type, response: { clientDataJSON: b64uEnc(r.clientDataJSON) } };
  if (r.attestationObject) out.response.attestationObject = b64uEnc(r.attestationObject);
  if (r.authenticatorData) {
    out.response.authenticatorData = b64uEnc(r.authenticatorData);
    out.response.signature = b64uEnc(r.signature);
    out.response.userHandle = r.userHandle ? b64uEnc(r.userHandle) : null;
  }
  return out;
}
const verify = (challengeId, cred) => api('/api/auth/verify', { method: 'POST', body: { challengeId, credential: serialize(cred) } });

// Кириллица → латиница для подсказки ника
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'ye', ё: 'yo', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export function suggestHandle(name) {
  const s = Array.from(String(name).toLowerCase(), (ch) => TR[ch] ?? ch).join('')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 16);
  return s.length >= 3 ? s : s ? s + '_reader' : '';
}

/**
 * Лист входа. Кнопки вызывают Face ID сразу по нажатию (параметры получены заранее) —
 * иначе Safari на iPhone не покажет окно passkey.
 */
export function authSheet({ reason, onDone } = {}) {
  let mode = localStorage.getItem('fixa.hadAccount') ? 'login' : 'create';
  let loginOpts = null;
  const body = h('div', { class: 'auth' });
  const s = sheet(body, { label: t('profileTitle') });

  function done(user) {
    setMe(user);
    haptic(12);
    toast(t('signedIn', { name: user.name }));
    s.close();
    onDone?.(user);
  }

  function paint() {
    const seg = h('div', { class: 'segmented', role: 'radiogroup' },
      [['create', t('createProfile')], ['login', t('signIn')]].map(([k, label]) =>
        h('button', { role: 'radio', 'aria-checked': String(mode === k), onClick: () => { if (mode !== k) { mode = k; paint(); } } }, label)));
    fill(body, 
      h('div', { class: 'auth-hero' },
        h('div', { class: 'auth-badge' }, icon('key', 28)),
        h('h3', { class: 'sheet-title', text: reason || t('profileTitle') }),
        h('p', { class: 'muted', text: t('passkeyNote') })),
      ...(passkeysSupported() ? [seg, mode === 'login' ? loginPane() : createPane()] : [h('p', { class: 'auth-err', text: t('noPasskeys') })]));
  }

  function loginPane() {
    const err = h('p', { class: 'auth-err', role: 'alert' });
    const prepare = () => api('/api/auth/options', { method: 'POST', body: { mode: 'login' } })
      .then((o) => { loginOpts = o; btn.disabled = false; })
      .catch((e) => { err.textContent = errorText(e); });
    const btn = h('button', { class: 'btn primary big', disabled: true, onClick: async () => {
      if (!loginOpts) return;
      const o = loginOpts;
      loginOpts = null; btn.disabled = true; err.textContent = '';
      try {
        const cred = await navigator.credentials.get({ publicKey: requestOptions(o.publicKey) });
        done((await verify(o.challengeId, cred)).user);
      } catch (e) {
        err.textContent = errorText(e);
        prepare();
      }
    } }, icon('key', 20), t('signInPasskey'));
    prepare();
    return h('div', { class: 'auth-pane' }, btn, h('p', { class: 'muted small center', text: t('signInHint') }), err);
  }

  function createPane() {
    const err = h('p', { class: 'auth-err', role: 'alert' });
    const name = h('input', { class: 'input', type: 'text', maxlength: 40, autocomplete: 'nickname', enterkeyhint: 'next', 'aria-label': t('yourName'), placeholder: t('yourNamePh') });
    const handle = h('input', { class: 'input', type: 'text', maxlength: 20, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': t('handle'), placeholder: 'reader_42' });
    let touched = false;
    name.addEventListener('input', () => { if (!touched) handle.value = suggestHandle(name.value); });
    handle.addEventListener('input', () => { touched = true; handle.value = handle.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
    const pane = h('div', { class: 'auth-pane' });
    const next = h('button', { class: 'btn primary big', onClick: async () => {
      err.textContent = '';
      if (!name.value.trim()) { err.textContent = t('errNameEmpty'); return; }
      next.disabled = true;
      try {
        const o = await api('/api/auth/options', { method: 'POST', body: { mode: 'register', name: name.value, handle: handle.value } });
        confirm(o);
      } catch (e) { err.textContent = errorText(e); next.disabled = false; }
    } }, t('continue'));
    handle.addEventListener('keydown', (e) => { if (e.key === 'Enter') next.click(); });
    const form = () => {
      next.disabled = false;
      fill(pane, 
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('yourName') }), name),
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('handle') }), h('span', { class: 'handle-input' }, h('span', { text: '@' }), handle)),
        next, err);
    };
    function confirm(o) {
      const btn = h('button', { class: 'btn primary big', onClick: async () => {
        btn.disabled = true; err.textContent = '';
        try {
          const cred = await navigator.credentials.create({ publicKey: creationOptions(o.publicKey) });
          done((await verify(o.challengeId, cred)).user);
        } catch (e) { err.textContent = errorText(e); form(); }
      } }, icon('key', 20), t('createPasskey'));
      fill(pane, 
        h('div', { class: 'auth-confirm' }, avatarEl({ avatar: '📚', color: 0 }, 44), h('span', {}, h('strong', { text: o.publicKey.user.displayName }), h('small', { class: 'muted', text: '@' + o.publicKey.user.name }))),
        btn, h('p', { class: 'muted small center', text: t('createPasskeyHint') }),
        h('button', { class: 'btn ghost', onClick: form }, t('back')), err);
    }
    form();
    return pane;
  }

  paint();
  return s;
}

/** Ещё один ключ (например, для компьютера или Android-телефона) */
export function addPasskeySheet({ title = t('addPasskey'), text = t('addPasskeyText') } = {}) {
  const err = h('p', { class: 'auth-err', role: 'alert' });
  let opts = null;
  const btn = h('button', { class: 'btn primary big', disabled: true, onClick: async () => {
    if (!opts) return;
    btn.disabled = true; err.textContent = '';
    try {
      const cred = await navigator.credentials.create({ publicKey: creationOptions(opts.publicKey) });
      await verify(opts.challengeId, cred);
      toast(t('passkeyAdded')); haptic(12); s.close();
    } catch (e) { err.textContent = errorText(e); }
  } }, icon('key', 20), t('addPasskey'));
  const s = sheet(h('div', { class: 'auth' },
    h('div', { class: 'auth-hero' }, h('div', { class: 'auth-badge' }, icon('key', 28)), h('h3', { class: 'sheet-title', text: title }), h('p', { class: 'muted', text })),
    btn, err));
  api('/api/auth/options', { method: 'POST', body: { mode: 'add' } }).then((o) => { opts = o; btn.disabled = false; }).catch((e) => { err.textContent = errorText(e); });
}

/** Редактирование профиля */
export function editProfileSheet(user, onSaved) {
  let avatar = user.avatar, color = user.color | 0;
  const preview = h('span', { class: 'edit-preview' });
  const paintPreview = () => fill(preview, avatarEl({ avatar, color }, 72));
  const name = h('input', { class: 'input', type: 'text', maxlength: 40, value: user.name, 'aria-label': t('yourName') });
  const handle = h('input', { class: 'input', type: 'text', maxlength: 20, value: user.handle, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', 'aria-label': t('handle') });
  handle.addEventListener('input', () => { handle.value = handle.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
  const bio = h('textarea', { class: 'input', rows: 3, maxlength: 300, 'aria-label': t('bio'), placeholder: t('bioPh') });
  bio.value = user.bio || '';
  const avatars = h('div', { class: 'avatar-grid', role: 'radiogroup', 'aria-label': t('avatar') }, AVATARS.map((a) =>
    h('button', { role: 'radio', 'aria-checked': String(a === avatar), text: a, onClick: (e) => {
      avatar = a; avatars.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); paintPreview(); haptic();
    } })));
  const colors = h('div', { class: 'color-row', role: 'radiogroup', 'aria-label': t('color') }, AV_COLORS.map(([a, b], i) =>
    h('button', { role: 'radio', 'aria-checked': String(i === color), 'aria-label': String(i + 1), style: { '--av1': a, '--av2': b }, onClick: (e) => {
      color = i; colors.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget))); paintPreview(); haptic();
    } })));
  const err = h('p', { class: 'auth-err', role: 'alert' });
  const save = h('button', { class: 'btn primary big', onClick: async () => {
    save.disabled = true; err.textContent = '';
    try {
      const d = await api('/api/me', { method: 'PATCH', body: { name: name.value, handle: handle.value, bio: bio.value, avatar, color } });
      setMe(d.user); toast(t('saved')); s.close(); onSaved?.(d.user);
    } catch (e) { err.textContent = errorText(e); save.disabled = false; }
  } }, t('save'));
  paintPreview();
  const s = sheet(h('div', { class: 'edit-profile' },
    h('h3', { class: 'sheet-title', text: t('editProfile') }),
    h('div', { class: 'center-block' }, preview),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('yourName') }), name),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('handle') }), h('span', { class: 'handle-input' }, h('span', { text: '@' }), handle)),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: t('bio') }), bio),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('avatar') }), avatars),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('color') }), colors),
    save, err), { tall: true, label: t('editProfile') });
}

/** Ключ администратора (задаётся секретом ADMIN_TOKEN в Cloudflare) */
export function adminClaimSheet(onDone) {
  const input = h('input', { class: 'input', type: 'password', autocomplete: 'off', 'aria-label': t('adminKey') });
  const err = h('p', { class: 'auth-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary big', onClick: async () => {
    btn.disabled = true; err.textContent = '';
    try {
      const d = await api('/api/admin/claim', { method: 'POST', body: { token: input.value } });
      setMe(d.user); toast(t('adminOn')); s.close(); onDone?.();
    } catch (e) { err.textContent = errorText(e); btn.disabled = false; }
  } }, t('confirm'));
  const s = sheet(h('div', { class: 'auth' }, h('h3', { class: 'sheet-title', text: t('adminKey') }), h('p', { class: 'muted', text: t('adminKeyText') }), input, btn, err));
}
