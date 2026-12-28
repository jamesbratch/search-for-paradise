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
 * key's window starts at its first call. `hasRoom` says what the next call would get,
 * without counting it.
 */
export function createStoredLimiter(store: Store, name: string, limit: number, windowMs: number) {
  const idOf = (key: string) => `limit:${name}:${key}`;
  const read = (key: string, now: number) =>
    store.get<{ count: number; ends: number }>(idOf(key), now) ?? { count: 0, ends: now + windowMs };

  function isAllowed(key: string, now = Date.now()): boolean {
    const { count, ends } = read(key, now);
    if (count >= limit) return false;
    store.set(idOf(key), { count: count + 1, ends }, ends);
    return true;
  }
  return Object.assign(isAllowed, {
    hasRoom: (key: string, now = Date.now()) => read(key, now).count < limit,
    /** Takes back one call. At none, the key is forgotten. */
    giveBack(key: string, now = Date.now()) {
      const { count, ends } = read(key, now);
      if (count > 0) store.set(idOf(key), { count: count - 1, ends }, count > 1 ? ends : now);
    },
  });
}
