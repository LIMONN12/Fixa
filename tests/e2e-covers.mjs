// Сквозные тесты 1.8: настоящие обложки в портале, похожие книги, карточка с цитатой, аватар в настройках,
// названия на сгенерированных обложках. node tests/e2e-covers.mjs
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from './devserver.mjs';
import { user, upload } from './api-helpers.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const FIX = new URL('./fixtures/', import.meta.url).pathname;
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });

const results = [];
let failed = 0;
let curPage = null;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) {
    failed++;
    results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]);
    await curPage?.screenshot({ path: SHOTS + 'fail-c' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url, env } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function device(name, { width = 390, height = 844, theme = 'dark' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: theme });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  await page.addInitScript((theme) => {
    window.__fixaNoVT = true;
    window.__csp = window.__csp || [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, theme })); localStorage.setItem('fixa.whatsnew', '2');
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  }, theme);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, shot: (n) => page.screenshot({ path: SHOTS + n + '.png' }) };
}
const closeSheets = async (page) => {
  for (let i = 0; i < 5 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
};
const toastText = (page, text, timeout = 6000) => page.locator('.toast, .toast-action', { hasText: text }).first().waitFor({ timeout });
async function signUp(page, name) {
  await page.goto(url + '/#/me');
  await page.click('.me-hero .btn.primary');
  await page.waitForSelector('dialog .auth .input');
  await page.fill('dialog .auth input[aria-label="Имя"]', name);
  await page.click('dialog .auth-pane .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary', { hasText: 'Создать passkey' }).click();
  await page.waitForSelector('.profile-head h2');
  await closeSheets(page);
}
async function importFile(page, file) {
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(FIX + file);
  await page.waitForSelector('.pg-pages p, .reader .rd-text p', { timeout: 10000 });
}
/** Картинка обложки загружена и показана */
const imgShown = (loc) => loc.evaluate((el) => { const i = el.querySelector('img'); return !!i && i.complete && i.naturalWidth > 0 && el.classList.contains('has-img'); });

const A = await device('anna');
curPage = A.page;
let bookId = '', title = '';

await step('Публикация книги с обложкой: обложка уходит в портал', async () => {
  const { page } = A;
  await signUp(page, 'Анна Обложкина');
  await importFile(page, 'covered.epub');
  title = (await page.textContent('.rd-title strong')).trim();
  await page.goto(url + '/#/');
  await page.locator('.lb-row', { hasText: title }).locator('.lb-more').click();
  await page.locator('dialog .menu-item', { hasText: 'Опубликовать' }).click();
  await page.waitForSelector('dialog .publish');
  const coverReq = page.waitForRequest((r) => r.method() === 'PUT' && /\/cover$/.test(r.url()), { timeout: 8000 });
  await page.click('dialog .publish .btn.primary');
  const req = await coverReq;
  assert(Number(req.headers()['x-fixa-split']) > 100, 'маленькая обложка в запросе');
  await page.locator('.toast-action', { hasText: 'опубликована' }).waitFor({ timeout: 8000 });
  await page.locator('.toast-action button').click();
  await page.waitForSelector('dialog .pbook h2', { timeout: 8000 });
  bookId = /#\/portal\/b\/([\w-]+)/.exec(await page.evaluate(() => location.hash))[1];
  const big = page.locator('dialog .cover-pbig');
  await page.waitForFunction(() => document.querySelector('dialog .cover-pbig')?.classList.contains('has-img'), null, { timeout: 6000 });
  assert(await imgShown(big), 'большая обложка на странице книги');
  assert(/\/cover\?v=\d+$/.test(await big.locator('img').getAttribute('src')), 'большая версия по ссылке с номером');
  const row = env.DB.raw.prepare('SELECT length(small) AS s, length(large) AS l FROM covers WHERE book_id = ?').get(bookId);
  assert(row && row.s > 500 && row.s < 60000 && row.l > row.s && row.l < 240000, 'обе версии сохранены: ' + JSON.stringify(row));
  await A.shot('c01-book-cover');
});

await step('Каталог: настоящая маленькая обложка, у остальных — названия', async () => {
  const { page } = A;
  // Книги других людей без обложек: того же автора и того же жанра — для «Похожих»
  const author = env.DB.raw.prepare('SELECT author FROM books WHERE id = ?').get(bookId).author;
  env.DB.raw.prepare("UPDATE books SET genre = 'classics' WHERE id = ?").run(bookId);
  const boris = await user(env, 'boris_c', 'Борис');
  await upload(boris.cl, 'Другая книга того же автора', { author });
  await upload(boris.cl, 'Классика без автора', { author: '', genre: 'classics' });
  await upload(boris.cl, 'Совсем другая книга', { author: 'Кто-то', genre: 'scifi' });
  await closeSheets(page);
  await page.goto(url + '/#/portal');
  await page.reload(); // список в памяти устарел: книги добавлены мимо приложения
  await page.waitForSelector('.pcard:not(.skeleton)');
  await page.locator('.pcard', { hasText: title }).first().locator('.cover').waitFor();
  await page.waitForFunction((t) => [...document.querySelectorAll('.pcard')].find((c) => c.textContent.includes(t))?.querySelector('.cover.has-img'), title, { timeout: 6000 });
  const card = page.locator('.pcard', { hasText: title }).first();
  assert(/cover\?s=1&v=\d+$/.test(await card.locator('.cover img').getAttribute('src')), 'маленькая версия в списке');
  assert(await card.locator('.cover img').getAttribute('loading') === 'lazy', 'загружается по мере прокрутки');
  // Сгенерированные обложки: название видно и не схлопнуто
  const ph = await page.evaluate(() => [...document.querySelectorAll('.pcard .cover:not(.has-img) .ph-title')].map((e) => {
    const r = e.getBoundingClientRect(); return { text: e.textContent, h: r.height, fs: parseFloat(getComputedStyle(e).fontSize) };
  }));
  assert(ph.length >= 3, 'есть сгенерированные обложки');
  assert(ph.every((x) => x.text && x.h >= x.fs), 'название на обложке занимает хотя бы строку: ' + JSON.stringify(ph));
  await A.shot('c02-catalog');
});

await step('Похожие книги: тот же автор и тот же жанр, без своих', async () => {
  const { page } = A;
  await page.locator('.pcard', { hasText: title }).first().click();
  await page.waitForSelector('dialog .pbook h2');
  const shelves = page.locator('dialog .feat', { hasText: 'Похожие книги' });
  await shelves.waitFor({ timeout: 5000 });
  const names = await shelves.locator('.feat-card strong').allTextContents();
  assert(names[0] === 'Другая книга того же автора', 'сначала тот же автор: ' + names.join(' | '));
  assert(names.includes('Классика без автора'), 'тот же жанр');
  assert(!names.includes('Совсем другая книга') && !names.includes(title), 'без лишних');
  await shelves.scrollIntoViewIfNeeded();
  await A.shot('c03-similar');
});

await step('Скачивание из портала: обложка сохраняется в библиотеке', async () => {
  const B = await device('boris-dev', { theme: 'light' });
  curPage = B.page;
  await B.page.goto(url + '/#/portal/b/' + bookId);
  await B.page.waitForSelector('dialog .pbook h2');
  await B.page.locator('dialog .main-action').click();
  await toastText(B.page, 'в библиотеке', 10000).catch(() => {});
  await B.page.waitForTimeout(600);
  await closeSheets(B.page);
  await B.page.goto(url + '/#/');
  const row = B.page.locator('.lb-row', { hasText: title }).first();
  await row.waitFor();
  await B.page.waitForFunction((t) => [...document.querySelectorAll('.lb-row')].find((r) => r.textContent.includes(t))?.querySelector('.cover.has-img'), title, { timeout: 6000 });
  await B.shot('c04-downloaded');
  await B.ctx.close();
  curPage = A.page;
});

await step('Короткая ссылка /b/ID: превью для соцсетей и сразу страница книги', async () => {
  const html = await (await fetch(url + '/b/' + bookId)).text();
  assert(html.includes(`<meta property="og:title" content="${title}`), 'название в превью');
  assert(/<meta property="og:image" content="[^"]+\/api\/books\/[\w-]+\/cover\?v=\d+">/.test(html), 'обложка в превью');
  const C = await device('guest-link', { theme: 'light' });
  curPage = C.page;
  // Новый человек: без знакомства с приложением, сразу книга
  await C.page.addInitScript(() => localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: false })));
  await C.page.goto(url + '/b/' + bookId);
  await C.page.waitForSelector('dialog .pbook h2', { timeout: 8000 });
  assert((await C.page.textContent('dialog .pbook h2')).trim() === title, 'открылась книга');
  assert(await C.page.evaluate(() => location.pathname + location.hash) === '/#/portal/b/' + bookId, 'адрес приложения');
  assert(await C.page.locator('.onboarding').count() === 0, 'знакомство не мешает');
  await C.page.waitForTimeout(400);
  await C.shot('c05-link');
  await C.ctx.close();
  curPage = A.page;
});

