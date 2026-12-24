import type { Store } from "./store";

/**
 * Allows `limit` calls per key in each window. It lives in this process's memory,
 * so it is a basic guard: it resets on restart and is not shared between servers.
 */
export function createRateLimiter(limit: number, windowMs: number) {
  let counts = new Map<string, number>();
  let windowEnds = 0;

  return function isAllowed(key: string, now = Date.now()): boolean {
    if (now >= windowEnds) {
      counts = new Map();
      windowEnds = now + windowMs;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}

/**
 * The same, counted in a store, for daily caps that must survive a restart. Each
 * key's window starts at its first call.
 */
export function createStoredLimiter(store: Store, name: string, limit: number, windowMs: number) {
  return function isAllowed(key: string, now = Date.now()): boolean {
    const id = `limit:${name}:${key}`;
    const { count, ends } = store.get<{ count: number; ends: number }>(id, now) ?? { count: 0, ends: now + windowMs };
    if (count >= limit) return false;
    store.set(id, { count: count + 1, ends }, ends);
    return true;
  };
}
