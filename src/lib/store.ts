/**
 * Values kept until a time. In `npm run dev` they live in this process's memory; on
 * Cloudflare the same code keeps them in a Durable Object (worker/sql-store.ts), so
 * every server sees them and a restart keeps them. Values must be plain JSON.
 */
export interface Store {
  get<T>(key: string, now: number): T | undefined;
  set(key: string, value: unknown, expires: number): void;
}

/** For values that never expire. */
export const FOREVER = Number.MAX_SAFE_INTEGER;

export function createMemoryStore(maxEntries = 10_000): Store {
  const entries = new Map<string, { value: unknown; expires: number }>();
  return {
    get<T>(key: string, now: number) {
      const hit = entries.get(key);
      return hit && hit.expires > now ? (hit.value as T) : undefined;
    },
    set(key, value, expires) {
      // A Map keeps insertion order, so the first key is the oldest.
      entries.delete(key);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
      entries.set(key, { value, expires });
    },
  };
}
