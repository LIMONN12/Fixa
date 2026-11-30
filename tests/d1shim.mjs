// Мини-эмуляция Cloudflare D1 поверх встроенного node:sqlite — для тестов и локального сервера
import { DatabaseSync } from 'node:sqlite';

export function createD1(path = ':memory:') {
  const db = new DatabaseSync(path);
  const conv = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v instanceof ArrayBuffer ? new Uint8Array(v) : v);
  const fix = (row) => {
    if (!row) return row;
    const out = { ...row };
    for (const k in out) if (out[k] instanceof Uint8Array) out[k] = out[k].buffer.slice(out[k].byteOffset, out[k].byteOffset + out[k].byteLength);
    return out;
  };
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...p) { return new Stmt(this.sql, p.map(conv)); }
    async first(col) { const r = fix(db.prepare(this.sql).get(...this.params)) ?? null; return col ? r?.[col] ?? null : r; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map(fix), success: true, meta: {} }; }
    async run() {
      const st = db.prepare(this.sql);
      if (/\bRETURNING\b/i.test(this.sql) || /^\s*(SELECT|WITH)\b/i.test(this.sql)) { const rows = st.all(...this.params).map(fix); return { success: true, results: rows, meta: { changes: rows.length } }; }
      const r = st.run(...this.params);
      return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    }
  }
  return {
    prepare: (sql) => new Stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try { const res = []; for (const s of list) res.push(await s.run()); db.exec('COMMIT'); return res; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async exec(sql) { db.exec(sql); return { count: 1 }; },
    raw: db,
  };
}
