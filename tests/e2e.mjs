// Сквозной тест в настоящем Chrome: node tests/e2e.mjs
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from './devserver.mjs';
import { IDS } from './mockpaddle.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const FIX = new URL('./fixtures/', import.meta.url).pathname;
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });

const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) { failed++; results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
await page.addInitScript(() => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
});

const shot = (n) => page.screenshot({ path: SHOTS + n + '.png' });
const closeSheets = async () => {
  for (let i = 0; i < 3 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
};
const importFixture = async (file) => {
  await closeSheets();
  await page.goto(url + '/#/');
  await closeSheets();
  await page.locator('.fab').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), page.locator('.menu-item').first().click()]);
  if (!chooser) return false;
  await chooser.setFiles(FIX + file);
  await page.waitForTimeout(900);
  return true;
};

await step('Первый запуск: онбординг (RU), 3 экрана', async () => {
  await page.goto(url);
  await page.waitForSelector('.onboarding');
  assert((await page.textContent('.ob-page h1')).includes('Читайте'), 'русский язык не определился');
  await page.waitForTimeout(1400);
  await shot('01-onboarding');
  await page.click('.onboarding .btn'); await page.click('.onboarding .btn');
  await shot('02-onboarding-3');
  await page.click('.onboarding .btn');
});

await step('После онбординга показывается пейвол с тремя тарифами', async () => {
  await page.waitForSelector('dialog .paywall');
  assert((await page.locator('.plan').count()) === 3, 'нет тарифов');
  await page.waitForTimeout(400);
  await shot('03-paywall');
  await closeSheets();
});

await step('Библиотека: демо-текст на русском', async () => {
  await page.waitForSelector('.doc-row');
  assert((await page.textContent('.doc-title')).includes('Fixa'));
  await shot('04-library');
});

await step('Читалка: начала слов выделены <b>', async () => {
  await page.click('.doc-open');
  await page.waitForSelector('.rd-text p b');
  const bCount = await page.locator('.rd-text p b').count();
  assert(bCount > 50, 'мало выделений: ' + bCount);
  const first = await page.locator('.rd-text p').first().innerHTML();
  assert(/^<b>F<\/b>ixa|<b>Fi<\/b>xa/.test(first), 'неожиданная разметка: ' + first.slice(0, 60));
  await shot('05-reader');
});

await step('Кнопка выделения выключает и включает режим', async () => {
  await page.click('.rd-actions button:nth-child(1)');
  await page.waitForTimeout(300);
  assert((await page.locator('.rd-text p b').count()) === 0, 'выделение не выключилось');
  await page.click('.rd-actions button:nth-child(1)');
  await page.waitForTimeout(300);
  assert((await page.locator('.rd-text p b').count()) > 0);
});

await step('Оформление: ползунок силы выделения меняет текст', async () => {
  const before = await page.locator('.rd-text p').first().innerHTML();
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance input[type=range]').first().fill('0.7');
  await page.waitForTimeout(400);
  await shot('06-appearance');
  await closeSheets();
  const after = await page.locator('.rd-text p').first().innerHTML();
  assert(before !== after, 'текст не перерисовался');
});

await step('Pro-шрифт для бесплатного пользователя открывает пейвол', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.locator('.choice', { hasText: 'Serif' }).click();
  await page.waitForSelector('dialog .paywall');
  assert((await page.textContent('.pw-hero h2')).includes('Pro'));
  await closeSheets();
});

await step('Flow-режим для бесплатного пользователя открывает пейвол', async () => {
  await page.click('[aria-label="Flow-режим"]');
  await page.waitForSelector('dialog .paywall');
  await closeSheets();
});

await step('Импорт EPUB: метаданные, главы из оглавления, разметка', async () => {
  assert(await importFixture('book.epub'), 'нет выбора файла');
  await page.waitForSelector('.rd-text h1');
  assert((await page.textContent('.rd-title strong')) === 'Тестовая книга');
  assert((await page.textContent('.rd-text')).includes('Это первый абзац книги'));
  assert((await page.locator('[aria-label="Главы"]').count()) === 1, 'нет кнопки глав');
  await page.click('[aria-label="Главы"]');
  assert((await page.locator('.chapter-item').count()) === 3, 'ожидалось 3 главы');
  await shot('07-chapters');
  await page.locator('.chapter-item').nth(2).click();
  await page.waitForTimeout(400);
  assert((await page.textContent('.rd-text')).includes('English paragraph'));
});

