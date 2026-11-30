// Замеры плавности на «среднем Android»: процессор замедлен в 4 раза, мобильная сеть.
// node tools/perf.mjs → время первого запуска и кадры анимаций (p95, доля медленных кадров)
import { createRequire } from 'node:module';
import { startServer } from '../tests/devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: 'ru-RU',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
const page = await ctx.newPage();
const TURN = process.env.TURN || 'slide';
await page.addInitScript((TURN) => {
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, pageTurn: TURN }));
  localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  localStorage.setItem('fixa.installDismissed', '1');
}, TURN);
const cdp = await ctx.newCDPSession(page);

// Первый запуск на мобильной сети (без кэша и service worker)
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const t0 = Date.now();
await page.goto(url + '/#/');
await page.waitForSelector('.doc-row, .cover');
const coldMs = Date.now() - t0;
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

// Длинная книга для перелистывания
await page.evaluate(() => {
  window.__frames = [];
  window.__rec = false;
  const loop = (t) => { if (window.__rec) window.__frames.push(t); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
async function measure(name, action) {
  await page.evaluate(() => { window.__frames = []; window.__rec = true; });
  await action();
  const f = await page.evaluate(() => { window.__rec = false; return window.__frames; });
  const d = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b);
  if (!d.length) return console.log(name.padEnd(34), 'нет кадров');
  const p95 = d[Math.floor(d.length * 0.95)];
  const slow = d.filter((x) => x > 34).length;
  console.log(name.padEnd(34), `кадров ${String(d.length).padStart(4)} · p95 ${p95.toFixed(0).padStart(3)} мс · медленных ${(100 * slow / d.length).toFixed(0)}% · худший ${d.at(-1).toFixed(0)} мс`);
}

await page.locator('.fab').click();
await page.locator('.menu-item').nth(1).click();
await page.fill('dialog textarea', Array.from({ length: 160 }, (_, i) => `Абзац ${i + 1}. ` + 'Проверка плавности перелистывания и анимаций в читалке на телефоне. '.repeat(6)).join('\n\n'));
await page.fill('dialog .compose input', 'Замер');
await page.click('dialog .btn.primary');
await page.waitForSelector('.pg-pages p');
await page.waitForTimeout(800);

console.log('Режим листания:', TURN);
await measure('Перелистывание тапом ×6', async () => {
  for (let i = 0; i < 6; i++) { await page.mouse.click(380, 500); await page.waitForTimeout(450); }
});
await measure('Перелистывание свайпом ×4', async () => {
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(360, 500); await page.mouse.down();
    for (let x = 360; x > 60; x -= 25) { await page.mouse.move(x, 500); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(450);
  }
});
await measure('Выход из книги в библиотеку', async () => {
  await page.click('[aria-label="Назад"]');
  await page.waitForSelector('.doc-row');
  await page.waitForTimeout(700);
});
await measure('Открытие книги (обложка → страница)', async () => {
  await page.locator('.doc-row').first().locator('.doc-open').click();
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(900);
});
await page.click('[aria-label="Назад"]');
await page.waitForSelector('.doc-row');
await page.waitForTimeout(600);
await measure('Лист настроек: открыть и закрыть', async () => {
  await page.click('.lib-bar [aria-label="Настройки"]');
  await page.waitForSelector('dialog .settings');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
});
await measure('Вкладки: библиотека → портал → профиль', async () => {
  await page.click('.tabbar >> text=Портал');
  await page.waitForTimeout(700);
  await page.click('.tabbar >> text=Профиль');
  await page.waitForTimeout(700);
  await page.click('.tabbar >> text=Библиотека');
  await page.waitForTimeout(700);
});
await measure('Прокрутка библиотеки', async () => {
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(60); }
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(60); }
});

console.log('\nПервый запуск (мобильная сеть, процессор ×4):', coldMs, 'мс');
await browser.close();
server.close();
