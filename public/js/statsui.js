// Экран статистики и карточка цели дня в библиотеке
import { h, icon, sheet, haptic, toast, leaveSheetRoute } from './ui.js';
import { t, nf, pl, fmtDuration, lang } from './i18n.js';
import { stats, today, streak, totals, lastDays, setGoal, lastTest, onStats, dayKey, dayTotalMs, dayTotalPages } from './stats.js';
import { markStart } from './cosmetics.js';
import { ACHIEVEMENTS, GENRES, readShare } from './journey-rules.js';
import { books, allReads } from './journey.js';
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
  const ms = dayTotalMs(today());
  const goal = stats.goalMin;
  const min = Math.floor(ms / 60000);
  const p = ms / (goal * 60000);
  const s = streak();
  return h('button', { class: 'goal-card', onClick: onOpen, 'aria-label': t('statsTitle') },
    h('span', { class: 'goal-card-ring' }, ring(46, 4.5, p), h('span', { class: 'gr-center', text: p >= 1 ? '✓' : String(min) })),
    h('span', { class: 'goal-card-text' },
      h('strong', { text: p >= 1 ? t('goalDone') : t('goalOf', { a: min, b: goal }) }),
      h('small', { text: p >= 1 ? t('today') + ' · ' + fmtDuration(ms) : t('goalLeft', { n: Math.max(1, goal - min) }) })),
    h('span', { class: 'goal-card-streak' + (s.current ? ' on' : '') }, h('span', { text: '🔥' }), h('b', { text: nf(s.current) })),
    h('span', { class: 'chev', text: '›' }));
}

// ---------------- Год чтения: тепловая карта и книги в цифрах ----------------
const minutesLevel = (ms) => (ms < 60000 ? 0 : ms < 15 * 60000 ? 1 : ms < 30 * 60000 ? 2 : ms < 60 * 60000 ? 3 : 4);

function heatmap(year, onDay) {
  const now = new Date();
  const jan1 = new Date(year, 0, 1);
  const first = new Date(year, 0, 1 - ((jan1.getDay() + 6) % 7)); // понедельник недели с 1 января
  const last = new Date(year, 11, 31);
  const cells = [], months = [];
  let col = 0;
  for (let d = new Date(first); d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const k = dayKey(d);
    const x = stats.days[k];
    const out = d.getFullYear() !== year, future = d > now;
    const dow = (d.getDay() + 6) % 7;
    if (dow === 0 && d.getDate() <= 7 && !out) months.push([col, d]);
    cells.push(h('button', { class: `hm-cell l${out || future ? 0 : minutesLevel(dayTotalMs(x))}` + (out ? ' out' : '') + (future ? ' future' : '') + (k === dayKey() ? ' now' : ''),
      'aria-label': d.toLocaleDateString(lang, { day: 'numeric', month: 'long' }), tabindex: out ? '-1' : null, disabled: out,
      onClick: () => onDay(d) }));
    if (dow === 6) col++;
  }
  const mf = new Intl.DateTimeFormat(lang, { month: 'short' });
  const legend = h('div', { class: 'hm-legend' }, h('small', { text: t('stLess') }), [0, 1, 2, 3, 4].map((l) => h('i', { class: 'hm-cell l' + l })), h('small', { text: t('stMore') }));
  const grid = h('div', { class: 'hm-grid', style: { '--cols': col + 1 } }, cells);
  const head = h('div', { class: 'hm-months', style: { '--cols': col + 1 } }, months.map(([c, d]) => h('small', { style: { gridColumn: String(c + 1) }, text: mf.format(d).replace('.', '') })));
  const scroll = h('div', { class: 'hm-scroll' }, head, grid);
  // Свежие недели — справа: показываем их сразу
  requestAnimationFrame(() => { scroll.scrollLeft = scroll.scrollWidth; });
  return h('div', { class: 'hm' }, scroll, legend);
}

function dayDetail(d) {
  const k = dayKey(d);
  const x = stats.days[k] || {};
  const done = allReads().filter((r) => dayKey(new Date(r.finished)) === k).length;
  const date = d.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  const ms = dayTotalMs(x), pg = dayTotalPages(x);
  if (ms < 60000) return `${date}: ${t('stNoReading')}`;
  return `${date}: ` + [fmtDuration(ms), pg ? `${nf(pg)} ${pl(pg, 'pages')}` : '', x.s ? t('stSessionsN', { n: nf(x.s), w: pl(x.s, 'sessions') }) : '', done ? t('stBooksDoneN', { n: nf(done) }) : ''].filter(Boolean).join(' · ');
}

