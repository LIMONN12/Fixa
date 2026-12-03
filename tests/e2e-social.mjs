// Сквозные тесты общения в портале и панели модератора: комментарии, подписки, уведомления,
// жанры, подборка, ограничение профиля, проверка публикаций, объявление, сессии, журнал.
// node tests/e2e-social.mjs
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
let curPage = null;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) {
    failed++;
    results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]);
    await curPage?.screenshot({ path: SHOTS + 'fail-s' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url, env } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function device(name, { width = 440, height = 956 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  await page.addInitScript(() => {
    window.__fixaNoVT = true;
    window.__csp = window.__csp || [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
  });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { name, ctx, page, shot: (n) => page.screenshot({ path: SHOTS + n + '.png' }) };
}

const closeSheets = async (page) => {
  for (let i = 0; i < 5 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
};
const toastText = (page, text, timeout = 6000) => page.locator('.toast, .toast-action', { hasText: text }).first().waitFor({ timeout });
/** Ничего не вылезает за ширину экрана */
const fits = (page, sel = 'html') => page.evaluate((sel) => { const el = document.querySelector(sel); return el.scrollWidth <= el.clientWidth + 1; }, sel);

async function signUp(d, name) {
  const { page } = d;
  await page.goto(url + '/#/me');
  await page.click('.me-hero .btn.primary');
  await page.fill('dialog .auth input[aria-label="Имя"]', name);
  const handle = await page.inputValue('dialog .auth input[aria-label="Ник"]');
  await page.click('dialog .auth-pane .btn.primary');
  await page.locator('dialog .auth-pane .btn.primary', { hasText: 'Создать passkey' }).click();
  await toastText(page, 'Добро пожаловать');
  await page.waitForSelector('.profile-head h2');
  return handle;
}

async function publish(d, title, { genre, wait = 'Книга опубликована' } = {}) {
  const { page } = d;
  await closeSheets(page);
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  await page.fill('dialog textarea', Array.from({ length: 30 }, (_, i) => `Абзац ${i + 1}. ` + 'Текст книги для портала и обсуждений. '.repeat(4)).join('\n\n'));
  await page.fill('dialog .compose input', title);
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p, .reader .rd-text p', { timeout: 10000 });
  await page.goto(url + '/#/');
  await page.locator('.lb-row', { hasText: title }).locator('.lb-more').click();
  await page.locator('dialog .menu-item', { hasText: 'Опубликовать' }).click();
  await page.waitForSelector('dialog .publish');
  if (genre) await page.selectOption('dialog .publish select', genre);
  await page.click('dialog .publish .btn.primary');
  await page.locator('.toast-action', { hasText: wait }).waitFor({ timeout: 8000 });
  await page.locator('.toast-action button').click();
  await page.waitForSelector('dialog .pbook h2', { timeout: 8000 });
  return /#\/portal\/b\/([\w-]+)/.exec(await page.evaluate(() => location.hash))[1];
}

const A = await device('author');
const B = await device('reader', { width: 360, height: 760 });
const C = await device('admin');
const G = await device('guest', { width: 360, height: 760 });
let bookId = '', aHandle = '', bHandle = '';

await step('Счётчик посетителей: приложение сообщает о себе раз в сутки', async () => {
  curPage = G.page;
  const hits = [];
  G.page.on('request', (r) => { if (r.url().endsWith('/api/hello')) hits.push(r.postDataJSON()); });
  await G.page.goto(url + '/#/');
  await G.page.waitForSelector('.library');
  await G.page.waitForTimeout(500);
  await G.page.reload();
  await G.page.waitForSelector('.library');
  await G.page.waitForTimeout(500);
  assert(hits.length === 1, 'запросов: ' + hits.length);
  assert(hits[0].os === 'desktop' || hits[0].os === 'android' || hits[0].os === 'ios', 'тип устройства: ' + JSON.stringify(hits[0]));
  assert(hits[0].lang === 'ru' && hits[0].app === false && Object.keys(hits[0]).sort().join() === 'app,first,lang,os', 'только обезличенные поля: ' + JSON.stringify(hits[0]));
});

await step('Публикация с жанром: чип жанра на странице книги', async () => {
  curPage = A.page;
  aHandle = await signUp(A, 'Автор Книг');
  bookId = await publish(A, 'Книга для обсуждения', { genre: 'fantasy' });
  assert((await A.page.textContent('dialog .pchips')).includes('Фэнтези'), 'жанр');
  await A.page.waitForSelector('dialog .cmts');
  assert((await A.page.textContent('dialog .cmts')).includes('Комментариев пока нет'), 'пустые комментарии');
});

await step('Комментарий с телефона 360 px: появляется сразу, ничего не вылезает', async () => {
  const { page } = B;
  curPage = page;
  bHandle = await signUp(B, 'Борис Читатель');
  await page.goto(url + '/#/portal/b/' + bookId);
  await page.waitForSelector('dialog .cmt-input');
  assert(await page.locator('dialog .cmt-send').isDisabled(), 'пустой комментарий не отправляется');
  await page.fill('dialog .cmt-input', 'Очень понравилось начало!\nЖду продолжения.');
  await page.click('dialog .cmt-send');
  await page.waitForSelector('dialog .cmt .cmt-body');
  assert((await page.textContent('dialog .cmt .cmt-body')).includes('Очень понравилось начало!'), 'текст');
  assert((await page.textContent('dialog .cmts .ap-title')).includes('1'), 'счётчик');
  assert(await page.inputValue('dialog .cmt-input') === '', 'поле очищено');
  assert(await fits(page, 'dialog .sheet-panel'), 'лист шире экрана');
  await page.locator('dialog .cmts').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await B.shot('s01-comment-360');
});

await step('Заявка в друзья автору (она же подписка), лента «Подписки» и фильтр по жанру', async () => {
  const { page } = B;
  await page.click('dialog .owner-row');
  await page.waitForSelector('.profile-head .fr-add');
  await page.click('.profile-head .fr-add');
  await page.locator('.profile-head .fr-state', { hasText: 'Заявка отправлена' }).waitFor();
  assert((await page.textContent('.profile-stats > :nth-child(2) strong')).trim() === '1', 'подписчик');
  assert(await fits(page), 'профиль шире экрана');
  await B.shot('s02-profile-follow');
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  await page.locator('.portal .segmented button', { hasText: 'Подписки' }).click();
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  assert((await page.textContent('.portal .plist')).includes('Книга для обсуждения'), 'книга в ленте');
  await page.locator('.portal .segmented button', { hasText: 'Новые' }).click();
  await page.locator('.portal .gchips button', { hasText: 'Детективы' }).click();
  await page.locator('.pstate', { hasText: 'Ничего не найдено' }).waitFor();
  await page.locator('.portal .gchips button', { hasText: 'Фэнтези' }).click();
  await page.waitForSelector('.portal .pcard:not(.skeleton)');
  assert(await page.locator('.portal .pcard .pcard-stat', { hasText: '1' }).count() >= 1, 'счётчик комментариев на карточке');
  assert(await fits(page), 'каталог шире экрана');
  await B.shot('s03-portal-360');
});

await step('Уведомления у автора: колокольчик, список, переход к книге и ответ', async () => {
  const { page } = A;
  curPage = page;
  await closeSheets(page);
  await page.goto(url + '/#/portal');
  await page.locator('.bell .dot', { hasText: '2' }).waitFor();
  assert(await page.locator('.tabbar .me-tab .tab-dot').count() === 1, 'точка на вкладке профиля');
  await page.click('.bell');
  await page.waitForSelector('dialog .note');
  const notes = await page.locator('dialog .note').allTextContents();
  assert(notes.length === 2 && notes.some((n) => n.includes('Борис Читатель') && n.includes('комментарий')) && notes.some((n) => n.includes('в друзья')), 'уведомления: ' + notes.join(' | '));
  await page.waitForTimeout(300);
  await A.shot('s04-notifications');
  await page.locator('dialog .note', { hasText: 'комментарий' }).click();
  await page.waitForSelector('dialog .cmt');
  await page.locator('dialog .cmt-actions button', { hasText: 'Ответить' }).click();
  await page.locator('dialog .cmt-reply', { hasText: 'Ответ для Борис Читатель' }).waitFor();
  await page.fill('dialog .cmt-input', 'Спасибо! Продолжение скоро.');
  await page.click('dialog .cmt-send');
  await page.locator('dialog .cmt .cmt-to', { hasText: 'Борис Читатель' }).waitFor();
  assert(await page.locator('dialog .cmt').count() === 2, 'два комментария');
  await closeSheets(page);
  await page.waitForFunction(() => !document.querySelector('.bell .dot'));
});

await step('Читатель видит ответ и жалуется на комментарий', async () => {
  const { page } = B;
  curPage = page;
  await page.goto(url + '/#/portal/b/' + bookId);
  await page.locator('dialog .cmt', { hasText: 'Продолжение скоро' }).waitFor();
  await page.locator('dialog .cmt', { hasText: 'Продолжение скоро' }).locator('.cmt-actions button[aria-label]').click();
  await page.locator('dialog .report .btn.primary').click();
  await toastText(page, 'Спасибо — мы проверим');
  await closeSheets(page);
  // Приложение возвращается на экран — счётчик уведомлений обновляется сам
  await page.evaluate(() => { window.__fixaLastSeenCheck = 0; document.dispatchEvent(new Event('visibilitychange')); });
  await page.locator('.bell .dot', { hasText: '1' }).waitFor();
});

await step('Панель модератора: обзор с цифрами и графиком', async () => {
  const { page } = C;
  curPage = page;
  const handle = await signUp(C, 'Главный Модератор');
  env.DB.raw.prepare('UPDATE users SET is_admin = 1 WHERE handle = ?').run(handle);
  await page.goto(url + '/#/admin');
  await page.reload();
  await page.goto(url + '/#/me');
  await page.locator('.group-row', { hasText: 'Панель модератора' }).click();
  await page.waitForSelector('.adm-stats .adm-stat');
  const stats = await page.locator('.adm-stat').allTextContents();
  assert(stats.some((s) => s.startsWith('Профили3')), 'профили: ' + stats.join(' | '));
  assert(stats.some((s) => s.startsWith('Комментарии2')), 'комментарии');
  assert(stats.some((s) => s.startsWith('Ждут решения1')), 'очередь: ' + stats[0]);
  const people = stats.find((s) => s.startsWith('Людей сегодня')) || '';
  assert(/^Людей сегодня\d+вчера/.test(people), 'карточка людей: ' + people);
  assert(await page.locator('.mix-row').count() === 7, 'доли устройств и языков');
  assert((await page.textContent('.mix')).includes('Русский'), 'языки');
  assert(await page.locator('.adm-bar').count() === 14, '14 столбцов');
  await page.locator('.adm-card .gchip', { hasText: 'Регистрации' }).click();
  assert((await page.textContent('.adm-total')).trim() === '3', 'регистрации за 14 дней: ' + await page.textContent('.adm-total'));
  await page.locator('.adm-card .gchip', { hasText: 'Люди' }).click();
  assert(await fits(page), 'обзор шире экрана');
  await page.waitForTimeout(400);
  await C.shot('s05-admin-overview');
  await page.evaluate(() => window.scrollTo(0, 99999));
  await page.waitForTimeout(300);
  await C.shot('s06-admin-overview-bottom');
});

await step('Панель: очередь с жалобой на комментарий', async () => {
  const { page } = C;
  await page.locator('.adm-tabs button', { hasText: 'Очередь' }).click();
  await page.locator('.admin .mod-item', { hasText: 'Продолжение скоро' }).waitFor();
  assert((await page.textContent('.admin .mod-item')).includes('Жалоб: 1'), 'число жалоб');
  await C.shot('s07-admin-queue');
  await page.locator('.admin .mod-item .btn', { hasText: 'Оставить' }).click();
  await page.locator('.pstate', { hasText: 'Очередь пуста' }).waitFor();
});

await step('Панель: люди, карточка человека, ограничение с причиной', async () => {
  const { page } = C;
  await page.locator('.adm-tabs button', { hasText: 'Люди' }).click();
  await page.waitForSelector('.adm-row');
  assert(await page.locator('.adm-row').count() === 3, 'трое');
  await page.fill('.admin .search input', 'борис');
  await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 1);
  await C.shot('s08-admin-users');
  await page.click('.adm-row');
  await page.waitForSelector('dialog .adm-user .adm-facts');
  const card = await page.textContent('dialog .adm-user');
  assert(card.includes('@' + bHandle) && card.includes('Сессии · 1') && card.includes('Android') === false, 'карточка');
  assert(card.includes('Другие профили с тех же адресов'), 'профили с того же адреса');
  await page.waitForTimeout(300);
  await C.shot('s09-admin-user-card');
  await page.locator('dialog .group-row', { hasText: 'Ограничить' }).click();
  await page.waitForSelector('dialog .adm-form');
  await page.locator('dialog .adm-form .segmented button', { hasText: '30 дней' }).click();
  await page.fill('dialog .adm-form input', 'Спам в комментариях');
  await C.shot('s10-admin-ban');
  await page.locator('dialog .adm-form .btn.primary').click();
  await toastText(page, 'Профиль ограничен');
  await page.locator('dialog .adm-user .chip', { hasText: 'Ограничен' }).waitFor();
});

await step('Ограниченный профиль: видит причину, не может комментировать; его комментарий скрыт', async () => {
  const { page } = B;
  curPage = page;
  await page.goto(url + '/#/me');
  await page.waitForSelector('.banned-card');
  assert((await page.textContent('.banned-card')).includes('Спам в комментариях'), 'причина');
  assert(await fits(page), 'профиль шире экрана');
  await B.shot('s11-banned');
  await page.goto(url + '/#/portal/b/' + bookId);
  await page.locator('dialog .cmts', { hasText: 'Ваш профиль ограничен' }).waitFor();
  assert(await page.locator('dialog .cmt-input').count() === 0, 'поля ввода нет');
  await G.page.goto(url + '/#/portal/b/' + bookId);
  await G.page.waitForSelector('dialog .cmt');
  assert(await G.page.locator('dialog .cmt').count() === 1, 'у гостя виден только комментарий автора');
  // Снимаем ограничение — всё возвращается
  curPage = C.page;
  await C.page.locator('dialog .group-row', { hasText: 'Снять ограничение' }).click();
  await toastText(C.page, 'Готово');
  await closeSheets(C.page);
  await page.goto(url + '/#/me');
  await page.reload();
  await page.waitForSelector('.profile-head');
  await page.waitForTimeout(600);
  assert(await page.locator('.banned-card').count() === 0, 'ограничение снято');
});

await step('Сайт: объявление видно гостю и закрывается; публикации с проверкой', async () => {
  const { page } = C;
  curPage = page;
  await page.locator('.adm-tabs button', { hasText: 'Сайт' }).click();
  await page.waitForSelector('.adm-card textarea');
  await page.fill('.adm-card textarea', 'В субботу ночью — технические работы.');
  await page.locator('.adm-card .btn', { hasText: 'Опубликовать' }).click();
  await toastText(page, 'Объявление опубликовано');
  await page.locator('.admin .segmented button', { hasText: 'С проверкой' }).click();
  await page.locator('.adm-card .field small', { hasText: 'ждут в очереди' }).waitFor();
  assert(await fits(page), 'настройки шире экрана');
  await page.waitForTimeout(400);
  await C.shot('s12-admin-site');

  await G.page.goto(url + '/#/portal');
  await G.page.reload();
  await G.page.locator('.notice', { hasText: 'технические работы' }).waitFor();
  await G.shot('s13-guest-notice');
  await G.page.click('.notice .icon-btn');
  await G.page.reload();
  await G.page.waitForSelector('.portal .pcard:not(.skeleton)');
  assert(await G.page.locator('.notice').count() === 0, 'закрытое объявление не возвращается');

  // Книга читателя уходит на проверку и не видна гостю, пока модератор не одобрит
  curPage = B.page;
  await publish(B, 'Книга на проверку', { wait: 'Отправлено на проверку' });
  assert((await B.page.textContent('dialog .pchips')).includes('Ждёт проверки'), 'чип статуса');
  await G.page.reload();
  await G.page.waitForSelector('.portal .pcard:not(.skeleton)');
  assert(await G.page.locator('.portal .pcard:not(.skeleton)').count() === 1, 'гость не видит книгу на проверке');
  curPage = page;
  await page.locator('.adm-tabs button', { hasText: 'Очередь' }).click();
  await page.locator('.admin .mod-item', { hasText: 'Книга на проверку' }).waitFor();
  assert((await page.textContent('.admin .mod-item')).includes('Ждёт проверки'), 'статус в очереди');
  assert((await page.textContent('.adm-tabs .count')).trim() === '1', 'счётчик на вкладке');
  await page.locator('.admin .mod-item .btn', { hasText: 'Одобрить' }).click();
  await toastText(page, 'Возвращено в каталог');
  await G.page.reload();
  await G.page.waitForFunction(() => document.querySelectorAll('.portal .pcard:not(.skeleton)').length === 2);
  await page.locator('.adm-tabs button', { hasText: 'Сайт' }).click();
  await page.locator('.admin .segmented button', { hasText: 'Открыты' }).click();
  await page.locator('.adm-card .field small', { hasText: 'сразу появляются' }).waitFor();
});

await step('Подборка «Выбор Fixa» и случайная книга', async () => {
  const { page } = C;
  await page.locator('.adm-tabs button', { hasText: 'Книги' }).click();
  await page.locator('.adm-row', { hasText: 'Книга для обсуждения' }).click();
  await page.locator('dialog .group-row', { hasText: 'Добавить в «Выбор Fixa»' }).click();
  await toastText(page, 'Готово');
  await page.locator('dialog .group-row', { hasText: 'Убрать из «Выбора Fixa»' }).waitFor();
  await closeSheets(page);
  await G.page.reload();
  await G.page.waitForSelector('.feat .feat-card');
  assert((await G.page.textContent('.feat')).includes('Выбор Fixa') && (await G.page.textContent('.feat .feat-card')).includes('Книга для обсуждения'), 'подборка');
  assert(await fits(G.page), 'каталог с подборкой шире экрана');
  await G.page.waitForTimeout(400);
  await G.shot('s14-guest-portal-featured');
  await G.page.click('.lib-bar .icon-btn[aria-label="Случайная книга"]');
  await G.page.waitForSelector('dialog .pbook h2');
  await closeSheets(G.page);
  // Автору пришло уведомление о подборке
  await A.page.goto(url + '/#/portal');
  await A.page.click('.bell');
  await A.page.locator('dialog .note', { hasText: 'Выборе Fixa' }).waitFor();
  await closeSheets(A.page);
});

await step('Сессии: список, свой адрес закрыть не предлагают, чужую сессию можно завершить', async () => {
  const { page } = C;
  curPage = page;
  await page.locator('.adm-tabs button', { hasText: 'Сессии' }).click();
  await page.waitForSelector('.admin .ses');
  assert(await page.locator('.admin .ses').count() === 3, 'три сессии');
  assert(await page.locator('.admin .ses .chip', { hasText: 'это устройство' }).count() === 1, 'своя сессия отмечена');
  await C.shot('s15-admin-sessions');
  const other = page.locator('.admin .ses', { hasText: 'Борис Читатель' });
  // В тесте все устройства — с одного адреса: закрыть «свой» адрес панель не предлагает
  assert(await page.locator('.admin .ses .btn', { hasText: 'Закрыть адрес' }).count() === 0, 'кнопки для своего адреса нет');
  assert((await other.textContent()).includes('тот же адрес, что у вас'), 'пометка своего адреса');
  await other.locator('.btn', { hasText: 'Завершить' }).click();
  await toastText(page, 'Сессия завершена');
  await page.waitForFunction(() => document.querySelectorAll('.admin .ses').length === 2);
  await B.page.goto(url + '/#/me');
  await B.page.reload();
  await B.page.waitForSelector('.me-hero');
});

await step('Журнал: действия модератора записаны с именами', async () => {
  const { page } = C;
  await page.locator('.adm-tabs button', { hasText: 'Журнал' }).click();
  await page.waitForSelector('.adm-log');
  await page.locator('.admin .gchip', { hasText: 'Модерация' }).click();
  await page.locator('.adm-log.mod', { hasText: 'Ограничение' }).first().waitFor();
  const text = await page.textContent('.adm-view');
  for (const k of ['Ограничение снято', 'Настройки сайта', 'В подборку', 'Завершена сессия', 'Спам в комментариях', '@' + bHandle]) assert(text.includes(k), 'в журнале нет: ' + k);
  await C.shot('s16-admin-log');
});

await step('Панель на узком экране 360 px: все вкладки помещаются', async () => {
  const { page } = C;
  await page.setViewportSize({ width: 360, height: 740 });
  for (const tab of ['Обзор', 'Очередь', 'Люди', 'Книги', 'Комментарии', 'Сессии', 'Журнал', 'Сайт']) {
    await page.locator('.adm-tabs button', { hasText: tab }).click();
    await page.waitForFunction(() => !document.querySelector('.adm-main .spinner'));
    await page.waitForTimeout(250);
    assert(await fits(page), `вкладка «${tab}» шире экрана`);
  }
  await page.locator('.adm-tabs button', { hasText: 'Комментарии' }).click();
  await page.waitForSelector('.admin .mod-item');
  await C.shot('s17-admin-comments-360');
  await page.locator('.adm-tabs button', { hasText: 'Обзор' }).click();
  await page.waitForSelector('.adm-stats');
  await page.waitForTimeout(300);
  await C.shot('s18-admin-overview-360');
});

await step('Обычный профиль и гость не попадают в панель', async () => {
  await A.page.goto(url + '/#/admin');
  await A.page.waitForSelector('.profile-head');
  assert((await A.page.evaluate(() => location.hash)) === '#/me', 'обычный профиль уходит в «Профиль»');
  assert(await A.page.locator('.group-row', { hasText: 'Панель модератора' }).count() === 0, 'кнопки панели нет');
  const r = await A.page.evaluate(async () => (await fetch('/api/admin/overview')).status);
  assert(r === 403, 'сервер: ' + r);
  await G.page.goto(url + '/#/admin');
  await G.page.waitForSelector('.me-hero');
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  for (const d of [A, B, C, G]) {
    const csp = await d.page.evaluate(() => window.__csp);
    assert(csp.length === 0, `CSP (${d.name}): ` + csp.join('; '));
  }
  assert(errors.length === 0, 'console: ' + errors.slice(0, 3).join(' | '));
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
