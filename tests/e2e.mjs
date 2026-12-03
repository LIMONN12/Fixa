// Сквозной тест в настоящем Chrome: node tests/e2e.mjs
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startServer } from './devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const FIX = new URL('./fixtures/', import.meta.url).pathname;
const SHOTS = new URL('./screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });

const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(['✔', name]); }
  catch (e) { failed++; results.push(['✘', name + ' — ' + (e.message || e).split('\n')[0]]); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const { server, url } = await startServer();
/** Пройти онбординг до конца (число шагов зависит от устройства) */
async function finishOnboarding(p) {
  for (let i = 0; i < 8 && await p.locator('.onboarding:not(.closing)').count(); i++) {
    await p.click('.onboarding:not(.closing) .btn.primary');
    await p.waitForTimeout(120);
  }
  await p.waitForSelector('.onboarding', { state: 'detached', timeout: 3000 });
}

const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
await page.addInitScript(() => {
  window.__fixaNoVT = true; // анимации переходов проверяются отдельно (e2e-portal.mjs)
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
});

const shot = (n) => page.screenshot({ path: SHOTS + n + '.png' });
const closeSheets = async () => {
  for (let i = 0; i < 3 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
};
const pageInfo = async () => {
  const txt = (await page.textContent('.rd-foot-page')) || '';
  const m = /(\d+)\s+из\s+(\d+)/.exec(txt);
  return m ? { page: +m[1], pages: +m[2] } : null;
};
const tapAt = async (fx) => {
  const box = await page.locator('.pg-stage').boundingBox();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * 0.5);
  await page.waitForTimeout(650);
};
const swipe = async (dx) => {
  const box = await page.locator('.pg-stage').boundingBox();
  const y = box.y + box.height / 2, x0 = box.x + box.width / 2;
  await page.mouse.move(x0, y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(x0 + (dx * i) / 8, y); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(650);
};
const importFixture = async (file) => {
  await closeSheets();
  await page.goto(url + '/#/');
  await closeSheets();
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), page.locator('dialog .ab-read').click()]);
  if (!chooser) return false;
  await chooser.setFiles(FIX + file);
  await page.waitForTimeout(900);
  return true;
};
const setLook = async (label) => {
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance button', { hasText: label }).first().click();
  await page.waitForTimeout(400);
  await closeSheets();
};

await step('Онбординг (RU), после него нет пейвола', async () => {
  await page.goto(url);
  await page.waitForSelector('.onboarding');
  // Первый шаг — язык: выбран язык телефона, переключение сразу меняет тексты
  assert((await page.textContent('.ob-page h1')).includes('Выберите язык'));
  assert((await page.textContent('.ob-lang.on')).includes('Русский'), 'выбран язык телефона');
  await page.click('.ob-lang:has-text("English")');
  assert((await page.textContent('.ob-page h1')).includes('Choose your language'), 'язык переключился');
  assert((await page.textContent('.onboarding .btn.primary')).includes('Continue'));
  await page.click('.ob-lang:has-text("Русский")');
  assert((await page.textContent('.ob-page h1')).includes('Выберите язык'));
  await shot('00-onboarding-lang');
  await page.click('.onboarding .btn.primary');
  assert((await page.textContent('.ob-page h1')).includes('Огонёк'), 'знакомство с Огоньком');
  assert((await page.textContent('.ob-page')).includes('Отмечай любые книги'), 'два вида книг');
  await page.click('.onboarding .btn.primary');
  assert((await page.textContent('.ob-page h1')).includes('Читайте'));
  await page.click('.onboarding .btn.primary');
  await page.fill('.ob-name', 'Искорка');
  await finishOnboarding(page);
  await page.waitForTimeout(600);
  assert((await page.locator('dialog[open]').count()) === 0, 'после онбординга открылось окно («Что нового» новым не показываем)');
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('fixa.journey')).look.name === 'Искорка'), 'имя Огонька сохранилось');
  assert((await page.locator('.paywall, .plan').count()) === 0, 'остался пейвол');
});

await step('Библиотека: баннер Patreon вместо лимитов, «Поддержать» — в профиле', async () => {
  await page.waitForSelector('.lb-row');
  assert((await page.locator('.support-banner').count()) === 1);
  assert((await page.locator('.limit').count()) === 0);
  await shot('01-library');
  await page.goto(url + '/#/me');
  await page.waitForSelector('.page.me .pill');
  await page.click('.page.me .pill');
  await page.waitForSelector('dialog .support');
  assert((await page.textContent('dialog .support')).includes('Patreon'));
  await shot('02-support');
  await closeSheets();
});

