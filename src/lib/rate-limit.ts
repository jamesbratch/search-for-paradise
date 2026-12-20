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