await step('Импорт FB2 (windows-1251): текст, стихи, без примечаний', async () => {
  await importFixture('book.fb2');
  await page.waitForSelector('.rd-text p');
  const txt = await page.textContent('.rd-text');
  assert(txt.includes('Карл Иваныч разбудил'), 'кодировка/текст');
  assert(txt.includes('Строка стиха первая'), 'стихи');
  assert(!txt.includes('Примечание, которое'), 'примечания попали в текст');
  assert((await page.textContent('.rd-title strong')) === 'Детство');
});

await step('Импорт TXT в windows-1251', async () => {
  await importFixture('cp1251.txt');
  await page.waitForSelector('.rd-text p');
  assert((await page.textContent('.rd-text')).includes('Текст в старой кодировке'));
});

await step('Лимит: 4-й текст у бесплатного пользователя → пейвол «Библиотека заполнена»', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.limit');
  await shot('08-limit');
  await page.locator('.fab').click();
  await page.locator('.menu-item').first().click();
  await page.waitForSelector('dialog .paywall');
  assert((await page.textContent('.pw-hero h2')).includes('заполнена'));
  await closeSheets();
});

await step('Поддельный токен в localStorage не даёт Pro', async () => {
  await page.evaluate(() => localStorage.setItem('fixa.license', btoa(JSON.stringify({ v: 1, plan: 'lifetime', exp: 9e15 })).replace(/=/g, '') + '.AAAA'));
  await page.reload();
  await page.waitForSelector('.doc-row');
  assert((await page.locator('.pro-tag').count()) === 0, 'поддельный токен принят!');
  assert((await page.locator('.pill').count()) === 1);
});

await step('Восстановление покупки по ID транзакции → Pro', async () => {
  await page.goto(url + '/#/settings/restore');
  await page.waitForSelector('.restore input');
  await page.fill('.restore input', 'txn_bad');
  await page.click('.restore .btn');
  await page.waitForTimeout(300);
  assert((await page.textContent('.restore p')).length > 0);
  await page.fill('.restore input', IDS.txnYearly);
  await page.click('.restore .btn');
  await page.waitForSelector('.pro-tag', { timeout: 5000 });
  await page.waitForTimeout(400);
  await shot('09-pro-library');
});

await step('Pro: импорт FB2.ZIP, DOCX и PDF', async () => {
  await importFixture('book.fb2.zip');
  await page.waitForSelector('.rd-text p');
  assert((await page.textContent('.rd-text')).includes('Матушка сидела'));
  await importFixture('doc.docx');
  await page.waitForSelector('.rd-text p');
  assert((await page.textContent('.rd-text')).includes('Первый абзац документа Word'), 'docx');
  await importFixture('book.pdf');
  await page.waitForSelector('.rd-text p', { timeout: 15000 });
  const pdfText = await page.textContent('.rd-text');
  assert(pdfText.includes('single paragraph without breaking words'), 'pdf текст');
  assert(pdfText.includes('hyphenated word'), 'перенос не склеен');
  assert(!/\b[23]\b(?=\s*This)/.test(pdfText), 'номера страниц в тексте');
});

await step('XSS: вредоносный EPUB не выполняет код и показывает теги как текст', async () => {
  await importFixture('evil.epub');
  await page.waitForSelector('.rd-text p');
  await page.waitForTimeout(500);
  assert(await page.evaluate(() => window.__pwned === undefined), 'код из книги выполнился!');
  assert((await page.locator('.rd-text img, .rd-text script, .rd-text iframe, .rd-text a').count()) === 0, 'в DOM попали опасные элементы');
  assert((await page.textContent('.rd-title strong')).includes('<img'), 'название должно быть текстом');
  await page.goto(url + '/#/');
  await page.waitForSelector('.doc-row');
  assert(await page.evaluate(() => window.__pwned === undefined), 'XSS в библиотеке');
});

await step('DRM-книга → понятное сообщение', async () => {
  await importFixture('drm.epub');
  await page.waitForSelector('dialog .alert');
  assert((await page.textContent('dialog .alert')).includes('DRM'));
  await closeSheets();
});