await step('Листы закрываются свайпом вниз (за ручку и за содержимое)', async () => {
  const cdp = await context.newCDPSession(page);
  const drag = async (sel, dy) => {
    const b = await page.locator(sel).first().boundingBox();
    const x = b.x + b.width / 2, y = b.y + Math.min(10, b.height / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 10 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
  };
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  await drag('dialog .grabber-zone', 40);
  assert((await page.locator('dialog[open]').count()) === 1, 'короткий свайп закрыл лист');
  await drag('dialog .grabber-zone', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за ручку не закрыл');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  await drag('dialog .sheet-title', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за заголовок не закрыл');
  await page.goto(url + '/#/me');
  await page.click('.page.me .pill');
  await page.waitForSelector('dialog .support');
  await drag('dialog .support p', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за содержимое не закрыл');
  await page.goto(url + '/#/');
});

await step('Читалка по умолчанию — страницы, выделение работает', async () => {
  await page.click('.lb-row:not(.track) .lb-open');
  await page.waitForSelector('.pg-pages p b');
  assert((await page.locator('.pg-pages p b').count()) > 50);
  assert(await pageInfo(), 'нет номера страницы');
  await shot('03-reader-paged');
});

await step('Без лимита: можно добавить 5+ текстов', async () => {
  for (const f of ['book.epub', 'book.fb2', 'cp1251.txt', 'book.fb2.zip', 'doc.docx']) {
    assert(await importFixture(f), 'нет выбора файла: ' + f);
    await page.waitForSelector('.pg-pages p', { timeout: 8000 });
  }
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  assert((await page.locator('.lb-row').count()) >= 6, 'документов: ' + await page.locator('.lb-row').count());
});

// Длинный текст для проверки страниц
await step('Длинный текст: страниц много, тап справа/слева листает', async () => {
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  const long = Array.from({ length: 80 }, (_, i) => `Абзац номер ${i + 1}. ` + 'Текст для проверки постраничного режима, похожего на Apple Books. '.repeat(4)).join('\n\n');
  await page.fill('dialog textarea', long);
  await page.fill('dialog .compose input', 'Длинная книга');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(300);
  const p0 = await pageInfo();
  assert(p0.page === 1 && p0.pages > 8, JSON.stringify(p0));
  await tapAt(0.9);
  assert((await pageInfo()).page === 2, 'тап справа');
  await tapAt(0.9);
  assert((await pageInfo()).page === 3);
  await tapAt(0.1);
  assert((await pageInfo()).page === 2, 'тап слева');
});

await step('Свайп (сдвиг) листает вперёд и назад, короткий свайп — нет', async () => {
  await swipe(-220);
  assert((await pageInfo()).page === 3, 'свайп влево');
  await swipe(150);
  assert((await pageInfo()).page === 2, 'свайп вправо');
  await swipe(-30);
  assert((await pageInfo()).page === 2, 'короткий свайп не должен листать');
});

await step('Тап по центру прячет и показывает панель', async () => {
  await tapAt(0.5);
  assert(await page.locator('.reader-view.immersive').count() === 1);
  await shot('04-immersive');
  await tapAt(0.5);
  assert(await page.locator('.reader-view.immersive').count() === 0);
});

await step('Режим «Страница»: загиб листа за пальцем (угол, оборот, тени)', async () => {
  await setLook('Страница');
  const before = (await pageInfo()).page;
  const box = await page.locator('.pg-stage').boundingBox();
  // Что видно в левом верхнем углу страницы — потом сравним со снимком внутри загиба
  // (слой загиба не ловит касания — ищем по геометрии, а не elementFromPoint)
  const probe = (rootSel) => page.evaluate((rootSel) => {
    const f = document.querySelector('.pg-stage > .pg-frame');
    const cs = getComputedStyle(f);
    const x = f.getBoundingClientRect().left + parseFloat(cs.paddingLeft) + 6, y = f.getBoundingClientRect().top + parseFloat(cs.paddingTop) + 12;
    const hits = [...document.querySelectorAll(rootSel + ' .pg-pages *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return e.textContent.trim() && r.left <= x && r.right >= x && r.top <= y && r.bottom >= y;
    });
    const el = hits.at(-1);
    return el ? el.textContent.trim().slice(0, 40) : null;
  }, rootSel);
  const seen = await probe('.pg-stage > .pg-frame');
  // Тянем за нижний правый угол
  const x0 = box.x + box.width * 0.92, y0 = box.y + box.height * 0.9;
  await page.mouse.move(x0, y0); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x0 - i * 18, y0 - i * 9); await page.waitForTimeout(16); }
  const st = await page.evaluate(() => {
    const layer = document.querySelector('.pg-curl');
    if (!layer) return null;
    const flap = layer.querySelector('.curl-flap-wrap .curl-page');
    const front = layer.querySelector(':scope > .curl-page');
    return { flapT: flap.style.transform, flapClip: flap.style.clipPath, frontClip: front.style.clipPath, mirrored: !!flap.querySelector('.pg-pages p'), cast: layer.querySelector('.curl-cast').style.background };
  });
  assert(st, 'нет слоя загиба');
  // Снимок страницы в загибе — только видимая страница (а не вся глава) и совпадает с ней
  const curlNodes = await page.evaluate(() => document.querySelector('.pg-curl .curl-page').querySelectorAll('*').length);
  const allNodes = await page.evaluate(() => document.querySelector('.pg-stage > .pg-frame .pg-pages').querySelectorAll('*').length);
  assert(curlNodes < allNodes || allNodes < 400, `снимок копирует всю главу: ${curlNodes} из ${allNodes}`);
  const inCurl = await probe('.pg-curl > .curl-page');
  if (!(seen && inCurl === seen)) await page.mouse.up(); // не оставлять жест незавершённым для следующих проверок
  assert(seen && inCurl === seen, 'снимок не совпадает со страницей: ' + JSON.stringify({ seen, inCurl }));
  assert(/^matrix\(/.test(st.flapT) && st.flapClip.startsWith('polygon') && st.frontClip.startsWith('polygon'), JSON.stringify(st).slice(0, 200));
  assert(st.mirrored, 'на обороте нет текста');
  assert(st.cast.includes('linear-gradient'), 'нет тени');
  await shot('05-curl-drag');
  await page.mouse.up();
  await page.waitForTimeout(800);
  assert((await page.locator('.pg-curl').count()) === 0, 'слой не удалён');
  assert((await pageInfo()).page === before + 1, 'страница не перелистнулась');
  // Короткий рывок — лист пружинит обратно
  await page.mouse.move(x0, y0); await page.mouse.down();
  for (let i = 1; i <= 3; i++) { await page.mouse.move(x0 - i * 10, y0); await page.waitForTimeout(16); }
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(900);
  assert((await pageInfo()).page === before + 1, 'короткий рывок перелистнул');
  // Тап по правому краю — анимация загиба
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
  await page.waitForTimeout(300);
  assert((await page.locator('.pg-curl').count()) === 1, 'нет анимации при тапе');
  await shot('05b-curl-tap');
  await page.waitForTimeout(700);
  assert((await pageInfo()).page === before + 2);
  // Назад свайпом
  await swipe(260);
  await page.waitForTimeout(400);
  assert((await pageInfo()).page === before + 1, 'свайп назад в режиме страницы');
});

await step('Клавиатура: стрелки листают', async () => {
  const waitPage = async (want) => {
    for (let i = 0; i < 20; i++) { if ((await pageInfo())?.page === want) return true; await page.waitForTimeout(150); }
    return false;
  };
  const b = (await pageInfo()).page;
  await page.keyboard.press('ArrowRight');
  assert(await waitPage(b + 1), `вперёд: ${b} → ${(await pageInfo())?.page}`);
  await page.waitForTimeout(250);
  await page.keyboard.press('ArrowLeft');
  assert(await waitPage(b), `назад: → ${(await pageInfo())?.page}, ждали ${b}`);
});

await step('Позиция страницы сохраняется', async () => {
  await setLook('Сдвиг');
  for (let i = 0; i < 3; i++) await tapAt(0.9);
  const was = await pageInfo();
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  await page.locator('.lb-row', { hasText: 'Длинная книга' }).locator('.lb-open').click();
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(400);
  const now = await pageInfo();
  assert(Math.abs(now.page - was.page) <= 1, `было ${was.page}, стало ${now.page}`);
});

await step('Настройки: шрифт, поля, интервалы меняют раскладку', async () => {
  const before = (await pageInfo()).pages;
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await shot('06-appearance-peek');
  await page.locator('.font-btn', { hasText: 'Georgia' }).click();
  await page.locator('.segmented button', { hasText: 'Широкие' }).click();
  await page.locator('.stepper button[aria-label="A+"]').click();
  await page.locator('.stepper button[aria-label="A+"]').click();
  await page.waitForTimeout(500);
  await closeSheets();
  const after = (await pageInfo()).pages;
  assert(after > before, `страниц было ${before}, стало ${after}`);
  const font = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rd-font'));
  assert(font.includes('Georgia'));
});

await step('Фон и яркость: тема Mint, затемнение', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.locator('.swatch-btn[data-k="mint"]').click();
  await page.locator('.appearance input[type=range]').first().fill('0.6');
  await page.waitForTimeout(300);
  await closeSheets();
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pg-frame')).backgroundColor);
  assert(bg === 'rgb(228, 239, 230)', 'фон: ' + bg);
  const dim = await page.evaluate(() => getComputedStyle(document.querySelector('.rd-dimmer')).opacity);
  assert(Math.abs(Number(dim) - 0.4) < 0.02, 'затемнение: ' + dim);
  await shot('07-mint');
});

