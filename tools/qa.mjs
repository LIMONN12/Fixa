// Скриншоты экранов для проверки дизайна: node tools/qa.mjs ru '#/world' '#/world/home' …  → /tmp/qa/*.png
import { createRequire } from 'node:module';
import { startServer } from '../tests/devserver.mjs';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const [lang = 'ru', ...hashes] = process.argv.slice(2);
const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const setup = process.env.QA_SETUP ? JSON.parse(process.env.QA_SETUP) : {};
await page.addInitScript(([lang, setup]) => {
  window.__fixaNoVT = true;
  localStorage.setItem('lang', lang);
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, ...(setup.settings || {}) }));
  localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  localStorage.setItem('fixa.installDismissed', '1');
  if (!setup.whatsnew) localStorage.setItem('fixa.whatsnew', '2.1');
  if (setup.stats && !localStorage.getItem('fixa.stats.seeded')) { localStorage.setItem('fixa.stats', JSON.stringify(setup.stats)); localStorage.setItem('fixa.stats.seeded', '1'); }
  if (setup.journey && !localStorage.getItem('fixa.journey.seeded')) { localStorage.setItem('fixa.journey', JSON.stringify(setup.journey)); localStorage.setItem('fixa.journey.seeded', '1'); }
}, [lang, setup]);
await page.goto(url + '/');
await page.waitForTimeout(1200);
if ((setup.reads || setup.tracks || setup.docs) && !(await page.evaluate(() => localStorage.getItem('fixa.reads.seeded')))) {
  await page.evaluate(async ({ reads, tracks, docs }) => {
    const db = await import('/js/db.js');
    if (reads) await db.putReads(reads);
    if (tracks) await db.putTracks(tracks);
    // Книги с файлом: короткий текст, нужные поля — как у импортированных
    for (const d of docs || []) await db.addDoc(d, { chapters: [{ title: d.title, paras: ['Текст книги для проверки. '.repeat(40)] }] });
    localStorage.setItem('fixa.reads.seeded', '1');
  }, { reads: setup.reads, tracks: setup.tracks, docs: setup.docs });
  await page.reload();
  await page.waitForTimeout(1400);
}
let i = 0;
for (const hsh of hashes) {
  const [hash, mode] = hsh.split('|');
  if (hash.startsWith('click:')) { await page.click(hash.slice(6)); await page.waitForTimeout(700); }
  else if (hash.startsWith('eval:')) { await page.evaluate(hash.slice(5)); await page.waitForTimeout(700); }
  else { await page.evaluate((x) => { location.hash = x; }, hash); await page.waitForTimeout(900); }
  const name = `/tmp/qa/${String(++i).padStart(2, '0')}-${hash.replace(/[^\w]+/g, '_')}.png`;
  await page.screenshot({ path: name, fullPage: mode === 'full' });
  console.log('shot', name);
}
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
server.close();
