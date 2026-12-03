// «Оформление» (Профиль → ⚙ → Оформление): тема приложения, фон, гирлянда в библиотеке, анимации,
// ночная тема по вечерам. Закрытые темы открываются чтением и событиями — условие написано на карточке.
// Цвет страницы и шрифт в книге — свои настройки у читалки (Aa).
import { h, icon, sheet, toast, haptic, fill, leaveSheetRoute } from './ui.js';
import { t } from './i18n.js';
import { settings, setSetting, onSettings, UI_THEMES, LIB_BGS } from './settings.js';
import { byId, isUnlocked, condText, look, setLook, itemsOf, seasonDays, PLACES, takeNew } from './cosmetics.js';
import { themePreview, itemIcon } from './decor.js';
import { condVars } from './world.js';
import { uiDark } from './look.js';

const SUB = { fairy: 'lkLight', night: 'lkDark', spring: 'lkLight', winter: 'lkLight', sea: 'lkLight', autumn: 'lkLight' };

export function lookSheet() {
  const body = h('div', { class: 'lk' });
  // Новые темы: показали — больше не новые (метка держится, пока лист открыт)
  const fresh = takeNew(PLACES.themes);
  const paint = () => {
    const now = new Date();
    const december = now.getMonth() === 11;
    const themes = h('div', { class: 'lk-themes' }, UI_THEMES.map((id) => {
      const open = isUnlocked(id);
      const on = settings.uiTheme === id;
      const c = open ? null : condText(byId(id));
      // «Зимний вечер» в декабре открыт для всех — до 31 декабря; потом остаётся у тех, кто читал зимними вечерами
      const seasonal = open && id === 'winter' && december && seasonDays().winterBest < 5;
      const note = on ? t('lkChosen') : c ? t(c.key, condVars(c)) : seasonal ? null : t(SUB[id]);
      return h('button', { class: 'lk-theme' + (on ? ' on' : '') + (open ? '' : ' locked'), 'aria-pressed': String(on), 'aria-disabled': open ? null : 'true',
        onClick: () => {
          if (!open) { haptic(4); toast(c ? t(c.key, condVars(c)) : t('itemLocked')); return; }
          // Выбрал светлую тему, а вечер или тёмный режим телефона держит ночную — выбор важнее:
          // ночную тему по вечерам выключаем и говорим, где её вернуть
          const override = id !== 'night' && settings.nightAuto && uiDark();
          setSetting('uiTheme', id);
          if (override) { setSetting('nightAuto', false); toast(t('lkNightOff'), 3500); }
          haptic(10); paint();
        } },
      h('span', { class: 'lk-prev' }, themePreview(id, 74), on ? h('span', { class: 'lk-check', 'aria-hidden': 'true' }, icon('check', 14)) : null, open ? null : h('span', { class: 'lk-lock', 'aria-hidden': 'true' }, icon('lock', 13)),
        open && fresh.has(id) && !on ? h('span', { class: 'pick-new lk-new', text: t('newItem') }) : null),
      h('strong', { text: t('it_' + id) }),
      seasonal ? h('small', { class: 'lk-season', text: t('lkUntilDec31') }) : h('small', { class: 'muted', text: note }));
    }));
    const bgs = h('div', { class: 'lk-bgs', role: 'radiogroup', 'aria-label': t('lkBg') }, LIB_BGS.map((id) => h('button', {
      class: 'lk-bg' + (settings.libBg === id ? ' on' : ''), role: 'radio', 'aria-checked': String(settings.libBg === id),
      onClick: () => { setSetting('libBg', id); haptic(6); paint(); } },
    h('span', { class: 'lk-bg-sw', dataset: { bg: id }, 'aria-hidden': 'true' }), h('small', { text: t('lkBg_' + id) }))));
    const lights = h('div', { class: 'lk-lights', role: 'radiogroup', 'aria-label': t('lkLights') }, itemsOf('lights').map((it) => {
      const open = isUnlocked(it.id);
      const on = (look().libl || 'l-warm') === it.id;
      const c = open ? null : condText(it);
      return h('button', { class: 'pick small' + (on ? ' on' : '') + (open ? '' : ' locked'), role: 'radio', 'aria-checked': String(on), 'aria-disabled': open ? null : 'true',
        onClick: () => { if (!open) { toast(c ? t(c.key, condVars(c)) : t('itemLocked')); return; } setLook({ libl: it.id }); haptic(6); paint(); } },
      open ? null : h('span', { class: 'pick-lock', 'aria-hidden': 'true' }, icon('lock', 12)), itemIcon(it.id, 32), h('span', { class: 'pick-name', text: t('it_' + it.id) }));
    }));
    const sw = (key, title, text) => h('label', { class: 'group-row switch-row lk-switch' },
      h('span', {}, h('strong', { text: title }), h('small', { class: 'block muted', text })),
      h('input', { type: 'checkbox', role: 'switch', checked: !!settings[key], onChange: (e) => { setSetting(key, e.target.checked); haptic(8); } }));
    fill(body,
      h('h3', { class: 'sheet-title', text: t('lookApp') }),
      h('h4', { class: 'lk-h', text: t('lkTheme') }),
      settings.uiTheme !== 'night' && uiDark() ? h('p', { class: 'lk-nightnote small' }, icon('moon', 15), t('lkNightNow')) : null,
      themes,
      h('h4', { class: 'lk-h', text: t('lkBg') }), bgs,
      h('h4', { class: 'lk-h', text: t('lkLights') }), lights,
      h('section', { class: 'group lk-group' },
        sw('anim', t('lkAnim'), t('lkAnimText')),
        sw('nightAuto', t('lkNight'), t('lkNightText'))),
      h('p', { class: 'small muted', text: t('lkReaderNote') }));
  };
  paint();
  const off = onSettings(() => { if (body.isConnected) paint(); });
  return sheet(body, { tall: true, label: t('lookApp'), onClose: () => { off(); if (location.hash === '#/me/look') leaveSheetRoute('#/me'); } });
}
