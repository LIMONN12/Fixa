// Сквозные тесты «резинки» на краях прокрутки и жеста «потянуть, чтобы обновить».
// Касания подаются через DevTools — они идут тем же путём, что и настоящий палец.
// node tests/e2e-bounce.mjs
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from './devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });

const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) {
    failed++;
    results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]);
    await touch('touchEnd', []).catch(() => {});
    await page.screenshot({ path: SHOTS + 'fail-bounce' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url, env } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript(() => {
  window.__fixaNoVT = true;
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
  if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  localStorage.setItem('fixa.installDismissed', '1');
});

const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
/** Палец идёт по точкам и остаётся на экране; lift() — отпустить */
async function drag(from, to, steps = 12) {
  await touch('touchStart', [from]);
  await moveTo(from, to, steps);
}
async function moveTo(from, to, steps = 12) {
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]);
    await page.waitForTimeout(16);
  }
}
const lift = () => touch('touchEnd', []);
const closeSheets = async () => { for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); } };
/** Сдвиг содержимого страницы (px) и положение прокрутки */
const pageState = () => page.evaluate(() => {
  const m = document.querySelector('.page > main.lib-main, .library > main.lib-main');
  const t = m ? getComputedStyle(m).translate : 'none';
  return { off: t === 'none' ? 0 : parseFloat(t.split(' ')[1] || '0'), y: Math.round(scrollY), max: Math.round(document.scrollingElement.scrollHeight - innerHeight), ptr: !!document.querySelector('.ptr'), ready: !!document.querySelector('.ptr.ready'), busy: !!document.querySelector('.ptr.busy') };
});
const elState = (sel, v = '--by') => page.evaluate(([sel, v]) => {
  const el = document.querySelector(sel);
  return { on: el.classList.contains('fx-bounce'), off: parseFloat(el.style.getPropertyValue(v)) || 0, top: Math.round(el.scrollTop), left: Math.round(el.scrollLeft), max: Math.round(el.scrollHeight - el.clientHeight) };
}, [sel, v]);
const settle = () => page.waitForFunction(() => {
  const m = document.querySelector('.page > main.lib-main, .library > main.lib-main');
  return (!m || getComputedStyle(m).translate === 'none') && !document.querySelector('.fx-bounce') && !document.querySelector('.ptr');
}, null, { timeout: 4000 });

// Каталог портала на 30 книг — чтобы страница прокручивалась
await page.goto(url + '/#/portal');
await page.waitForSelector('.pstate, .pcard:not(.skeleton)');
const t = Math.floor(Date.now() / 1000);
env.DB.raw.prepare("INSERT INTO users (id, handle, name, created) VALUES ('seeduser00000001', 'library', 'Библиотека', ?)").run(t);
const ins = env.DB.raw.prepare("INSERT INTO books (id, owner, title, author, genre, size, chunks, visibility, search, created, updated) VALUES (?, 'seeduser00000001', ?, 'Автор', ?, 1000, 0, 'public', ?, ?, ?)");
for (let i = 0; i < 30; i++) ins.run('seedbook' + String(i).padStart(4, '0'), 'Книга номер ' + (i + 1), i % 2 ? 'fantasy' : 'classics', 'книга номер ' + (i + 1), t - i, t - i);
await page.reload();
await page.waitForSelector('.pcard:not(.skeleton)');
await page.waitForTimeout(400);

await step('Верх страницы: тянем вниз — содержимое идёт за пальцем с сопротивлением и возвращается', async () => {
  await drag([195, 300], [195, 360]);
  const s = await pageState();
  assert(s.off > 12 && s.off < 60 * 0.6, 'сдвиг при 60 px: ' + s.off);
  assert(s.y === 0, 'прокрутка стоит на месте: ' + s.y);
  assert(s.ptr && !s.ready, 'индикатор обновления виден, но ещё не «готов»');
  await moveTo([195, 360], [195, 700]);
  const far = await pageState();
  assert(far.off > s.off * 2 && far.off < 400 * 0.5, 'сопротивление растёт: ' + far.off);
  await page.screenshot({ path: SHOTS + 'bounce-01-pull.png' });
  // Возвращаем палец почти к началу и отпускаем — без обновления
  await moveTo([195, 700], [195, 330]);
  const back = await pageState();
  assert(back.off > 0 && back.off < 30 && !back.ready && back.y === 0, 'палец вернулся: ' + JSON.stringify(back));
  let asked = false;
  const onReq = (r) => { if (r.url().includes('/api/books')) asked = true; };
  page.on('request', onReq);
  await lift();
  await settle();
  page.off('request', onReq);
  assert(!asked, 'короткое оттягивание не обновляет');
});

