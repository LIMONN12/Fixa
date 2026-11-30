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
  'CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, user_id TEXT, size INTEGER NOT NULL, chunks INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS transfer_blobs (tid TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (tid, idx))',
];

const ready = new WeakMap();

export function ensureSchema(db) {
  let p = ready.get(db);
  if (!p) {
    p = db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; });
    ready.set(db, p);
  }
  return p;
}