await step('Цитата: выбор абзаца и картинка 1080×1350', async () => {
  const { page } = A;
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-row', { hasText: title }).first().click();
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(500);
  await page.locator('.rd-quote').click();
  await page.waitForSelector('dialog .quote');
  if (await page.locator('dialog .quote-para').count()) {
    await A.shot('c05-quote-pick');
    await page.locator('dialog .quote-para').first().click();
    await page.waitForSelector('dialog .quote-img');
  }
  await page.waitForFunction(() => { const i = document.querySelector('dialog .quote-img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 6000 });
  const size = await page.locator('dialog .quote-img').evaluate((i) => [i.naturalWidth, i.naturalHeight]);
  assert(size[0] === 1080 && size[1] === 1350, 'размер карточки ' + size);
  assert(!(await page.locator('dialog .quote .btn.primary').isDisabled()), 'можно поделиться');
  const before = await page.locator('dialog .quote-img').getAttribute('src');
  await page.locator('dialog .quote-tools .pill-btn').click();
  await page.waitForFunction((b) => document.querySelector('dialog .quote-img')?.getAttribute('src') !== b, before, { timeout: 4000 });
  assert(await page.locator('dialog .quote-tools .pill-btn').getAttribute('aria-pressed') === 'false', 'выделение выключено');
  await A.shot('c06-quote-card');
  // Сама картинка — отдельным файлом, чтобы посмотреть глазами
  const png = await page.locator('dialog .quote-img').evaluate((i) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]; });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(SHOTS + 'c06-quote.png', Buffer.from(png, 'base64'));
  await closeSheets(page);
});

await step('Цитата в режиме прокрутки: выделенный текст', async () => {
  const { page } = A;
  await page.evaluate(async () => (await import('/js/settings.js')).setSetting('pageTurn', 'scroll'));
  await page.waitForSelector('.reader .rd-text p');
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const p = [...document.querySelectorAll('.reader .rd-text p')].find((x) => x.textContent.length > 40);
    const r = document.createRange(); r.selectNodeContents(p);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  });
  await page.locator('.rd-quote').click();
  await page.waitForSelector('dialog .quote-img');
  assert(await page.locator('dialog .quote-para').count() === 0, 'сразу карточка, без выбора абзаца');
  await page.waitForFunction(() => { const i = document.querySelector('dialog .quote-img'); return i && i.naturalWidth === 1080; }, null, { timeout: 6000 });
  await closeSheets(page);
  await page.evaluate(async () => (await import('/js/settings.js')).setSetting('pageTurn', 'slide'));
});