await step('Потянуть, чтобы обновить: каталог перезагружается, карточки на месте', async () => {
  env.DB.raw.prepare("UPDATE books SET title = 'Свежая книга' WHERE id = 'seedbook0000'").run();
  await drag([195, 300], [195, 520], 14);
  const s = await pageState();
  assert(s.ready, 'индикатор «готов»: ' + JSON.stringify(s));
  const req = page.waitForRequest((r) => r.url().includes('/api/books?'), { timeout: 3000 });
  await lift();
  await req;
  await page.waitForTimeout(380);
  const mid = await pageState();
  assert(mid.busy && mid.off > 40 && mid.off < 66, 'экран держится, пока идёт обновление: ' + JSON.stringify(mid));
  assert(await page.locator('.pcard.skeleton').count() === 0, 'карточки не заменяются заглушками');
  await settle();
  assert((await page.textContent('.plist .pcard')).includes('Свежая книга'), 'список обновлён');
  assert((await pageState()).y === 0, 'остались вверху');
});

await step('Низ страницы: тянем вверх — резинка, прокрутка не уезжает', async () => {
  await page.evaluate(() => window.scrollTo(0, 1e6));
  await page.waitForTimeout(200);
  const before = await pageState();
  assert(before.y >= before.max - 1 && before.max > 500, 'мы внизу: ' + JSON.stringify(before));
  await drag([195, 600], [195, 350]);
  const s = await pageState();
  assert(s.off < -40 && s.off > -250 * 0.6, 'сдвиг вверх: ' + s.off);
  assert(Math.abs(s.y - before.max) <= 1 && !s.ptr, 'прокрутка на краю, индикатора обновления нет');
  await page.screenshot({ path: SHOTS + 'bounce-02-bottom.png' });
  await lift();
  await settle();
  assert(Math.abs((await pageState()).y - before.max) <= 1, 'после возврата — там же');
});

await step('Передумали: палец идёт обратно — сначала уходит оттяжка, потом листается страница', async () => {
  await drag([195, 600], [195, 450]);
  const pulled = await pageState();
  assert(pulled.off < -30, 'оттянуто: ' + pulled.off);
  await moveTo([195, 450], [195, 560], 10);
  const mid = await pageState();
  assert(mid.off < 0 && mid.off > pulled.off && Math.abs(mid.y - mid.max) <= 2, 'оттяжка уменьшилась, страница на краю: ' + JSON.stringify(mid));
  await moveTo([195, 560], [195, 780], 14);
  const past = await pageState();
  assert(past.off === 0, 'оттяжка снята: ' + past.off);
  assert(past.y < past.max - 60, 'страница пошла вниз за пальцем: ' + JSON.stringify(past));
  await lift();
  await settle();
});

