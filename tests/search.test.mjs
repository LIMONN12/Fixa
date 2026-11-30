// Тесты поиска по книге: node --test tests/search.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, searchBook, snippet, paraHas, MAX_HITS } from '../public/js/booksearch.js';

const book = [
  { title: 'Глава первая', paras: ['Ёжик вышел из тумана. Ежик был смелый.', 'Тихий вечер, туман над рекой и ёлка у дома.'] },
  { title: 'Глава вторая', paras: ['В ТУМАНЕ никого не было.', 'Сло­во с мяг­ким переносом и неразрывный пробел.', 'İstanbul and Straße are fine.'] },
];

test('свёртка сохраняет длину строки', () => {
  for (const s of ['Ёлка И Ёж', 'İstanbul', 'A B\tC', 'ǅ ß ﬁ']) assert.equal(fold(s).length, s.length, s);
  assert.equal(fold('Ёлка И ЁЖ'), 'елка и еж');
});

test('поиск: регистр, ё/е, порядок чтения, номер совпадения в абзаце', () => {
  assert.equal(searchBook(book, 'т'), null, 'один символ — не ищем');
  assert.equal(searchBook(book, '   '), null);
  const r = searchBook(book, 'ТУМАН');
  assert.equal(r.total, 3);
  assert.deepEqual(r.hits.map((h) => [h.ch, h.p]), [[0, 0], [0, 1], [1, 0]]);
  const e = searchBook(book, 'ежик');
  assert.deepEqual(e.hits.map((h) => [h.ch, h.p, h.n]), [[0, 0, 0], [0, 0, 1]], '«Ёжик» и «Ежик» — оба');
  assert.equal(searchBook(book, 'Ёлка').total, 1);
  assert.equal(searchBook(book, 'нет такого слова').total, 0);
  assert.equal(searchBook(book, '  вышел   из  ').total, 1, 'лишние пробелы в запросе');
});

test('поиск: мягкие переносы и неразрывные пробелы не мешают', () => {
  assert.equal(searchBook(book, 'слово с мягким').total, 1);
  assert.equal(searchBook(book, 'неразрывный пробел').total, 1);
  assert.ok(paraHas(book, 1, 1, 'мягким'));
  assert.ok(!paraHas(book, 0, 0, 'мягким'));
  assert.equal(searchBook(book, 'stanbul AND').total + searchBook(book, 'STRASSE').total + searchBook(book, 'straße').total, 2, 'редкие буквы не ломают позиции');
});

test('фрагмент вокруг совпадения: целые слова и многоточия', () => {
  const long = [{ title: '', paras: ['Начало. ' + 'слово '.repeat(40) + 'ИСКОМОЕ место. ' + 'хвост '.repeat(40)] }];
  const r = searchBook(long, 'искомое');
  const s = snippet(long, r.hits[0], r.q.length);
  assert.equal(s.match, 'ИСКОМОЕ', 'совпадение показывается как в тексте');
  assert.ok(s.before.startsWith('…') && s.after.endsWith('…'));
  assert.ok(!/^…\S*ово\b/.test(s.before) || s.before.startsWith('…слово'), 'не режем слово посередине');
  assert.ok((s.before + s.match + s.after).length < 220);
  const r2 = searchBook(book, 'тумане');
  const short = snippet(book, r2.hits[0], r2.q.length);
  assert.equal(short.before + short.match + short.after, 'В ТУМАНЕ никого не было.');
});

test('очень много совпадений: список ограничен, общее число верное', () => {
  const big = [{ title: '', paras: Array.from({ length: 500 }, () => 'да и да') }];
  const r = searchBook(big, 'да');
  assert.equal(r.total, 1000);
  assert.equal(r.hits.length, MAX_HITS);
  const t0 = performance.now();
  const huge = [{ title: '', paras: Array.from({ length: 20000 }, (_, i) => `Абзац ${i}. Длинный текст книги для проверки скорости поиска по словам.`) }];
  assert.equal(searchBook(huge, 'скорости поиска').total, 20000);
  assert.ok(performance.now() - t0 < 1500, 'поиск по большой книге — быстро');
});
