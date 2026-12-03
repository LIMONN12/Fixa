// Экран статистики и карточка цели дня в библиотеке
import { h, icon, sheet, haptic, toast, leaveSheetRoute } from './ui.js';
import { t, nf, pl, fmtDuration, lang } from './i18n.js';
import { stats, today, streak, totals, lastDays, setGoal, lastTest, onStats } from './stats.js';
import { ACHIEVEMENTS } from './journey-rules.js';
import { statsCard, prepare, shareFile } from './share.js';

const NS = 'http://www.w3.org/2000/svg';

function ring(size, stroke, p, cls = '') {
  const r = (36 - stroke) / 2, c = 2 * Math.PI * r;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('class', 'goal-ring ' + cls);
  const bg = document.createElementNS(NS, 'circle');
  const fg = document.createElementNS(NS, 'circle');
  for (const el of [bg, fg]) { el.setAttribute('cx', 18); el.setAttribute('cy', 18); el.setAttribute('r', r); el.setAttribute('stroke-width', stroke); }
  bg.setAttribute('class', 'gr-bg'); fg.setAttribute('class', 'gr-fg' + (p >= 1 ? ' done' : ''));
  fg.setAttribute('stroke-dasharray', `${c * Math.min(1, p)} ${c}`);
  svg.append(bg, fg);
  return svg;
}

/** Карточка «Сегодня» в библиотеке */
export function goalCard(onOpen) {
  const d = today();
  const goal = stats.goalMin;
  const min = Math.floor(d.ms / 60000);
  const p = d.ms / (goal * 60000);
  const s = streak();
  return h('button', { class: 'goal-card', onClick: onOpen, 'aria-label': t('statsTitle') },
    h('span', { class: 'goal-card-ring' }, ring(46, 4.5, p), h('span', { class: 'gr-center', text: p >= 1 ? '✓' : String(min) })),
    h('span', { class: 'goal-card-text' },
      h('strong', { text: p >= 1 ? t('goalDone') : t('goalOf', { a: min, b: goal }) }),
      h('small', { text: p >= 1 ? t('today') + ' · ' + fmtDuration(d.ms) : t('goalLeft', { n: Math.max(1, goal - min) }) })),
    h('span', { class: 'goal-card-streak' + (s.current ? ' on' : '') }, h('span', { text: '🔥' }), h('b', { text: nf(s.current) })),
    h('span', { class: 'chev', text: '›' }));
}