await step('Владелец убирает обложку — в каталоге снова название', async () => {
  const { page } = A;
  await closeSheets(page);
  await page.goto(url + '/#/portal/b/' + bookId);
  await page.waitForSelector('dialog .pbook h2');
  await page.locator('dialog .group-row', { hasText: 'Изменить описание' }).click();
  await page.waitForSelector('dialog .edit-cover');
  await A.shot('c07-edit-cover');
  await page.locator('dialog .edit-cover .btn').click();
  await page.locator('dialog[open]').last().locator('button', { hasText: 'Убрать' }).click();
  await toastText(page, 'Обложка убрана');
  const b = env.DB.raw.prepare('SELECT cover, cover_size FROM books WHERE id = ?').get(bookId);
  assert(b.cover === -1 && b.cover_size === 0, 'в базе отмечено ' + JSON.stringify(b));
  await closeSheets(page);
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.pcard:not(.skeleton)');
  const card = page.locator('.pcard', { hasText: title }).first();
  assert(await card.locator('.cover img').count() === 0, 'картинки нет');
  // Синхронизация не возвращает убранную обложку
  await page.evaluate(() => import('/js/cloud.js').then((m) => m.syncNow()));
  await page.waitForTimeout(500);
  assert(env.DB.raw.prepare('SELECT cover FROM books WHERE id = ?').get(bookId).cover === -1, 'не загружена снова');
});

