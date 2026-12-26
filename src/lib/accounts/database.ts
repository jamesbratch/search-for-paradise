/** The part of Cloudflare's D1Database used here. The app's own types don't include Cloudflare's. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database {
  prepare(sql: string): Statement;
  /** All or nothing. */
  batch(statements: Statement[]): Promise<unknown[]>;
}
