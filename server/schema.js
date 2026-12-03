// Схема базы портала (Cloudflare D1). Таблицы создаются сами при первом запросе.
// Каждая команда — в одну строку: так их принимает D1.
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '📚', color INTEGER NOT NULL DEFAULT 0, is_admin INTEGER NOT NULL DEFAULT 0, storage INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS credentials (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, alg INTEGER NOT NULL, jwk TEXT NOT NULL, sign_count INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, last_used INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS credentials_user ON credentials(user_id)',
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
  "CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, challenge TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '', words INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL, chunks INTEGER NOT NULL, visibility TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', downloads INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS books_new ON books(visibility, status, created)',
  'CREATE INDEX IF NOT EXISTS books_top ON books(visibility, status, likes)',
  'CREATE INDEX IF NOT EXISTS books_owner ON books(owner, created)',
  'CREATE TABLE IF NOT EXISTS blobs (book_id TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (book_id, idx))',
  'CREATE TABLE IF NOT EXISTS likes (user_id TEXT NOT NULL, book_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, book_id))',
  'CREATE INDEX IF NOT EXISTS likes_book ON likes(book_id)',
  'CREATE TABLE IF NOT EXISTS reports (book_id TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT \'\', created INTEGER NOT NULL, PRIMARY KEY (book_id, reporter))',
  'CREATE TABLE IF NOT EXISTS library (user_id TEXT NOT NULL, book_id TEXT NOT NULL, added INTEGER NOT NULL, PRIMARY KEY (user_id, book_id))',
  'CREATE INDEX IF NOT EXISTS library_book ON library(book_id)',
  'CREATE TABLE IF NOT EXISTS progress (user_id TEXT NOT NULL, book_id TEXT NOT NULL, pos TEXT NOT NULL, pct REAL NOT NULL DEFAULT 0, updated INTEGER NOT NULL, PRIMARY KEY (user_id, book_id))',
  'CREATE TABLE IF NOT EXISTS rl (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS user_stats (user_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)',
  "CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, book_id TEXT NOT NULL, user_id TEXT NOT NULL, parent TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', reports INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS comments_book ON comments(book_id, created)',
  'CREATE INDEX IF NOT EXISTS comments_user ON comments(user_id, created)',
  'CREATE INDEX IF NOT EXISTS comments_new ON comments(created)',
  'CREATE TABLE IF NOT EXISTS comment_reports (comment_id TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (comment_id, reporter))',
  'CREATE TABLE IF NOT EXISTS follows (user_id TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, target))',
  'CREATE INDEX IF NOT EXISTS follows_target ON follows(target)',
  "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '', book_id TEXT NOT NULL DEFAULT '', comment_id TEXT NOT NULL DEFAULT '', info TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS notes_user ON notes(user_id, id)',
  "CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '', target TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', info TEXT NOT NULL DEFAULT '')",
  'CREATE INDEX IF NOT EXISTS log_actor ON log(actor, id)',
  'CREATE INDEX IF NOT EXISTS log_target ON log(target, id)',
  "CREATE TABLE IF NOT EXISTS blocks (key TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, expires INTEGER NOT NULL)",
  'CREATE TABLE IF NOT EXISTS daily (day INTEGER NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k))',
  'CREATE TABLE IF NOT EXISTS visits (day INTEGER NOT NULL, ip TEXT NOT NULL, PRIMARY KEY (day, ip))',
  'CREATE INDEX IF NOT EXISTS likes_created ON likes(created)',
  'CREATE INDEX IF NOT EXISTS library_added ON library(added)',
  // Обложки: маленькая (для списков) и большая (для страницы книги и скачивания)
  'CREATE TABLE IF NOT EXISTS covers (book_id TEXT PRIMARY KEY, small BLOB NOT NULL, large BLOB NOT NULL, updated INTEGER NOT NULL)',
  // «Путь читателя»: прочтения из приложения (время — в миллисекундах; seq — номер изменения для синхронизации)
  "CREATE TABLE IF NOT EXISTS reads (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '', series TEXT NOT NULL DEFAULT '', series_no REAL NOT NULL DEFAULT 0, year INTEGER NOT NULL DEFAULT 0, words INTEGER NOT NULL DEFAULT 0, read_words INTEGER NOT NULL DEFAULT 0, read_ms INTEGER NOT NULL DEFAULT 0, started INTEGER NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 0, fav INTEGER NOT NULL DEFAULT 0, legacy INTEGER NOT NULL DEFAULT 0, comeback INTEGER NOT NULL DEFAULT 0, memory TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0)",
  'CREATE UNIQUE INDEX IF NOT EXISTS reads_book ON reads(user_id, key, n)',
  'CREATE INDEX IF NOT EXISTS reads_user_seq ON reads(user_id, seq)',
  'CREATE INDEX IF NOT EXISTS reads_seq ON reads(seq)',
  // …и итог, который видят другие: опыт, уровень, звание (считает сервер)
  "CREATE TABLE IF NOT EXISTS journey (user_id TEXT PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', updated INTEGER NOT NULL DEFAULT 0)",
  // Книги без файла (бумажные, аудио, в другом приложении): запись — JSON, время — в миллисекундах
  "CREATE TABLE IF NOT EXISTS tracks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, key TEXT NOT NULL DEFAULT '', cat TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS tracks_user_seq ON tracks(user_id, seq)',
  'CREATE INDEX IF NOT EXISTS tracks_seq ON tracks(seq)',
  'CREATE INDEX IF NOT EXISTS tracks_cat ON tracks(cat, updated)',
  // Каталог для поиска по названию: что сервер сам получил из Open Library (названия у популярного — только отсюда)
  "CREATE TABLE IF NOT EXISTS catalog (id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', year INTEGER NOT NULL DEFAULT 0, pages INTEGER NOT NULL DEFAULT 0, cover INTEGER NOT NULL DEFAULT 0, lang TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL DEFAULT 0)",
];