function bookNumbers(year) {
  const list = books();
  const firsts = allReads().filter((r) => (r.n | 0) === 1);
  const pages = list.reduce((s0, b) => s0 + b.pages, 0);
  const rated = list.filter((b) => b.rating);
  const longest = [...list].sort((a, b) => b.pages - a.pages)[0];
  const fastest = firsts.filter((r) => !r.legacy && r.started && r.finished > r.started && readShare(r) >= 0.5).sort((a, b) => (a.finished - a.started) - (b.finished - b.started))[0];
  const days = Object.values(stats.days);
  const readingDays = days.filter((d) => dayTotalMs(d) >= 60000).length;
  const sess = days.reduce((s0, d) => s0 + (d.s || 0), 0);
  const sessMs = days.filter((d) => d.s).reduce((s0, d) => s0 + dayTotalMs(d), 0);
  const hours = Array.isArray(stats.hours) ? stats.hours : [];
  const favHour = hours.some((x) => x > 0) ? hours.indexOf(Math.max(...hours)) : -1;
  const byDow = [0, 0, 0, 0, 0, 0, 0];
  for (const [k, d] of Object.entries(stats.days)) { const [y, m, dd] = k.split('-').map(Number); byDow[new Date(y, m - 1, dd).getDay()] += dayTotalMs(d); }
  const favDow = byDow.some((x) => x > 0) ? byDow.indexOf(Math.max(...byDow)) : -1;
  const wd = new Intl.DateTimeFormat(lang, { weekday: 'long' });
  const span = (ms) => (ms < 864e5 ? fmtDuration(ms) : `${nf(Math.round(ms / 864e5))} ${pl(Math.round(ms / 864e5), 'days')}`);
  const tile = (ic, big, small) => h('div', { class: 'stat-tile' }, h('span', { class: 'stat-ic', text: ic }), h('strong', { text: big }), h('small', { text: small }));
  const tiles = [
    tile('📚', nf(list.length), t('stTotalBooks')),
    tile('📄', nf(pages), t('stTotalPages')),
    list.length ? tile('📏', `${nf(Math.round(pages / list.length))} ${pl(Math.round(pages / list.length), 'pages')}`, t('stAvgBook')) : null,
    rated.length ? tile('⭐', (rated.reduce((s0, b) => s0 + b.rating, 0) / rated.length).toFixed(1).replace('.', lang === 'en' ? '.' : ','), t('stAvgRating')) : null,
    longest ? tile('🏔️', `${nf(longest.pages)} ${pl(longest.pages, 'pages')}`, `${t('stLongest')} · ${longest.title}`) : null,
    fastest ? tile('🌬️', span(fastest.finished - fastest.started), `${t('stFastest')} · ${fastest.title}`) : null,
    tile('📅', nf(readingDays), t('stReadingDays')),
    sess ? tile('⏳', fmtDuration(sessMs / sess), t('stAvgSession')) : null,
    stats.longestMs ? tile('🏃', fmtDuration(stats.longestMs), t('stLongSession')) : null,
    favHour >= 0 ? tile('🕰️', `${String(favHour).padStart(2, '0')}:00–${String((favHour + 1) % 24).padStart(2, '0')}:00`, t('stFavHour')) : null,
    favDow >= 0 ? tile('🗓️', wd.format(new Date(2024, 0, 7 + favDow)), t('stFavDay')) : null,
  ].filter(Boolean);
  // Книги по месяцам выбранного года
  const months = Array(12).fill(0);
  // «Уже прочитанные» (добавлены без отметок) не относятся ни к какому месяцу
  for (const b of list) for (const r of b.reads) { const d = new Date(r.finished); if (r.kind !== 2 && d.getFullYear() === year) months[d.getMonth()]++; }
  const maxM = Math.max(1, ...months);
  const mf = new Intl.DateTimeFormat(lang, { month: 'narrow' });
  const bars = months.some((x) => x) ? h('div', { class: 'mo-chart' }, months.map((n, i) => h('div', { class: 'mo-col' },
    h('span', { class: 'mo-val', text: n ? String(n) : '' }),
    h('span', { class: 'mo-bar', style: { height: `calc(${(n / maxM).toFixed(3)} * (100% - 34px))` } }),
    h('small', { text: mf.format(new Date(2024, i, 1)) })))) : null;
  // Чаще всего: жанры и авторы
  const top = (keyOf, label) => {
    const m = new Map();
    for (const b of list) { const k = keyOf(b); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${label(k)} · ${n}`).join(', ');
  };
  const genres = top((b) => (GENRES.includes(b.genre) && b.genre !== 'other' ? b.genre : ''), (g) => t('g_' + g));
  const authors = top((b) => b.author, (a) => a);
  return { tiles, bars, genres, authors };
}

/** Полный экран статистики */
export function statsSheet(ctx) {
  const body = h('div', { class: 'stats' });
  let hmYear = new Date().getFullYear();
  let hmDay = null;
  const paint = () => {
    const dms = dayTotalMs(today());
    const goal = stats.goalMin;
    const s = streak();
    const tot = totals();
    const p = dms / (goal * 60000);

    // Цель и серия
    const hero = h('section', { class: 'stats-hero' },
      h('div', { class: 'stats-ring' }, ring(132, 3.6, p, 'big'),
        h('div', { class: 'stats-ring-center' }, h('strong', { text: nf(Math.floor(dms / 60000)) }), h('small', { text: t('goalOf', { a: '', b: goal }).replace(/^\s*/, '') }))),
      h('div', { class: 'stats-streak' },
        h('div', { class: 'streak-flame' + (s.current ? ' on' : ''), text: '🔥' }),
        h('strong', { text: t('streakN', { n: nf(s.current), d: pl(s.current, 'days') }) }),
        h('small', { text: t('bestStreak', { n: nf(s.best), d: pl(s.best, 'days') }) })));

    const goals = [5, 10, 15, 20, 30, 60];
    const goalSel = h('div', { class: 'segmented goal-seg', role: 'radiogroup', 'aria-label': t('dailyGoal') },
      goals.map((g) => h('button', { role: 'radio', 'aria-checked': String(g === goal), onClick: () => { setGoal(g); markStart('goal'); haptic(); } }, String(g))));

    // Неделя
    const week = lastDays(7).map((x) => ({ ...x, ms: dayTotalMs(x) }));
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
      const xm = dayTotalMs(x);
      const future = dt > now;
      const lvl = !x || xm < 60000 ? 0 : x.met ? 4 : xm >= goal * 30000 ? 3 : xm >= goal * 12000 ? 2 : 1;
      cells.push(h('span', { class: `cal-cell l${lvl}` + (future ? ' future' : '') + (k === dayKeyNow() ? ' now' : ''), title: k, text: String(dt.getDate()) }));
    }
    const wdn = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
    const calHead = Array.from({ length: 7 }, (_, i) => h('small', { text: wdn.format(new Date(2024, 0, 1 + i)) }));
    const cal = h('div', { class: 'calendar' }, calHead, cells);

    // Год чтения (тепловая карта) и книги в цифрах
    const thisYear = new Date().getFullYear();
    const hasPrev = Object.keys(stats.days).some((k) => k.startsWith(String(thisYear - 1))) || allReads().some((r) => new Date(r.finished).getFullYear() === thisYear - 1);
    const yearSel = hasPrev ? h('div', { class: 'segmented hm-years', role: 'radiogroup', 'aria-label': t('stYear') },
      [thisYear - 1, thisYear].map((y) => h('button', { role: 'radio', 'aria-checked': String(y === hmYear), onClick: () => { hmYear = y; hmDay = null; haptic(); paint(); } }, String(y)))) : null;
    const detail = h('p', { class: 'small muted hm-detail', 'aria-live': 'polite', text: hmDay ? dayDetail(hmDay) : '' });
    const hm = heatmap(hmYear, (d) => { hmDay = d; detail.textContent = dayDetail(d); haptic(4); });
    const nums = bookNumbers(hmYear);

    // Итоги
    const tiles = [
      ['⏱️', fmtDuration(tot.all), t('totalTime')],
      ['📖', nf(Math.round(tot.words)), t('totalWords')],
      ['📚', nf(Math.max(tot.books, books().length)), t('booksDone')],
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
      h('section', { class: 'ap-group' }, h('div', { class: 'hm-head' }, h('h4', { class: 'ap-title', text: t('stYear') }), yearSel), hm, detail),
      h('section', { class: 'ap-group' }, h('h4', { class: 'ap-title', text: t('stBooks') }), h('div', { class: 'stat-tiles' }, nums.tiles),
        nums.genres ? h('p', { class: 'small' }, h('strong', { text: t('stTopGenres') + ': ' }), nums.genres) : null,
        nums.authors ? h('p', { class: 'small' }, h('strong', { text: t('stTopAuthors') + ': ' }), nums.authors) : null),
      nums.bars ? h('section', { class: 'ap-group' }, h('h4', { class: 'ap-title', text: `${t('stMonths')} · ${hmYear}` }), nums.bars) : null,
      h('section', { class: 'ap-group' }, h('div', { class: 'stat-tiles' }, tiles)),
      test,
      h('section', { class: 'group' }, achRow),
      shareBtn,
      h('p', { class: 'muted small center', text: tot.all < 60000 ? t('noReadingYet') : t('statsPrivacy') }));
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
