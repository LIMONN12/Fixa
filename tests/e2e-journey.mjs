// Сквозные тесты «Пути читателя»: вкладка «Путь», учёт чтения, экран «Книга прочитана», звания,
// перенос старых книг и синхронизация с профилем. node tests/e2e-journey.mjs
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
    await page.screenshot({ path: SHOTS + 'fail-journey' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const paras = (n, tag) => Array.from({ length: n }, (_, i) => `<p>${tag}, абзац ${i + 1}. Обычный текст книги, чтобы страниц было несколько и было что листать вперёд и назад.</p>`).join('');
const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><genre>sf_fantasy</genre><author><first-name>Тест</first-name><last-name>Автор</last-name></author><book-title>Сказка о времени</book-title><date value="1866-01-01">1866</date><lang>ru</lang><sequence name="Хроники" number="2"/></title-info></description>
<body>
<section><title><p>Глава первая</p></title>${paras(60, 'Первая')}</section>
<section><title><p>Глава вторая</p></title>${paras(60, 'Вторая')}</section>
<section><title><p>Глава третья</p></title>${paras(60, 'Третья')}</section>
</body></FictionBook>`;
const dir = await mkdtemp(join(tmpdir(), 'fixa-journey-'));
const bookFile = join(dir, 'tale.fb2');
await writeFile(bookFile, fb2);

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
});
// Время страницы — под управлением теста: «читаем» страницу за 12 секунд, не дожидаясь их на самом деле
await page.clock.install();
const cdp = await ctx.newCDPSession(page);
await cdp.send('WebAuthn.enable', { enableUI: false });
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

const shot = (n) => page.screenshot({ path: SHOTS + n + '.png' });
const closeSheets = async () => { for (let i = 0; i < 5 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); } };
const turn = async (dir = 1) => {
  const box = await page.locator('.pg-stage').boundingBox();
  await page.mouse.click(box.x + box.width * (dir > 0 ? 0.9 : 0.1), box.y + box.height * 0.5);
  await page.waitForTimeout(600);
};
const docInfo = () => page.evaluate(async () => {
  const db = await import('/js/db.js');
  const d = (await db.listDocs()).find((x) => x.title === 'Сказка о времени');
  return d && { id: d.id, genre: d.genre, series: d.series, seriesNo: d.seriesNo, year: d.year, lang: d.lang, w: d.jr?.w || 0, progress: d.progress, finishedAt: d.finishedAt || 0 };
});
const jr = () => page.evaluate(async () => { const m = await import('/js/journey.js'); const j = m.journey(); return { xp: j.xp, level: j.level, reads: m.allReads().map((r) => ({ title: r.title, genre: r.genre, rating: r.rating, legacy: r.legacy, readWords: r.readWords })) }; });

await step('Вкладка «Мир» и «Путь»: четыре вкладки, точка «новое», пустой путь', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.tabbar');
  assert(await page.locator('.tabbar .tab').count() === 4, 'вкладок: ' + await page.locator('.tabbar .tab').count());
  assert(await page.locator('.world-tab .tab-dot').count() === 1, 'нет точки «новое»');
  await page.click('.world-tab');
  await page.waitForSelector('.world-scene');
  await page.goto(url + '/#/world/path');
  await page.waitForSelector('.jr-hero');
  const hero = await page.textContent('.jr-hero');
  assert(/Уровень 1/.test(hero) && /Любопытный/.test(hero), hero);
  assert(await page.locator('.jr-empty').count() === 1, 'нет приглашения дочитать первую книгу');
  assert(await page.locator('.world-tab .tab-dot').count() === 0, 'точка не исчезла');
  assert(await page.locator('.badge-tile').count() >= 30, 'достижений: ' + await page.locator('.badge-tile').count());
  assert(await page.locator('.badge-tile.secret').count() === 3, 'секретные достижения показаны знаками вопроса');
  await shot('journey-empty');
});

await step('Жанр, серия, год и язык книги берутся из FB2', async () => {
  await page.click('.library-tab');
  await page.waitForSelector('.lb-add');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(bookFile);
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  const d = await docInfo();
  assert(d.genre === 'fantasy' && d.series === 'Хроники' && d.seriesNo === 2 && d.year === 1866 && d.lang === 'ru', JSON.stringify(d));
});

await step('Чтение засчитывается в книгу: новые страницы — да, перечитанные — нет', async () => {
  await page.clock.fastForward(12000);
  await turn(1);
  await page.clock.fastForward(12000);
  await page.waitForTimeout(700);
  const a = await docInfo();
  assert(a.w > 50, 'прочитано новых слов: ' + a.w);
  // Назад и снова вперёд — эти слова уже прочитаны
  await turn(-1);
  await page.clock.fastForward(12000);
  await turn(1);
  await page.clock.fastForward(12000);
  await page.waitForTimeout(700);
  const b = await docInfo();
  assert(Math.abs(b.w - a.w) < 1, `перечитанное засчиталось: ${a.w} → ${b.w}`);
  // День в статистике: новые слова отдельно от всех
  const day = await page.evaluate(async () => { const s = await import('/js/stats.js'); return s.today(); });
  assert(day.words > day.xw && day.xw > 50, JSON.stringify(day));
});

await step('Книга прочитана: опыт, уровень, новые достижения, оценка', async () => {
  for (let i = 0; i < 80 && !(await page.locator('dialog .jr-done').count()); i++) {
    await page.clock.fastForward(12000);
    await turn(1);
  }
  await page.waitForSelector('dialog .jr-done', { timeout: 5000 });
  const text = await page.textContent('dialog .jr-done');
  assert(/Книга прочитана!/.test(text), text.slice(0, 80));
  assert(/\+\d+ опыта/.test(await page.textContent('dialog .jr-gain')), 'нет опыта за книгу');
  assert(/Начало пути/.test(await page.textContent('dialog .jr-done-ach')), 'нет достижения «Начало пути»');
  assert(await page.locator('dialog .jr-star').count() === 5, 'нет звёзд оценки');
  assert(await page.locator('dialog .jr-genres').count() === 0, 'жанр известен — не спрашиваем');
  await shot('journey-done');
  // Одна звезда — секретное «Через не могу» открывается сразу
  await page.locator('dialog .jr-star').first().click();
  await page.locator('.badge-toast', { hasText: 'Через не могу' }).waitFor({ timeout: 5000 });
  const r = await jr();
  assert(r.reads.length === 1 && r.reads[0].rating === 1 && r.reads[0].readWords > 100, JSON.stringify(r.reads));
  await page.click('dialog .jr-done-actions .btn:not(.primary)');
  await page.waitForURL(/#\/journey$/);
  await page.waitForSelector('.jr-book');
  assert(/★/.test(await page.textContent('.jr-book')), 'нет оценки на обложке');
  const got = await page.locator('.badge-tile.got').allTextContents();
  assert(got.some((x) => /Начало пути/.test(x)) && got.some((x) => /Через не могу/.test(x)), got.join(', '));
  assert(await page.locator('.jr-empty').count() === 0, 'приглашение осталось');
  await shot('journey-after');
});

await step('Лист прочтения: жанр можно поменять, он сохраняется и в книге', async () => {
  await page.click('.jr-book');
  await page.waitForSelector('dialog .jr-read');
  assert(await page.locator('dialog .jr-read .gchip[aria-pressed="true"]', { hasText: 'Фэнтези' }).count() === 1, 'жанр из файла не выбран');
  // Жанр уже известен — показан только он; список открывается по «Изменить»
  assert(await page.locator('dialog .jr-read .jr-genres:not(.sh-chips) .gchip').count() === 2, 'список жанров не свёрнут');
  await page.locator('dialog .jr-read .gchip', { hasText: 'Изменить' }).click();
  await page.locator('dialog .jr-read .gchip', { hasText: 'Детективы' }).click();
  await page.waitForTimeout(400);
  await closeSheets();
  const r = await jr();
  const d = await docInfo();
  assert(r.reads[0].genre === 'detective' && d.genre === 'detective', JSON.stringify([r.reads[0], d.genre]));
});

await step('Звания: открытые можно выбрать, закрытые — нет; опыт в шапке совпадает с правилами', async () => {
  await page.click('.jr-hero-top');
  await page.waitForSelector('dialog .jr-titles');
  const rows = await page.locator('dialog .jr-title-row').count();
  const locked = await page.locator('dialog .jr-title-row:disabled').count();
  assert(rows === 12 && locked >= 10, `${rows} / ${locked}`);
  assert(await page.locator('dialog .jr-title-row.on').count() === 1, 'не отмечено текущее звание');
  await closeSheets();
  const r = await jr();
  const legend = (await page.textContent('.jr-bar-legend')).replace(/\s/g, '');
  assert(legend.startsWith(String(r.xp)), `${legend} vs ${r.xp}`);
  await page.click('.jr-link');
  await page.waitForSelector('dialog .jr-rules');
  assert(/Перечитанные/.test(await page.textContent('dialog .jr-rules')), 'нет правил');
  await closeSheets();
});

await step('Книги, дочитанные до обновления, переносятся в «Прочитанное» с базовым опытом', async () => {
  const before = (await jr()).xp;
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    const id = crypto.randomUUID();
    await db.addDoc({ id, title: 'Старая книга', author: 'Классик', source: 'file', createdAt: Date.now() - 90 * 864e5, lastOpenedAt: Date.now() - 60 * 864e5, wordCount: 50000, chapterCount: 1, pos: { ch: 0, p: 0 }, progress: 1, favorite: false, sample: false, preview: 'Старый текст книги, который давно прочитан до конца.', finishedAt: Date.now() - 60 * 864e5 }, { chapters: [{ title: '1', paras: ['Старый текст.'] }] });
    // Как будто приложение только что обновилось до «Пути»
    const s = JSON.parse(localStorage.getItem('fixa.journey'));
    s.migrated = 0;
    localStorage.setItem('fixa.journey', JSON.stringify(s));
  });
  await page.reload();
  await page.waitForSelector('.jr-hero');
  await page.waitForSelector('.jr-book >> nth=1');
  const r = await jr();
  const old = r.reads.find((x) => x.title === 'Старая книга');
  assert(old && old.legacy, JSON.stringify(r.reads));
  assert(r.reads.length === 2, 'книга с прошлого шага записана повторно');
  assert(r.xp >= before + 100, `${before} → ${r.xp}`);
});

let handle = '';
await step('С профилем: прочтения уходят на сервер, он считает тот же опыт; уровень виден в профиле', async () => {
  await page.goto(url + '/#/me');
  await page.click('.me-hero .btn.primary');
  await page.fill('dialog .auth input[aria-label="Имя"]', 'Читатель Путей');
  handle = await page.inputValue('dialog .auth input[aria-label="Ник"]');
  await page.click('dialog .auth-pane .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary', { hasText: 'Создать passkey' }).click();
  await page.waitForSelector('.profile-head h2');
  const local = await jr();
  let row = null;
  for (let i = 0; i < 40; i++) {
    await page.clock.fastForward(1000);
    await page.waitForTimeout(250);
    row = env.DB.raw.prepare('SELECT j.xp, (SELECT COUNT(*) FROM reads r WHERE r.user_id = j.user_id) AS n FROM journey j JOIN users u ON u.id = j.user_id WHERE u.handle = ?').get(handle);
    if (row && row.n === 2 && row.xp === local.xp) break;
  }
  assert(row && row.n === 2, 'на сервере прочтений: ' + JSON.stringify(row));
  assert(row.xp === local.xp, `опыт на сервере ${row.xp}, в приложении ${local.xp}`);
  // Свой профиль: уровень — кнопкой во вкладку «Путь»
  await page.waitForSelector('.profile-head .jr-chip');
  assert(/Уровень/.test(await page.textContent('.profile-head .jr-chip')), 'нет уровня в профиле');
  await page.goto(url + '/#/u/' + handle);
  await page.waitForSelector('.profile-head .jr-chip');
  assert(!/Сказка о времени/.test(await page.textContent('main')), 'прочтения видны на публичной странице');
  await page.goto(url + '/#/me');
  await page.click('.profile-head .jr-chip');
  await page.waitForURL(/#\/journey$/);
});

await step('Статистика: строка «Достижения» ведёт во вкладку «Путь»', async () => {
  await page.goto(url + '/#/stats');
  await page.waitForSelector('dialog .ach-row');
  assert(/из 30/.test(await page.textContent('dialog .ach-row')), await page.textContent('dialog .ach-row'));
  await page.click('dialog .ach-row');
  await page.waitForURL(/#\/journey$/);
  await page.waitForSelector('.jr-hero');
});

await step('«Прочитанное»: корешки на полках, обложки, список; разделы и поиск', async () => {
  await page.goto(url + '/#/journey');
  await page.waitForSelector('.jr-more');
  await page.click('.jr-more');
  await page.waitForURL(/#\/world\/showcase$/);
  await page.waitForSelector('.spine');
  assert(await page.locator('.spine').count() === 2, 'корешков: ' + await page.locator('.spine').count());
  assert(await page.locator('.tabbar .world-tab.on').count() === 1, 'вкладка «Мир» не выделена');
  await shot('shelf-spines');
  await page.click('.lib-bar [aria-label="Вид"]');
  await page.waitForSelector('.sh-cover');
  assert(await page.locator('.sh-cover').count() === 2);
  await page.click('.lib-bar [aria-label="Вид"]');
  await page.waitForSelector('.sh-row');
  assert(await page.locator('.sh-row').count() === 2);
  await page.click('.lib-bar [aria-label="Вид"]');
  await page.waitForSelector('.spine');
  // Витрина: украшение на полку — по «Украсить»
  await page.click('.vit-edit');
  await page.waitForSelector('.sp-slot');
  await page.locator('.sp-slot').first().click();
  await page.waitForSelector('dialog .pick-grid');
  assert(await page.locator('dialog .pick.locked').count() > 0, 'нет закрытых украшений с условием');
  await closeSheets();
  await page.click('.vit-edit');
  // Разделы: жанры и годы — группами; серии — с номером следующей книги
  await page.click('.sh-sections [data-sec="genres"]');
  await page.waitForSelector('.sh-group');
  assert(/Детективы/.test(await page.textContent('.sh-content')), 'нет группы жанра');
  await page.click('.sh-sections [data-sec="series"]');
  await page.waitForSelector('.sh-serie');
  assert(/Хроники/.test(await page.textContent('.sh-serie')) && /№3/.test(await page.textContent('.sh-serie')), await page.textContent('.sh-serie'));
  await page.click('.sh-sections [data-sec="all"]');
});

await step('Карточка книги: «любимая», воспоминание «У костра», своя полка', async () => {
  await page.locator('.spine', { hasText: 'Сказка о времени' }).click();
  await page.waitForSelector('dialog .jr-read');
  await page.click('dialog .fav-btn');
  await page.fill('dialog .mm-area', 'Время — тоже сказка.');
  await page.clock.fastForward(1500);
  await page.locator('dialog .mm-status', { hasText: 'Сохранено' }).waitFor({ timeout: 4000 });
  // Новая полка прямо из карточки — книга сразу на ней
  await page.locator('dialog .sh-chips .gchip.add').click();
  await page.waitForSelector('dialog .compose input');
  await page.fill('dialog .compose input', 'Книги, которые меня изменили');
  await page.locator('dialog .compose .btn.primary').click();
  await page.locator('dialog .sh-chips .gchip[aria-pressed="true"]', { hasText: 'Книги, которые меня изменили' }).waitFor({ timeout: 4000 });
  await closeSheets();
  const r = await page.evaluate(async () => { const m = await import('/js/journey.js'); const b = m.books().find((x) => x.title === 'Сказка о времени'); return { fav: b.fav, memory: b.memory, shelves: m.shelves().map((s) => [s.name, s.keys.length]) }; });
  assert(r.fav && r.memory === 'Время — тоже сказка.' && r.shelves.length === 1 && r.shelves[0][1] === 1, JSON.stringify(r));
  await page.click('.sh-sections [data-sec="shelves"]');
  await page.waitForSelector('.sh-group');
  assert(/Книги, которые меня изменили · 1/.test(await page.textContent('.sh-content')), await page.textContent('.sh-content'));
  await page.click('.sh-sections [data-sec="fav"]');
  await page.waitForSelector('.spine');
  assert(await page.locator('.spine.fav').count() === 1, 'любимая не отмечена на корешке');
  await page.click('.sh-sections [data-sec="all"]');
});

await step('Убрать из «Прочитанного»: книга исчезает, опыт за неё уходит, библиотека не трогается', async () => {
  const before = (await jr()).xp;
  await page.locator('.spine', { hasText: 'Старая книга' }).click();
  await page.waitForSelector('dialog .jr-read');
  await page.locator('dialog .btn.danger-text').click();
  await page.locator('dialog .btn', { hasText: 'Удалить' }).last().click();
  await page.waitForFunction(() => document.querySelectorAll('.spine').length === 1, null, { timeout: 4000 });
  const after = (await jr()).xp;
  assert(after <= before - 100, `${before} → ${after}`);
  const inLibrary = await page.evaluate(async () => { const db = await import('/js/db.js'); return (await db.listDocs()).some((d) => d.title === 'Старая книга' && !d.deletedAt); });
  assert(inLibrary, 'книга пропала из библиотеки');
});

await step('Статистика: год чтения (тепловая карта, день по нажатию) и книги в цифрах', async () => {
  await page.goto(url + '/#/stats');
  await page.waitForSelector('dialog .hm-grid');
  assert(await page.locator('dialog .hm-cell:not(.out)').count() >= 365 + 5, 'дней в карте: ' + await page.locator('dialog .hm-cell:not(.out)').count());
  await page.locator('dialog .hm-cell.now').click();
  const detail = await page.textContent('dialog .hm-detail');
  assert(/мин|ч/.test(detail) && /сесси/.test(detail), detail);
  assert(/Прочитано книг/.test(await page.textContent('dialog .stats')), 'нет «Книг в цифрах»');
  await closeSheets();
});

await step('Перечитывание: начали дочитанную книгу сначала и прочитали снова — второе прочтение', async () => {
  const id = (await docInfo()).id;
  await page.goto(url + '/#/read/' + id);
  await page.waitForSelector('.pg-pages p[data-p]');
  await page.click('.rd-bar [aria-label="Главы"]');
  await page.locator('dialog .chapter-item').first().click();
  await page.waitForTimeout(700);
  for (let i = 0; i < 80 && !(await page.locator('dialog .jr-done').count()); i++) {
    await page.clock.fastForward(12000);
    await turn(1);
  }
  await page.waitForSelector('dialog .jr-done', { timeout: 5000 });
  assert(/Прочитана ещё раз/.test(await page.textContent('dialog .jr-done-kicker')), await page.textContent('dialog .jr-done-kicker'));
  assert(/раза в месяц/.test(await page.textContent('dialog .jr-done')), 'нет объяснения про опыт за перечитывание');
  await closeSheets();
  const r = await page.evaluate(async () => { const m = await import('/js/journey.js'); return m.books().find((x) => x.title === 'Сказка о времени').times; });
  assert(r === 2, 'прочтений: ' + r);
});

await step('Без ошибок в консоли и нарушений CSP', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(!csp.length, csp.join('; '));
  assert(!errors.length, errors.join(' | '));
});

await browser.close();
server.close();
for (const [s, n] of results) console.log(s, n);
console.log(failed ? `\n${failed} FAILED` : '\nAll journey e2e passed');
process.exit(failed ? 1 : 0);