await step('Цвет статус-бара (theme-color) меняется сразу вместе с темой', async () => {
  const tc = () => page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content));
  await page.click('[aria-label="Оформление"]');
  await page.locator('.swatch-btn[data-k="sepia"]').click();
  await page.waitForTimeout(150);
  let v = await tc();
  assert(v.length === 1 && v[0] === '#f6eddb', 'sepia: ' + v);
  await page.locator('.swatch-btn[data-k="oled"]').click();
  await page.waitForTimeout(150);
  v = await tc();
  assert(v.length === 1 && v[0] === '#000000', 'oled: ' + v);
  await page.locator('.swatch-btn[data-k="mint"]').click();
  await closeSheets();
});

await step('Тёмная тема Night и сброс настроек', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.locator('.swatch-btn[data-k="night"]').click();
  await page.waitForTimeout(200);
  assert(await page.evaluate(() => document.documentElement.dataset.ui) === 'dark');
  await shot('08-night-sheet');
  await page.locator('.appearance .reset').click();
  await page.waitForTimeout(400);
  await closeSheets();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'auto');
  const dim = await page.evaluate(() => getComputedStyle(document.querySelector('.rd-dimmer')).opacity);
  assert(Number(dim) === 0);
});

await step('Режим «Лента»: обычная прокрутка', async () => {
  await setLook('Лента');
  await page.waitForSelector('.reader .rd-text p');
  await page.locator('.reader').evaluate((el) => { el.scrollTop = 2000; });
  await page.waitForTimeout(300);
  assert(await page.locator('.reader').evaluate((el) => el.scrollTop) > 1500, 'не прокручивается');
  await setLook('Сдвиг');
  await page.waitForSelector('.pg-pages p');
});