// Новые столбцы старых таблиц: [версия, команда]. Версия базы хранится в meta.schema_v; выполняются только
// команды новее неё. «Столбец уже есть» — не ошибка (так обновление переживает обрыв посередине).
const MIGRATIONS = [
  [1, "ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE users ADD COLUMN ban_reason TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE users ADD COLUMN muted INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE users ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE users ADD COLUMN note TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE users ADD COLUMN quota_mb INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE users ADD COLUMN followers INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE sessions ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE sessions ADD COLUMN ua TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE sessions ADD COLUMN country TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE sessions ADD COLUMN ip TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE books ADD COLUMN genre TEXT NOT NULL DEFAULT ''"],
  [1, "ALTER TABLE books ADD COLUMN featured INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE books ADD COLUMN comments INTEGER NOT NULL DEFAULT 0"],
  [1, "ALTER TABLE reports ADD COLUMN ip TEXT NOT NULL DEFAULT ''"],
  [1, 'CREATE INDEX IF NOT EXISTS books_featured ON books(featured)'],
  [1, 'CREATE INDEX IF NOT EXISTS sessions_seen ON sessions(last_seen)'],
  [1, 'CREATE INDEX IF NOT EXISTS sessions_ip ON sessions(ip)'],
  // 2: обложки (версия картинки для ссылок и её размер для учёта места)
  [2, 'ALTER TABLE books ADD COLUMN cover INTEGER NOT NULL DEFAULT 0'],
  [2, 'ALTER TABLE books ADD COLUMN cover_size INTEGER NOT NULL DEFAULT 0'],
  // и индексы для «Похожих книг» на странице книги
  [2, 'CREATE INDEX IF NOT EXISTS books_author ON books(author)'],
  [2, 'CREATE INDEX IF NOT EXISTS books_genre ON books(genre, likes)'],
  // 3: перенос со старого адреса больше не нужен — его таблицы удаляются
  [3, 'DROP TABLE IF EXISTS transfer_blobs'],
  [3, 'DROP TABLE IF EXISTS transfers'],
  // 4: прочтения книг без файла (1 — страницы отмечены, 2 — добавлена уже прочитанной)
  [4, 'ALTER TABLE reads ADD COLUMN kind INTEGER NOT NULL DEFAULT 0'],
  // 5: друзья — заявка в друзья это подписка с friend = 1 (как во ВКонтакте); declined — заявку отклонили
  // или из друзей убрали, а человек остался в подписчиках. Приватность профиля; findable — находят ли по нику.
  // (users.search с 2.1.1 не используется: людей ищут только по точному нику.)
  [5, 'ALTER TABLE follows ADD COLUMN friend INTEGER NOT NULL DEFAULT 0'],
  [5, 'ALTER TABLE follows ADD COLUMN declined INTEGER NOT NULL DEFAULT 0'],
  [5, "ALTER TABLE users ADD COLUMN privacy TEXT NOT NULL DEFAULT ''"],
  [5, 'ALTER TABLE users ADD COLUMN findable INTEGER NOT NULL DEFAULT 1'],
  [5, "ALTER TABLE users ADD COLUMN search TEXT NOT NULL DEFAULT ''"],
];
const VERSION = Math.max(...MIGRATIONS.map(([v]) => v));

async function migrate(db) {
  const row = await db.prepare("SELECT v FROM meta WHERE k = 'schema_v'").first();
  const cur = Number(row?.v) || 0;
  if (cur >= VERSION) return;
  const todo = MIGRATIONS.filter(([v]) => v > cur).map(([, sql]) => sql);
  const done = db.prepare("INSERT INTO meta (k, v) VALUES ('schema_v', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(String(VERSION));
  // Обычный путь — всё одной пачкой (один запрос к базе). Если часть столбцов уже есть
  // (обновление оборвалось или идёт на соседнем сервере) — доделываем по одной команде.
  try { await db.batch([...todo.map((sql) => db.prepare(sql)), done]); return; } catch {}
  for (const sql of todo) {
    try { await db.prepare(sql).run(); }
    catch (e) { if (!/duplicate column|already exists/i.test(String(e?.message || e))) throw e; }
  }
  await done.run();
}

const ready = new WeakMap();

export function ensureSchema(db) {
  let p = ready.get(db);
  if (!p) {
    p = db.batch(SCHEMA.map((s) => db.prepare(s))).then(() => migrate(db)).catch((e) => { ready.delete(db); throw e; });
    ready.set(db, p);
  }
  return p;
}
