// Сквозные тесты Fixa 2.0: Мир и Огонёк, книги без файла (поиск, отметки, таймер, «прочитано»),
// полки библиотеки, Клуб «Все книги», «Оформление», синхронизация с профилем. node tests/e2e-v2.mjs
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
    await page.screenshot({ path: SHOTS + 'fail-v2-' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url, env } = await startServer();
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
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true }));
  localStorage.setItem('fixa.whatsnew', '2.1');
  if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  localStorage.setItem('fixa.installDismissed', '1');
});
const cdp = await ctx.newCDPSession(page);
await cdp.send('WebAuthn.enable', { enableUI: false });
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

const shot = (n) => page.screenshot({ path: SHOTS + 'v2-' + n + '.png' });
const closeSheets = async () => { for (let i = 0; i < 5 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); } };
const tracks = () => page.evaluate(async () => { const m = await import('/js/tracks.js'); await m.initTracks(); return m.allTracks().map((x) => ({ id: x.id, title: x.title, status: x.status, page: x.page, pages: x.pages, format: x.format, cat: x.cat, readId: x.readId, ms: x.ms })); });
const today = () => page.evaluate(async () => { const s = await import('/js/stats.js'); return s.today(); });
const reads = () => page.evaluate(async () => { const m = await import('/js/journey.js'); await m.initJourney(); return m.allReads().map((r) => ({ title: r.title, kind: r.kind || 0, words: r.words, readWords: r.readWords })); });
const search = async (sel, q) => {
  await page.fill(sel, q);
  await page.waitForTimeout(700);
};

await step('Мир: Огонёк, поручения дня, карта, домик и наряды открываются', async () => {
  await page.goto(url + '/#/world');
  await page.waitForSelector('.world-scene .og');
  assert(await page.locator('.world-quests, .jr-card').count() > 0, 'нет поручений');
  for (const sub of ['home', 'wardrobe', 'map']) {
    await page.goto(url + '/#/world/' + sub);
    await page.waitForSelector(sub === 'map' ? '.map-page svg' : '.og', { timeout: 5000 });
  }
  await page.goto(url + '/#/world/showcase');
  await page.waitForSelector('.shelf-page');
});

await step('Добавить книгу без файла: поиск по названию (Open Library), формат и статус', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-add');
  await page.click('.lb-add');
  await page.waitForSelector('dialog .ab');
  await page.click('dialog .ab-track');
  await search('dialog .ab-input', 'маленький принц');
  await page.waitForSelector('dialog .ab-row');
  assert(/Маленький принц/.test(await page.textContent('dialog .ab-results')), 'нет результата');
  await shot('search');
  await page.locator('dialog .ab-row .btn.sage').first().click();
  await page.waitForSelector('dialog .ab-form');
  assert((await page.inputValue('dialog .ab-form input[type=number]')) === '112', 'страницы из каталога');
  await page.locator('dialog .ab-form .ab-seg').nth(1).locator('button', { hasText: 'Читаю' }).click();
  await page.click('dialog .ab-form .btn.primary');
  await page.waitForSelector('.lb-row.track');
  const t = await tracks();
  assert(t.length === 1 && t[0].status === 'reading' && t[0].pages === 112 && t[0].cat === 'ol:OL1001W', JSON.stringify(t));
  // Повторно ту же книгу не добавить
  await page.click('.lb-add');
  await page.click('dialog .ab-track');
  await search('dialog .ab-input', 'маленький принц');
  await page.waitForSelector('dialog .ab-row');
  assert(await page.locator('dialog .ab-row .btn', { hasText: 'Уже есть' }).count() === 1, 'нет «Уже есть»');
  await closeSheets();
});

await step('Отметить страницы: прогресс, минуты в цель дня, страницы в статистику', async () => {
  const before = await today();
  await page.locator('.lb-row.track .lb-log').click();
  await page.waitForSelector('dialog .tk-log');
  await page.fill('dialog .tk-log .tk-num >> nth=0', '40');
  await page.fill('dialog .tk-log .tk-minrow input', '25');
  await page.click('dialog .tk-log .btn.primary');
  await page.waitForTimeout(500);
  const t = (await tracks())[0];
  assert(t.page === 40 && t.ms === 25 * 60000, JSON.stringify(t));
  const d = await today();
  assert((d.pm || 0) - (before.pm || 0) === 25 * 60000 && (d.pp || 0) - (before.pp || 0) === 40, JSON.stringify(d));
  assert(/40 \/ 112/.test(await page.textContent('.lb-row.track')), 'прогресс в строке');
  // Цель дня считает и бумажные минуты
  assert(/25|Цель выполнена/.test(await page.textContent('.goal-card')), await page.textContent('.goal-card'));
});

