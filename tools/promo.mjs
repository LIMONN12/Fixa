// Картинки для соцсетей (Threads, Instagram): снимки экрана в рамке телефона с подписью.
// node tools/promo.mjs [папка] → <папка>/en/*.png и <папка>/ru/*.png, 1080×1350 (4:5)
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { startServer } from '../tests/devserver.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const OUT = (process.argv[2] || new URL('../promo/', import.meta.url).pathname).replace(/\/?$/, '/');

// Тексты из общественного достояния (авторы умерли до 1929 года)
const BOOKS = {
  en: [
    ['Pride and Prejudice', 'Jane Austen', [
      'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
      'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.',
      '“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”',
      'Mr. Bennet replied that he had not.',
      '“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”',
      'Mr. Bennet made no answer.',
      '“Do you not want to know who has taken it?” cried his wife impatiently.',
      '“You want to tell me, and I have no objection to hearing it.”',
      'This was invitation enough.',
    ]],
    ['Alice’s Adventures in Wonderland', 'Lewis Carroll', ['Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.']],
    ['A Scandal in Bohemia', 'Arthur Conan Doyle', ['To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name.']],
    ['The Time Machine', 'H. G. Wells', ['The Time Traveller (for so it will be convenient to speak of him) was expounding a recondite matter to us.']],
    ['Moby-Dick', 'Herman Melville', ['Call me Ishmael.']],
    ['Frankenstein', 'Mary Shelley', ['You will rejoice to hear that no disaster has accompanied the commencement of an enterprise which you have regarded with such evil forebodings.']],
  ],
  ru: [
    ['Анна Каренина', 'Лев Толстой', [
      'Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему.',
      'Всё смешалось в доме Облонских. Жена узнала, что муж был в связи с бывшею в их доме француженкою-гувернанткой, и объявила мужу, что не может жить с ним в одном доме.',
      'Положение это продолжалось уже третий день и мучительно чувствовалось и самими супругами, и всеми членами семьи, и домочадцами.',
      'Все члены семьи и домочадцы чувствовали, что нет смысла в их сожительстве и что на каждом постоялом дворе случайно сошедшиеся люди более связаны между собой, чем они, члены семьи и домочадцы Облонских.',
      'Жена не выходила из своих комнат, мужа третий день не было дома. Дети бегали по всему дому, как потерянные.',
    ]],
    ['Капитанская дочка', 'Александр Пушкин', ['Отец мой Андрей Петрович Гринёв в молодости своей служил при графе Минихе.']],
    ['Мёртвые души', 'Николай Гоголь', ['В ворота гостиницы губернского города NN въехала довольно красивая небольшая рессорная бричка.']],
    ['Палата № 6', 'Антон Чехов', ['В больничном дворе стоит небольшой флигель, окружённый целым лесом репейника, крапивы и дикой конопли.']],
    ['Герой нашего времени', 'Михаил Лермонтов', ['Я ехал на перекладных из Тифлиса.']],
    ['Отцы и дети', 'Иван Тургенев', ['— Что, Пётр? не видать ещё? — спрашивал 20 мая 1859 года барин лет сорока с небольшим.']],
  ],
};

// Подписи к картинкам
const CARDS = {
  en: {
    reader: ['Your eyes stay on the line', 'The start of every word is bold — the text almost reads itself'],
    flow: ['Flow mode', 'One word at a time in the center of the screen'],
    library: ['Your own bookshelf', 'EPUB, FB2, PDF, Word and articles from a link'],
    stats: ['A little every day', 'Daily goal, streaks and achievements'],
    night: ['Read at night', 'Themes, fonts and spacing — make it yours'],
    portal: ['Books from other readers', 'Publish yours, follow authors, discuss'],
    foot: 'Free · No ads · Works offline · fixareading.com',
  },
  ru: {
    reader: ['Взгляд не соскальзывает', 'Начало каждого слова — жирным, текст будто читается сам'],
    flow: ['Режим Flow', 'По одному слову в центре экрана'],
    library: ['Своя книжная полка', 'EPUB, FB2, PDF, Word и статьи по ссылке'],
    stats: ['Понемногу каждый день', 'Цель на день, серии и достижения'],
    night: ['Читайте и ночью', 'Темы, шрифты и интервалы — под себя'],
    portal: ['Книги от других читателей', 'Публикуйте свои, подписывайтесь, обсуждайте'],
    foot: 'Бесплатно · Без рекламы · Работает офлайн · fixareading.com',
  },
};