await step('Настройки: аватар круглый, не растянут', async () => {
  const { page } = A;
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lib-bar .icon-btn[aria-label="Настройки"], .lib-bar button[aria-label="Настройки"]').first().click();
  await page.waitForSelector('dialog .settings');
  const box = await page.locator('dialog .settings .group-row .avatar').first().boundingBox();
  assert(box && Math.abs(box.width - box.height) < 1, 'ширина = высоте: ' + JSON.stringify(box));
  await A.shot('c08-settings');
  await closeSheets(page);
});

await step('Смена шрифта не сдвигает место чтения: страницы и лента', async () => {
  const { page } = A;
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  const long = Array.from({ length: 80 }, (_, i) => `Абзац ${i + 1}. ` + 'Проверка места чтения после смены шрифта. '.repeat(3 + (i % 4) * 3)).join('\n\n');
  await page.fill('dialog textarea', long);
  await page.fill('dialog .compose input', 'Место чтения');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(500);
  const onScreen = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => [...e.getClientRects()].some((r) => r.width > 1 && r.right > 2 && r.left < innerWidth - 2 && r.bottom > 90 && r.top < innerHeight - 60)).map((e) => +e.dataset.p), sel);
  const font = (n) => page.evaluate(async (n) => (await import('/js/settings.js')).setSetting('fontSize', n), n);
  for (let i = 0; i < 6; i++) { await page.mouse.click(370, 420); await page.waitForTimeout(420); }
  // Первый абзац, который начинается на этой странице
  const p0 = await page.evaluate(() => [...document.querySelectorAll('.pg-pages p[data-p]')].map((e) => [e, e.getClientRects()[0]]).filter(([, r]) => r && r.left >= 0 && r.left < innerWidth - 4).map(([e]) => +e.dataset.p)[0]);
  assert(p0 > 5, 'перелистнули: ' + p0);
  for (const n of [26, 15, 22, 19]) {
    await font(n); await page.waitForTimeout(800);
    const seen = await onScreen('.pg-pages p[data-p]');
    assert(seen.includes(p0), `страницы, шрифт ${n}: абзац ${p0} на экране (${seen})`);
  }
  // Лента
  await page.evaluate(async () => (await import('/js/settings.js')).setSetting('pageTurn', 'scroll'));
  await page.waitForSelector('.reader .rd-text p');
  await page.waitForTimeout(700);
  await page.mouse.move(200, 400);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 500); await page.waitForTimeout(120); }
  await page.waitForTimeout(800);
  const s0 = await page.evaluate(() => [...document.querySelectorAll('.reader .rd-text p[data-p]')].find((e) => e.getBoundingClientRect().bottom > 160)?.dataset.p).then(Number);
  assert(s0 > 3, 'прокрутили: ' + s0);
  for (const n of [26, 15, 22]) {
    await font(n); await page.waitForTimeout(900);
    const seen = await onScreen('.reader .rd-text p[data-p]');
    assert(seen.includes(s0), `лента, шрифт ${n}: абзац ${s0} на экране (${seen})`);
  }
  await page.evaluate(async () => { const m = await import('/js/settings.js'); m.setSetting('pageTurn', 'slide'); m.setSetting('fontSize', 19); });
});

await step('Без ошибок в консоли и нарушений CSP', async () => {
  const csp = await A.page.evaluate(() => window.__csp);
  assert(!csp.length, 'CSP: ' + csp.join(', '));
  assert(!errors.length, errors.join('\n'));
});

for (const [s, n] of results) console.log(s, n);
console.log(`\n${results.length - failed}/${results.length} passed`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
