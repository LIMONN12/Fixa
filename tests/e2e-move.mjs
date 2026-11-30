// Сквозной тест переезда со старого адреса (*.workers.dev) на основной: node tests/e2e-move.mjs
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from './devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });

const results = [];
let failed = 0, cur = null;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) { failed++; results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]); await cur?.screenshot({ path: SHOTS + 'move-fail-' + results.length + '.png' }).catch(() => {}); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url } = await startServer();
const port = new URL(url).port;
const OLD = `http://fixa.old.workers.dev:${port}`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--host-resolver-rules=MAP fixa.old.workers.dev 127.0.0.1', `--unsafely-treat-insecure-origin-as-secure=${OLD}`] });
const errors = [];
async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  await page.addInitScript(() => {
    window.__fixaNoVT = true;
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  });
  return page;
}

const oldPage = await device('old');
cur = oldPage;
let code = '';
await step('Старый адрес: плашка переезда и код', async () => {
  await oldPage.addInitScript(() => { if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); });
  await oldPage.goto(OLD + '/#/');
  await oldPage.waitForSelector('.move-banner', { timeout: 8000 });
  // Добавим свою книгу, чтобы было что переносить
  await oldPage.locator('.fab').click();
  await oldPage.locator('.menu-item').nth(1).click();
  await oldPage.fill('dialog textarea', 'Первый абзац переносимой книги.\n\nВторой абзац.');
  await oldPage.fill('dialog .compose input', 'Книга для переезда');
  await oldPage.click('dialog .btn.primary');
  await oldPage.waitForSelector('.reader .rd-text p, .pg-pages p', { timeout: 10000 });
  await oldPage.goto(OLD + '/#/');
  await oldPage.locator('.move-banner .btn').click();
  await oldPage.screenshot({ path: SHOTS + 'move-1-sheet.png' });
  await oldPage.locator('dialog .btn.primary', { hasText: 'Подготовить перенос' }).click();
  await oldPage.waitForSelector('dialog .move-code', { timeout: 15000 });
  code = (await oldPage.textContent('dialog .move-code')).trim();
  assert(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(code), 'код ' + code);
  const href = await oldPage.getAttribute('dialog a.btn', 'href');
  assert(href === `https://fixareading.com/#/move/${code.replace('-', '')}`, href);
  await oldPage.screenshot({ path: SHOTS + 'move-2-code.png' });
});

const newPage = await device('new');
cur = newPage;
await step('Новый адрес: ссылка с кодом переносит библиотеку', async () => {
  await newPage.goto(url + '/#/move/' + code.replace('-', ''));
  await newPage.waitForSelector('dialog .move-input', { timeout: 8000 });
  assert(!(await newPage.locator('.onboarding, .onb').count()), 'онбординг не должен мешать');
  assert(await newPage.inputValue('dialog .move-input') === code, 'код подставлен');
  await newPage.screenshot({ path: SHOTS + 'move-3-claim.png' });
  await newPage.locator('dialog .btn.primary').click();
  await newPage.locator('.toast', { hasText: 'Добавлено' }).first().waitFor({ timeout: 10000 });
  await newPage.waitForSelector('text=Книга для переезда', { timeout: 6000 });
  assert(new URL(newPage.url()).hash === '#/', 'хэш очищен: ' + newPage.url());
  assert(!(await newPage.locator('.move-banner').count()), 'на новом адресе нет плашки');
});

await step('Использованный код больше не работает', async () => {
  const p = await device('third');
  cur = p;
  await p.addInitScript(() => localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })));
  await p.goto(url + '/#/settings');
  await p.locator('.group-row', { hasText: 'Перенос со старого адреса' }).click();
  await p.fill('dialog .move-input', code);
  await p.locator('dialog .btn.primary', { hasText: 'Перенести библиотеку' }).click();
  await p.waitForSelector('dialog .auth-err:has-text("Код не найден")', { timeout: 6000 });
});

await step('Нет ошибок в консоли', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