const { server, url, env } = await startServer();
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// Общая библиотека портала: несколько профилей и книг, одна — в «Выборе Fixa»
function seedPortal(lang) {
  const db = env.DB.raw, t = Math.floor(Date.now() / 1000);
  db.exec('DELETE FROM books'); db.exec('DELETE FROM users');
  const people = lang === 'ru' ? [['Мария', '🦉', 3], ['Олег', '🦊', 7], ['Аня', '🌸', 1]] : [['Emma', '🦉', 3], ['Leo', '🦊', 7], ['Mia', '🌸', 1]];
  people.forEach(([name, av, color], i) => db.prepare('INSERT INTO users (id, handle, name, avatar, color, created) VALUES (?, ?, ?, ?, ?, ?)').run('promouser000000' + i, 'reader' + i, name, av, color, t));
  BOOKS[lang].forEach(([title, author], i) => db.prepare("INSERT INTO books (id, owner, title, author, genre, size, chunks, visibility, search, likes, downloads, comments, featured, created, updated) VALUES (?, ?, ?, ?, 'classics', 4000, 0, 'public', ?, ?, ?, ?, ?, ?, ?)")
    .run('promobook' + i, 'promouser000000' + (i % 3), title, author, (title + ' ' + author).toLowerCase(), [128, 64, 97, 41, 52, 33][i], [412, 230, 305, 150, 188, 96][i], [12, 5, 8, 3, 4, 2][i], i < 3 ? t - i : 0, t - i * 3600, t - i * 3600));
}

async function shoot(lang) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: lang === 'ru' ? 'ru-RU' : 'en-US' });
  const page = await ctx.newPage();
  await page.addInitScript((lang) => {
    window.__fixaNoVT = true;
    localStorage.setItem('lang', lang);
    if (!localStorage.getItem('fixa.settings')) localStorage.setItem('fixa.settings', JSON.stringify({ onboarded: true, libraryView: 'shelf', font: 'georgia', fontSize: 20 }));
    localStorage.setItem('fixa.support', JSON.stringify({ first: Date.now(), dismissedBanner: Date.now(), last: Date.now(), opens: 1 }));
    localStorage.setItem('fixa.installDismissed', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '.badge-toast, .toast, .toast-action, .confetti, .install-cta, .support-banner { display: none !important; }';
      document.head.append(st);
    });
  }, lang);
  const shots = {};
  const shot = async (name) => {
    await page.evaluate(() => document.querySelectorAll('.badge-toast, .toast, .toast-action, .confetti').forEach((e) => e.remove()));
    await page.waitForTimeout(200);
    shots[name] = await page.screenshot({ type: 'png' });
  };
  const setLook = (patch) => page.evaluate((patch) => import('/js/settings.js').then((m) => Object.entries(patch).forEach(([k, v]) => m.setSetting(k, v))), patch);

  // Книги — в обратном порядке, чтобы главная оказалась первой на полке
  for (const [title, , paras] of [...BOOKS[lang]].reverse()) {
    await page.goto(url + '/#/');
    await page.locator('.fab').click();
    await page.locator('.menu-item').nth(1).click();
    await page.fill('dialog textarea', paras.join('\n\n'));
    await page.fill('dialog .compose input', title);
    await page.click('dialog .btn.primary');
    await page.waitForSelector('.pg-pages p', { timeout: 15000 });
  }
  // Разный прогресс: короткие тексты иначе выглядят «дочитанными» все до одного
  await page.evaluate((order) => import('/js/db.js').then(async (db) => {
    const docs = await db.listDocs();
    const prog = [0.42, 0.18, 0, 0.66, 0, 1];
    for (const d of docs) {
      const i = order.indexOf(d.title);
      if (i < 0) continue;
      d.progress = prog[i] ?? 0;
      if (d.progress < 1) d.finishedAt = 0;
      d.lastOpenedAt = Date.now() - i * 3600e3;
      d.posAt = Date.now() + 60e3; // свежее копии места чтения в localStorage
      await db.putDoc(d);
    }
    localStorage.removeItem('fixa.pos');
  }), BOOKS[lang].map((b) => b[0]));
  await page.reload();
  await page.evaluate(() => import('/js/stats.js').then((m) => {
    const days = {};
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.now() - i * 864e5);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days[k] = { ms: (14 + (i * 7) % 13) * 60000, words: 3100 + i * 290, pages: 11 + i, flow: 0, met: i !== 9 };
    }
    m.mergeStats({ days, booksFinished: 4, bestStreak: 9, unlocked: { first_book: Date.now(), streak3: Date.now(), streak7: Date.now() } });
  }));

  // Читалка
  await page.goto(url + '/#/');
  await page.waitForSelector('.shelf-book, .cover');
  await page.locator('.lib-content .cover').first().click();
  await page.waitForSelector('.pg-pages p b');
  await page.waitForTimeout(1000);
  await shot('reader');

  // Flow
  await page.locator('.rd-actions button:has(path[d^="M7 4v16"])').click();
  await page.waitForSelector('.flow .fl-play');
  await page.click('.flow .fl-play');
  await page.waitForTimeout(1600);
  await page.click('.flow .fl-play');
  await page.waitForTimeout(400);
  await shot('flow');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Ночная тема
  await setLook({ theme: 'night' });
  await page.goto(url + '/#/');
  await page.locator('.lib-content .cover').first().click();
  await page.waitForSelector('.pg-pages p b');
  await page.waitForTimeout(1000);
  await shot('night');
  await setLook({ theme: 'auto' });

  // Полка
  await page.goto(url + '/#/');
  await page.waitForSelector('.lib-content .cover');
  await page.waitForTimeout(1200);
  await shot('library');

  // Статистика
  await page.goto(url + '/#/stats');
  await page.waitForSelector('dialog');
  await page.waitForTimeout(1200);
  await shot('stats');

  // Портал (первый запрос создаёт таблицы базы)
  await page.evaluate(() => fetch('/api/books'));
  seedPortal(lang);
  await page.goto(url + '/#/portal');
  await page.waitForSelector('.feat-card');
  await page.waitForTimeout(1200);
  await shot('portal');

  await ctx.close();
  return shots;
}

