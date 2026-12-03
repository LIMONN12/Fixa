// Сквозные тесты читалки: закладки, ползунок по книге, «вернуться», время глав, экран не гаснет.
// node tests/e2e-reader.mjs
import { createRequire } from 'node:module';
import { mkdir, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    await page.screenshot({ path: SHOTS + 'fail-reader' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const paras = (n, tag) => Array.from({ length: n }, (_, i) => `<p>${tag}, абзац ${i + 1}. Обычный текст книги, чтобы страниц было много и было что листать вперёд и назад.</p>`).join('');
const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><author><first-name>Тест</first-name><last-name>Автор</last-name></author><book-title>Книга с закладками</book-title><lang>ru</lang></title-info></description>
<body>
<section><title><p>Глава первая</p></title>${paras(40, 'Первая')}</section>
<section><title><p>Глава вторая</p></title>${paras(40, 'Вторая')}</section>
<section><title><p>Глава третья</p></title>${paras(40, 'Третья')}</section>
<section><title><p>Глава четвёртая</p></title>${paras(40, 'Четвёртая')}</section>
</body></FictionBook>`;
const dir = await mkdtemp(join(tmpdir(), 'fixa-reader-'));
const bookFile = join(dir, 'marks.fb2');
await writeFile(bookFile, fb2);

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript(() => {
  window.__fixaNoVT = true;
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
  if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  // Подменяем «не гасить экран»: считаем запросы и снятия
  window.__wake = { asked: 0, released: 0 };
  const fake = { request: async () => { window.__wake.asked++; const lock = new EventTarget(); lock.release = async () => { window.__wake.released++; lock.dispatchEvent(new Event('release')); }; return lock; } };
  try { Object.defineProperty(navigator, 'wakeLock', { value: fake, configurable: true }); } catch {}
});

const shot = (n) => page.screenshot({ path: SHOTS + n + '.png' });
const closeSheets = async () => { for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); } };
const footPage = async () => Number(/(\d+)\s+из/.exec((await page.textContent('.rd-foot-page')) || '')?.[1] || 0);
const chapter = async () => (await page.textContent('.rd-foot-ch')).trim();
const marked = () => page.getAttribute('.rd-mark', 'aria-pressed').then((v) => v === 'true');
const turn = async (dir = 1) => {
  const box = await page.locator('.pg-stage').boundingBox();
  await page.mouse.click(box.x + box.width * (dir > 0 ? 0.9 : 0.1), box.y + box.height * 0.5);
  await page.waitForTimeout(650);
};
const openContents = async () => { await page.click('.rd-bar [aria-label="Главы"]'); await page.waitForSelector('dialog .bs'); };

await step('Экран не гаснет: при открытии книги читалка просит не выключать экран', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(bookFile);
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  await page.waitForTimeout(500);
  const w = await page.evaluate(() => window.__wake);
  assert(w.asked === 1 && w.released === 0, 'запрос: ' + JSON.stringify(w));
});

await step('Закладка: флажок внизу страницы ставит и снимает, состояние следует за страницей', async () => {
  await turn(1); await turn(1);
  assert(await footPage() === 3 && !(await marked()), 'страница 3, закладки нет');
  await page.click('.rd-mark');
  await page.locator('.toast', { hasText: 'Закладка добавлена' }).waitFor();
  assert(await marked(), 'флажок закрашен');
  await page.waitForTimeout(300);
  await shot('reader-01-bookmark');
  await turn(1);
  assert(!(await marked()), 'на следующей странице флажок пустой');
  await turn(-1);
  assert(await marked(), 'вернулись — флажок снова закрашен');
  // Флажок не листает страницу и не прячет панель
  assert(await footPage() === 3 && await page.locator('.rd-bar').isVisible(), 'страница на месте');
});

await step('Закладка сохраняется в книге: после перезапуска она на месте', async () => {
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  await page.waitForTimeout(600);
  assert(await footPage() === 3 && await marked(), 'после перезапуска: стр. ' + await footPage());
});

await step('Оглавление: время чтения глав, вкладка «Закладки», ползунок по книге', async () => {
  await openContents();
  const times = await page.locator('dialog .chapter-time').allTextContents();
  assert(times.length === 4 && times.every((x) => /\d+\s*(мин|ч)/.test(x)), 'время глав: ' + times.join(' | '));
  assert((await page.textContent('dialog .chapter-item.current')).includes('Глава первая'), 'текущая глава отмечена');
  const tabs = await page.locator('dialog .bs .segmented button').allTextContents();
  assert(tabs.join('|') === 'Главы|Закладки · 1', 'вкладки: ' + tabs.join('|'));
  assert((await page.textContent('dialog .bs-seek-label')).includes('Глава первая'), 'подпись ползунка: ' + await page.textContent('dialog .bs-seek-label'));
  await page.waitForTimeout(250);
  await shot('reader-02-contents');
  await page.locator('dialog .bs .segmented button', { hasText: 'Закладки' }).click();
  await page.waitForSelector('dialog .bs-mark');
  const row = await page.textContent('dialog .bs-mark');
  assert(row.includes('Первая, абзац') && row.includes('Глава первая') && row.includes('%'), 'строка закладки: ' + row);
  await page.waitForTimeout(250);
  await shot('reader-03-bookmarks');
});

await step('Переход по оглавлению и «Вернуться» — туда, где читали', async () => {
  await page.locator('dialog .bs .segmented button', { hasText: 'Главы' }).click();
  await page.locator('dialog .chapter-item', { hasText: 'Глава третья' }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);
  assert(await chapter() === 'Глава третья' && await footPage() === 1, 'третья глава');
  assert(await page.locator('.back-pill').isVisible(), 'кнопка «Вернуться» видна');
  await shot('reader-04-back');
  await page.click('.back-pill .back-go');
  await page.waitForTimeout(300);
  assert(await chapter() === 'Глава первая' && await footPage() === 3 && await marked(), 'вернулись на страницу с закладкой');
  assert(await page.locator('.back-pill').isHidden(), 'кнопка спряталась');
});

await step('Вторая закладка, переход по закладке; «Вернуться» сам уходит после трёх страниц', async () => {
  await openContents();
  await page.locator('dialog .chapter-item', { hasText: 'Глава третья' }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);
  await page.click('.back-pill [aria-label="Скрыть"]');
  await turn(1);
  await page.click('.rd-mark');
  await page.waitForTimeout(200);
  await openContents();
  assert((await page.locator('dialog .bs .segmented button').allTextContents())[1] === 'Закладки · 2', 'две закладки');
  await page.locator('dialog .bs .segmented button', { hasText: 'Закладки' }).click();
  const rows = await page.locator('dialog .bs-mark .bs-hit small').allTextContents();
  assert(rows[0].startsWith('Глава первая') && rows[1].startsWith('Глава третья'), 'по порядку книги: ' + rows.join(' | '));
  await page.locator('dialog .bs-mark .bs-hit').first().click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);
  assert(await chapter() === 'Глава первая' && await marked(), 'открыта страница с первой закладкой');
  assert(await page.locator('.back-pill').isVisible(), '«Вернуться» видна');
  await turn(1); await turn(1);
  assert(await page.locator('.back-pill').isVisible(), 'после двух страниц ещё видна');
  await turn(1);
  assert(await page.locator('.back-pill').isHidden(), 'после трёх — ушла');
});

await step('Удаление закладки из списка', async () => {
  await openContents();
  await page.locator('dialog .bs .segmented button', { hasText: 'Закладки' }).click();
  await page.locator('dialog .bs-mark').first().locator('.icon-btn').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog .bs-mark').length === 1);
  assert((await page.locator('dialog .bs .segmented button').allTextContents())[1] === 'Закладки · 1', 'счётчик на вкладке');
  await closeSheets();
  await turn(-1); await turn(-1); await turn(-1);
  assert(await footPage() === 3 && !(await marked()), 'на той странице закладки больше нет');
});

await step('Ползунок «Перейти»: подпись меняется, отпустили — перешли, можно вернуться', async () => {
  await openContents();
  const info = await page.evaluate(() => {
    const el = document.querySelector('dialog .bs-seek input');
    el.value = String(Math.round(Number(el.max) * 0.6));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { label: document.querySelector('dialog .bs-seek-label').textContent, max: Number(el.max) };
  });
  assert(/^60% · Глава третья/.test(info.label) && info.max === 159, 'подпись: ' + JSON.stringify(info));
  await page.evaluate(() => document.querySelector('dialog .bs-seek input').dispatchEvent(new Event('change', { bubbles: true })));
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);
  assert(await chapter() === 'Глава третья', 'перешли: ' + await chapter());
  assert(await page.locator('.back-pill').isVisible(), '«Вернуться» видна');
  await page.click('.back-pill .back-go');
  await page.waitForTimeout(300);
  assert(await chapter() === 'Глава первая' && await footPage() === 3, 'вернулись');
});

await step('Режим «Лента»: закладка ставится на видимое место', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance button', { hasText: 'Лента' }).first().click();
  await page.waitForTimeout(400);
  await closeSheets();
  await page.waitForSelector('.reader .rd-text p[data-p]');
  await page.waitForTimeout(400);
  assert(!(await marked()), 'пока без закладки');
  await page.click('.rd-mark');
  await page.waitForTimeout(250);
  assert(await marked(), 'закладка стоит');
  await page.evaluate(() => { document.querySelector('.reader').scrollTop += 3000; });
  await page.waitForTimeout(500);
  assert(!(await marked()), 'далеко от закладки флажок пустой');
  await page.click('.rd-bar [aria-label="Главы"]');
  await page.locator('dialog .bs .segmented button', { hasText: 'Закладки' }).click();
  await page.locator('dialog .bs-mark .bs-hit').first().click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(700);
  assert(await marked(), 'перешли к закладке — флажок закрашен');
  await page.click('[aria-label="Оформление"]');
  await page.locator('.appearance button', { hasText: 'Сдвиг' }).first().click();
  await page.waitForTimeout(300);
  await closeSheets();
});

await step('Экран 360 px: подвал с флажком и номером страницы помещается, лист не шире экрана', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(500);
  const f = await page.evaluate(() => {
    const m = document.querySelector('.rd-mark').getBoundingClientRect(), p = document.querySelector('.rd-foot-page').getBoundingClientRect();
    return { markIn: m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, pageIn: p.right <= innerWidth && p.width > 20, size: Math.round(m.width) };
  });
  assert(f.markIn && f.pageIn && f.size >= 36, 'подвал: ' + JSON.stringify(f));
  await openContents();
  assert(await page.evaluate(() => { const p = document.querySelector('dialog .sheet-panel'); return p.scrollWidth <= p.clientWidth + 1; }), 'лист шире экрана');
  await closeSheets();
});

await step('Книга из одной главы: поиск, ползунок и закладки без вкладок', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  await page.fill('dialog textarea', Array.from({ length: 30 }, (_, i) => `Абзац ${i + 1}. Короткий текст без глав для проверки листа поиска.`).join('\n\n'));
  await page.fill('dialog .compose input', 'Без глав');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  await page.click('.rd-mark');
  await page.waitForTimeout(200);
  await page.click('.rd-search-btn');
  await page.waitForSelector('dialog .bs');
  assert(await page.locator('dialog .bs .segmented').isHidden(), 'вкладок нет');
  assert(await page.locator('dialog .bs-seek').isVisible() && await page.locator('dialog .bs-mark').count() === 1, 'ползунок и закладка на месте');
  await closeSheets();
});

await step('Поворот экрана: касание кнопок панели, которое досталось странице, нажимает кнопку, а не листает', async () => {
  // Так ведёт себя Safari на iPhone после поворота: кнопка видна, а касание получает страница под ней.
  // В Chrome этого не повторить, поэтому касание отправляем странице напрямую — как сделал бы Safari.
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await page.waitForTimeout(500);
  await page.setViewportSize(vp);
  await page.waitForTimeout(600);
  const before = await footPage();
  const tapStageAt = (sel) => page.evaluate((sel) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const stage = document.querySelector('.pg-stage');
    const o = { clientX: x, clientY: y, pointerId: 77, pointerType: 'touch', button: 0, isPrimary: true, bubbles: true };
    stage.dispatchEvent(new PointerEvent('pointerdown', o));
    stage.dispatchEvent(new PointerEvent('pointerup', o));
  }, sel);
  await tapStageAt('.rd-search-btn');
  await page.waitForSelector('dialog .bs', { timeout: 3000 });
  assert(await footPage() === before, 'страница не перелистнулась');
  await closeSheets();
  // Флажок внизу тоже
  const was = await marked();
  await tapStageAt('.rd-mark');
  await page.waitForTimeout(300);
  assert(await marked() !== was && await footPage() === before, 'флажок нажат, страница на месте');
  await tapStageAt('.rd-mark');
  await page.waitForTimeout(300);
  // Приложение с экрана «Домой» после поворота: документ сдвинут на высоту строки состояния, касания приходят
  // на 59 px ниже кнопки. Подменяем visualViewport таким, каким его видит Safari в этом состоянии
  await page.evaluate(() => {
    const real = window.visualViewport;
    window.__realVV = real;
    window.__scrolls = [];
    const origScrollTo = window.scrollTo.bind(window);
    window.scrollTo = (...a) => { window.__scrolls.push(a); return origScrollTo(...a); };
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => ({ offsetTop: 59, offsetLeft: 0, scale: 1, height: innerHeight, width: innerWidth, addEventListener() {}, removeEventListener() {} }) });
  });
  const shiftedTap = (sel, dy) => page.evaluate(({ sel, dy }) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    const o = { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 + dy, pointerId: 78, pointerType: 'touch', button: 0, isPrimary: true, bubbles: true };
    const stage = document.querySelector('.pg-stage');
    stage.dispatchEvent(new PointerEvent('pointerdown', o));
    stage.dispatchEvent(new PointerEvent('pointerup', o));
  }, { sel, dy });
  await shiftedTap('.rd-search-btn', 59);
  await page.waitForSelector('dialog .bs', { timeout: 3000 });
  assert(await footPage() === before, 'сдвинутое касание открыло поиск, страница на месте');
  await closeSheets();
  // Сдвиг замечен — прокрутка возвращается на место
  const fixed = await page.evaluate(async () => (await import('/js/app.js')).fixStuckViewport());
  assert(fixed === true && (await page.evaluate(() => window.__scrolls.length)) >= 1, 'документ возвращён на место');
  await page.evaluate(() => { Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => window.__realVV }); });
  // В обычном состоянии ничего не прокручивается (место в библиотеке не теряется)
  await page.evaluate(() => { window.__scrolls = []; });
  assert(await page.evaluate(async () => (await import('/js/app.js')).fixStuckViewport()) === false, 'без сдвига — ничего не делаем');
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await page.waitForTimeout(400);
  await page.setViewportSize(vp);
  await page.waitForTimeout(1700);
  assert(await page.evaluate(() => window.__scrolls.length) === 0, 'обычный поворот не трогает прокрутку');
  // Спрятанная панель не перехватывает касания: край страницы листает
  await page.evaluate(() => document.querySelector('.reader-view').classList.add('immersive'));
  await page.waitForTimeout(350);
  await tapStageAt('.rd-search-btn');
  await page.waitForTimeout(500);
  assert(await page.locator('dialog .bs').count() === 0, 'скрытая панель не открывает поиск');
  await page.evaluate(() => document.querySelector('.reader-view').classList.remove('immersive'));
  await closeSheets();
});

await step('Свайп от левого края листает назад, а не закрывает книгу (жест «Назад» iPhone)', async () => {
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  await page.evaluate(() => { window.__ts = []; addEventListener('touchstart', (e) => window.__ts.push(e.defaultPrevented)); });
  if (await footPage() < 2) await turn(1);
  const before = await footPage();
  const hash = await page.evaluate(() => location.hash);
  assert(before >= 2, 'нужна вторая страница: ' + before);
  await touch('touchStart', [[2, 430]]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[2 + i * 30, 432]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []);
  await page.waitForTimeout(800);
  assert(await page.evaluate(() => window.__ts[0]) === true, 'касание у края забрано у системного жеста');
  assert(await page.evaluate(() => location.hash) === hash, 'книга не закрылась');
  assert(await footPage() === before - 1, `листнули назад: ${before} → ${await footPage()}`);
  // У правого края (листать вперёд) — то же
  const W = await page.evaluate(() => innerWidth);
  await touch('touchStart', [[W - 2, 430]]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[W - 2 - i * 30, 432]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []);
  await page.waitForTimeout(800);
  assert(await footPage() === before && await page.evaluate(() => window.__ts[1]) === true, `вперёд с правого края: стр. ${await footPage()}`);
  // Посередине экрана и на кнопке «Назад» у края — ничего не перехватываем
  await touch('touchStart', [[200, 430]]); await touch('touchCancel', []);
  const back = await page.locator('.rd-bar [aria-label="Назад"]').boundingBox();
  await touch('touchStart', [[back.x + 4, back.y + back.height / 2]]); await touch('touchCancel', []);
  assert(await page.evaluate(() => JSON.stringify(window.__ts.slice(2))) === '[false,false]', 'середина и кнопка: ' + await page.evaluate(() => JSON.stringify(window.__ts)));
  await page.waitForTimeout(300);
  await cdp.detach();
});

await step('Статистика: быстрое пролистывание не засчитывает слова и страницы', async () => {
  // Статистика в памяти (в хранилище она записывается с задержкой)
  const today = () => page.evaluate(async () => { const m = await import('/js/stats.js'); return { ...(m.stats.days[m.dayKey()] || { words: 0, pages: 0 }) }; });
  // Счётчик сохраняет прочитанное каждые 5 секунд и когда приложение уходит в фон
  const flush = () => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  await flush();
  const before = await today();
  // Книга с четырьмя главами, с начала первой главы — листаем вперёд без остановки
  await closeSheets();
  await page.goto(url + '/#/');
  await page.locator('.lb-row', { hasText: 'Книга с закладками' }).first().click();
  await page.waitForSelector('.pg-pages p');
  await openContents();
  await page.locator('dialog .bs .segmented button', { hasText: 'Главы' }).click();
  await page.locator('dialog .chapter-item', { hasText: 'Глава первая' }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(400);
  await flush();
  const before2 = await today();
  Object.assign(before, before2);
  const startPage = await footPage();
  for (let i = 0; i < 12; i++) { await page.mouse.click(350, 400); await page.waitForTimeout(250); }
  assert(await footPage() > startPage + 5, 'пролистали много страниц');
  await page.waitForTimeout(5600);
  await flush();
  const fast = await today();
  const words = fast.words - before.words, pages = fast.pages - before.pages;
  assert(words <= 750, 'слов за 3 секунды пролистывания: ' + words);
  assert(pages <= 1, 'страниц засчитано: ' + pages);
  // Обычное чтение: страница на экране дольше пары секунд — засчитывается
  const p0 = await footPage();
  await page.waitForTimeout(3200); await page.mouse.click(350, 400);
  await page.waitForTimeout(3200); await page.mouse.click(350, 400);
  await page.waitForTimeout(600);
  const p1 = await footPage();
  await flush();
  const slow = await today();
  assert(slow.pages - fast.pages === 2, `две прочитанные страницы: ${slow.pages - fast.pages} (стр. ${p0} → ${p1})`);
  assert(slow.words > fast.words, 'слова прочитанных страниц засчитаны');
});

await step('«Лента»: короткие главы подряд не останавливают подгрузку текста', async () => {
  const tiny = (n) => `<section><title><p>${n}</p></title><p>Короткая глава ${n}.</p></section>`;
  const book = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><author><first-name>Тест</first-name><last-name>Лента</last-name></author><book-title>Короткие главы</book-title><lang>ru</lang></title-info></description>
<body>${tiny(1)}${tiny(2)}${tiny(3)}${tiny(4)}${tiny(5)}
<section><title><p>Глава шестая</p></title>${paras(60, 'Шестая')}</section>
<section><title><p>Глава седьмая</p></title>${paras(60, 'Седьмая')}</section>
<section><title><p>Глава восьмая</p></title>${paras(60, 'Восьмая')}</section>
</body></FictionBook>`;
  const file = join(dir, 'tiny.fb2');
  await writeFile(file, book);
  await page.evaluate(async () => (await import('/js/settings.js')).setSetting('pageTurn', 'scroll'));
  await closeSheets();
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(file);
  await page.waitForSelector('.reader .rd-text p');
  await page.waitForTimeout(800);
  // Без прокрутки: за пятью короткими главами сразу идёт шестая
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.reader .rd-chapter')].map((s) => Number(s.dataset.ch)));
  assert((await shown()).includes(5), 'шестая глава подгрузилась сама: ' + (await shown()));
  // Прокрутка до самого конца — главы продолжают появляться
  for (let i = 0; i < 80 && !(await shown()).includes(7); i++) { await page.evaluate(() => { const r = document.querySelector('.reader'); r.scrollTop = r.scrollHeight; }); await page.waitForTimeout(120); }
  assert((await shown()).includes(7), 'дошли до последней главы: ' + (await shown()));
  await page.evaluate(async () => (await import('/js/settings.js')).setSetting('pageTurn', 'slide'));
});

await step('Вышли из книги — экран снова может гаснуть', async () => {
  await page.click('.rd-bar [aria-label="Назад"]');
  await page.waitForSelector('.library .lib-main');
  const w = await page.evaluate(() => window.__wake);
  assert(w.released >= 1 && w.asked - w.released === 0, 'все блокировки сняты: ' + JSON.stringify(w));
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
