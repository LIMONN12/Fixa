// Android и установка: онбординг с выбором языка и инструкциями для разных браузеров,
// узкие экраны (360 px), шрифты для Android, выбор файлов, кнопка «Назад», вибрация.
// node tests/e2e-android.mjs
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
  catch (e) { failed++; results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]); await cur?.screenshot({ path: SHOTS + 'android-fail-' + results.length + '.png' }).catch(() => {}); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const UA = {
  chrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  ios26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  ios17: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
};

const { server, url } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function device(name, { ua = UA.chrome, width = 412, height = 915, dpr = 2.625, locale = 'ru-RU', onboarded = false, standalone = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, userAgent: ua, locale });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  await page.addInitScript(({ onboarded, standalone }) => {
    window.__fixaNoVT = true;
    window.__csp = window.__csp || [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    if (onboarded && !localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
    if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
    if (standalone) Object.defineProperty(navigator, 'standalone', { get: () => true });
  }, { onboarded, standalone });
  cur = page;
  return { ctx, page };
}

/** Онбординг до последнего шага; возвращает число шагов */
async function toLastStep(page) {
  await page.waitForSelector('.onboarding');
  let n = 1;
  while (n < 10) {
    const label = (await page.textContent('.onboarding .btn.primary')).trim();
    if (!/Продолжить|Continue|Продовжити/.test(label)) break;
    await page.click('.onboarding .btn.primary');
    await page.waitForTimeout(80);
    n++;
  }
  await page.waitForTimeout(450); // анимация появления страницы
  return n;
}
const stepsText = (page) => page.$$eval('.inst-steps li', (els) => els.map((e) => e.textContent.trim()));

/** Ничего не вылезает за правый край экрана */
async function noOverflow(page, where) {
  const r = await page.evaluate(() => {
    const vw = innerWidth;
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' && el.closest('.toast')) continue;
      // Ленты, которые листаются вбок (чипы жанров, полки), — частично видимая карточка у края там по замыслу
      if (el.closest('.pg-pages, .pg-stage, .carousel, .lib-carousel, .h-scroll, .shelf-row, .pchips, .gchips, .lb-chips, .ls-books, .cb-strip, .tabs-scroll, .confetti')) continue;
      const b = el.getBoundingClientRect();
      if (b.width && b.height && b.right > vw + 1.5 && b.left < vw) bad.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(' ').slice(0, 2).join('.')} → ${Math.round(b.right)}`);
    }
    return { scroll: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 5) };
  });
  assert(r.scroll <= r.vw + 1, `${where}: страница шире экрана (${r.scroll} > ${r.vw})`);
  assert(r.bad.length === 0, `${where}: вылезает за край: ${r.bad.join('; ')}`);
}

// ---------------- Онбординг и установка ----------------
await step('Android Chrome: язык → три шага → инструкция «⋮ → Установить»', async () => {
  const { page, ctx } = await device('pixel');
  await page.goto(url);
  await page.waitForSelector('.ob-lang');
  assert((await page.locator('.ob-lang').count()) === 3, 'три языка');
  await page.click('.ob-lang:has-text("Українська")');
  assert((await page.textContent('.ob-page h1')).includes('Оберіть мову'), 'украинский применился сразу');
  const n = await toLastStep(page);
  // Язык, Огонёк, выделение, имя, цель, первая книга, установка
  assert(n === 7, 'шагов: ' + n);
  assert((await page.textContent('.ob-page h1')).includes('Установіть Fixa'), 'заголовок установки (UK)');
  const st = await stepsText(page);
  assert(st.length === 3 && st[0].includes('⋮') && /Установити застосунок/.test(st[1]), 'шаги Chrome: ' + st.join(' | '));
  assert(await page.locator('.inst-ic .rot90').count() === 1, 'вертикальное «⋮»');
  await page.screenshot({ path: SHOTS + 'android-01-install-chrome.png' });
  // Браузер разрешил установку: появляется кнопка, после согласия онбординг закрывается
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = async () => {};
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.waitForSelector('.inst .btn.primary:has-text("Установити Fixa")');
  assert(await page.locator('.inst-or').count() === 1, 'подпись «или через меню»');
  await page.screenshot({ path: SHOTS + 'android-02-install-button.png' });
  await page.click('.inst .btn.primary');
  await page.waitForSelector('.onboarding', { state: 'detached', timeout: 3000 });
  await page.locator('.toast', { hasText: 'Fixa установлено' }).first().waitFor({ timeout: 3000 });
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('fixa.settings')).onboarded === true), 'онбординг отмечен');
  assert(await page.evaluate(() => document.documentElement.lang) === 'uk', 'язык сохранён');
  assert((await page.textContent('.lib-bar')).includes('Бібліотека'), 'библиотека перерисована на украинском');
  await ctx.close();
});

await step('Samsung Internet, 360 px: инструкция «≡ → Добавить страницу на → Главный экран»', async () => {
  const { page, ctx } = await device('samsung', { ua: UA.samsung, width: 360, height: 780, dpr: 3 });
  await page.goto(url);
  await page.waitForSelector('.ob-lang');
  await noOverflow(page, 'язык 360');
  await toLastStep(page);
  const st = await stepsText(page);
  assert(st[0].includes('≡') && st[1].includes('Добавить страницу на'), 'шаги Samsung: ' + st.join(' | '));
  await noOverflow(page, 'установка 360');
  await page.screenshot({ path: SHOTS + 'android-03-install-samsung-360.png' });
  await ctx.close();
});

await step('Firefox на Android: свои шаги', async () => {
  const { page, ctx } = await device('firefox', { ua: UA.firefox });
  await page.goto(url);
  await toLastStep(page);
  const st = await stepsText(page);
  assert(st[0].includes('⋮') && st[1].includes('Добавить на главный экран'), st.join(' | '));
  await ctx.close();
});

await step('iPhone, Safari 26: «⋯ → Поделиться → На экран „Домой“ → Открывать как веб-приложение»', async () => {
  const { page, ctx } = await device('ios26', { ua: UA.ios26, width: 402, height: 874, dpr: 3 });
  await page.goto(url);
  await toLastStep(page);
  assert((await page.textContent('.ob-page h1')).includes('экран «Домой»'));
  const st = await stepsText(page);
  assert(st.length === 4 && st[0].includes('⋯') && st[1].includes('Поделиться') && st[3].includes('веб-приложение'), st.join(' | '));
  await page.screenshot({ path: SHOTS + 'ios-01-install-safari26.png' });
  await ctx.close();
});

await step('iPhone, Safari 17 и Chrome на iPhone: свои шаги', async () => {
  let { page, ctx } = await device('ios17', { ua: UA.ios17, width: 390, height: 844, dpr: 3 });
  await page.goto(url);
  await toLastStep(page);
  let st = await stepsText(page);
  assert(st.length === 3 && st[0].includes('внизу экрана'), 'Safari 17: ' + st.join(' | '));
  await ctx.close();
  ({ page, ctx } = await device('iosChrome', { ua: UA.iosChrome, width: 390, height: 844, dpr: 3 }));
  await page.goto(url);
  await toLastStep(page);
  st = await stepsText(page);
  assert(st[0].includes('меню браузера'), 'Chrome iOS: ' + st.join(' | '));
  assert((await page.textContent('.inst')).includes('Safari'), 'совет открыть в Safari');
  await ctx.close();
});

await step('Установленное приложение: шага установки нет', async () => {
  const { page, ctx } = await device('installed', { standalone: true });
  await page.goto(url);
  const n = await toLastStep(page);
  assert(n === 6, 'шагов: ' + n);
  assert(await page.locator('.inst').count() === 0);
  assert(/Позже|Пізніше|Later/.test(await page.textContent('.onboarding .btn.primary')), 'последний шаг — выбор первой книги');
  await ctx.close();
});

// ---------------- Android: узкий экран, файлы, шрифты, «Назад», вибрация ----------------
const A = await device('galaxy-a', { ua: UA.chrome, width: 360, height: 760, dpr: 3, onboarded: true });
const { page } = A;

await step('360 px: библиотека, портал, профиль, настройки, оформление — ничего не вылезает', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row, .cover');
  await page.waitForTimeout(500);
  await noOverflow(page, 'библиотека');
  await page.screenshot({ path: SHOTS + 'android-10-library-360.png' });
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.portal, .page');
  await page.waitForTimeout(600);
  await noOverflow(page, 'портал');
  await page.goto(url + '/#/me');
  await page.waitForTimeout(600);
  await noOverflow(page, 'профиль');
  await page.screenshot({ path: SHOTS + 'android-11-me-360.png' });
  await page.goto(url + '/#/settings');
  await page.waitForSelector('dialog .settings');
  await page.waitForTimeout(400);
  await noOverflow(page, 'настройки');
  await page.screenshot({ path: SHOTS + 'android-12-settings-360.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
});

await step('Выбор файла на Android без фильтра типов (иначе FB2/EPUB серые)', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const accept = await page.$eval('dialog input[type=file]', (i) => i.getAttribute('accept'));
  assert(accept === null, 'accept=' + accept);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
});

await step('Читалка на 360 px и шрифты Android: Lora/Bitter/Montserrat вместо отсутствующих', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-row').first().locator('.lb-open').click();
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(500);
  await noOverflow(page, 'читалка');
  // Шрифт подгружается, как только его образец «Aa» появляется в листе оформления
  // (в 2.0 Lora — ещё и шрифт заголовков, поэтому к этому моменту он уже загружен)
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.waitForFunction(() => document.fonts.check('16px "Fixa Lora"'), null, { timeout: 8000 });
  const labels = await page.$$eval('.font-btn small', (els) => els.map((e) => e.textContent));
  assert(labels.includes('Lora') && labels.includes('Bitter') && labels.includes('Montserrat') && labels.includes('Noto Serif') && labels.includes('Roboto'), 'подписи: ' + labels.join(', '));
  assert(!labels.includes('Palatino') && !labels.includes('Rounded'), 'лишние: ' + labels.join(', '));
  await noOverflow(page, 'оформление');
  await page.screenshot({ path: SHOTS + 'android-13-fonts.png' });
  await page.locator('.font-btn', { hasText: 'Lora' }).click();
  await page.waitForTimeout(400);
  const fam = await page.evaluate(() => getComputedStyle(document.querySelector('.rd-text, .pg-pages')).fontFamily);
  assert(/Fixa Lora/.test(fam), fam);
  const ok = await page.evaluate(() => document.fonts.check('16px "Fixa Lora"', 'Жїє'));
  assert(ok, 'Lora с кириллицей загружена');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + 'android-14-reader-lora.png' });
});

await step('Кнопка «Назад»: закрытый лист настроек не оставляет «пустого» шага', async () => {
  await page.goto(url + '/#/portal');
  await page.waitForTimeout(400);
  // В 2.0 настройки — в профиле (шестерёнка в шапке)
  await page.click('.tabbar button:has-text("Профиль"), .tabbar a:has-text("Профиль")');
  await page.waitForFunction(() => location.hash === '#/me');
  await page.waitForSelector('.page.me .lib-bar');
  await page.click('.page.me .me-settings');
  await page.waitForSelector('dialog .settings');
  assert(await page.evaluate(() => location.hash) === '#/me/settings');
  await page.keyboard.press('Escape'); // как системный «Назад» для открытого листа
  await page.waitForFunction(() => location.hash !== '#/me/settings');
  await page.waitForTimeout(300);
  assert(await page.locator('dialog[open]').count() === 0, 'лист закрыт');
  assert(await page.evaluate(() => location.hash) === '#/me', 'остались в профиле');
  await page.goBack();
  await page.waitForFunction(() => location.hash === '#/portal', null, { timeout: 3000 });
});

await step('Вибрация: переключатель в настройках', async () => {
  await page.goto(url + '/#/settings');
  await page.waitForSelector('dialog .settings');
  const row = page.locator('dialog .group-row', { hasText: 'Вибрация' });
  assert(await row.locator('input').isChecked(), 'включена по умолчанию');
  await row.click();
  await page.waitForTimeout(100);
  assert(!(await row.locator('input').isChecked()), 'выключилась');
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('fixa.settings')).haptics === false), 'выключено сохранено');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
});

await step('Клавиатура: при вводе нижняя панель не перекрывает поле', async () => {
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.tabbar');
  const input = page.locator('input[type=search], .psearch input').first();
  await input.focus();
  await page.waitForTimeout(100);
  assert(await page.$eval('.tabbar', (t) => getComputedStyle(t).visibility) === 'hidden', 'панель спрятана');
  await input.evaluate((i) => i.blur());
  await page.waitForTimeout(100);
  assert(await page.$eval('.tabbar', (t) => getComputedStyle(t).visibility) === 'visible', 'панель вернулась');
});

await step('Манифест для Android: иконки, maskable, скриншоты, ярлыки', async () => {
  const m = await page.evaluate(() => fetch('/manifest.webmanifest').then((r) => r.json()));
  assert(m.icons.some((i) => i.purpose === 'maskable'), 'maskable');
  assert(m.display === 'standalone' && m.start_url && m.id, 'display/start_url/id');
  assert(Array.isArray(m.screenshots) && m.screenshots.some((s) => s.form_factor === 'narrow'), 'скриншоты narrow');
  for (const s of m.screenshots) {
    const r = await page.evaluate((u) => fetch(u).then((x) => x.status), s.src);
    assert(r === 200, 'нет файла ' + s.src);
  }
  assert(m.shortcuts?.length >= 1, 'ярлыки');
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errors.length === 0, errors.slice(0, 3).join(' | '));
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