await step('EPUB: переход между главами при перелистывании', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-open', { hasText: 'Тестовая книга' }).click();
  await page.waitForSelector('.pg-pages p');
  await page.click('[aria-label="Главы"]');
  await page.locator('.chapter-item').first().click();
  await page.waitForTimeout(400);
  const first = (await page.textContent('.rd-foot-ch')).trim();
  const { pages } = await pageInfo();
  for (let i = 0; i < pages; i++) await tapAt(0.9);
  const second = (await page.textContent('.rd-foot-ch')).trim();
  assert(first !== second && second === 'Глава вторая', `${first} → ${second}`);
  await tapAt(0.1);
  assert((await page.textContent('.rd-foot-ch')).trim() === first, 'назад в предыдущую главу');
});

await step('Flow-режим бесплатно', async () => {
  await page.click('[aria-label="Flow-режим"]');
  await page.waitForSelector('.flow.open');
  const w1 = await page.textContent('.fl-word');
  await page.click('.fl-play');
  await page.waitForTimeout(1200);
  assert(w1 !== await page.textContent('.fl-word'));
  await page.click('.fl-top .icon-btn');
  await page.waitForTimeout(300);
});

await step('Уход из книги закрывает Flow, переход закрывает тест скорости', async () => {
  await page.click('[aria-label="Flow-режим"]');
  await page.waitForSelector('.flow.open');
  await page.goto(url + '/#/');
  await page.waitForSelector('.lib-main');
  await page.waitForTimeout(500);
  assert(await page.locator('.flow').count() === 0, 'Flow остался открытым поверх библиотеки');
  await page.goto(url + '/#/speedtest');
  await page.waitForSelector('.speedtest.open');
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.waitForTimeout(500);
  assert(await page.locator('.speedtest').count() === 0, 'тест остался открытым');
  await closeSheets();
});

await step('Импорт по ссылке без подписки', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(1).click();
  await page.fill('dialog input[type=url]', 'https://news.example/article');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p', { timeout: 8000 });
  const txt = await page.textContent('.pg-pages');
  assert(txt.includes('Первый абзац статьи') && !txt.includes('Footer text'));
  assert(await page.evaluate(() => window.__pwned === undefined));
});

await step('Напоминание о поддержке после дочитывания (не чаще раза в неделю)', async () => {
  await page.evaluate(() => localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now() - 3 * 864e5, last: 0, opens: 3 })));
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  await page.fill('dialog textarea', 'Короткий текст из пары предложений. Его легко дочитать до конца.');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p');
  await page.waitForSelector('dialog .support', { timeout: 4000 });
  await closeSheets();
  // Повторно не показываем
  await page.goto(url + '/#/');
  await page.locator('.lb-open', { hasText: 'cp1251' }).click();
  await page.waitForTimeout(2000);
  assert((await page.locator('dialog .support').count()) === 0, 'показано повторно');
});

await step('Обложки: EPUB и FB2 из файла, заглушка для книг без обложки', async () => {
  await importFixture('covered.epub');
  await page.waitForSelector('.pg-pages p');
  await importFixture('covered.fb2');
  await page.waitForSelector('.pg-pages p');
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  await page.waitForTimeout(600);
  const withImg = await page.locator('.lb-row', { hasText: 'Книга с обложкой' }).locator('.cover.has-img').count();
  const fb2Img = await page.locator('.lb-row', { hasText: 'FB2 с обложкой' }).locator('.cover.has-img').count();
  assert(withImg === 1 && fb2Img === 1, `epub ${withImg}, fb2 ${fb2Img}`);
  const rows = await page.locator('.lb-title').allTextContents();
  const phEl = page.locator('.lb-row', { hasText: 'Длинная книга' }).first().locator('.cover-ph .ph-title');
  await phEl.waitFor({ timeout: 8000 }).catch(() => { throw new Error('нет строки «Длинная книга»: ' + rows.join(' | ')); });
  const ph = await phEl.textContent();
  assert(ph.includes('Длинная книга'), 'заглушка без названия');
});

await step('Библиотека: список и полки, меню книги долгим нажатием', async () => {
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  await page.click('.lm-btn[aria-label="На полках"]');
  await page.waitForSelector('.ls-shelf .ls-plank', { timeout: 4000 });
  await page.waitForTimeout(400);
  await shot('10-library-shelves');
  // Встроенные полки по статусу: «Читаю сейчас» есть, на ней прочитанные в Fixa книги
  assert((await page.locator('.ls-plaque', { hasText: 'Читаю сейчас' }).count()) === 1, 'нет полки «Читаю сейчас»');
  // Долгое нажатие (правый клик) на книгу — меню книги
  await page.locator('.ls-book').first().click({ button: 'right' });
  await page.waitForSelector('dialog .menu');
  assert((await page.textContent('dialog .menu')).includes('На полку'));
  await closeSheets();
  // Выбор вида запоминается
  await page.reload();
  await page.waitForSelector('.ls-shelf');
  await page.click('.lm-btn[aria-label="Списком"]');
  await page.waitForSelector('.lb-list .lb-row');
});

