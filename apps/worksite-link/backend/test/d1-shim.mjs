// A small stand-in for Cloudflare D1 backed by Node's built-in SQLite, so
// the API can be tested with `node --test` and no Cloudflare account.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const migrations = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

class Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.db, this.sql, values.map((v) => (v === undefined ? null : v))); }
  #plain(row) { return row ? { ...row } : null; }
  async first() { return this.#plain(this.db.prepare(this.sql).get(...this.values)); }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values).map((r) => ({ ...r })) }; }
  async run() {
    const statement = this.db.prepare(this.sql);
    if (/\bRETURNING\b/i.test(this.sql)) {
      const results = statement.all(...this.values).map((r) => ({ ...r }));
      return { results, meta: { changes: results.length } };
    }
    const info = statement.run(...this.values);
    return { results: [], meta: { changes: Number(info.changes) } };
  }
}

export function createD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join(migrations, file), "utf8"));
  }
  return {
    prepare: (sql) => new Statement(db, sql),
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(/^\s*SELECT/i.test(s.sql) ? await s.all() : await s.run());
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    raw: db,
  };
}