await step('Таймер «Читаю сейчас»: полоска в библиотеке, «Стоп» спрашивает страницу', async () => {
  await page.locator('.lb-row.track .lb-open').click();
  await page.waitForSelector('dialog .tk');
  await page.click('dialog .tk-timer');
  await page.waitForTimeout(300);
  await closeSheets();
  await page.waitForSelector('.timer-bar');
  // «Прошло» 7 минут
  await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('fixa.timer')); v.start -= 7 * 60000; localStorage.setItem('fixa.timer', JSON.stringify(v)); });
  await page.click('.timer-bar .btn.primary');
  await page.waitForSelector('dialog .tk-log');
  assert((await page.inputValue('dialog .tk-log .tk-minrow input')) === '7', 'минуты из таймера');
  await page.fill('dialog .tk-log .tk-num >> nth=0', '112');
  await page.click('dialog .tk-log .btn.primary');
  // Дочитали — предложение отметить прочитанной
  const yes = page.locator('dialog .btn', { hasText: 'Да, прочитана' });
  await yes.waitFor({ timeout: 4000 });
  await yes.click();
  await page.waitForSelector('dialog .jr-done', { timeout: 5000 });
  assert(/без файла/.test(await page.textContent('dialog .jr-done')), 'нет пояснения про опыт без файла');
  await shot('paper-done');
  await closeSheets();
  const r = await reads();
  const paper = r.find((x) => x.title === 'Маленький принц');
  assert(paper && paper.kind === 1 && paper.readWords === paper.words, JSON.stringify(r));
  assert((await tracks())[0].status === 'done', 'статус «Прочитано»');
});

await step('«Уже прочитано» вручную: прочтение без отметок, книга — на Витрине', async () => {
  await page.click('.lb-add');
  await page.click('dialog .ab-manual');
  await page.waitForSelector('dialog .ab-form');
  await page.fill('dialog .ab-form input[aria-label="Название"]', 'Старик и море');
  await page.fill('dialog .ab-form input[aria-label="Автор"]', 'Эрнест Хемингуэй');
  await page.locator('dialog .ab-form .ab-seg').nth(1).locator('button', { hasText: 'Прочитано' }).click();
  await page.click('dialog .ab-form .btn.primary');
  await page.waitForSelector('dialog .jr-done', { timeout: 5000 });
  await closeSheets();
  const r = await reads();
  assert(r.find((x) => x.title === 'Старик и море')?.kind === 2, JSON.stringify(r));
  await page.goto(url + '/#/world/showcase');
  await page.waitForSelector('.spine');
  assert(await page.locator('.spine', { hasText: 'Старик и море' }).count() === 1, 'нет на Витрине');
});

await step('Полки: своя полка, «На полку» из меню книги, вид запоминается', async () => {
  await page.goto(url + '/#/');
  await page.click('.lm-btn[aria-label="На полках"]');
  await page.waitForSelector('.ls-wall');
  await page.click('.ls-new');
  await page.waitForSelector('dialog .ls-editor');
  await page.fill('dialog .ls-editor input.input', 'Любимое');
  await page.locator('dialog .ls-icon').first().click();
  await page.click('dialog .ls-editor .btn.primary');
  await page.waitForSelector('.ls-plaque >> text=Любимое');
  // Книга с файлом (пример) — на полку через долгое нажатие
  await page.locator('.ls-book').first().click({ button: 'right' });
  await page.waitForSelector('dialog .menu');
  await page.locator('dialog .menu-item', { hasText: 'На полку' }).click();
  await page.waitForSelector('dialog .ls-put');
  await page.locator('dialog .ls-put-row', { hasText: 'Любимое' }).click();
  await closeSheets();
  await page.waitForTimeout(300);
  const fav = page.locator('.ls-shelf', { has: page.locator('.ls-plaque', { hasText: 'Любимое' }) });
  assert(await fav.locator('.ls-book').count() === 1, 'книга не на полке');
  await shot('shelves');
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('fixa.journey')).lib);
  assert(lib.some((s) => s.name === 'Любимое' && s.keys.length === 1), JSON.stringify(lib));
});

await step('Клуб → «Все книги»: поиск, «Добавить к себе»', async () => {
  await page.goto(url + '/#/portal');
  await page.click('.club-tabs button:nth-child(2)');
  await page.waitForSelector('.cb-pane');
  await search('.cb-pane input', 'хоббит');
  await page.waitForSelector('.cb-row');
  await page.locator('.cb-row .btn', { hasText: 'Добавить к себе' }).first().click();
  await page.waitForSelector('dialog .ab-form');
  await page.click('dialog .ab-form .btn.primary');
  await page.waitForTimeout(500);
  assert((await tracks()).some((x) => /Хоббит/.test(x.title) && x.status === 'want'), JSON.stringify(await tracks()));
});