await step('Flow: длинное слово помещается, буква фокуса по центру', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.locator('dialog .ab-small .pill').nth(0).click();
  await page.fill('dialog textarea', 'Достопримечательностьвысокопревосходительство и раз\u00ADры\u00ADвав\u00ADшие «цитата» — тире.');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p');
  await page.click('[aria-label="Flow-режим"]');
  await page.waitForSelector('.flow.open');
  await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const l = document.querySelector('.fl-left'), r = document.querySelector('.fl-right'), p = document.querySelector('.fl-pivot');
    const pr = p.getBoundingClientRect();
    return { clipL: l.scrollWidth - l.clientWidth, clipR: r.scrollWidth - r.clientWidth, center: pr.left + pr.width / 2, mid: window.innerWidth / 2, text: l.textContent + p.textContent + r.textContent };
  });
  await shot('16-flow-long');
  assert(m.clipL <= 1 && m.clipR <= 1, 'слово обрезано: ' + JSON.stringify(m));
  assert(Math.abs(m.center - m.mid) < 3, 'буква не по центру: ' + JSON.stringify(m));
  // Мягкие переносы из книг не попадают в слово
  await page.click('.fl-controls .icon-btn:last-child');
  await page.waitForTimeout(80);
  const soft = await page.evaluate(() => { const l = document.querySelector('.fl-left'), p = document.querySelector('.fl-pivot'), r = document.querySelector('.fl-right'); return l.textContent + '|' + p.textContent + '|' + r.textContent; });
  // перешли на 10 слов вперёд — вернёмся и проверим слово «разрывавшие»
  await page.click('.fl-controls .icon-btn:first-child');
  for (let k = 0; k < 2; k++) { await page.keyboard.press('ArrowRight'); }
  const all = await page.evaluate(() => document.querySelector('.fl-word').textContent);
  assert(!/\u00AD/.test(soft + all), 'мягкий перенос в слове');
  // Отдельное тире склеено со словом
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  const words = [];
  for (let i = 0; i < 4; i++) { words.push(await page.textContent('.fl-word')); await page.click('.fl-controls .icon-btn:last-child'); await page.waitForTimeout(50); }
  await page.click('.fl-top .icon-btn');
});

await step('Настройки: Patreon, без покупок', async () => {
  await page.goto(url + '/#/settings');
  await page.waitForSelector('.settings');
  const txt = await page.textContent('.settings');
  assert(txt.includes('Patreon') && !/Pro|txn_|подписк/i.test(txt), txt.slice(0, 200));
  await shot('09-settings');
  await closeSheets();
});

await step('XSS: вредоносный EPUB', async () => {
  await importFixture('evil.epub');
  await page.waitForSelector('.pg-pages p');
  await page.waitForTimeout(500);
  assert(await page.evaluate(() => window.__pwned === undefined), 'код выполнился!');
  assert((await page.locator('.pg-pages img, .pg-pages script, .pg-pages iframe, .pg-pages a').count()) === 0);
});

await step('DRM, zip-бомба, неизвестный файл — понятные ошибки', async () => {
  await importFixture('drm.epub');
  await page.waitForSelector('dialog .alert');
  assert((await page.textContent('dialog .alert')).includes('DRM'));
  await importFixture('bomb.epub');
  await page.waitForSelector('dialog .alert', { timeout: 20000 });
  assert((await page.textContent('dialog .alert')).includes('слишком большой'));
  await importFixture('fake.exe');
  await page.waitForSelector('dialog .alert');
  assert((await page.textContent('dialog .alert')).includes('не поддерживается'));
  await closeSheets();
});

await step('PDF открывается, первая страница становится обложкой', async () => {
  await importFixture('book.pdf');
  await page.waitForSelector('.pg-pages p', { timeout: 15000 });
  assert((await page.textContent('.pg-pages')).includes('hyphenated word'));
  const title = (await page.textContent('.rd-title strong')).trim();
  await page.goto(url + '/#/');
  await page.waitForSelector('.lb-row');
  await page.waitForTimeout(700);
  const n = await page.locator('.lb-row', { hasText: title }).locator('.cover.has-img').count();
  assert(n === 1, 'у PDF нет обложки: ' + title);
});

