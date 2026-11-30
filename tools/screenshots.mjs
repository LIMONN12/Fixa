// Скриншоты для манифеста (окно установки на Android показывает их как в магазине приложений).
// node tools/screenshots.mjs → public/screenshots/*.jpg
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from '../tests/devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const OUT = new URL('../public/screenshots/', import.meta.url).pathname;
await mkdir(OUT, { recursive: true });

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: 'en-US',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__fixaNoVT = true;
  localStorage.setItem('lang', 'en');
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, libraryView: 'grid' }));
  localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  localStorage.setItem('fixa.installDismissed', '1');
  // Награды и подсказки всплывают с задержкой — на скриншотах их не показываем
  document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = '.badge-toast, .toast, .toast-action, .confetti { display: none !important; }';
    document.head.append(st);
  });
});
const shot = async (name) => {
  // Всплывающие награды и подсказки на скриншотах не нужны
  await page.evaluate(() => document.querySelectorAll('.badge-toast, .toast, .toast-action, .confetti').forEach((e) => e.remove()));
  await page.waitForTimeout(150);
  await page.screenshot({ path: OUT + name, type: 'jpeg', quality: 84 });
};

// Книги из общественного достояния (до 1929 года) — для красивых скриншотов
const BOOKS = [
  ['Alice’s Adventures in Wonderland', [
    'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”',
  ]],
  ['A Scandal in Bohemia', [
    'To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name.',
  ]],
  ['Pride and Prejudice', [
    'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
    'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.',
    '“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”',
    'Mr. Bennet replied that he had not.',
    '“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”',
    'Mr. Bennet made no answer.',
    '“Do you not want to know who has taken it?” cried his wife impatiently.',
    '“You want to tell me, and I have no objection to hearing it.”',
    'This was invitation enough.',
  ]],
];
for (const [title, paras] of BOOKS) {
  await page.goto(url + '/#/');
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(1).click();
  await page.fill('dialog textarea', paras.join('\n\n'));
  await page.fill('dialog .compose input', title);
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p', { timeout: 15000 });
}
// Немного статистики, чтобы экран целей не был пустым
await page.evaluate(() => import('/js/stats.js').then((m) => {
  const days = {};
  for (let i = 0; i < 9; i++) {
    const d = new Date(Date.now() - i * 864e5);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days[k] = { ms: (12 + (i * 7) % 15) * 60000, words: 2600 + i * 310, pages: 9 + i, flow: 0, met: i % 4 !== 2 };
  }
  m.mergeStats({ days, booksFinished: 3, bestStreak: 6, unlocked: { first_book: Date.now(), streak3: Date.now() } });
}));

await page.goto(url + '/#/');
await page.waitForSelector('.cover');
await page.waitForTimeout(900);
await shot('library.jpg');

await page.locator('.lib-content .cover').first().click();
await page.waitForSelector('.pg-pages p b');
await page.waitForTimeout(900);
await shot('reader.jpg');

await page.goto(url + '/#/stats');
await page.waitForSelector('dialog');
await page.waitForTimeout(900);
await shot('stats.jpg');

await browser.close();
server.close();
console.log('ok');