await step('Zip-бомба (200 МБ внутри) → отказ без зависания', async () => {
  const t0 = Date.now();
  await importFixture('bomb.epub');
  await page.waitForSelector('dialog .alert', { timeout: 20000 });
  assert(Date.now() - t0 < 20000);
  assert((await page.textContent('dialog .alert')).includes('слишком большой'), await page.textContent('dialog .alert'));
  await closeSheets();
});

await step('Неподдерживаемый файл → сообщение', async () => {
  await importFixture('fake.exe');
  await page.waitForSelector('dialog .alert');
  assert((await page.textContent('dialog .alert')).includes('не поддерживается'));
  await closeSheets();
});

await step('Импорт по ссылке (Pro) через серверный прокси', async () => {
  await page.goto(url + '/#/');
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(2).click();
  await page.fill('dialog input[type=url]', 'https://news.example/article');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.rd-text p', { timeout: 8000 });
  const txt = await page.textContent('.rd-text');
  assert(txt.includes('Первый абзац статьи'), 'текст статьи');
  assert(!txt.includes('Footer text') && !txt.includes('Menu'), 'мусор из навигации');
  assert(await page.evaluate(() => window.__pwned === undefined));
});

await step('Flow-режим (Pro): слова сменяются, выход возвращает в текст', async () => {
  await page.goto(url + '/#/');
  await page.locator('.doc-open', { hasText: 'Тестовая книга' }).click();
  await page.waitForSelector('.rd-text p');
  await page.click('[aria-label="Flow-режим"]');
  await page.waitForSelector('.flow.open');
  const w1 = await page.textContent('.fl-word');
  await page.click('.fl-play');
  await page.waitForTimeout(1200);
  const w2 = await page.textContent('.fl-word');
  assert(w1 !== w2, 'слова не меняются');
  await shot('10-flow');
  await page.click('.fl-top .icon-btn');
  await page.waitForTimeout(300);
  assert((await page.locator('.flow').count()) === 0);
});

await step('Pro-тема Sepia и шрифт Serif применяются', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.locator('.choice', { hasText: 'Sepia' }).click();
  await page.locator('.choice', { hasText: 'Serif' }).click();
  await closeSheets();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'sepia');
  await shot('11-sepia-serif');
});

await step('Позиция чтения сохраняется', async () => {
  // длинный текст
  await page.goto(url + '/#/');
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(1).click();
  const long = Array.from({ length: 120 }, (_, i) => `Абзац номер ${i + 1}. ` + 'Текст для прокрутки. '.repeat(8)).join('\n\n');
  await page.fill('dialog textarea', long);
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.rd-text p');
  await page.locator('.reader').evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await page.waitForTimeout(1200);
  await page.goto(url + '/#/');
  await page.waitForSelector('.continue');
  const pct = await page.textContent('.continue-progress');
  assert(parseInt(pct) > 20, 'прогресс не сохранён: ' + pct);
  await page.click('.continue');
  await page.waitForSelector('.rd-text p');
  await page.waitForTimeout(600);
  const top = await page.locator('.reader').evaluate((el) => el.scrollTop);
  assert(top > 1000, 'позиция не восстановлена: ' + top);
});

await step('Офлайн: приложение открывается без сети (service worker)', async () => {
  await page.goto(url + '/#/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 });
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.doc-row', { timeout: 8000 });
  await context.setOffline(false);
});

await step('Нет нарушений CSP и ошибок в консоли', async () => {
  const csp = await page.evaluate(() => window.__csp);
  const errs = consoleErrors.filter((e) => !/paddle|Failed to load resource|net::ERR/i.test(e));
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errs.length === 0, 'console: ' + errs.slice(0, 3).join(' | '));
});

// Десктоп + английский
const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'en-US' });
const dp = await desk.newPage();
await step('Десктоп (EN): библиотека и читалка', async () => {
  await dp.goto(url);
  await dp.waitForSelector('.onboarding');
  assert((await dp.textContent('.ob-page h1')).includes('Read faster'));
  for (let i = 0; i < 3; i++) await dp.click('.onboarding .btn');
  await dp.waitForSelector('dialog .paywall');
  await dp.waitForTimeout(400);
  await dp.screenshot({ path: SHOTS + '12-desktop-paywall.png' });
  await dp.keyboard.press('Escape');
  await dp.waitForTimeout(300);
  await dp.click('.doc-open');
  await dp.waitForSelector('.rd-text p b');
  await dp.screenshot({ path: SHOTS + '13-desktop-reader.png' });
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
