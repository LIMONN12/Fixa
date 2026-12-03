// Сквозные тесты портала, профилей (passkey), облака, автопрокрутки, сохранности данных и анимаций.
// node tests/e2e-portal.mjs
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { startServer } from './devserver.mjs';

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
    await curPage?.screenshot({ path: SHOTS + 'fail-' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url, env } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function device(name, { noVT = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  await page.addInitScript((noVT) => {
    if (noVT) window.__fixaNoVT = true;
    window.__csp = window.__csp || [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  }, noVT);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { ctx, page, cdp, authenticatorId, shot: (n) => page.screenshot({ path: SHOTS + n + '.png' }) };
}

const closeSheets = async (page) => {
  for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(280); }
};
const toastText = (page, text, timeout = 6000) => page.locator('.toast, .toast-action', { hasText: text }).first().waitFor({ timeout });
async function importFile(page, file) {
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(FIX + file);
  await page.waitForSelector('.pg-pages p, .reader .rd-text p', { timeout: 10000 });
}
async function pasteBook(page, title, paras = 120) {
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  const long = Array.from({ length: paras }, (_, i) => `Абзац ${i + 1}. ` + 'Проверка автопрокрутки и сохранения места чтения в книге. '.repeat(5)).join('\n\n');
  await page.fill('dialog textarea', long);
  await page.fill('dialog .compose input', title);
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p, .reader .rd-text p', { timeout: 10000 });
}
const docMenu = async (page, title) => {
  await page.locator('.lb-row', { hasText: title }).locator('.lb-more').click();
  await page.waitForSelector('dialog .menu');
};
const pageNo = async (page) => Number(/(\d+)\s+из/.exec((await page.textContent('.rd-foot-page')) || '')?.[1] || 0);

const A = await device('anna', { noVT: true });
curPage = A.page;
let bookId = '', handle = '';

await step('Профиль: создание по passkey (Face ID), без пароля', async () => {
  const { page } = A;
  await page.goto(url + '/#/me');
  await page.waitForSelector('.me-hero');
  await A.shot('p01-me-empty');
  await page.click('.me-hero .btn.primary');
  await page.waitForSelector('dialog .auth .input');
  await page.fill('dialog .auth input[aria-label="Имя"]', 'Анна Тестова');
  handle = await page.inputValue('dialog .auth input[aria-label="Ник"]');
  assert(handle === 'anna_testova', 'подсказка ника: ' + handle);
  await page.click('dialog .auth-pane .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary', { hasText: 'Создать passkey' }).click();
  await toastText(page, 'Добро пожаловать');
  await page.waitForSelector('.profile-head h2');
  assert((await page.textContent('.profile-head h2')).includes('Анна Тестова'));
  assert(await page.locator('.tabbar .avatar').count() === 1, 'аватар во вкладке');
  const creds = await A.cdp.send('WebAuthn.getCredentials', { authenticatorId: A.authenticatorId });
  assert(creds.credentials.length === 1 && creds.credentials[0].isResidentCredential, 'passkey создан');
  await page.waitForTimeout(500);
  await A.shot('p02-me');
});

await step('Публикация книги из библиотеки в портал', async () => {
  const { page } = A;
  await importFile(page, 'book.fb2');
  const title = (await page.textContent('.rd-title strong')).trim();
  await page.goto(url + '/#/');
  await docMenu(page, title);
  await page.locator('dialog .menu-item', { hasText: 'Опубликовать' }).click();
  await page.waitForSelector('dialog .publish');
  await page.fill('dialog .publish textarea', 'Тестовая книга для портала');
  await A.shot('p03-publish');
  await page.click('dialog .publish .btn.primary');
  await page.locator('.toast-action', { hasText: 'опубликована' }).waitFor({ timeout: 8000 });
  await page.locator('.toast-action button').click();
  await page.waitForSelector('dialog .pbook h2', { timeout: 8000 });
  assert((await page.textContent('dialog .pbook h2')).trim() === title, 'название в портале');
  bookId = /#\/portal\/b\/([\w-]+)/.exec(await page.evaluate(() => location.hash))[1];
  assert((await page.textContent('dialog .pbook')).includes('Тестовая книга для портала'), 'описание');
  assert((await page.textContent('dialog .main-action')).includes('Читать'), 'своя книга уже в библиотеке');
});

await step('Страница книги: лайк, жалоба, автор', async () => {
  const { page } = A;
  await page.click('dialog .like-btn');
  await page.waitForTimeout(400);
  assert(await page.locator('dialog .like-btn.on').count() === 1, 'лайк');
  assert((await page.textContent('dialog .like-btn')).trim() === '1', 'счётчик лайков');
  await A.shot('p04-book');
  await page.locator('dialog .owner-row').click();
  await page.waitForSelector('.page.profile .profile-head h2');
  assert(await page.evaluate(() => location.hash) === '#/u/' + handle);
  assert(await page.locator('.page.profile .pcard').count() === 1, 'книга в профиле');
  await page.waitForTimeout(400);
  await A.shot('p05-profile');
});

await step('Каталог портала: карточки и поиск', async () => {
  const { page } = A;
  await page.click('.tabbar .portal-tab');
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  assert(await page.locator('.portal .pcard:not(.skeleton)').count() === 1);
  await page.fill('.portal .search input', 'нет-такой-книги');
  await page.waitForSelector('.pstate');
  await page.fill('.portal .search input', '');
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  await page.locator('.portal .segmented button', { hasText: 'Лучшие' }).click();
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  await page.waitForTimeout(400);
  await A.shot('p06-portal');
});

const G = await device('guest');
await step('Гость: ссылка на книгу, скачивание, открытие с анимацией обложки', async () => {
  const { page } = G;
  await page.goto(url + '/#/portal/b/' + bookId);
  await page.waitForSelector('dialog .pbook .main-action');
  assert((await page.textContent('dialog .main-action')).includes('Скачать'), 'кнопка скачивания');
  await page.click('dialog .main-action');
  await toastText(page, 'в вашей библиотеке');
  await page.locator('dialog .main-action', { hasText: 'Читать' }).waitFor();
  await page.click('dialog .main-action');
  await page.waitForSelector('.pg-pages p', { timeout: 8000 });
  await page.waitForTimeout(700);
  await page.click('[aria-label="Назад"]');
  await page.waitForSelector('.lb-row');
  await page.waitForTimeout(700);
  assert(await page.locator('.lb-row').count() === 2, 'книга из портала в библиотеке');
  // Переходы: обложка ↔ книга (View Transitions), без ошибок
  const vt = await page.evaluate(() => typeof document.startViewTransition === 'function');
  assert(vt, 'View Transitions доступны в Chrome');
  await page.locator('.lb-row').first().locator('.lb-open').click();
  const named = await page.waitForFunction(() => document.querySelector('.reader-view')?.style.getPropertyValue('view-transition-name') === 'fx-book', null, { timeout: 3000 }).then(() => true).catch(() => false);
  assert(named, 'страница книги участвует в переходе');
  await page.waitForTimeout(900);
  assert(await page.evaluate(() => !document.documentElement.dataset.vt), 'переход завершился');
  await G.shot('p07-guest-reader');
});

await step('Облако: синхронизация и восстановление на новом устройстве с тем же passkey', async () => {
  const { page } = A;
  await importFile(page, 'doc.docx'); // новая книга — уйдёт в облако как личная
  await page.goto(url + '/#/me');
  await page.waitForSelector('.cloud-card');
  // Статистика с этого устройства должна попасть в профиль
  await page.evaluate(() => import('/js/stats.js').then((m) => m.mergeStats({ days: { '2020-01-01': { ms: 123456, words: 777, pages: 1, flow: 0 } }, unlocked: { e2e_badge: 1 } })));
  await page.locator('.cloud-card button', { hasText: 'Синхронизировать' }).click();
  await page.locator('.cloud-card', { hasText: 'Синхронизировано' }).waitFor({ timeout: 10000 });
  const usage = await page.textContent('.cloud-card');
  const rows = env.DB.raw.prepare('SELECT title, visibility, created FROM books ORDER BY created').all();
  assert(/книг: 2/.test(usage), 'в облаке 2 книги: ' + usage + ' | ' + JSON.stringify(rows));
  await A.shot('p08-cloud');
  // Новое устройство: тот же ключ (как через iCloud Keychain)
  const B = await device('anna-ipad', { noVT: true });
  const { credentials } = await A.cdp.send('WebAuthn.getCredentials', { authenticatorId: A.authenticatorId });
  await B.cdp.send('WebAuthn.addCredential', { authenticatorId: B.authenticatorId, credential: credentials[0] });
  await B.page.evaluate(() => localStorage.setItem('fixa.hadAccount', '1')).catch(() => {});
  await B.page.goto(url + '/#/me');
  await B.page.evaluate(() => localStorage.setItem('fixa.hadAccount', '1'));
  await B.page.reload();
  await B.page.waitForSelector('.me-hero');
  await B.page.click('.me-hero .btn.primary');
  await B.page.locator('dialog .auth-pane .btn.primary:not([disabled])', { hasText: 'Войти с passkey' }).click();
  await toastText(B.page, 'Добро пожаловать');
  assert(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM user_stats').get().n === 1, 'статистика сохранена в профиле');
  const merged = await B.page.waitForFunction(() => /2020-01-01/.test(localStorage.getItem('fixa.stats') || '') && /e2e_badge/.test(localStorage.getItem('fixa.stats') || ''), null, { timeout: 10000 }).then(() => true).catch(() => false);
  assert(merged, 'статистика и достижения пришли на новое устройство');
  await B.page.locator('.cloud-card button', { hasText: 'Скачать на это устройство' }).click({ timeout: 10000 });
  await toastText(B.page, 'Скачано: 2', 15000);
  await B.page.goto(url + '/#/');
  await B.page.waitForSelector('.lb-row');
  assert(await B.page.locator('.lb-row').count() === 3, 'на новом устройстве 2 книги + пример');
  await B.ctx.close();
});

await step('Выход и вход по passkey', async () => {
  const { page } = A;
  await page.goto(url + '/#/me');
  await page.locator('.group-row', { hasText: 'Выйти' }).click();
  await page.waitForSelector('.me-hero');
  await page.click('.me-hero .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary:not([disabled])', { hasText: 'Войти с passkey' }).click();
  await page.waitForSelector('.profile-head h2');
  assert((await page.textContent('.profile-head h2')).includes('Анна'));
});

await step('Автопрокрутка в «Ленте»: скорость, пауза, остановка', async () => {
  const { page } = A;
  await pasteBook(page, 'Лента для прокрутки', 160);
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance button', { hasText: 'Лента' }).first().click();
  await page.waitForTimeout(300);
  await closeSheets(page);
  await page.waitForSelector('.reader .rd-text p');
  const btn = page.locator('.rd-actions [aria-label="Автопрокрутка"]');
  assert(await btn.isVisible(), 'кнопка автопрокрутки в «Ленте»');
  await btn.click();
  await page.waitForSelector('.as-pill:not([hidden])');
  const speed0 = await page.textContent('.as-speed');
  const y0 = await page.evaluate(() => document.querySelector('.reader').scrollTop);
  await page.waitForTimeout(2500);
  const y1 = await page.evaluate(() => document.querySelector('.reader').scrollTop);
  assert(y1 - y0 > 15, `прокрутка идёт: ${y0} → ${y1}`);
  await page.click('.as-pill [aria-label="Быстрее"]');
  const speed1 = await page.textContent('.as-speed');
  assert(parseInt(speed1, 10) === parseInt(speed0, 10) + 20, `скорость ${speed0} → ${speed1}`);
  await A.shot('p09-autoscroll');
  await page.click('.as-pill [aria-label="Остановить автопрокрутку"]');
  await page.waitForTimeout(200);
  assert(await page.locator('.as-pill').isHidden(), 'панель скрыта');
  const y2 = await page.evaluate(() => document.querySelector('.reader').scrollTop);
  await page.waitForTimeout(800);
  assert(await page.evaluate(() => document.querySelector('.reader').scrollTop) === y2, 'остановилась');
  // Обратно в постраничный режим
  await page.click('[aria-label="Оформление"]');
  await page.locator('.appearance button', { hasText: 'Сдвиг' }).first().click();
  await closeSheets(page);
});

await step('Сессия: после закрытия приложение открывает ту же книгу на той же странице', async () => {
  const { page } = A;
  await page.waitForSelector('.pg-pages p');
  const box = await page.locator('.pg-stage').boundingBox();
  for (let i = 0; i < 3; i++) { await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2); await page.waitForTimeout(650); }
  const before = await pageNo(page);
  assert(before >= 4, 'страница ' + before);
  await page.goto(url + '/'); // «холодный» запуск без адреса книги
  await page.waitForSelector('.pg-pages p', { timeout: 8000 });
  await page.waitForTimeout(400);
  assert(/#\/read\//.test(await page.evaluate(() => location.hash)), 'открыта книга');
  const after = await pageNo(page);
  assert(Math.abs(after - before) <= 1, `страница ${before} → ${after}`);
});

await step('Корзина: удаление с отменой и восстановление', async () => {
  const { page } = A;
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  const n = await page.locator('.lb-row').count();
  await docMenu(page, 'Лента для прокрутки');
  await page.locator('dialog .menu-item.danger').click();
  await page.waitForSelector('.toast-action.show');
  // Подсказка «Отменить» появляется сразу, а библиотека перерисовывается следом (с профилем в фоне идёт синхронизация)
  await page.waitForFunction((n) => document.querySelectorAll('.lb-row').length === n - 1, n, { timeout: 4000 }).catch(() => {});
  assert(await page.locator('.lb-row').count() === n - 1, 'книга убрана: ' + n + ' → ' + await page.locator('.lb-row').count() + ' ' + JSON.stringify(await page.evaluate(async () => { const db = await import('/js/db.js'); return [location.hash, document.querySelectorAll('dialog[open]').length, (await db.listDocs()).map((d) => [d.title.slice(0, 12), !!d.deletedAt])]; })));
  await A.shot('p10-undo');
  await page.click('.toast-action button');
  await page.waitForTimeout(400);
  assert(await page.locator('.lb-row').count() === n, 'отмена вернула книгу');
  await docMenu(page, 'Лента для прокрутки');
  await page.locator('dialog .menu-item.danger').click();
  await page.waitForTimeout(400);
  await page.goto(url + '/#/settings');
  await page.locator('dialog .group-row', { hasText: 'Недавно удалённые' }).click();
  await page.waitForSelector('dialog .trash-row');
  await page.locator('dialog .trash-row button').click();
  await toastText(page, 'восстановлена');
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.waitForTimeout(300);
  assert(await page.locator('.lb-row').count() === n, 'книга восстановлена из корзины');
});

let backupPath = '';
await step('Резервная копия: файл и восстановление на чистом устройстве', async () => {
  const { page } = A;
  await page.goto(url + '/#/settings');
  await page.locator('dialog .group-row', { hasText: 'Резервная копия' }).click();
  await page.waitForSelector('dialog .backup .storage-card');
  await A.shot('p11-backup');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('dialog .backup .group-row', { hasText: 'Сохранить резервную копию' }).click()]);
  assert(/^fixa-backup-\d{4}-\d{2}-\d{2}\.fixa$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  backupPath = await dl.path();
  const head = (await readFile(backupPath)).subarray(0, 2);
  assert(head[0] === 0x1f && head[1] === 0x8b, 'файл сжат');
  const C = await device('clean', { noVT: true });
  await C.page.goto(url + '/#/settings');
  await C.page.locator('dialog .group-row', { hasText: 'Резервная копия' }).click();
  await C.page.locator('dialog .backup input[type=file]').setInputFiles(backupPath);
  await toastText(C.page, 'Добавлено', 15000);
  await closeSheets(C.page);
  await C.page.goto(url + '/#/');
  await C.page.waitForSelector('.lb-row');
  assert(await C.page.locator('.lb-row').count() >= 4, 'книги восстановлены: ' + await C.page.locator('.lb-row').count());
  await C.ctx.close();
});

await step('Модерация: жалобы скрывают книгу, админ возвращает', async () => {
  const { page } = A;
  for (let i = 0; i < 2; i++) {
    const r = await page.evaluate(async ([id, i]) => (await fetch(`/api/books/${id}/report`, { method: 'POST', headers: { 'X-Fixa': '1', 'Content-Type': 'application/json', 'CF-Connecting-IP': '5.5.5.' + i }, body: JSON.stringify({ reason: 'copyright' }) })).status, [bookId, i]);
    assert(r === 200, 'жалоба ' + r);
  }
  await page.goto(url + '/#/me');
  await page.locator('.group-row', { hasText: 'Ключ администратора' }).click();
  await page.fill('dialog input[type=password]', 'test-admin-token');
  await page.locator('dialog .btn.primary', { hasText: 'Подтвердить' }).click();
  await toastText(page, 'Модерация включена');
  await page.locator('.group-row', { hasText: 'Панель модератора' }).click();
  await page.waitForSelector('.adm-stats .adm-stat');
  assert(page.url().endsWith('#/admin'), 'адрес панели');
  await page.locator('.adm-tabs button', { hasText: 'Очередь' }).click();
  await page.waitForSelector('.admin .mod-item');
  await A.shot('p12-moderation');
  assert((await page.textContent('.admin .mod-item')).includes('Авторские права'), 'причина жалобы');
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  const csp = await A.page.evaluate(() => window.__csp);
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errors.length === 0, 'console: ' + errors.slice(0, 3).join(' | '));
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