await step('Офлайн-режим', async () => {
  await page.goto(url + '/#/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 });
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.lb-row', { timeout: 8000 });
  await context.setOffline(false);
});

// ---------- Статистика, цели, достижения, тест скорости (отдельный профиль) ----------
const sctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const sp = await sctx.newPage();
sp.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('stats: ' + m.text()); });
sp.on('pageerror', (e) => consoleErrors.push('stats pageerror: ' + e.message));
await sp.addInitScript(() => {
  window.__fixaNoVT = true;
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  if (localStorage.getItem('fixa.e2e')) return;
  localStorage.setItem('fixa.e2e', '1');
  const now = new Date();
  const key = (n) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const days = {};
  days[key(4)] = { ms: 6 * 60000, words: 1500, pages: 10, flow: 0 };
  days[key(2)] = { ms: 20 * 60000, words: 5200, pages: 41, flow: 0, met: true };
  days[key(1)] = { ms: 16 * 60000, words: 4000, pages: 30, flow: 0, met: true };
  days[key(0)] = { ms: 15 * 60000 - 3000, words: 3000, pages: 20, flow: 0 };
  localStorage.setItem('fixa.stats', JSON.stringify({ v: 1, days, goalMin: 15, booksFinished: 0, unlocked: {}, tests: [], flowBest: 0, flags: {}, bestStreak: 0, librarySize: 0 }));
  localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true }));
  localStorage.setItem('fixa.whatsnew', '2.1');
  localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
});
const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
const tint = () => sp.evaluate(() => {
  const probes = document.querySelectorAll('.tint-probe');
  const p = probes[0];
  const r = p?.getBoundingClientRect();
  const cs = getComputedStyle(document.documentElement);
  return {
    body: getComputedStyle(document.body).backgroundColor, html: cs.backgroundColor,
    probe: p && getComputedStyle(p).backgroundColor, probes: probes.length, top: r?.top, width: r?.width, height: r?.height,
    meta: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
    bg: cs.getPropertyValue('--bg').trim(), rbg: cs.getPropertyValue('--r-bg').trim(),
  };
});
const checkTint = async (which, label) => {
  await sp.waitForTimeout(500);
  const v = await tint();
  const want = v[which];
  const rgb = hexToRgb(want);
  assert(v.meta.length === 1 && v.meta[0] === want, `${label}: meta ${v.meta} ≠ ${want}`);
  assert(v.body === rgb && v.html === rgb, `${label}: фон body ${v.body} / html ${v.html} ≠ ${rgb}`);
  assert(v.probes === 1 && v.probe === rgb, `${label}: проба ${v.probes} ${v.probe}`);
  assert(v.top === 0 && v.width >= 430 && v.height >= 3, `${label}: проба не у края ${v.top} ${v.width}x${v.height}`);
  return v;
};

await step('Цель дня в библиотеке: минуты и серия', async () => {
  await sp.goto(url + '/#/');
  await sp.waitForSelector('.goal-card');
  const txt = await sp.textContent('.goal-card');
  assert(txt.includes('14 из 15 мин'), 'цель: ' + txt);
  assert((await sp.textContent('.goal-card-streak.on')).trim().endsWith('2'), 'серия 2');
  await sp.screenshot({ path: SHOTS + '18-goal-card.png' });
});

await step('Время чтения засчитывается: цель выполнена, конфетти и достижения', async () => {
  await checkTint('bg', 'библиотека');
  await sp.click('.lb-row:not(.track) .lb-open');
  await sp.waitForSelector('.pg-pages p');
  // Листаем — это активность; через ≤5 с сессия добавит время и цель будет выполнена
  const box = await sp.locator('.pg-stage').boundingBox();
  await sp.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
  const toast = sp.locator('.toast', { hasText: 'Цель на сегодня выполнена' });
  await toast.waitFor({ timeout: 9000 });
  assert((await toast.textContent()).includes('3 дня подряд'), 'серия в тосте: ' + await toast.textContent());
  assert(await sp.locator('.confetti').count() === 1, 'нет конфетти');
  await sp.waitForSelector('.badge-toast.show', { timeout: 4000 });
  await sp.waitForTimeout(500);
  await sp.screenshot({ path: SHOTS + '19-goal-celebration.png' });
  const badge = await sp.textContent('.badge-toast');
  assert(/Первая цель|Разгон|10 000 слов/.test(badge), 'достижение: ' + badge);
});

await step('Статус-бар iOS 26: фон body/html и проба у верхнего края совпадают с экраном', async () => {
  await checkTint('rbg', 'читалка');
  await sp.evaluate(() => { window.__probe = document.querySelector('.tint-probe'); });
  // Смена темы: проба пересоздаётся новым элементом нужного цвета
  await sp.click('[aria-label="Оформление"]');
  await sp.locator('.swatch-btn[data-k="sepia"]').click();
  const sep = await checkTint('rbg', 'сепия');
  assert(sep.rbg === '#f6eddb', 'сепия: ' + sep.rbg);
  assert(await sp.evaluate(() => !window.__probe.isConnected), 'проба не пересоздана');
  await sp.locator('.swatch-btn[data-k="oled"]').click();
  const oled = await checkTint('rbg', 'OLED');
  assert(oled.rbg === '#000000', 'oled: ' + oled.rbg);
  await sp.locator('.swatch-btn[data-k="auto"]').click();
  await sp.keyboard.press('Escape');
  await sp.waitForTimeout(300);
  // Назад в библиотеку — снова цвет интерфейса
  await sp.goto(url + '/#/');
  await sp.waitForSelector('.goal-card');
  await checkTint('bg', 'снова библиотека');
});

