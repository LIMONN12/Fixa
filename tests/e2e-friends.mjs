// Сквозные тесты Fixa 2.1: люди в Клубе, заявка и дружба, виджеты профиля, приватность, «Что нового в 2.1»,
// подборки «Все книги». node tests/e2e-friends.mjs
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
    await curPage?.screenshot({ path: SHOTS + 'fail-f' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function device(name, { width = 430, height = 900, whatsnew = '2.1' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  await page.addInitScript((wn) => {
    window.__fixaNoVT = true;
    window.__csp = window.__csp || [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true }));
    if (!localStorage.getItem('fixa.whatsnew.set')) { localStorage.setItem('fixa.whatsnew', wn); localStorage.setItem('fixa.whatsnew.set', '1'); }
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
    localStorage.setItem('fixa.installDismissed', '1');
  }, whatsnew);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { name, ctx, page, shot: (n) => page.screenshot({ path: SHOTS + n + '.png' }) };
}

const closeSheets = async (page) => {
  for (let i = 0; i < 5 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
};
const toastText = (page, text, timeout = 6000) => page.locator('.toast, .toast-action', { hasText: text }).first().waitFor({ timeout });
const fits = (page, sel = 'html') => page.evaluate((sel) => { const el = document.querySelector(sel); return el.scrollWidth <= el.clientWidth + 1; }, sel);
const api = (page, path, opts = {}) => page.evaluate(async ([path, opts]) => {
  const r = await fetch(path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', 'X-Fixa': '1' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}, [path, opts]);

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
  await closeSheets(page);
  return handle;
}
async function openPeople(page) {
  if (await page.locator('.club-tabs').count()) await page.click('.club-tabs button:nth-child(3)');
  else {
    await page.evaluate(() => sessionStorage.setItem('fixa.ptab', 'people'));
    await page.goto(url + '/#/portal');
  }
  await page.waitForSelector('.pp-pane');
}

const A = await device('alisa');
const B = await device('boris', { width: 360, height: 760 });
const G = await device('guest', { width: 360, height: 760 });
let aHandle = '', bHandle = '';

await step('Клуб на 360 px: три вкладки помещаются, «Все книги» — подборки без поиска', async () => {
  const { page } = G;
  curPage = page;
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.club-tabs');
  const clipped = await page.evaluate(() => [...document.querySelectorAll('.club-tabs button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
  assert(clipped.length === 0, 'обрезано: ' + clipped.join(', '));
  await page.click('.club-tabs button:nth-child(2)');
  await page.waitForSelector('.cb-shelf[data-shelf="classics"] .cb-tile', { timeout: 8000 });
  const classics = await page.locator('.cb-shelf[data-shelf="classics"] .cb-tile strong').allTextContents();
  assert(classics.includes('Маленький принц'), 'классика: ' + classics.join(', '));
  await page.locator('.cb-shelf[data-shelf="fantasy"]').scrollIntoViewIfNeeded();
  await page.waitForSelector('.cb-shelf[data-shelf="fantasy"] .cb-tile', { timeout: 8000 });
  const fantasy = await page.locator('.cb-shelf[data-shelf="fantasy"] .cb-tile strong').allTextContents();
  assert(fantasy[0] === 'Хоббит, или Туда и обратно', 'новые книги — вперёд: ' + fantasy.join(', '));
  // Подборка, где ничего не нашлось, прячется
  await page.evaluate(() => document.querySelector('.cb-shelf[data-shelf="detective"]')?.scrollIntoView());
  await page.waitForFunction(() => document.querySelector('.cb-shelf[data-shelf="detective"]')?.hidden, null, { timeout: 8000 });
  assert(await fits(page), 'шире экрана');
  await G.shot('f01-allbooks-shelves');
  // Поиск: два раздела, подборки скрыты
  await page.fill('.cb-pane input[type=search]', 'хоббит');
  await page.waitForSelector('.cb-res-ol .cb-row');
  assert(await page.locator('.cb-res-ol .cb-res-h', { hasText: 'Open Library' }).count() === 1, 'раздел Open Library');
  assert(await page.locator('.cb-shelves').isHidden(), 'подборки видны во время поиска');
  // Нажали на обложку в подборке — «Добавить к себе»
  await page.fill('.cb-pane input[type=search]', '');
  await page.waitForSelector('.cb-shelves:not([hidden])');
  await page.locator('.cb-shelf[data-shelf="classics"] .cb-tile').first().click();
  await page.waitForSelector('dialog .ab-form');
  await closeSheets(page);
});

await step('Заявка в друзья из «Люди»: только по нику целиком, кнопка меняется', async () => {
  curPage = A.page;
  aHandle = await signUp(A, 'Алиса Тестова');
  const { page } = B;
  curPage = page;
  bHandle = await signUp(B, 'Борис Тестов');
  await openPeople(page);
  // Списка чужих людей нет: пока не введён ник — как найти друга и свой ник
  await page.waitForSelector('.pp-intro:not([hidden])');
  assert(await page.locator('.pp-row').count() === 0, 'видны чужие люди');
  assert((await page.textContent('.pp-me-card')).includes('@' + bHandle), 'свой ник');
  // По имени и по части ника не находит
  await page.fill('.pp-pane input[type=search]', 'алиса');
  await page.locator('.pp-result', { hasText: 'латинских' }).waitFor();
  await page.fill('.pp-pane input[type=search]', aHandle.slice(0, 5));
  await page.locator('.pp-result', { hasText: 'Нет никого с ником' }).waitFor();
  await page.fill('.pp-pane input[type=search]', '@' + aHandle.toUpperCase());
  await page.waitForSelector(`.pp-row[data-handle="${aHandle}"]`);
  await page.locator(`.pp-row[data-handle="${aHandle}"] .fr-add`).click();
  await toastText(page, 'Заявка отправлена');
  await page.locator(`.pp-row[data-handle="${aHandle}"] .fr-state`, { hasText: 'Заявка' }).waitFor();
  assert(await fits(page), 'люди шире экрана');
  await B.shot('f02-people-sent');
});

await step('Принять заявку: уведомление, «Зовут в друзья», «Мои друзья»', async () => {
  const { page } = A;
  curPage = page;
  await page.goto(url + '/#/portal');
  await page.locator('.bell .dot', { hasText: '1' }).waitFor();
  await page.click('.bell');
  await page.locator('dialog .note', { hasText: 'хочет добавить тебя в друзья' }).waitFor();
  await closeSheets(page);
  await openPeople(page);
  await page.waitForSelector('.pp-requests:not([hidden]) .fr-accept');
  await A.shot('f03-requests');
  await page.click('.pp-requests .fr-accept');
  await toastText(page, 'Теперь вы друзья');
  await page.waitForSelector('.pp-friends:not([hidden]) .pp-face');
  assert(await page.locator('.pp-requests').isHidden(), 'заявка не исчезла');
  // Борису приходит «принял заявку»
  const notes = await api(B.page, '/api/me/notes');
  assert(notes.data.notes.some((n) => n.kind === 'friend_ok'), JSON.stringify(notes.data.notes));
});

await step('Профиль друга: Огонёк, «Сейчас читает», Витрина, цифры, достижения, друзья', async () => {
  // Алиса читает бумажную книгу и уже прочитала одну — всё уходит на сервер
  await A.page.evaluate(async () => {
    const tr = await import('/js/tracks.js');
    await tr.addTrack({ title: 'Хоббит', author: 'Толкин', format: 'paper', status: 'reading', pages: 300 });
    const j = await import('/js/journey.js');
    await j.syncJourney();
  });
  const put = await api(A.page, '/api/me/journey', { method: 'PUT', body: { reads: [{ id: 'e2eread0001', key: 'h12345678', n: 1, kind: 2, title: 'Мастер и Маргарита', author: 'Булгаков', words: 0, readWords: 0, readMs: 0, started: Date.now() - 864e5, finished: Date.now() - 1000 }], since: 0 } });
  assert(put.status === 200, JSON.stringify(put.data));
  const { page } = B;
  curPage = page;
  await page.goto(url + '/#/u/' + aHandle);
  await page.waitForSelector('.profile-head .fr-state');
  assert((await page.textContent('.profile-head .fr-state')).includes('Друзья'), 'кнопка «Друзья»');
  await page.waitForSelector('.pw-og .pw-og-name');
  await page.waitForSelector('.pw-reading .pw-book');
  assert((await page.textContent('.pw-reading')).includes('Хоббит'), 'сейчас читает');
  await page.waitForSelector('.pw-shelf .spine');
  assert((await page.getAttribute('.pw-shelf .spine', 'aria-label')).includes('Мастер и Маргарита'), 'Витрина');
  assert(await page.locator('.pw-counts .pw-num').count() === 4, 'цифры');
  assert(await page.locator('.pw-friends .pp-face').count() === 1, 'друзья');
  assert(await fits(page), 'профиль шире экрана');
  await B.shot('f04-friend-profile');
  // Книга с чужой Витрины — «Добавить к себе»
  await page.click('.pw-shelf .spine');
  await page.waitForSelector('dialog .pw-binfo');
  await page.locator('dialog .pw-binfo .btn.primary', { hasText: 'Добавить к себе' }).click();
  await page.waitForSelector('dialog .ab-form');
  assert(await page.inputValue('dialog .ab-form input[aria-label="Название"]') === 'Мастер и Маргарита', 'название подставлено');
  await closeSheets(page);
});

await step('Гость: Витрина и «Сейчас читает» закрыты замком; Огонёк и цифры видны', async () => {
  const { page } = G;
  curPage = page;
  await page.goto(url + '/#/u/' + aHandle);
  await page.waitForSelector('.pw-og');
  assert(await page.locator('.pw-locked', { hasText: 'Витрину видят только друзья' }).count() === 1, 'Витрина закрыта');
  assert(await page.locator('.pw-locked', { hasText: 'видят только друзья' }).count() >= 2, 'замки');
  assert(await page.locator('.pw-counts').count() === 1, 'цифры');
  await G.shot('f05-guest-profile');
});

await step('Свой профиль: виджеты, «кто видит», приватность — Витрину открыть всем', async () => {
  const { page } = A;
  curPage = page;
  await page.goto(url + '/#/me');
  await page.waitForSelector('.me-widgets .pw-og');
  await page.waitForSelector('.me-widgets .pw-friends .pp-face');
  assert((await page.textContent('.me-widgets .pw-reading')).includes('Хоббит'), 'свой «Сейчас читаю»');
  assert((await page.textContent('.me-widgets .pw-shelf .pw-see')).includes('Видят друзья'), 'подсказка «кто видит»');
  assert((await page.textContent('.profile-stats')).includes('1'), 'друг в цифрах');
  await A.shot('f06-me');
  await page.click('.me-privacy');
  await page.waitForSelector('dialog .pv');
  await page.locator('dialog .pv-row[data-k="shelf"] button', { hasText: 'Все' }).click();
  await toastText(page, 'Сохранено');
  await closeSheets(page);
  const me = await api(page, '/api/me');
  assert(me.data.user.privacy.shelf === 'all', JSON.stringify(me.data.user.privacy));
  await page.waitForFunction(() => document.querySelector('.me-widgets .pw-shelf .pw-see')?.textContent.includes('Видят все'));
  // Гость теперь видит Витрину, а «Сейчас читает» — нет
  await G.page.reload();
  await G.page.waitForSelector('.pw-shelf .spine');
  assert(await G.page.locator('.pw-locked', { hasText: 'Витрину' }).count() === 0, 'Витрина открыта всем');
  assert(await G.page.locator('.pw-locked', { hasText: 'читается' }).count() === 1, '«Сейчас читает» закрыт');
});

await step('Скрыть себя из поиска: не находят по нику, но профиль по ссылке открывается', async () => {
  const { page } = A;
  curPage = page;
  await page.click('.me-privacy');
  await page.waitForSelector('dialog .pv');
  await page.locator('dialog .pv-find input').click();
  await toastText(page, 'Сохранено');
  await closeSheets(page);
  const found = await api(G.page, '/api/people?q=' + encodeURIComponent(aHandle));
  assert(found.data.users.length === 0, JSON.stringify(found.data.users));
  const prof = await api(G.page, '/api/users/' + aHandle);
  assert(prof.status === 200, 'профиль по ссылке');
});

await step('Убрать из друзей: подтверждение, кнопка «Добавить в друзья»', async () => {
  const { page } = B;
  curPage = page;
  await page.goto(url + '/#/u/' + aHandle);
  await page.click('.profile-head .fr-state');
  await page.locator('dialog .menu-item', { hasText: 'Убрать из друзей' }).click();
  await page.waitForSelector('dialog .confirm');
  await page.locator('dialog .confirm .btn.danger').click();
  await toastText(page, 'Убрано из друзей');
  await page.waitForSelector('.profile-head .fr-add');
  // Алиса осталась подписчицей Бориса, заявки у Бориса нет
  const fr = await api(page, '/api/me/friends');
  assert(fr.data.friends.length === 0 && fr.data.incoming.length === 0, JSON.stringify(fr.data));
  const rel = await api(A.page, '/api/users/' + bHandle);
  assert(rel.data.relation === 'following', rel.data.relation);
});

await step('Точки «новое»: Витрина объясняет, что нового, и точка гаснет; темы не держат точку на «Мире»', async () => {
  const E = await device('dots');
  curPage = E.page;
  await E.page.addInitScript(() => {
    if (localStorage.getItem('fixa.dots.seeded')) return;
    localStorage.setItem('fixa.journey', JSON.stringify({ v: 1, visited: 1, lookNew: ['w-stripes', 'night'] }));
    localStorage.setItem('fixa.dots.seeded', '1');
  });
  await E.page.goto(url + '/#/');
  await E.page.waitForSelector('.tabbar');
  assert(await E.page.locator('.world-tab .tab-dot').count() === 1, 'нет точки на «Мире»');
  await E.page.goto(url + '/#/world');
  await E.page.waitForSelector('.world-quick');
  assert(await E.page.locator('.world-quick', { hasText: 'Витрина' }).locator('.tab-dot').count() === 1, 'нет точки на Витрине');
  await E.page.locator('.world-quick', { hasText: 'Витрина' }).click();
  await E.page.waitForSelector('.vit-new');
  assert((await E.page.textContent('.vit-new')).includes('Полоски'), 'не сказано, что нового');
  assert(await E.page.locator('.world-tab .tab-dot').count() === 0, 'точка на «Мире» не погасла');
  await E.shot('f08-vit-new');
  await E.page.locator('.vit-new .btn', { hasText: 'Украсить' }).click();
  await E.page.waitForSelector('.vit-opt .opt-dot');
  await E.page.locator('.vit-opt', { hasText: 'Стена' }).click();
  await E.page.locator('dialog .pick', { hasText: 'Полоски' }).locator('.pick-new').waitFor();
  await closeSheets(E.page);
  await E.page.goto(url + '/#/world');
  await E.page.waitForSelector('.world-quick');
  assert(await E.page.locator('.world-quick .tab-dot').count() === 0, 'точка на кнопке осталась');
  // Новая тема: метка в «Оформлении» один раз, точку на «Мире» она не держит
  await E.page.goto(url + '/#/me/look');
  await E.page.locator('dialog .lk-theme', { hasText: 'Звёздная ночь' }).locator('.lk-new').waitFor();
  await closeSheets(E.page);
  await E.page.goto(url + '/#/me');
  await E.page.goto(url + '/#/me/look');
  await E.page.waitForSelector('dialog .lk-theme');
  assert(await E.page.locator('dialog .lk-new').count() === 0, 'тема «новая» второй раз');
  await E.ctx.close();
});

await step('«Что нового в 2.1» — один раз тем, кто видел 2.0', async () => {
  const D = await device('old', { whatsnew: '2' });
  curPage = D.page;
  await D.page.goto(url + '/#/');
  await D.page.waitForSelector('dialog .wn.wn-21', { timeout: 6000 });
  assert((await D.page.textContent('dialog .wn')).includes('Друзья в Fixa'), 'заголовок 2.1');
  await D.shot('f07-whatsnew-21');
  await D.page.locator('dialog .wn .btn.primary', { hasText: 'Найти друзей' }).click();
  await D.page.waitForSelector('.pp-pane');
  await D.page.reload();
  await D.page.waitForTimeout(1800);
  assert(await D.page.locator('dialog .wn').count() === 0, 'показано второй раз');
  await D.ctx.close();
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  for (const d of [A, B, G]) {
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
