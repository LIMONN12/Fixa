// Сквозные тесты поиска по книге: node tests/e2e-search.mjs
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
    await page.screenshot({ path: SHOTS + 'fail-find' + results.length + '.png' }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

// Книга из четырёх глав. «Маяк» встречается четыре раза: в 1-й главе, дважды в одном очень длинном
// абзаце 3-й главы (в начале и в конце — на разных страницах) и в 4-й главе.
const filler = (n, tag) => Array.from({ length: n }, (_, i) => `<p>${tag}, абзац ${i + 1}. Обычный текст книги без нужного слова, чтобы страниц было много и перелистывание имело смысл.</p>`).join('');
const longPara = '<p>Старый МАЯК стоял на мысе. ' + 'Волны накатывали на берег, ветер гнал облака, и день тянулся медленно. '.repeat(60) + 'К ночи на маяке зажгли огонь.</p>';
const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><author><first-name>Тест</first-name><last-name>Автор</last-name></author><book-title>Книга для поиска</book-title><lang>ru</lang></title-info></description>
<body>
<section><title><p>Глава первая</p></title>${filler(4, 'Первая')}<p>Вдали показался маяк, и Ёжик обрадовался.</p>${filler(40, 'Первая')}</section>
<section><title><p>Глава вторая</p></title>${filler(50, 'Вторая')}<p>Ежик шёл дальше.</p></section>
<section><title><p>Глава третья</p></title>${filler(30, 'Третья')}${longPara}${filler(20, 'Третья')}</section>
<section><title><p>Глава четвёртая</p></title>${filler(10, 'Четвёртая')}<p>Последний маяк остался позади.</p>${filler(10, 'Четвёртая')}</section>
</body></FictionBook>`;
const dir = await mkdtemp(join(tmpdir(), 'fixa-find-'));
const bookFile = join(dir, 'search.fb2');
await writeFile(bookFile, fb2);

const { server, url } = await startServer();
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
  if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true })); localStorage.setItem('fixa.whatsnew', '2.1');
  if (!localStorage.getItem('fixa.support')) localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
});

const shot = (n) => page.screenshot({ path: SHOTS + n + '.png' });
const closeSheets = async () => { for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); } };
const footPage = async () => Number(/(\d+)\s+из/.exec((await page.textContent('.rd-foot-page')) || '')?.[1] || 0);
/** Состояние подсветки: сколько фрагментов и виден ли текущий на экране */
const hl = () => page.evaluate(() => {
  const cur = CSS.highlights.get('fx-find-cur'), all = CSS.highlights.get('fx-find');
  const r = cur && [...cur][0];
  const rect = r?.getClientRects()[0];
  return {
    cur: cur?.size || 0, all: all?.size || 0, text: r ? r.toString() : '',
    visible: !!rect && rect.left >= 0 && rect.right <= innerWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight,
  };
});
const search = async (q) => {
  await page.fill('dialog .bs input', q);
  await page.waitForTimeout(350);
};

await step('Кнопка поиска в читалке: лист с полем в фокусе и главами', async () => {
  await page.goto(url + '/#/');
  await page.locator('.lb-add').click();
  await page.waitForSelector('dialog .ab');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.locator('dialog .ab-read').click()]);
  await chooser.setFiles(bookFile);
  await page.waitForSelector('.pg-pages p[data-p]', { timeout: 10000 });
  await page.waitForTimeout(500);
  assert(await page.locator('.rd-search-btn').isVisible(), 'кнопка поиска видна');
  const fits = await page.evaluate(() => { const b = document.querySelector('.rd-bar'); return b.scrollWidth <= b.clientWidth + 1 && document.querySelector('.rd-title').getBoundingClientRect().width > 60; });
  assert(fits, 'панель читалки помещается, название видно');
  await page.click('.rd-search-btn');
  await page.waitForSelector('dialog .bs input');
  assert(await page.evaluate(() => document.activeElement?.matches('dialog .bs input')), 'поле в фокусе');
  assert(await page.locator('dialog .chapter-item').count() === 4, 'главы под полем поиска');
});

await step('Поиск без учёта регистра: число совпадений, подсветка слова, глава и место', async () => {
  await search('МАЯК');
  assert((await page.textContent('dialog .bs-count')).includes('4'), 'найдено: ' + await page.textContent('dialog .bs-count'));
  assert(await page.locator('dialog .bs-hit').count() === 4, 'четыре строки');
  const marks = await page.locator('dialog .bs-hit mark').allTextContents();
  assert(marks.join('|') === 'маяк|МАЯК|маяк|маяк', 'слова как в тексте: ' + marks.join('|'));
  const meta = await page.locator('dialog .bs-hit small').allTextContents();
  assert(meta[0].startsWith('Глава первая') && meta[1].startsWith('Глава третья') && meta[3].startsWith('Глава четвёртая'), 'главы: ' + meta.join(' | '));
  await page.waitForTimeout(250);
  await shot('find-01-results');
});

await step('Переход к совпадению: нужная глава, слово подсвечено и видно на странице', async () => {
  await page.locator('dialog .bs-hit').nth(1).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(400);
  assert((await page.textContent('.rd-foot-ch')).includes('Глава третья'), 'глава: ' + await page.textContent('.rd-foot-ch'));
  assert((await page.textContent('.find-count')).trim() === '2 из 4', 'счётчик: ' + await page.textContent('.find-count'));
  const s = await hl();
  assert(s.cur === 1 && s.text === 'МАЯК' && s.visible, 'подсветка: ' + JSON.stringify(s));
  await shot('find-02-highlight');
});

await step('Следующее совпадение в том же длинном абзаце — на другой странице', async () => {
  const before = await footPage();
  await page.click('.find-pill .find-next');
  await page.waitForTimeout(400);
  assert((await page.textContent('.find-count')).trim() === '3 из 4', 'счётчик');
  const s = await hl();
  assert(s.cur === 1 && s.text === 'маяк' && s.visible, 'подсветка: ' + JSON.stringify(s));
  assert(await footPage() > before, `страница изменилась: ${before} → ${await footPage()}`);
  // Листаем страницу — подсветка не мешает и не ломается
  const here = await footPage();
  const box = await page.locator('.pg-stage').boundingBox();
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.5);
  await page.waitForTimeout(700);
  assert(await footPage() === here - 1, 'тап слева листает назад и при активном поиске');
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
  await page.waitForTimeout(700);
  const again = await hl();
  assert(await footPage() === here && again.cur === 1 && again.visible, 'после перелистывания туда-обратно подсветка на месте');
});

await step('По кругу: после последнего — первое; предыдущее — обратно', async () => {
  await page.click('.find-pill .find-next');
  await page.waitForTimeout(300);
  assert((await page.textContent('.rd-foot-ch')).includes('Глава четвёртая'), 'четвёртая глава');
  await page.click('.find-pill .find-next');
  await page.waitForTimeout(300);
  assert((await page.textContent('.find-count')).trim() === '1 из 4' && (await page.textContent('.rd-foot-ch')).includes('Глава первая'), 'по кругу к первому');
  assert((await hl()).visible, 'первое совпадение видно');
  await page.click('.find-pill [aria-label="Предыдущее совпадение"]');
  await page.waitForTimeout(300);
  assert((await page.textContent('.find-count')).trim() === '4 из 4', 'назад к последнему');
});

await step('Счётчик открывает список с отмеченным текущим местом; «вернуться» — к месту чтения', async () => {
  await page.click('.find-count');
  await page.waitForSelector('dialog .bs-hit.current');
  assert(await page.inputValue('dialog .bs input') === 'МАЯК', 'запрос сохранён');
  assert((await page.textContent('dialog .bs-hit.current small')).startsWith('Глава четвёртая'), 'отмечено текущее');
  await closeSheets();
  await page.click('.find-pill [aria-label="Вернуться к месту чтения"]');
  await page.waitForTimeout(400);
  assert((await page.textContent('.rd-foot-ch')).includes('Глава первая') && await footPage() === 1, 'вернулись в начало');
  assert(await page.locator('.find-pill').isHidden(), 'панель поиска скрыта');
  const s = await hl();
  assert(s.cur === 0 && s.all === 0, 'подсветка снята');
});

await step('«Ё» и «е» — одно и то же; пустой результат; короткий запрос', async () => {
  await page.click('.rd-search-btn');
  await search('ежик');
  assert(await page.locator('dialog .bs-hit').count() === 2, 'Ёжик и Ежик');
  assert((await page.locator('dialog .bs-hit mark').allTextContents()).join('|') === 'Ёжик|Ежик', 'как в тексте');
  await search('такогословатутнет');
  await page.locator('dialog .bs-none', { hasText: 'Ничего не найдено' }).waitFor();
  await search('м');
  assert(await page.locator('dialog .chapter-item').count() === 4, 'один символ — снова главы');
  // Enter — к первому совпадению от места чтения
  await page.fill('dialog .bs input', 'последний маяк');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(400);
  assert((await page.textContent('.find-count')).trim() === '1 из 1' && (await hl()).text === 'Последний маяк', 'фраза из двух слов');
  await page.click('.find-pill [aria-label="Закрыть поиск"]');
  assert((await page.textContent('.rd-foot-ch')).includes('Глава четвёртая'), '«закрыть» оставляет на найденном месте');
});

await step('Режим «Лента»: поиск из листа глав, найденное в видимой части экрана', async () => {
  await page.click('[aria-label="Оформление"]');
  await page.waitForSelector('.appearance');
  await page.locator('.appearance button', { hasText: 'Лента' }).first().click();
  await page.waitForTimeout(400);
  await closeSheets();
  await page.waitForSelector('.reader .rd-text p[data-p]');
  assert(await page.locator('.rd-search-btn').isHidden(), 'на узком экране в «Ленте» кнопка поиска уступает место');
  await page.click('.rd-bar [aria-label="Главы"]');
  await search('на маяке зажгли');
  await page.locator('dialog .bs-hit').first().click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(700);
  const s = await hl();
  assert(s.cur === 1 && s.visible, 'подсветка в ленте: ' + JSON.stringify(s));
  const y = await page.evaluate(() => [...CSS.highlights.get('fx-find-cur')][0].getClientRects()[0].top / innerHeight);
  assert(y > 0.08 && y < 0.72, 'найденное не под панелью и не внизу: ' + y.toFixed(2));
  await shot('find-03-scroll');
  await page.click('.find-pill [aria-label="Закрыть поиск"]');
});

await step('Клавиатура: Ctrl+F открывает поиск, Esc закрывает его, а не книгу', async () => {
  await page.keyboard.press('Control+f');
  await page.waitForSelector('dialog .bs input');
  await page.fill('dialog .bs input', 'маяк');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert(await page.locator('.find-pill').isVisible(), 'поиск активен');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert(await page.locator('.find-pill').isHidden() && (await page.evaluate(() => location.hash)).startsWith('#/read/'), 'Esc закрыл поиск, книга открыта');
});

await step('Экран 360 px: панель помещается, список результатов не вылезает', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.click('[aria-label="Оформление"]');
  await page.locator('.appearance button', { hasText: 'Сдвиг' }).first().click();
  await page.waitForTimeout(400);
  await closeSheets();
  await page.waitForSelector('.pg-pages p[data-p]');
  const bar = await page.evaluate(() => { const b = document.querySelector('.rd-bar'); return { fits: b.scrollWidth <= b.clientWidth + 1, title: Math.round(document.querySelector('.rd-title').getBoundingClientRect().width) }; });
  assert(bar.fits && bar.title >= 48, 'панель: ' + JSON.stringify(bar));
  await page.click('.rd-search-btn');
  await search('маяк');
  assert(await page.evaluate(() => { const p = document.querySelector('dialog .sheet-panel'); return p.scrollWidth <= p.clientWidth + 1; }), 'лист шире экрана');
  await page.locator('dialog .bs-hit').nth(2).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(400);
  const pill = await page.locator('.find-pill').boundingBox();
  assert(pill.x >= 0 && pill.x + pill.width <= 360, 'панель поиска в пределах экрана');
  assert((await hl()).visible, 'найденное видно');
  await shot('find-04-360');
});

await step('Переходы по поиску не засчитывают книгу как дочитанную', async () => {
  // Совпадение на последней странице книги: открыли его поиском — «дочитал» не срабатывает
  await page.click('.rd-search-btn');
  await page.fill('dialog .bs input', 'Четвёртая, абзац 10');
  await page.waitForTimeout(350);
  await page.locator('dialog .bs-hit').last().click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(1900);
  assert((await page.textContent('.rd-foot-ch')).includes('Глава четвёртая'), 'мы в конце книги');
  await page.click('.find-pill [aria-label="Вернуться к месту чтения"]');
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('fixa.stats') || '{}'));
  assert(!st.booksFinished, 'книга засчитана дочитанной: ' + st.booksFinished);
  assert(await page.locator('.badge-toast').count() === 0, 'достижение не выдано');
});

await step('Нет ошибок в консоли и нарушений CSP', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0, 'CSP: ' + csp.join('; '));
  assert(errors.length === 0, 'console: ' + errors.slice(0, 3).join(' | '));
});

await browser.close();
server.close();
console.log('\n' + results.map((r) => r.join(' ')).join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