/** Полный экран статистики */
export function statsSheet(ctx) {
  const body = h('div', { class: 'stats' });
  const paint = () => {
    const d = today();
    const goal = stats.goalMin;
    const s = streak();
    const tot = totals();
    const p = d.ms / (goal * 60000);

    // Цель и серия
    const hero = h('section', { class: 'stats-hero' },
      h('div', { class: 'stats-ring' }, ring(132, 3.6, p, 'big'),
        h('div', { class: 'stats-ring-center' }, h('strong', { text: nf(Math.floor(d.ms / 60000)) }), h('small', { text: t('goalOf', { a: '', b: goal }).replace(/^\s*/, '') }))),
      h('div', { class: 'stats-streak' },
        h('div', { class: 'streak-flame' + (s.current ? ' on' : ''), text: '🔥' }),
        h('strong', { text: t('streakN', { n: nf(s.current), d: pl(s.current, 'days') }) }),
        h('small', { text: t('bestStreak', { n: nf(s.best), d: pl(s.best, 'days') }) })));

    const goals = [5, 10, 15, 20, 30, 60];
    const goalSel = h('div', { class: 'segmented goal-seg', role: 'radiogroup', 'aria-label': t('dailyGoal') },
      goals.map((g) => h('button', { role: 'radio', 'aria-checked': String(g === goal), onClick: () => { setGoal(g); haptic(); } }, String(g))));

    // Неделя
    const week = lastDays(7);
    const maxMs = Math.max(goal * 60000, ...week.map((x) => x.ms));
    const wd = new Intl.DateTimeFormat(lang, { weekday: 'short' });
    const weekEl = h('div', { class: 'week-chart' },
      h('div', { class: 'week-goal', style: { bottom: `calc(${(goal * 60000 / maxMs).toFixed(4)} * (100% - 40px) + 22px)` } }),
      week.map((x, i) => h('div', { class: 'week-col' + (i === 6 ? ' today' : '') },
        h('span', { class: 'week-val', text: x.ms >= 60000 ? String(Math.round(x.ms / 60000)) : '' }),
        h('span', { class: 'week-bar' + (x.met ? ' met' : ''), style: { height: `calc(${Math.max(x.ms ? 0.03 : 0, x.ms / maxMs).toFixed(4)} * (100% - 40px))` } }),
        h('small', { text: wd.format(x.date).replace('.', '') }))));

    // Календарь 5 недель (с понедельника)
    const now = new Date();
    const dow = (now.getDay() + 6) % 7; // 0 = понедельник
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow - 28);
    const cells = [];
    for (let i = 0; i < 35; i++) {
      const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const x = stats.days[k];
      const future = dt > now;
      const lvl = !x || x.ms < 60000 ? 0 : x.met ? 4 : x.ms >= goal * 30000 ? 3 : x.ms >= goal * 12000 ? 2 : 1;
      cells.push(h('span', { class: `cal-cell l${lvl}` + (future ? ' future' : '') + (k === dayKeyNow() ? ' now' : ''), title: k, text: String(dt.getDate()) }));
    }
    const wdn = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
    const calHead = Array.from({ length: 7 }, (_, i) => h('small', { text: wdn.format(new Date(2024, 0, 1 + i)) }));
    const cal = h('div', { class: 'calendar' }, calHead, cells);

    // Итоги
    const tiles = [
      ['⏱️', fmtDuration(tot.ms), t('totalTime')],
      ['📖', nf(Math.round(tot.words)), t('totalWords')],
      ['📚', nf(tot.books), t('booksDone')],
      ['⚡', tot.wpm ? `${nf(tot.wpm)} ${t('wpmShort')}` : '—', t('avgSpeed')],
      ['📄', nf(tot.pages), t('pagesTurned')],
      ['🔥', `${nf(s.best)} ${pl(s.best, 'days')}`, t('bestStreak', { n: '', d: '' }).replace(/[:\s]+$/, '')],
    ].map(([ic, big, small]) => h('div', { class: 'stat-tile' }, h('span', { class: 'stat-ic', text: ic }), h('strong', { text: big }), h('small', { text: small })));

    // Достижения живут во вкладке «Путь» — здесь только ссылка туда с последними полученными
    const got = ACHIEVEMENTS.filter((a) => stats.unlocked[a.id]).sort((a, b) => stats.unlocked[b.id] - stats.unlocked[a.id]);
    const achRow = h('button', { class: 'group-row ach-row', onClick: () => { s0.close(); setTimeout(() => ctx.go('#/journey'), 220); } },
      h('span', { class: 'ach-row-ic', 'aria-hidden': 'true', text: got.slice(0, 3).map((a) => a.icon).join(' ') || '🏅' }),
      h('span', {}, h('strong', { text: t('achievements') }), h('small', { class: 'block muted', text: t('jAchCount', { a: nf(got.length), b: nf(ACHIEVEMENTS.length) }) + ' · ' + t('journey') })),
      h('span', { class: 'chev', text: '›' }));

    // Тест скорости
    const lt = lastTest();
    const test = h('section', { class: 'test-card' },
      h('div', { class: 'test-card-text' }, h('strong', { text: t('speedTest') }),
        h('small', { text: lt ? `${t('stNormal')} ${t('stOf', { a: nf(lt.normal) })} · ${t('stWithFixa')} ${t('stOf', { a: nf(lt.fixa) })}` : t('speedTestSub') })),
      h('button', { class: 'btn primary small', onClick: () => import('./speedtest.js').then((m) => { s0.close(); setTimeout(() => m.openSpeedTest(ctx), 220); }) }, lt ? t('retakeTest') : t('takeTest')));

    // Поделиться (картинку готовим заранее — так «Поделиться» работает в Safari)
    let file = null;
    const shareBtn = h('button', { class: 'btn big', disabled: true, onClick: () => shareFile(file) }, icon('share', 18), t('shareStats'));
    prepare(statsCard({ streak: s.current, totals: tot, week }), 'fixa-stats.png').then((f) => { file = f; shareBtn.disabled = !f; });

    body.replaceChildren(
      h('h3', { class: 'sheet-title', text: t('statsTitle') }),
      hero,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: t('dailyGoal') + ', ' + t('mOnly', { m: '' }).trim() }), goalSel),
      h('section', { class: 'ap-group' }, h('h4', { class: 'ap-title', text: t('thisWeek') }), weekEl),
      h('section', { class: 'ap-group' }, h('h4', { class: 'ap-title', text: t('last5w') }), cal),
      h('section', { class: 'ap-group' }, h('div', { class: 'stat-tiles' }, tiles)),
      test,
      h('section', { class: 'group' }, achRow),
      shareBtn,
      h('p', { class: 'muted small center', text: tot.ms < 60000 ? t('noReadingYet') : t('statsPrivacy') }));
  };
  const off = onStats((type) => { if (type === 'change') paint(); });
  const s0 = sheet(body, { tall: true, label: t('statsTitle'), onClose: () => { off(); if (location.hash === '#/stats') leaveSheetRoute('#/'); } });
  paint();
  return s0;
}

function dayKeyNow() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