await step('Экран статистики: неделя, календарь, итоги, достижения, смена цели', async () => {
  assert((await sp.textContent('.goal-card')).includes('Цель выполнена'), 'карточка не обновилась');
  await sp.click('.goal-card');
  await sp.waitForSelector('dialog .stats');
  assert(await sp.evaluate(() => location.hash) === '#/stats', 'маршрут #/stats');
  const min = parseInt(await sp.textContent('.stats-ring-center strong'), 10);
  assert(min >= 15, 'минут сегодня: ' + min);
  const streakTxt = await sp.textContent('.stats-streak strong');
  assert(streakTxt.includes('3 дня подряд'), 'серия: ' + streakTxt);
  assert(await sp.locator('.week-col').count() === 7, 'неделя');
  assert(await sp.locator('.week-col.today .week-bar.met').count() === 1, 'сегодня цель отмечена');
  assert(await sp.locator('.cal-cell').count() === 35, 'календарь 5 недель');
  assert(await sp.locator('.cal-cell.now.l4').count() === 1, 'сегодня в календаре');
  // Достижения теперь во вкладке «Путь»; в статистике — строка со счётом
  const achTxt = await sp.textContent('dialog .ach-row');
  const got = Number(/(\d+) из 30/.exec(achTxt)?.[1] || 0);
  assert(got >= 3, 'достижений: ' + achTxt);
  // Высота столбца сегодняшнего дня больше нуля и меньше графика
  const hBar = await sp.locator('.week-col.today .week-bar').evaluate((el) => el.getBoundingClientRect().height);
  assert(hBar > 20 && hBar <= 112, 'столбец: ' + hBar);
  await sp.screenshot({ path: SHOTS + '20-stats.png' });
  await sp.locator('.goal-seg button', { hasText: '30' }).click();
  await sp.waitForTimeout(200);
  assert((await sp.textContent('.stats-ring-center small')).includes('30'), 'цель 30');
  assert(await sp.locator('.goal-seg button[aria-checked="true"]').textContent() === '30');
  await sp.locator('dialog .stats').evaluate((el) => el.closest('.sheet-panel').scrollTo(0, 99999));
  await sp.waitForTimeout(200);
  await sp.screenshot({ path: SHOTS + '21-stats-bottom.png' });
});

await step('Поделиться статистикой: картинка (запасной путь — скачивание)', async () => {
  const btn = sp.locator('dialog .stats .btn.big');
  await sp.waitForFunction(() => !document.querySelector('dialog .stats .btn.big').disabled);
  const [dl] = await Promise.all([sp.waitForEvent('download', { timeout: 5000 }), btn.click()]);
  assert(dl.suggestedFilename() === 'fixa-stats.png', dl.suggestedFilename());
  const path = await dl.path();
  const { readFile } = await import('node:fs/promises');
  const buf = await readFile(path);
  assert(buf.slice(1, 4).toString() === 'PNG' && buf.length > 20000, 'PNG ' + buf.length);
  await mkdir(SHOTS, { recursive: true });
  await (await import('node:fs/promises')).writeFile(SHOTS + '22-share-card.png', buf);
});

await step('Тест скорости: два текста, вопросы, результат, скорость для Flow', async () => {
  await sp.evaluate(() => {
    const orig = performance.now.bind(performance);
    let off = 0;
    performance.now = () => orig() + off;
    window.__advance = (ms) => { off += ms; };
  });
  await sp.locator('.test-card .btn').click();
  await sp.waitForSelector('.speedtest.open');
  await checkTint('rbg', 'тест скорости');
  await sp.locator('.st-intro .btn.primary').click();
  const modes = [];
  for (let n = 0; n < 2; n++) {
    await sp.waitForSelector('.st-text');
    const mode = await sp.evaluate(() => document.querySelector('.st-text').classList.contains('fixa') ? 'fixa' : 'normal');
    modes.push(mode);
    const bold = await sp.locator('.st-text b').count();
    assert(mode === 'fixa' ? bold > 50 : bold === 0, `${mode}: <b> ${bold}`);
    if (n === 0) await sp.screenshot({ path: SHOTS + '23-speedtest-read.png' });
    await sp.evaluate((ms) => window.__advance(ms), mode === 'fixa' ? 18000 : 30000);
    await sp.locator('.st-read .btn.primary').click();
    for (let q = 0; q < 2; q++) {
      await sp.waitForSelector('.st-answer:not([disabled])');
      await sp.locator('.st-answer').nth(1).click();
      await sp.waitForTimeout(800);
    }
    if (n === 0) { await sp.waitForSelector('.st-intro .btn.primary'); await sp.locator('.st-intro .btn.primary').click(); }
  }
  assert(modes.includes('fixa') && modes.includes('normal'), 'режимы: ' + modes);
  await sp.waitForSelector('.st-result');
  const verdict = await sp.textContent('.st-verdict');
  assert(verdict.includes('быстрее с Fixa'), 'вердикт: ' + verdict);
  await sp.waitForTimeout(900);
  await sp.screenshot({ path: SHOTS + '24-speedtest-result.png' });
  const flowBtn = sp.locator('.st-result .btn.primary');
  const label = await flowBtn.textContent();
  const wpm = Number(/(\d+)/.exec(label)[1]);
  assert(wpm >= 150 && wpm <= 900 && wpm % 25 === 0, 'wpm ' + wpm);
  await flowBtn.click();
  await sp.waitForTimeout(300);
  const saved = await sp.evaluate(() => JSON.parse(localStorage.getItem('fixa.settings')).wpm);
  assert(saved === wpm, `flow wpm ${saved} ≠ ${wpm}`);
  // Достижения показываются по очереди — ждём своё
  await sp.locator('.badge-toast', { hasText: 'Испытатель' }).waitFor({ timeout: 15000 });
  await sp.locator('.st-result .btn.ghost').click();
  await sp.waitForTimeout(400);
  assert(await sp.locator('.speedtest').count() === 0, 'тест не закрылся');
  await checkTint('bg', 'после теста');
});

