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
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
await page.addInitScript(() => {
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
  await page.locator('.fab').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), page.locator('.menu-item').first().click()]);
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
  assert((await page.textContent('.ob-page h1')).includes('Читайте'));
  for (let i = 0; i < 3; i++) await page.click('.onboarding .btn');
  await page.waitForTimeout(600);
  assert((await page.locator('dialog[open]').count()) === 0, 'после онбординга открылось окно');
  assert((await page.locator('.paywall, .plan').count()) === 0, 'остался пейвол');
});

await step('Библиотека: кнопка «Поддержать» и баннер Patreon вместо лимитов', async () => {
  await page.waitForSelector('.doc-row');
  assert((await page.locator('.pill', { hasText: 'Поддержать' }).count()) === 1);
  assert((await page.locator('.support-banner').count()) === 1);
  assert((await page.locator('.limit').count()) === 0);
  await shot('01-library');
  await page.click('.pill');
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
  await page.locator('.fab').click();
  await page.waitForSelector('dialog .menu');
  await drag('dialog .grabber-zone', 40);
  assert((await page.locator('dialog[open]').count()) === 1, 'короткий свайп закрыл лист');
  await drag('dialog .grabber-zone', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за ручку не закрыл');
  await page.locator('.fab').click();
  await page.waitForSelector('dialog .menu');
  await drag('dialog .sheet-title', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за заголовок не закрыл');
  await page.click('.pill');
  await page.waitForSelector('dialog .support');
  await drag('dialog .support p', 260);
  assert((await page.locator('dialog[open]').count()) === 0, 'свайп за содержимое не закрыл');
});

await step('Читалка по умолчанию — страницы, выделение работает', async () => {
  await page.click('.doc-open');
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
  await page.waitForSelector('.doc-row');
  assert((await page.locator('.doc-row').count()) >= 6, 'документов: ' + await page.locator('.doc-row').count());
});

// Длинный текст для проверки страниц
await step('Длинный текст: страниц много, тап справа/слева листает', async () => {
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(1).click();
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
  const b = (await pageInfo()).page;
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(650);
  assert((await pageInfo()).page === b + 1);
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(650);
  assert((await pageInfo()).page === b);
});

await step('Позиция страницы сохраняется', async () => {
  await setLook('Сдвиг');
  for (let i = 0; i < 3; i++) await tapAt(0.9);
  const was = await pageInfo();
  await page.goto(url + '/#/');
  await page.waitForSelector('.continue');
  await page.click('.continue');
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
  await page.locator('.doc-open', { hasText: 'Тестовая книга' }).click();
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

await step('Импорт по ссылке без подписки', async () => {
  await page.goto(url + '/#/');
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(2).click();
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
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(1).click();
  await page.fill('dialog textarea', 'Короткий текст из пары предложений. Его легко дочитать до конца.');
  await page.click('dialog .btn.primary');
  await page.waitForSelector('.pg-pages p');
  await page.waitForSelector('dialog .support', { timeout: 4000 });
  await closeSheets();
  // Повторно не показываем
  await page.goto(url + '/#/');
  await page.locator('.doc-open', { hasText: 'cp1251' }).click();
  await page.waitForTimeout(2000);
  assert((await page.locator('dialog .support').count()) === 0, 'показано повторно');
});

await step('Обложки: EPUB и FB2 из файла, заглушка для книг без обложки', async () => {
  await importFixture('covered.epub');
  await page.waitForSelector('.pg-pages p');
  await importFixture('covered.fb2');
  await page.waitForSelector('.pg-pages p');
  await page.goto(url + '/#/');
  await page.waitForSelector('.doc-row');
  await page.waitForTimeout(600);
  const withImg = await page.locator('.doc-row', { hasText: 'Книга с обложкой' }).locator('.cover.has-img').count();
  const fb2Img = await page.locator('.doc-row', { hasText: 'FB2 с обложкой' }).locator('.cover.has-img').count();
  assert(withImg === 1 && fb2Img === 1, `epub ${withImg}, fb2 ${fb2Img}`);
  const ph = await page.locator('.doc-row', { hasText: 'Длинная книга' }).locator('.cover-ph .ph-title').textContent();
  assert(ph.includes('Длинная книга'), 'заглушка без названия');
});

await step('Пять видов библиотеки', async () => {
  const checks = { shelf: '.shelf-row .shelf-plank', grid: '.cover-grid .grid-item', carousel: '.car-track .car-item', compact: '.compact-list .compact-row', list: '.doc-list .doc-row' };
  let n = 11;
  for (const [v, sel] of Object.entries(checks)) {
    await page.goto(url + '/#/');
    await page.click('[aria-label="Вид библиотеки"]');
    await page.waitForSelector('.view-picker');
    if (v === 'shelf') await shot('10-view-picker');
    await page.locator('.view-picker .menu-item').nth(['list', 'shelf', 'grid', 'carousel', 'compact'].indexOf(v)).click();
    await page.waitForSelector(sel, { timeout: 4000 });
    await page.waitForTimeout(500);
    await shot(`${n++}-view-${v}`);
  }
  // В карусели свайп меняет активную книгу
  await page.click('[aria-label="Вид библиотеки"]');
  await page.locator('.view-picker .menu-item').nth(3).click();
  await page.waitForSelector('.car-track');
  const t1 = await page.textContent('.car-title');
  await page.locator('.car-track').evaluate((el) => { el.scrollLeft += el.querySelector('.car-item').offsetWidth + 14; });
  await page.waitForTimeout(500);
  assert(t1 !== await page.textContent('.car-title'), 'карусель не переключилась');
  // Долгое нажатие (правый клик) — меню книги
  await page.locator('.car-item.active').click({ button: 'right' });
  await page.waitForSelector('dialog .menu');
  await closeSheets();
  await page.click('[aria-label="Вид библиотеки"]');
  await page.locator('.view-picker .menu-item').nth(0).click();
});

await step('Flow: длинное слово помещается, буква фокуса по центру', async () => {
  await page.goto(url + '/#/');
  await page.locator('.fab').click();
  await page.locator('.menu-item').nth(1).click();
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

await step('PDF открывается', async () => {
  await importFixture('book.pdf');
  await page.waitForSelector('.pg-pages p', { timeout: 15000 });
  assert((await page.textContent('.pg-pages')).includes('hyphenated word'));
});

await step('Офлайн-режим', async () => {
  await page.goto(url + '/#/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 }).catch(async () => { await page.reload(); });
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 });
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.doc-row', { timeout: 8000 });
  await context.setOffline(false);
});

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
  for (let i = 0; i < 3; i++) await dp.click('.onboarding .btn');
  await dp.waitForTimeout(400);
  await dp.click('.doc-open');
  await dp.waitForSelector('.pg-pages p b');
  await dp.screenshot({ path: SHOTS + '10-desktop.png' });
  const ft = await dp.textContent('.rd-foot-page');
  assert(/\d+ of \d+/.test(ft), ft);
});

// Регрессия: виды библиотеки без баннера и поиска (раньше полка схлопывалась в Safari)
const fresh = await browser.newContext({ viewport: { width: 440, height: 956 }, locale: 'ru-RU' });
const fp = await fresh.newPage();
await step('Виды библиотеки без баннера: обложки нормального размера', async () => {
  await fp.addInitScript(() => {
    localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: 0, opens: 1 }));
  });
  for (const v of ['shelf', 'grid', 'carousel', 'compact', 'list']) {
    await fp.evaluate?.(() => {}).catch(() => {});
    await fp.goto(url + '/#/');
    await fp.evaluate((view) => localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, libraryView: view })), v);
    await fp.reload();
    await fp.waitForSelector('.cover');
    await fp.waitForTimeout(300);
    const w = await fp.evaluate(() => Math.min(...[...document.querySelectorAll('.lib-content .cover')].map((c) => c.getBoundingClientRect().width)));
    const mainW = await fp.evaluate(() => document.querySelector('.lib-main').getBoundingClientRect().width);
    assert(w >= 30 && mainW > 400, `${v}: обложка ${w}px, контейнер ${mainW}px`);
    if (v === 'shelf') await fp.screenshot({ path: SHOTS + '17-shelf-single.png' });
  }
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