await step('Оформление: тема, анимации, ночная тема по вечерам', async () => {
  await page.goto(url + '/#/me/look');
  await page.waitForSelector('dialog .lk');
  await page.locator('dialog .lk-theme', { hasText: 'Звёздная ночь' }).click();
  assert(await page.evaluate(() => document.documentElement.dataset.skin) === 'night', 'тема не включилась');
  await page.locator('dialog .lk-switch', { hasText: 'Светлячки' }).locator('input').click();
  assert(await page.evaluate(() => document.documentElement.dataset.anim) === 'off', 'анимации не выключились');
  // Закрытая тема не выбирается
  await page.locator('dialog .lk-theme.locked').first().click({ force: true });
  assert(await page.evaluate(() => document.documentElement.dataset.skin) === 'night', 'закрытая тема выбралась');
  await shot('look');
  await page.locator('dialog .lk-theme', { hasText: 'Сказочная книжка' }).click();
  await closeSheets();
});

await step('Оформление ночью: выбранная тема включается сразу (ночная по вечерам выключается с подсказкой)', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(url + '/#/');
  // Ночная тема по вечерам включена (прошлый шаг мог её выключить, если тесты идут вечером)
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('fixa.settings') || '{}'); s.nightAuto = true; localStorage.setItem('fixa.settings', JSON.stringify(s)); });
  await page.reload();
  await page.waitForSelector('.tabbar');
  assert(await page.evaluate(() => document.documentElement.dataset.skin) === 'night', 'тёмный режим телефона не включил ночную тему');
  await page.goto(url + '/#/me/look');
  await page.waitForSelector('dialog .lk-nightnote');
  await page.locator('dialog .lk-theme', { hasText: 'Весенний сад' }).click();
  assert(await page.evaluate(() => document.documentElement.dataset.skin) === 'spring', 'тема не включилась ночью');
  await page.locator('.toast', { hasText: 'Ночная тема по вечерам выключена' }).first().waitFor();
  assert(!(await page.locator('dialog .lk-switch', { hasText: 'Вечером' }).locator('input').isChecked()), 'переключатель не выключился');
  assert(await page.locator('dialog .lk-nightnote').count() === 0, 'подсказка осталась');
  await shot('look-night');
  // Вернули: ночная тема по вечерам снова работает
  await page.locator('dialog .lk-switch', { hasText: 'Вечером' }).locator('input').click();
  assert(await page.evaluate(() => document.documentElement.dataset.skin) === 'night', 'ночная тема не вернулась');
  await closeSheets();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(url + '/#/');
  await page.reload();
  await page.waitForSelector('.tabbar');
  await page.goto(url + '/#/me/look');
  await page.locator('dialog .lk-theme', { hasText: 'Сказочная книжка' }).click();
  await closeSheets();
});

await step('С профилем: книги без файла, полки и облик Огонька уходят на сервер', async () => {
  await page.goto(url + '/#/me');
  await page.click('.me-hero .btn.primary');
  await page.fill('dialog .auth input[aria-label="Имя"]', 'Читатель 2.0');
  const handle = await page.inputValue('dialog .auth input[aria-label="Ник"]');
  await page.click('dialog .auth-pane .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary', { hasText: 'Создать passkey' }).click();
  await page.waitForSelector('.profile-head h2');
  let rows = [], j = null;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    rows = env.DB.raw.prepare('SELECT t.status, t.data FROM tracks t JOIN users u ON u.id = t.user_id WHERE u.handle = ?').all(handle);
    j = env.DB.raw.prepare('SELECT j.data FROM journey j JOIN users u ON u.id = j.user_id WHERE u.handle = ?').get(handle);
    if (rows.length === 3 && j && JSON.parse(j.data).lib) break;
  }
  assert(rows.length === 3, 'книг без файла на сервере: ' + rows.length);
  const data = JSON.parse(j.data);
  assert(data.lib?.list?.some((s) => s.name === 'Любимое'), 'полки не на сервере');
  const kinds = env.DB.raw.prepare('SELECT r.kind FROM reads r JOIN users u ON u.id = r.user_id WHERE u.handle = ? ORDER BY r.kind').all(handle).map((x) => x.kind);
  assert(kinds.includes(1) && kinds.includes(2), 'прочтения без файла: ' + kinds);
});

await step('Без ошибок в консоли и нарушений CSP', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(!csp.length, csp.join('; '));
  assert(!errors.length, errors.join(' | '));
});

await browser.close();
server.close();
for (const [s, n] of results) console.log(s, n);
console.log(failed ? `\n${failed} FAILED` : '\nAll 2.0 e2e passed');
process.exit(failed ? 1 : 0);
