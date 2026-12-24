import type { Store } from "../src/lib/store";

/** A Store in a Durable Object's own database. Reads and writes are synchronous there. */
export function createSqlStore(sql: SqlStorage): Store & { deleteExpired(now: number): void } {
  sql.exec("CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
  return {
    get<T>(key: string, now: number) {
      const [row] = sql
        .exec<{ value: string }>("SELECT value FROM entries WHERE key = ? AND expires > ?", key, now)
        .toArray();
      return row && (JSON.parse(row.value) as T);
    },
    set(key, value, expires) {
      sql.exec("INSERT OR REPLACE INTO entries (key, value, expires) VALUES (?, ?, ?)", key, JSON.stringify(value), expires);
    },
    deleteExpired(now) {
      sql.exec("DELETE FROM entries WHERE expires <= ?", now);
    },
  };
}
