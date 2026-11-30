// Тесты общения в портале и панели модератора: node --test tests/social.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { client, user, upload, login, newEnv, grant, nextIp } from './api-helpers.mjs';
import { createD1 } from './d1shim.mjs';

const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg || ''} ${r.status} ${JSON.stringify(r.data)}`);

test('комментарии: запись, ответы, уведомления, удаление', async () => {
  const env = newEnv();
  const owner = await user(env, 'owner');
  const anna = await user(env, 'anna');
  const boris = await user(env, 'boris');
  const id = (await upload(owner.cl, 'Обсуждаемая книга')).data.book.id;

  assert.equal((await client(env).call('POST', `/api/books/${id}/comments`, { body: 'гость' })).status, 401);
  assert.equal((await anna.cl.call('POST', `/api/books/${id}/comments`, { body: '   ' })).status, 400);
  assert.equal((await anna.cl.call('POST', `/api/books/${id}/comments`, { body: 'я'.repeat(1001) })).status, 400);
  const c1 = await anna.cl.call('POST', `/api/books/${id}/comments`, { body: 'Отличная книга!\n\n\n\nСпасибо' });
  assert.equal(c1.status, 201);
  assert.equal(c1.data.comment.body, 'Отличная книга!\n\nСпасибо', 'лишние пустые строки убраны');
  assert.equal(c1.data.total, 1);
  const c2 = await boris.cl.call('POST', `/api/books/${id}/comments`, { body: 'Согласен', parent: c1.data.comment.id });
  assert.equal(c2.data.comment.replyTo.handle, 'anna');
  assert.equal((await boris.cl.call('POST', `/api/books/${id}/comments`, { body: 'x', parent: 'нет-такого' })).status, 400);

  // Гость читает; новые сверху
  const list = await client(env).call('GET', `/api/books/${id}/comments`);
  assert.deepEqual(list.data.comments.map((m) => m.body), ['Согласен', 'Отличная книга!\n\nСпасибо']);
  assert.equal(list.data.total, 2);
  assert.equal(list.data.comments[0].canDelete, undefined);
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).data.book.comments, 2);

  // Уведомления: владельцу — о комментариях, Анне — об ответе
  const st = await owner.cl.call('GET', '/api/portal/status');
  assert.equal(st.data.user.unread, 2);
  const notes = await owner.cl.call('GET', '/api/me/notes');
  assert.deepEqual(notes.data.notes.map((n) => [n.kind, n.actor.handle, n.book.title]), [['comment', 'boris', 'Обсуждаемая книга'], ['comment', 'anna', 'Обсуждаемая книга']]);
  ok(await owner.cl.call('POST', '/api/me/notes/seen', {}));
  assert.equal((await owner.cl.call('GET', '/api/portal/status')).data.user.unread, 0);
  const an = (await anna.cl.call('GET', '/api/me/notes')).data;
  assert.equal(an.notes[0].kind, 'reply');
  assert.equal(an.notes[0].info, 'Согласен');
  assert.equal(an.unread, 1);
  assert.equal((await client(env).call('GET', '/api/me/notes')).status, 401);

  // Удаление: чужой не может, автор и владелец книги — могут
  assert.equal((await boris.cl.call('DELETE', `/api/comments/${c1.data.comment.id}`)).status, 404);
  ok(await owner.cl.call('DELETE', `/api/comments/${c2.data.comment.id}`));
  ok(await anna.cl.call('DELETE', `/api/comments/${c1.data.comment.id}`));
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).data.book.comments, 0);
  assert.equal((await anna.cl.call('GET', '/api/me/notes')).data.notes.length, 0, 'уведомление об удалённом ответе убрано');

  // К личной книге комментариев нет
  const priv = (await upload(owner.cl, 'Личная', { visibility: 'private' })).data.book.id;
  assert.equal((await owner.cl.call('POST', `/api/books/${priv}/comments`, { body: 'себе' })).status, 404);
  assert.equal((await anna.cl.call('GET', `/api/books/${priv}/comments`)).status, 404);
});

test('комментарии: страницы, частота, жалобы скрывают', async () => {
  const env = newEnv();
  const owner = await user(env, 'owner');
  const id = (await upload(owner.cl, 'Книга')).data.book.id;
  // 25 комментариев напрямую в базу — проверяем листание
  const ins = env.DB.raw.prepare('INSERT INTO comments (id, book_id, user_id, body, created) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 25; i++) ins.run('cmt' + String(i).padStart(5, '0'), id, owner.id, 'Комментарий ' + i, 1000 + i);
  const p1 = (await client(env).call('GET', `/api/books/${id}/comments`)).data;
  assert.equal(p1.comments.length, 20);
  assert.equal(p1.comments[0].body, 'Комментарий 24');
  const p2 = (await client(env).call('GET', `/api/books/${id}/comments?before=${p1.next}`)).data;
  assert.deepEqual([p2.comments.length, p2.next, p2.comments.at(-1).body], [5, null, 'Комментарий 0']);

  // Не больше 6 комментариев в минуту
  const spam = await user(env, 'spammer');
  for (let i = 0; i < 6; i++) assert.equal((await spam.cl.call('POST', `/api/books/${id}/comments`, { body: 'спам ' + i })).status, 201);
  assert.equal((await spam.cl.call('POST', `/api/books/${id}/comments`, { body: 'ещё' })).status, 429);
  const total = (await client(env).call('GET', `/api/books/${id}`)).data.book.comments;
  assert.equal(total, 6);

  // Три жалобы от разных людей скрывают комментарий
  const target = (await client(env).call('GET', `/api/books/${id}/comments`)).data.comments[0];
  assert.equal((await spam.cl.call('POST', `/api/comments/${target.id}/report`, { reason: 'spam' })).status, 400, 'на свой — нельзя');
  assert.equal((await client(env).call('POST', `/api/comments/${target.id}/report`, { reason: 'spam' })).status, 401);
  for (const h of ['r_one', 'r_two', 'r_three']) {
    const r = await user(env, h);
    ok(await r.cl.call('POST', `/api/comments/${target.id}/report`, { reason: 'spam' }));
    ok(await r.cl.call('POST', `/api/comments/${target.id}/report`, { reason: 'spam' }), 'повтор не считается');
  }
  const after = (await client(env).call('GET', `/api/books/${id}/comments`)).data;
  assert.ok(!after.comments.some((m) => m.id === target.id));
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).data.book.comments, 5);

  // Модератор видит его в очереди и возвращает
  grant(env, owner.id);
  const q = (await owner.cl.call('GET', '/api/admin/queue')).data;
  assert.equal(q.comments[0].id, target.id);
  assert.equal(q.comments[0].reports, 3);
  ok(await owner.cl.call('POST', `/api/admin/comments/${target.id}`, { action: 'restore' }));
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).data.book.comments, 6);
  assert.equal((await owner.cl.call('GET', '/api/admin/queue')).data.comments.length, 0);
  ok(await owner.cl.call('POST', `/api/admin/comments/${target.id}`, { action: 'remove' }));
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).data.book.comments, 5);
});

test('подписки: счётчик, лента, одно уведомление', async () => {
  const env = newEnv();
  const a = await user(env, 'author_a');
  const b = await user(env, 'author_b');
  const fan = await user(env, 'fan');
  await upload(a.cl, 'Книга А');
  await upload(b.cl, 'Книга Б');
  assert.equal((await client(env).call('POST', '/api/users/author_a/follow', { on: true })).status, 401);
  assert.equal((await fan.cl.call('POST', '/api/users/fan/follow', { on: true })).status, 400, 'на себя нельзя');
  assert.equal((await fan.cl.call('POST', '/api/users/nobody_here/follow', { on: true })).status, 404);
  assert.deepEqual((await fan.cl.call('POST', '/api/users/author_a/follow', { on: true })).data, { following: true, followers: 1 });
  assert.equal((await fan.cl.call('POST', '/api/users/author_a/follow', { on: true })).data.followers, 1, 'повтор не считается');
  const prof = (await fan.cl.call('GET', '/api/users/author_a')).data;
  assert.deepEqual([prof.following, prof.stats.followers], [true, 1]);
  assert.equal((await client(env).call('GET', '/api/users/author_a')).data.following, false);

  const feed = await fan.cl.call('GET', '/api/books?sort=feed');
  assert.deepEqual(feed.data.books.map((x) => x.title), ['Книга А']);
  assert.equal((await client(env).call('GET', '/api/books?sort=feed')).status, 401);
  assert.deepEqual((await fan.cl.call('GET', '/api/me/following')).data.users.map((u) => u.handle), ['author_a']);

  await fan.cl.call('POST', '/api/users/author_a/follow', { on: false });
  await fan.cl.call('POST', '/api/users/author_a/follow', { on: true });
  const notes = (await a.cl.call('GET', '/api/me/notes')).data.notes;
  assert.deepEqual(notes.map((n) => n.kind), ['follow'], 'одно уведомление, а не два');
  // Удаление профиля подписчика уменьшает счётчик
  ok(await fan.cl.call('DELETE', '/api/me'));
  assert.equal((await client(env).call('GET', '/api/users/author_a')).data.stats.followers, 0);
  assert.equal((await a.cl.call('GET', '/api/me/notes')).data.notes.length, 0);
});

test('каталог: жанр, язык, тренды, подборка, случайная книга', async () => {
  const env = newEnv();
  const a = await user(env, 'lib');
  const ids = {};
  ids.old = (await upload(a.cl, 'Старая популярная', { genre: 'classics' })).data.book.id;
  ids.hot = (await upload(a.cl, 'Горячая новинка', { genre: 'fantasy' })).data.book.id;
  ids.en = (await upload(a.cl, 'English book', { genre: 'fantasy', lang: 'en' })).data.book.id;
  ids.bad = (await upload(a.cl, 'Без жанра', { genre: 'выдуманный' })).data.book.id;
  const g = await client(env).call('GET', '/api/books?genre=fantasy');
  assert.deepEqual(g.data.books.map((b) => b.title).sort(), ['English book', 'Горячая новинка']);
  assert.equal((await client(env).call('GET', `/api/books/${ids.bad}`)).data.book.genre, '', 'неизвестный жанр не сохраняется');
  assert.deepEqual((await client(env).call('GET', '/api/books?lang=en')).data.books.map((b) => b.title), ['English book']);
  assert.equal((await client(env).call('GET', '/api/books?genre=fantasy&lang=ru&q=' + encodeURIComponent('горяч'))).data.books.length, 1);
  // Длинный запрос: шаблон поиска укладывается в предел базы (50 байт)
  const long = await client(env).call('GET', '/api/books?q=' + encodeURIComponent('Горячая новинка ' + 'очень длинный запрос '.repeat(3)).slice(0, 700));
  assert.equal(long.status, 200);

  // Тренды: старая книга с давними лайками уступает книге со свежими
  const raw = env.DB.raw;
  const t = Math.floor(Date.now() / 1000);
  raw.prepare('UPDATE library SET added = ?').run(t - 30 * 86400);
  for (let i = 0; i < 5; i++) raw.prepare('INSERT INTO likes (user_id, book_id, created) VALUES (?, ?, ?)').run('old' + i, ids.old, t - 20 * 86400);
  raw.prepare('UPDATE books SET likes = 5 WHERE id = ?').run(ids.old);
  const fan = await user(env, 'fan');
  ok(await fan.cl.call('POST', `/api/books/${ids.hot}/like`, { on: true }));
  ok(await fan.cl.call('POST', `/api/books/${ids.en}/comments`, { body: 'nice' }));
  assert.deepEqual((await client(env).call('GET', '/api/books?sort=trend')).data.books.map((b) => b.title), ['Горячая новинка', 'English book']);
  assert.equal((await client(env).call('GET', '/api/books?sort=top')).data.books[0].title, 'Старая популярная');

  // Подборка: только модератор, книга попадает на первую страницу
  assert.equal((await fan.cl.call('POST', `/api/admin/books/${ids.old}`, { action: 'feature' })).status, 403);
  grant(env, fan.id, 2);
  ok(await fan.cl.call('POST', `/api/admin/books/${ids.old}`, { action: 'feature' }));
  const first = (await client(env).call('GET', '/api/books')).data;
  assert.deepEqual(first.featured.map((b) => b.title), ['Старая популярная']);
  assert.equal(first.books.find((b) => b.id === ids.old).featured, true);
  assert.equal((await client(env).call('GET', '/api/books?offset=30')).data.featured, undefined);
  assert.deepEqual((await a.cl.call('GET', '/api/me/notes')).data.notes.map((n) => n.kind), ['featured', 'comment']);
  ok(await fan.cl.call('POST', `/api/admin/books/${ids.old}`, { action: 'unfeature' }));
  assert.equal((await client(env).call('GET', '/api/books')).data.featured.length, 0);

  // Случайная книга и «ещё от автора»
  const rnd = await client(env).call('GET', '/api/books/random?lang=en');
  assert.equal(rnd.data.id, ids.en);
  assert.ok(Object.values(ids).includes((await client(env).call('GET', '/api/books/random')).data.id));
  assert.equal((await client(env).call('GET', `/api/books/${ids.hot}`)).data.more.length, 3);
  assert.equal((await client(newEnv()).call('GET', '/api/books/random')).status, 404);
});

test('панель: права — гость 401, обычный профиль 403, модератор без настроек', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  const mod = await user(env, 'helper');
  const plain = await user(env, 'reader');
  grant(env, admin.id, 1);
  grant(env, mod.id, 2);
  const id = (await upload(plain.cl, 'Книга')).data.book.id;
  const sid = env.DB.raw.prepare('SELECT substr(id, 1, 16) AS s FROM sessions WHERE user_id = ?').get(plain.id).s;
  const routes = [
    ['GET', '/api/admin/overview'], ['GET', '/api/admin/queue'], ['GET', '/api/admin/books'], ['POST', `/api/admin/books/${id}`, { action: 'hide' }],
    ['GET', '/api/admin/comments'], ['POST', '/api/admin/comments/abcdef123', { action: 'remove' }], ['GET', '/api/admin/users'],
    ['GET', `/api/admin/users/${plain.id}`], ['POST', `/api/admin/users/${plain.id}`, { action: 'ban' }], ['GET', '/api/admin/sessions'],
    ['DELETE', `/api/admin/sessions/${sid}`], ['GET', '/api/admin/blocks'], ['POST', '/api/admin/blocks', { ip: 'a'.repeat(24) }],
    ['DELETE', `/api/admin/blocks/${'a'.repeat(24)}`], ['GET', '/api/admin/log'], ['PUT', '/api/admin/settings', { signups: false }],
    ['POST', '/api/admin/maintenance', { action: 'cleanup' }],
  ];
  for (const [m, p, b] of routes) {
    assert.equal((await client(env).call(m, p, b)).status, 401, `гость ${m} ${p}`);
    assert.equal((await plain.cl.call(m, p, b)).status, 403, `обычный ${m} ${p}`);
  }
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 1, 'ничего не изменилось');
  // Модератор: контент и люди — да; настройки, роли, квоты, удаление профилей, обслуживание — нет
  assert.equal((await mod.cl.call('GET', '/api/admin/overview')).data.role, 'mod');
  for (const [m, p, b] of [['PUT', '/api/admin/settings', { signups: false }], ['POST', '/api/admin/maintenance', { action: 'recount' }],
    ['POST', `/api/admin/users/${plain.id}`, { action: 'role', role: 'mod' }], ['POST', `/api/admin/users/${plain.id}`, { action: 'quota', mb: 500 }],
    ['POST', `/api/admin/users/${plain.id}`, { action: 'delete' }], ['POST', `/api/admin/users/${admin.id}`, { action: 'ban' }],
    ['POST', `/api/admin/users/${admin.id}`, { action: 'logout' }], ['POST', `/api/admin/users/${mod.id}`, { action: 'ban' }]]) {
    assert.equal((await mod.cl.call(m, p, b)).status, 403, `модератор ${m} ${p} ${JSON.stringify(b)}`);
  }
  // Администратор не может разжаловать или заблокировать себя и другого администратора
  const admin2 = await user(env, 'boss2');
  grant(env, admin2.id, 1);
  for (const body of [{ action: 'role', role: 'user' }, { action: 'ban' }, { action: 'delete' }]) {
    assert.equal((await admin.cl.call('POST', `/api/admin/users/${admin.id}`, body)).status, 403);
    assert.equal((await admin.cl.call('POST', `/api/admin/users/${admin2.id}`, body)).status, 403);
  }
  assert.equal((await admin.cl.call('GET', '/api/me')).data.user.role, 'admin');
  assert.equal((await mod.cl.call('GET', '/api/me')).data.user.role, 'mod');
  assert.equal((await plain.cl.call('GET', '/api/me')).data.user.role, 'user');
});

test('панель: обзор, люди, блокировка профиля, роли, квота, удаление', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  grant(env, admin.id);
  const troll = await user(env, 'troll', 'Тролль', { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1', 'CF-IPCountry': 'MD' } });
  const good = await user(env, 'good');
  const bookId = (await upload(troll.cl, 'Книга тролля')).data.book.id;
  const goodBook = (await upload(good.cl, 'Хорошая книга')).data.book.id;
  ok(await troll.cl.call('POST', `/api/books/${goodBook}/comments`, { body: 'первый' }));
  await client(env).call('GET', `/api/books/${goodBook}/content`);

  const ov = (await admin.cl.call('GET', '/api/admin/overview')).data;
  assert.deepEqual([ov.users.total, ov.users.d1, ov.books.total, ov.books.pub, ov.comments.total, ov.sessions], [3, 3, 2, 2, 1, 3]);
  const today = ov.series.at(-1);
  assert.deepEqual([today.reg, today.pub, today.cmt, today.dl], [3, 2, 1, 1]);
  assert.ok(today.req > 5 && today.uv >= 1, JSON.stringify(today));
  assert.equal(ov.series.length, 14);
  assert.equal(ov.storage.cap, 400 * 1024 * 1024);
  assert.ok(ov.storage.used > 0);

  // Список людей: поиск и карточка с сессией (устройство, страна, хэш адреса)
  const found = (await admin.cl.call('GET', '/api/admin/users?q=trol')).data.items;
  assert.deepEqual(found.map((u) => [u.handle, u.books, u.sessions]), [['troll', 1, 1]]);
  assert.equal((await admin.cl.call('GET', '/api/admin/users?filter=staff')).data.items[0].handle, 'boss');
  for (const q of ['тролль', 'ТРОЛЛЬ', 'Трол', '@troll']) assert.equal((await admin.cl.call('GET', '/api/admin/users?q=' + encodeURIComponent(q))).data.items[0]?.handle, 'troll', q);
  assert.equal((await admin.cl.call('GET', '/api/admin/comments?q=' + encodeURIComponent('ПЕРВЫЙ'))).data.items.length, 1);
  assert.equal((await admin.cl.call('GET', '/api/admin/users?q=' + encodeURIComponent("%' OR 1=1 --"))).data.items.length, 0);
  const card = (await admin.cl.call('GET', `/api/admin/users/${troll.id}`)).data;
  assert.deepEqual([card.sessions[0].device, card.sessions[0].country, card.counts.comments, card.books[0].title, card.passkeys.length], ['iPhone · Safari', 'MD', 1, 'Книга тролля', 1]);
  assert.match(card.sessions[0].ip, /^[0-9a-f]{24}$/);
  assert.ok(card.log.some((l) => l.kind === 'signup') && card.log.some((l) => l.kind === 'publish'));
  assert.equal(JSON.stringify(card).includes('jwk'), false, 'ключи наружу не отдаются');

  // Блокировка: нельзя публиковать, комментировать, лайкать, править профиль; книги и комментарии скрыты; облако читается
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'ban', days: 7, reason: 'Спам' }));
  const me = (await troll.cl.call('GET', '/api/me')).data.user;
  assert.ok(me.banned > Date.now() / 1000 + 6 * 86400);
  assert.equal(me.banReason, 'Спам');
  for (const [m, p, b] of [['POST', `/api/books/${goodBook}/comments`, { body: 'ещё' }], ['POST', `/api/books/${goodBook}/like`, { on: true }], ['PATCH', '/api/me', { name: 'Другой' }],
    ['PATCH', `/api/books/${bookId}`, { title: 'Новое' }], ['POST', '/api/users/good/follow', { on: true }], ['POST', `/api/books/${goodBook}/report`, { reason: 'spam' }]]) {
    const r = await troll.cl.call(m, p, b);
    assert.deepEqual([r.status, r.data.error], [403, 'banned'], `${m} ${p}`);
  }
  assert.equal((await upload(troll.cl, 'Ещё одна')).data.error, 'banned');
  assert.deepEqual((await client(env).call('GET', '/api/books')).data.books.map((b) => b.title), ['Хорошая книга']);
  assert.equal((await client(env).call('GET', `/api/books/${bookId}`)).status, 404);
  assert.equal((await client(env).call('GET', `/api/books/${bookId}/content`)).status, 404);
  assert.equal((await client(env).call('GET', '/api/users/troll')).data.books.length, 0);
  assert.equal((await client(env).call('GET', `/api/books/${goodBook}/comments`)).data.comments.length, 0);
  assert.equal((await troll.cl.call('GET', '/api/me/library')).data.books.length, 1, 'своё облако доступно');
  assert.equal((await troll.cl.call('GET', `/api/books/${bookId}/content`)).status, 200);
  assert.equal((await troll.cl.call('GET', '/api/me/notes')).data.notes[0].kind, 'banned');
  assert.equal((await admin.cl.call('GET', '/api/admin/users?filter=banned')).data.items.length, 1);
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'unban' }));
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 2);

  // Отключение комментариев
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'mute', days: 1 }));
  assert.equal((await troll.cl.call('POST', `/api/books/${goodBook}/comments`, { body: 'молчу' })).data.error, 'muted');
  ok(await troll.cl.call('POST', `/api/books/${goodBook}/like`, { on: true }), 'остальное работает');
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'unmute' }));

  // Заметка и личная квота
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'note', note: 'Следить' }));
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'quota', mb: 300 }));
  assert.equal((await troll.cl.call('GET', '/api/me')).data.user.quota, 300 * 1024 * 1024);
  assert.equal((await admin.cl.call('GET', `/api/admin/users/${troll.id}`)).data.user.note, 'Следить');
  assert.equal(JSON.stringify((await client(env).call('GET', '/api/users/troll')).data).includes('Следить'), false);

  // Роль модератора: выдать, проверить, снять
  ok(await admin.cl.call('POST', `/api/admin/users/${good.id}`, { action: 'role', role: 'mod' }));
  assert.equal((await good.cl.call('GET', '/api/admin/queue')).status, 200);
  ok(await good.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'ban', days: 0 }));
  assert.equal((await admin.cl.call('GET', `/api/admin/users/${troll.id}`)).data.user.banned, 4102444800, 'бессрочно');
  ok(await admin.cl.call('POST', `/api/admin/users/${good.id}`, { action: 'role', role: 'user' }));
  assert.equal((await good.cl.call('GET', '/api/admin/queue')).status, 403);

  // Завершение сессий и удаление профиля
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'logout' }));
  assert.equal((await troll.cl.call('GET', '/api/me')).status, 401);
  ok(await admin.cl.call('POST', `/api/admin/users/${troll.id}`, { action: 'delete' }));
  assert.equal((await client(env).call('GET', '/api/users/troll')).status, 404);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM books WHERE owner = ?').get(troll.id).n, 0);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM comments WHERE user_id = ?').get(troll.id).n, 0);
  assert.equal((await client(env).call('GET', `/api/books/${goodBook}`)).data.book.likes, 0);
  assert.equal((await client(env).call('GET', `/api/books/${goodBook}`)).data.book.comments, 0);

  // Журнал: действия модераторов с именами
  const log = (await admin.cl.call('GET', '/api/admin/log?group=mod')).data.items;
  const kinds = log.map((l) => l.kind);
  for (const k of ['mod.ban', 'mod.unban', 'mod.mute', 'mod.role', 'mod.quota', 'mod.logout', 'mod.delete']) assert.ok(kinds.includes(k), k);
  assert.ok(log.every((l) => l.actor === 'boss' || l.actor === 'good'));
  assert.equal(log.find((l) => l.kind === 'mod.ban' && l.actor === 'boss').info, '7d: Спам');
  assert.ok((await admin.cl.call('GET', '/api/admin/log?group=auth')).data.items.some((l) => l.kind === 'signup'));
});

test('панель: сессии, блокировка адреса, выход из одной сессии', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  grant(env, admin.id);
  const ip = nextIp();
  const bad = await user(env, 'bad_one', 'bad', { ip });
  const twin = await user(env, 'bad_two', 'twin', { ip });
  const list = (await admin.cl.call('GET', '/api/admin/sessions')).data.items;
  assert.equal(list.length, 3);
  assert.equal(list.filter((s) => s.current).length, 1);
  const ses = list.find((s) => s.user.handle === 'bad_one');
  assert.equal((await admin.cl.call('GET', `/api/admin/sessions?ip=${ses.ip}`)).data.items.length, 2);
  // Карточка показывает другой профиль с того же адреса
  assert.deepEqual((await admin.cl.call('GET', `/api/admin/users/${bad.id}`)).data.sameAddress.map((u) => u.handle), ['bad_two']);
  assert.deepEqual((await admin.cl.call('GET', `/api/admin/users?ip=${ses.ip}`)).data.items.map((u) => u.handle).sort(), ['bad_one', 'bad_two']);

  // Блокировка адреса: любые изменения и вход с него — отказ; чтение работает
  const own = list.find((s) => s.current).ip;
  assert.equal((await admin.cl.call('POST', '/api/admin/blocks', { ip: own })).data.error, 'own_address');
  assert.equal((await admin.cl.call('POST', '/api/admin/blocks', { ip: 'не-хэш' })).status, 400);
  ok(await admin.cl.call('POST', '/api/admin/blocks', { ip: ses.ip, days: 1, reason: 'Боты' }));
  assert.equal((await upload(bad.cl, 'Книга')).data.error, 'blocked');
  assert.equal((await twin.cl.call('PATCH', '/api/me', { name: 'x' })).data.error, 'blocked');
  assert.equal((await client(env, ip).call('POST', '/api/auth/options', { mode: 'register', name: 'Новый', handle: 'newbie' })).data.error, 'blocked');
  assert.equal((await login(client(env, ip), bad.auth)).data.error, 'blocked');
  assert.equal((await client(env, ip).call('GET', '/api/books')).status, 200);
  ok(await bad.cl.call('POST', '/api/auth/logout', {}), 'выйти можно');
  const blocks = (await admin.cl.call('GET', '/api/admin/blocks')).data.items;
  assert.deepEqual([blocks.length, blocks[0].reason, blocks[0].by, blocks[0].profiles], [1, 'Боты', 'boss', 1]);
  ok(await admin.cl.call('DELETE', `/api/admin/blocks/${ses.ip}`));
  assert.equal((await twin.cl.call('PATCH', '/api/me', { name: 'Близнец' })).status, 200);

  // Выход из одной сессии; из своей текущей — нельзя
  const mine = list.find((s) => s.current);
  assert.equal((await admin.cl.call('DELETE', `/api/admin/sessions/${mine.sid}`)).status, 400);
  const tw = (await admin.cl.call('GET', '/api/admin/sessions')).data.items.find((s) => s.user.handle === 'bad_two');
  ok(await admin.cl.call('DELETE', `/api/admin/sessions/${tw.sid}`));
  assert.equal((await twin.cl.call('GET', '/api/me')).status, 401);
  assert.equal((await admin.cl.call('DELETE', `/api/admin/sessions/${tw.sid}`)).status, 404);
});

test('настройки сайта: регистрация, проверка публикаций, комментарии, только чтение, объявление, квота', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  grant(env, admin.id);
  const reader = await user(env, 'reader');
  const set = async (b) => ok(await admin.cl.call('PUT', '/api/admin/settings', b));
  assert.equal((await admin.cl.call('PUT', '/api/admin/settings', { publishing: 'как-нибудь' })).status, 400);

  // Объявление и квота по умолчанию
  await set({ notice: 'Работы на сервере в субботу', quotaMb: 20 });
  const first = (await client(env).call('GET', '/api/books')).data;
  assert.equal(first.site.notice.text, 'Работы на сервере в субботу');
  assert.ok(first.site.notice.id > 0);
  assert.equal((await reader.cl.call('GET', '/api/me')).data.user.quota, 20 * 1024 * 1024);
  await set({ notice: '', quotaMb: 0 });
  assert.equal((await client(env).call('GET', '/api/books')).data.site.notice, null);

  // Публикации с проверкой: книга ждёт, видна автору и модератору, после одобрения — всем
  await set({ publishing: 'review' });
  const up = await upload(reader.cl, 'На проверку');
  assert.equal(up.data.book.status, 'pending');
  const id = up.data.book.id;
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 0);
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await reader.cl.call('GET', `/api/books/${id}`)).data.book.status, 'pending');
  const q = (await admin.cl.call('GET', '/api/admin/queue')).data.books;
  assert.deepEqual(q.map((b) => [b.title, b.status]), [['На проверку', 'pending']]);
  ok(await admin.cl.call('POST', `/api/admin/books/${id}`, { action: 'restore' }));
  assert.equal((await client(env).call('GET', '/api/books')).data.books.length, 1);
  assert.equal((await reader.cl.call('GET', '/api/me/notes')).data.notes[0].kind, 'approved');
  // Личная книга, которую делают общей, тоже идёт на проверку; книги модератора — сразу в каталог
  const priv = (await upload(reader.cl, 'Личная', { visibility: 'private' })).data.book;
  assert.equal(priv.status, 'ok');
  assert.equal((await reader.cl.call('PATCH', `/api/books/${priv.id}`, { visibility: 'public' })).data.book.status, 'pending');
  assert.equal((await upload(admin.cl, 'От модератора')).data.book.status, 'ok');
  // Личную книгу модератор видит в панели (название, размер), но открыть её текст не может
  await reader.cl.call('PATCH', `/api/books/${priv.id}`, { visibility: 'private' });
  assert.equal((await admin.cl.call('GET', `/api/admin/books?filter=private`)).data.items[0].title, 'Личная');
  assert.equal((await admin.cl.call('GET', `/api/books/${priv.id}`)).data.book.title, 'Личная');
  assert.equal((await admin.cl.call('GET', `/api/books/${priv.id}/content`)).status, 404);
  assert.equal((await reader.cl.call('GET', `/api/books/${priv.id}/content`)).status, 200);
  // Скрыть вручную
  ok(await admin.cl.call('POST', `/api/admin/books/${id}`, { action: 'hide' }));
  assert.equal((await client(env).call('GET', `/api/books/${id}`)).status, 404);

  // Публикации закрыты: личное облако работает, общий каталог — нет
  await set({ publishing: 'closed' });
  assert.equal((await upload(reader.cl, 'Не пройдёт')).data.error, 'publishing_closed');
  assert.equal((await upload(reader.cl, 'В облако', { visibility: 'private' })).status, 201);
  await set({ publishing: 'open' });

  // Комментарии выключены
  const bid = (await upload(reader.cl, 'Открытая')).data.book.id;
  await set({ comments: false });
  assert.equal((await reader.cl.call('POST', `/api/books/${bid}/comments`, { body: 'привет' })).data.error, 'comments_closed');
  assert.equal((await client(env).call('GET', `/api/books/${bid}/comments`)).data.open, false);
  assert.equal((await admin.cl.call('POST', `/api/books/${bid}/comments`, { body: 'от модератора' })).status, 201);
  await set({ comments: true });

  // Регистрация закрыта; общий потолок в час
  await set({ signups: false });
  assert.equal((await client(env).call('POST', '/api/auth/options', { mode: 'register', name: 'Н', handle: 'newcomer' })).data.error, 'signups_closed');
  assert.equal((await login(client(env), reader.auth)).status, 200, 'вход работает');
  await set({ signups: true, signupCap: 2 });
  await user(env, 'one_more');
  await user(env, 'two_more');
  assert.equal((await client(env).call('POST', '/api/auth/options', { mode: 'register', name: 'Н', handle: 'three_more' })).data.error, 'signups_closed');
  await set({ signupCap: 0 });

  // Только чтение: изменения — отказ, вход и панель работают
  await set({ readonly: true });
  assert.deepEqual([(await reader.cl.call('POST', `/api/books/${bid}/like`, { on: true })).status, (await reader.cl.call('PUT', '/api/me/progress', { items: [] })).data.error], [503, 'readonly']);
  assert.equal((await client(env).call('GET', '/api/books')).data.site.readonly, true);
  assert.equal((await login(client(env), reader.auth)).status, 200);
  assert.equal((await admin.cl.call('POST', `/api/books/${bid}/like`, { on: true })).status, 200);
  await set({ readonly: false });
  ok(await reader.cl.call('POST', `/api/books/${bid}/like`, { on: true }));

  const log = (await admin.cl.call('GET', '/api/admin/log?group=mod')).data.items.filter((l) => l.kind === 'mod.settings');
  assert.ok(log.some((l) => l.info === 'readonly=true') && log.some((l) => l.info.includes('publishing=review')));
});

test('обслуживание: уборка журнала, пересчёт счётчиков, свод посетителей', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  grant(env, admin.id);
  const id = (await upload(admin.cl, 'Книга')).data.book.id;
  const raw = env.DB.raw;
  const t = Math.floor(Date.now() / 1000), today = Math.floor(t / 86400);
  raw.prepare("INSERT INTO log (t, kind) VALUES (?, 'login')").run(t - 31 * 86400);
  raw.prepare("INSERT INTO visits (day, ip) VALUES (?, 'a'), (?, 'b'), (?, 'c'), (?, 'old')").run(today - 1, today - 1, today, today - 40);
  raw.prepare('UPDATE users SET storage = 5 WHERE id = ?').run(admin.id);
  raw.prepare('UPDATE books SET likes = 9, comments = 9 WHERE id = ?').run(id);
  ok(await admin.cl.call('POST', '/api/admin/maintenance', { action: 'cleanup' }));
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM log WHERE t < ?').get(t - 30 * 86400).n, 0);
  // Хэши за последние 31 день остаются (для «людей за неделю и месяц»), старые сводятся в число за день
  assert.equal(raw.prepare("SELECT n FROM daily WHERE day = ? AND k = 'uv'").get(today - 40).n, 1);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM visits WHERE day < ?').get(today - 31).n, 0);
  assert.ok(raw.prepare('SELECT COUNT(*) AS n FROM visits').get().n >= 3);
  ok(await admin.cl.call('POST', '/api/admin/maintenance', { action: 'recount' }));
  const b = (await admin.cl.call('GET', `/api/books/${id}`)).data.book;
  assert.deepEqual([b.likes, b.comments], [0, 0]);
  assert.ok((await admin.cl.call('GET', '/api/me')).data.user.storage > 5);
  const ov = (await admin.cl.call('GET', '/api/admin/overview')).data;
  assert.equal(ov.series.at(-2).uv, 2);
});

test('старая база обновляется сама: новые столбцы и таблицы', async () => {
  const DB = createD1();
  // Таблицы версии 1.5 — без новых столбцов
  DB.raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '📚', color INTEGER NOT NULL DEFAULT 0, is_admin INTEGER NOT NULL DEFAULT 0, storage INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE books (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '', words INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL, chunks INTEGER NOT NULL, visibility TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', downloads INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE reports (book_id TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, PRIMARY KEY (book_id, reporter));
    INSERT INTO users (id, handle, name, is_admin, created) VALUES ('olduser000000001', 'veteran', 'Ветеран', 1, 1700000000);
    INSERT INTO books (id, owner, title, size, chunks, visibility, search, created, updated) VALUES ('oldbook0001', 'olduser000000001', 'Старая книга', 10, 0, 'public', 'старая книга', 1700000000, 1700000000);
  `);
  const env = { DB, ASSETS: { fetch: async () => new Response('a') } };
  const list = await client(env).call('GET', '/api/books');
  assert.deepEqual(list.data.books.map((b) => [b.title, b.genre, b.comments]), [['Старая книга', '', 0]]);
  const cols = (tbl) => DB.raw.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
  assert.ok(cols('users').includes('banned') && cols('sessions').includes('last_seen') && cols('books').includes('featured') && cols('reports').includes('ip'));
  assert.equal(DB.raw.prepare("SELECT v FROM meta WHERE k = 'schema_v'").get().v, '1');
  // Обновление, оборванное посередине (часть столбцов уже есть), доделывается
  const half = createD1();
  half.raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '📚', color INTEGER NOT NULL DEFAULT 0, is_admin INTEGER NOT NULL DEFAULT 0, storage INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, banned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, last_seen INTEGER NOT NULL DEFAULT 0);
  `);
  const env2 = { DB: half, ASSETS: { fetch: async () => new Response('a') } };
  assert.equal((await client(env2).call('GET', '/api/books')).status, 200);
  const cols2 = half.raw.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert.ok(cols2.includes('quota_mb') && cols2.includes('followers') && cols2.filter((n) => n === 'banned').length === 1);
  assert.equal((await user(env2, 'after_half')).user.handle, 'after_half');
  // Новый профиль на обновлённой базе работает целиком
  const u = await user(env, 'newbie');
  assert.equal((await u.cl.call('POST', '/api/books/oldbook0001/comments', { body: 'Привет из новой версии' })).status, 201);
  assert.equal((await u.cl.call('POST', '/api/users/veteran/follow', { on: true })).data.followers, 1);
});

test('посетители: раз в сутки с устройства, люди за день, неделю и месяц, доли устройств', async () => {
  const env = newEnv();
  const admin = await user(env, 'boss');
  grant(env, admin.id);
  const hi = (ip, body) => client(env, ip).call('POST', '/api/hello', body);
  assert.equal((await hi('1.1.1.1', { first: true, app: true, os: 'ios', lang: 'ru' })).status, 200);
  await hi('1.1.1.2', { first: true, app: false, os: 'android', lang: 'uk' });
  await hi('1.1.1.3', { first: false, app: false, os: 'desktop', lang: 'en' });
  await hi('1.1.1.3', { first: false, app: false, os: 'desktop', lang: 'en' });
  assert.equal((await hi('1.1.1.4', { os: 'чайник', lang: 'xx', first: 'yes' })).status, 200, 'мусор не ломает');
  // Чужой сайт без заголовка — отказ
  assert.equal((await client(env).call('POST', '/api/hello', {}, { 'X-Fixa': '' })).status, 403);
  const raw = env.DB.raw, today = Math.floor(Date.now() / 86400000);
  raw.prepare("INSERT INTO visits (day, ip) VALUES (?, 'w1'), (?, 'w2'), (?, 'm1')").run(today - 3, today - 5, today - 20);
  const ov = (await admin.cl.call('GET', '/api/admin/overview')).data;
  // Сегодня: 4 адреса + админ; неделя: + w1, w2; месяц: + m1
  const todayN = ov.people.today;
  assert.ok(todayN >= 5, 'сегодня: ' + todayN);
  assert.equal(ov.people.week, todayN + 2);
  assert.equal(ov.people.month, todayN + 3);
  assert.equal(ov.series.at(-1).uv, todayN, 'график — те же люди');
  assert.equal(ov.series.at(-4).uv, 1);
  assert.deepEqual([ov.mix.hello, ov.mix.new, ov.mix.app, ov.mix.os_ios, ov.mix.os_android, ov.mix.os_desktop, ov.mix.lg_ru, ov.mix.lg_uk, ov.mix.lg_en], [5, 2, 1, 1, 1, 2, 1, 1, 2]);
  assert.equal(ov.mix['os_чайник'], undefined);
  // Не чаще 5 раз в сутки с адреса
  for (let i = 0; i < 6; i++) await hi('9.9.9.9', { os: 'ios' });
  assert.equal((await admin.cl.call('GET', '/api/admin/overview')).data.mix.hello, 10);
  // В режиме «только чтение» визиты всё равно считаются
  await admin.cl.call('PUT', '/api/admin/settings', { readonly: true });
  assert.equal((await hi('2.2.2.2', { os: 'ios' })).status, 200);
});