await step('Инерция: быстрый бросок до верха — мягкий отскок', async () => {
  await page.evaluate(() => {
    // Не слишком далеко от верха: длина броска в Chrome без экрана зависит от нагрузки на машину
    window.scrollTo(0, 500);
    window.__peak = 0;
    const m = document.querySelector('.page > main.lib-main');
    const loop = () => { const t = getComputedStyle(m).translate; const v = t === 'none' ? 0 : parseFloat(t.split(' ')[1] || '0'); if (Math.abs(v) > Math.abs(window.__peak)) window.__peak = v; if (!window.__stop) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  await page.waitForTimeout(150);
  // Короткий быстрый свайп вниз: палец отпущен задолго до края, дальше страница едет сама.
  // Сила броска в Chrome без экрана зависит от загрузки машины: если не доехали — бросаем ещё раз
  let atTop = false;
  for (let attempt = 0; attempt < 3 && !atTop; attempt++) {
    await touch('touchStart', [[195, 300]]);
    for (let i = 1; i <= 5; i++) { await touch('touchMove', [[195, 300 + i * 55]]); await page.waitForTimeout(8); }
    await lift();
    atTop = await page.waitForFunction(() => scrollY === 0, null, { timeout: 4000 }).then(() => true, () => false);
  }
  assert(atTop, 'не доехали до верха, scrollY = ' + await page.evaluate(() => scrollY));
  await page.waitForTimeout(700);
  const peak = await page.evaluate(() => { window.__stop = true; return window.__peak; });
  assert(peak > 4, 'отскок у верхнего края: ' + peak);
  await settle();
});

await step('Горизонтальная лента жанров: тянется за край и возвращается', async () => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  const box = await page.locator('.portal .gchips').boundingBox();
  const y = box.y + box.height / 2;
  await drag([120, y], [260, y]);
  const s = await elState('.portal .gchips', '--bx');
  assert(s.on && s.off > 20 && s.left === 0, 'лента оттянута вправо: ' + JSON.stringify(s));
  assert((await pageState()).off === 0, 'страница при этом не двигается');
  await lift();
  await settle();
  // В конец ленты — и за край влево
  await page.evaluate(() => { const el = document.querySelector('.portal .gchips'); el.scrollLeft = el.scrollWidth; });
  await drag([260, y], [120, y]);
  const e = await elState('.portal .gchips', '--bx');
  assert(e.on && e.off < -20, 'оттянута влево: ' + JSON.stringify(e));
  await lift();
  await settle();
});

await step('Библиотека (короткая страница): пружинит, но «обновить» не предлагает', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.library .lib-main');
  await page.waitForTimeout(500);
  await drag([195, 400], [195, 600]);
  const s = await pageState();
  assert(s.off > 40 && !s.ptr, 'сдвиг без индикатора: ' + JSON.stringify(s));
  await lift();
  await settle();
  await drag([195, 500], [195, 300]);
  assert((await pageState()).off < -40, 'и вверх тоже');
  await lift();
  await settle();
});

await step('Лист настроек: низ пружинит, верх тянет сам лист (как раньше)', async () => {
  await page.goto(url + '/#/settings');
  await page.waitForSelector('dialog .sheet-panel');
  await page.waitForTimeout(400);
  await page.evaluate(() => { const p = document.querySelector('dialog .sheet-panel'); p.scrollTop = p.scrollHeight; });
  await page.waitForTimeout(100);
  const before = await elState('dialog .sheet-panel');
  assert(before.max > 100 && before.top >= before.max - 1, 'лист прокручен до конца: ' + JSON.stringify(before));
  await drag([195, 600], [195, 380]);
  const s = await elState('dialog .sheet-panel');
  assert(s.on && s.off < -40 && s.top >= s.max - 1, 'низ листа оттянут: ' + JSON.stringify(s));
  const grab = await page.evaluate(() => getComputedStyle(document.querySelector('dialog .grabber-zone')).translate);
  assert(grab === 'none', 'ручка листа на месте');
  await page.screenshot({ path: SHOTS + 'bounce-03-sheet.png' });
  await lift();
  await settle();
  // Вверху листа: тянем вниз — едет весь лист, содержимое внутри не пружинит
  await page.evaluate(() => { document.querySelector('dialog .sheet-panel').scrollTop = 0; });
  await page.waitForTimeout(100);
  await drag([195, 420], [195, 500]);
  const top = await page.evaluate(() => ({ tr: document.querySelector('dialog .sheet-panel').style.transform, on: document.querySelector('dialog .sheet-panel').classList.contains('fx-bounce') }));
  assert(/translateY\((\d+)/.test(top.tr) && !top.on, 'лист едет за пальцем: ' + JSON.stringify(top));
  await lift();
  await page.waitForTimeout(500);
  assert(await page.locator('dialog[open]').count() === 1, 'короткое движение лист не закрывает');
  await closeSheets();
});

await step('Список внутри листа: прокрученный список листается сам, лист не уезжает', async () => {
  // Книга с 80 абзацами, в каждом — искомое слово: результаты поиска образуют длинный список
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  await page.fill('dialog textarea', Array.from({ length: 80 }, (_, i) => `Абзац ${i + 1}: здесь спрятано слово резинка.`).join('\n\n'));
  await page.fill('dialog .compose input', 'Про резинку');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  await page.click('.rd-search-btn');
  await page.fill('dialog .bs input', 'резинка');
  await page.waitForSelector('dialog .bs-hit');
  await page.evaluate(() => document.activeElement?.blur());
  await page.evaluate(() => { document.querySelector('dialog .bs-out').scrollTop = 600; });
  await page.waitForTimeout(150);
  const box = await page.locator('dialog .bs-out').boundingBox();
  const y0 = box.y + 80;
  await drag([195, y0], [195, y0 + 220]);
  const s = await page.evaluate(() => ({ tr: document.querySelector('dialog .sheet-panel').style.transform, top: document.querySelector('dialog .bs-out').scrollTop }));
  assert(!s.tr, 'лист стоит на месте: ' + s.tr);
  assert(s.top < 600 - 120, 'список прокрутился назад: ' + s.top);
  await lift();
  await page.waitForTimeout(600);
  // До конца списка и дальше — пружинит сам список
  await page.evaluate(() => { const el = document.querySelector('dialog .bs-out'); el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(150);
  await drag([195, y0 + 220], [195, y0]);
  const e = await elState('dialog .bs-out');
  assert(e.on && e.off < -30, 'конец списка оттянут: ' + JSON.stringify(e));
  await lift();
  await settle();
  await closeSheets();
});

await step('Читалка не затронута: страницы листаются, ничего не пружинит', async () => {
  const before = await page.textContent('.rd-foot-page');
  await drag([300, 400], [80, 400], 8);
  await lift();
  await page.waitForTimeout(800);
  assert(await page.textContent('.rd-foot-page') !== before, 'свайп перелистнул страницу');
  assert(await page.locator('.fx-bounce').count() === 0, 'в постраничной читалке резинки нет');
});

await step('Читалка в режиме «Лента»: текст пружинит у начала и конца, место чтения не сбивается', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance button', { hasText: 'Лента' }).first().click();
  await page.waitForTimeout(400);
  await closeSheets();
  await page.waitForSelector('.reader .rd-text p[data-p]');
  await page.evaluate(() => { document.querySelector('.reader').scrollTop = 0; });
  await page.waitForTimeout(200);
  await drag([195, 300], [195, 520]);
  const top = await elState('.reader');
  assert(top.on && top.off > 40 && top.top === 0, 'начало текста оттянуто: ' + JSON.stringify(top));
  await lift();
  await settle();
  await page.evaluate(() => { const r = document.querySelector('.reader'); r.scrollTop = r.scrollHeight; });
  await page.waitForTimeout(600);
  await page.evaluate(() => { const r = document.querySelector('.reader'); r.scrollTop = r.scrollHeight; });
  await page.waitForTimeout(200);
  await drag([195, 600], [195, 380]);
  const end = await elState('.reader');
  assert(end.on && end.off < -40 && end.top >= end.max - 1, 'конец текста оттянут: ' + JSON.stringify(end));
  await lift();
  await settle();
  assert(await page.locator('.rd-bar').count() === 1 && (await page.evaluate(() => location.hash)).startsWith('#/read/'), 'книга открыта');
  await page.click('[aria-label="Оформление"]');
  await page.locator('.appearance button', { hasText: 'Сдвиг' }).first().click();
  await page.waitForTimeout(300);
  await closeSheets();
});

await step('Вкладки помнят место: портал открывается сразу и там же, где его оставили', async () => {
  // Библиотека в 2.0 длиннее (карточки «С чего начать», цель) — оставляем её наверху, чтобы она запомнила это место
  await page.goto(url + '/#/');
  await page.waitForSelector('.library .lib-main');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await page.click('.tabbar .portal-tab');
  await page.waitForSelector('.portal');
  await page.waitForSelector('.pcard:not(.skeleton)');
  await page.evaluate(() => window.scrollTo(0, 1400));
  await page.waitForTimeout(150);
  await page.click('.tabbar .library-tab');
  await page.waitForSelector('.library .lib-main');
  await page.waitForTimeout(200);
  assert((await pageState()).y === 0, 'библиотека открылась сверху, а не посередине');
  let asked = 0, skeletons = 0;
  const onReq = (r) => { if (r.url().includes('/api/books?')) asked++; };
  page.on('request', onReq);
  await page.click('.tabbar .portal-tab');
  await page.waitForSelector('.portal .pcard');
  skeletons = await page.locator('.pcard.skeleton').count();
  await page.waitForTimeout(300);
  page.off('request', onReq);
  const s = await pageState();
  assert(skeletons === 0, 'каталог показан сразу, без заглушек');
  assert(Math.abs(s.y - 1400) <= 2, 'место прокрутки восстановлено: ' + s.y);
  assert(asked === 0, 'свежая копия — без лишнего запроса к серверу: ' + asked);
  // Касание заголовка — наверх
  await page.locator('.lib-bar h1').click();
  await page.waitForFunction(() => scrollY === 0, null, { timeout: 3000 });
});

await step('«Меньше движения» в настройках системы — резинка выключена', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.pcard:not(.skeleton)');
  await page.waitForTimeout(300);
  await drag([195, 300], [195, 520]);
  const s = await pageState();
  assert(s.off === 0 && !s.ptr, 'ничего не двигается: ' + JSON.stringify(s));
  await lift();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errors.length === 0, 'console: ' + errors.slice(0, 3).join(' | '));
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