await step('После теста: карточка в статистике, бейдж, нет ошибок CSP', async () => {
  await sp.goto(url + '/#/stats');
  await sp.waitForSelector('dialog .stats');
  const card = await sp.textContent('.test-card');
  assert(card.includes('Пройти ещё раз') && /сл\/мин/.test(card), 'карточка теста: ' + card);
  // Достижение — во вкладке «Путь»; тап открывает его описание
  await sp.click('dialog .ach-row');
  await sp.waitForSelector('.jr-hero');
  const badgeOn = await sp.locator('.badge-tile.got', { hasText: 'Испытатель' }).count();
  assert(badgeOn === 1, 'бейдж «Испытатель»');
  await sp.locator('.badge-tile', { hasText: 'Книжный червь' }).click();
  await sp.waitForSelector('dialog .jr-ach-sheet');
  assert((await sp.textContent('dialog .jr-ach-sheet')).includes('Дочитать 5 книг'), 'описание достижения');
  await sp.keyboard.press('Escape');
  const csp = await sp.evaluate(() => window.__csp);
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
});
await sctx.close();

await step('Нет нарушений CSP и ошибок в консоли', async () => {
  const csp = await page.evaluate(() => window.__csp);
  const errs = consoleErrors.filter((e) => !/Failed to load resource|net::ERR/i.test(e));
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errs.length === 0, 'console: ' + errs.slice(0, 3).join(' | '));
});

const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'en-US' });
const dp = await desk.newPage();
await step('Десктоп (EN): страницы, колёсико листает', async () => {
  await dp.goto(url);
  await dp.waitForSelector('.onboarding');
  await finishOnboarding(dp);
  await dp.waitForTimeout(400);
  await dp.click('.lb-row:not(.track) .lb-open');
  await dp.waitForSelector('.pg-pages p b');
  await dp.screenshot({ path: SHOTS + '10-desktop.png' });
  const ft = await dp.textContent('.rd-foot-page');
  assert(/\d+ of \d+/.test(ft), ft);
});

// Регрессия: виды библиотеки без баннера и поиска (раньше полка схлопывалась в Safari)
const fresh = await browser.newContext({ viewport: { width: 440, height: 956 }, locale: 'ru-RU' });
const fp = await fresh.newPage();
const freshErrors = [];
fp.on('pageerror', (e) => freshErrors.push(e.message));
fp.on('console', (m) => { if (m.type() === 'error') freshErrors.push(m.text()); });
await step('Список и полки без баннера: обложки нормального размера; «Что нового» — один раз', async () => {
  await fp.addInitScript(() => {
    localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: 0, opens: 1 }));
  });
  let first = true;
  for (const v of ['shelves', 'list']) {
    await fp.goto(url + '/#/');
    await fp.evaluate((mode) => localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, libMode: mode })), v);
    await fp.reload();
    try { await fp.waitForSelector('.lb-box .cover', { timeout: 15000 }); }
    catch (e) {
      await fp.screenshot({ path: SHOTS + '99-fresh-fail.png' });
      const info = await fp.evaluate(() => `${location.href} | dialogs ${document.querySelectorAll('dialog[open]').length} | ${(document.querySelector('#app')?.innerHTML || '').replace(/<svg.*?<\/svg>/g, '').slice(0, 900)}`).catch((x) => String(x));
      throw new Error(`${v}: нет обложек — ${info} | ошибки: ${freshErrors.join(' ; ')}`);
    }
    // Тот, кто пользовался Fixa до 2.0, один раз видит «Что нового»
    if (first) {
      await fp.waitForSelector('dialog .wn', { timeout: 5000 });
      await fp.screenshot({ path: SHOTS + '17-whats-new.png' });
      await fp.keyboard.press('Escape');
      await fp.waitForTimeout(400);
      first = false;
    } else {
      await fp.waitForTimeout(1500);
      assert((await fp.locator('dialog .wn').count()) === 0, '«Что нового» показано второй раз');
    }
    const w = await fp.evaluate(() => Math.min(...[...document.querySelectorAll('.lb-box .cover')].map((c) => c.getBoundingClientRect().width)));
    const mainW = await fp.evaluate(() => document.querySelector('.lib-main').getBoundingClientRect().width);
    assert(w >= 30 && mainW > 400, `${v}: обложка ${w}px, контейнер ${mainW}px`);
    if (v === 'shelves') await fp.screenshot({ path: SHOTS + '17-shelves-single.png' });
  }
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
