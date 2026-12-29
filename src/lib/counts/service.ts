// SERVER ONLY. One number per event and day, in the database.

import type { Database } from "../accounts/database";
import type { CountedEvent } from "./events";

export type Totals = Partial<Record<CountedEvent, number>>;

/** Days are in UTC. */
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export function createCounts({ db, now = () => new Date() }: { db: Database; now?: () => Date }) {
  return {
    async add(event: CountedEvent): Promise<void> {
      await db
        .prepare("INSERT INTO daily_counts (day, event, count) VALUES (?, ?, 1) ON CONFLICT (day, event) DO UPDATE SET count = count + 1")
        .bind(dayOf(now()), event)
        .run();
    },

    /** The last `days` days, latest first, back to the first with a count; and the totals of all time. */
    async read(days: number): Promise<{ days: { day: string; totals: Totals }[]; all: Totals }> {
      const today = now();
      const list = Array.from({ length: days }, (_, i) => dayOf(new Date(today.getTime() - i * 86_400_000)));
      const [recent, sums] = await Promise.all([
        db.prepare("SELECT day, event, count FROM daily_counts WHERE day >= ?").bind(list.at(-1)).all<{ day: string; event: CountedEvent; count: number }>(),
        db.prepare("SELECT event, sum(count) AS count, min(day) AS since FROM daily_counts GROUP BY event").all<{ event: CountedEvent; count: number; since: string }>(),
      ]);
      const since = sums.results.map((s) => s.since).sort()[0] ?? list[0];
      const byDay = new Map<string, Totals>();
      for (const { day, event, count } of recent.results) byDay.set(day, { ...byDay.get(day), [event]: count });
      return {
        days: list.filter((day) => day >= since).map((day) => ({ day, totals: byDay.get(day) ?? {} })),
        all: Object.fromEntries(sums.results.map((s) => [s.event, s.count])),
      };
    },
  };
}

export type Counts = ReturnType<typeof createCounts>;

/** For routes that have done their own job: a count that fails is only logged. */
export async function countQuietly(counts: Counts | null | undefined, event: CountedEvent): Promise<void> {
  try {
    await counts?.add(event);
  } catch (error) {
    console.error(`[counts] ${event}: ${error instanceof Error ? error.name : "error"}`);
  }
}