// Карточка 1080×1350: фон, заголовок, подпись и телефон со снимком экрана
async function compose(lang, shots) {
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const icon = 'data:image/png;base64,' + (await readFile(new URL('../public/icons/icon-512.png', import.meta.url))).toString('base64');
  const order = ['reader', 'flow', 'library', 'stats', 'night', 'portal'];
  const bgs = [
    'linear-gradient(160deg, #ff7a59 0%, #ff4f6d 45%, #7c3aed 100%)',
    'linear-gradient(160deg, #1f2330 0%, #3a2a5e 55%, #ff614a 140%)',
    'linear-gradient(160deg, #f6eddb 0%, #f1d9b8 100%)',
    'linear-gradient(160deg, #7c3aed 0%, #ff614a 100%)',
    'linear-gradient(160deg, #0f1117 0%, #262a3a 100%)',
    'linear-gradient(160deg, #ffefe9 0%, #ffd9cf 60%, #f3d5ff 100%)',
  ];
  const dark = [true, true, false, true, true, false];
  for (let i = 0; i < order.length; i++) {
    const key = order[i];
    const [title, sub] = CARDS[lang][key];
    const img = 'data:image/png;base64,' + shots[key].toString('base64');
    const fg = dark[i] ? '#fff' : '#1a1a1f', muted = dark[i] ? 'rgba(255,255,255,.82)' : 'rgba(26,26,31,.7)';
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; margin: 0; }
      body { width: 1080px; height: 1350px; overflow: hidden; background: ${bgs[i]}; font-family: Inter, system-ui, sans-serif; color: ${fg}; position: relative; }
      .glow { position: absolute; width: 900px; height: 900px; border-radius: 50%; left: 90px; top: 520px; background: radial-gradient(circle, rgba(255,255,255,${dark[i] ? '.16' : '.55'}) 0%, transparent 65%); }
      .head { position: absolute; left: 80px; right: 80px; top: 78px; }
      .brand { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 30px; letter-spacing: -.01em; opacity: .95; }
      .brand img { width: 52px; height: 52px; border-radius: 14px; box-shadow: 0 6px 18px rgba(0,0,0,.2); }
      h1 { margin-top: 34px; font-size: 76px; line-height: 1.02; letter-spacing: -.035em; font-weight: 800; }
      p.sub { margin-top: 18px; font-size: 34px; line-height: 1.25; color: ${muted}; font-weight: 500; max-width: 900px; }
      .phone { position: absolute; left: 50%; top: 455px; width: 560px; height: 1212px; transform: translateX(-50%); border-radius: 86px; background: #0b0b0e; padding: 16px; box-shadow: 0 50px 100px rgba(0,0,0,.35), 0 0 0 2px rgba(255,255,255,.08) inset; }
      .screen { width: 100%; height: 100%; border-radius: 72px; overflow: hidden; background: #fff; position: relative; }
      .screen img { width: 100%; display: block; }
      .brand .url { margin-left: auto; font-weight: 600; font-size: 26px; opacity: .8; }
      .chips { display: flex; gap: 10px; margin-top: 26px; flex-wrap: wrap; }
      .chips span { padding: 9px 18px; border-radius: 99px; font-size: 24px; font-weight: 600; background: ${dark[i] ? 'rgba(255,255,255,.16)' : 'rgba(26,26,31,.08)'}; }
    </style></head><body>
      <div class="glow"></div>
      <div class="head"><div class="brand"><img src="${icon}">Fixa<span class="url">fixareading.com</span></div><h1>${title}</h1><p class="sub">${sub}</p>
        ${i === 0 ? `<div class="chips">${CARDS[lang].foot.split(' · ').slice(0, 3).map((x) => `<span>${x}</span>`).join('')}</div>` : ''}</div>
      <div class="phone" style="top:${i === 0 ? 520 : 455}px"><div class="screen"><img src="${img}"></div></div>
    </body></html>`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}${lang}/${String(i + 1).padStart(2, '0')}-${key}.png` });
  }
  await ctx.close();
}

for (const lang of ['en', 'ru']) {
  await mkdir(OUT + lang, { recursive: true });
  const shots = await shoot(lang);
  await compose(lang, shots);
}
await browser.close();
server.close();
console.log('ok →', OUT);
