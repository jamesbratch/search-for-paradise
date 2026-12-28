// SERVER ONLY. Everything that talks to 12Go, sharing one block gate and one store.

import type { Place } from "../types";
import { createMemoryStore, type Store } from "../store";
import { createBlockGate } from "./block-gate";
import { coveragePlaces, fileLookups, PRIORITY, RECHECK } from "./coverage";
import { createNameStore, type NameEntry } from "./name-store";
import { createResolver } from "./resolver";
import { createTimetableService, type TimetableOutcome } from "./service";
import { timetableLegs } from "./warm-legs";

export type LegTimetable = {
  outcome: TimetableOutcome;
  /** 12Go's slugs for both places, when they are known. */
  slugs: { from: string | null; to: string | null };
};

/** The admin export (/api/admin/12go-names). */
export const ADMIN_VIEWS = ["names", "lookups", "progress"] as const;
export type AdminView = (typeof ADMIN_VIEWS)[number];

export function createTwelveGo({
  entries,
  persist,
  store = createMemoryStore(),
}: {
  entries: ReadonlyMap<string, NameEntry>;
  persist?: (entry: NameEntry) => void;
  store?: Store;
}) {
  const gate = createBlockGate({ store });
  const names = createNameStore({ entries, gate, persist, store, recheck: RECHECK });
  const { getTimetable, warm } = createTimetableService({ names, gate, store });
  const resolver = createResolver({ places: coveragePlaces, entries, lookups: fileLookups, names, gate, store, recheck: RECHECK, priority: PRIORITY });

  return {
    /**
     * The leg's timetable. A place without a resolved 12Go name is then looked up in
     * the background (12Go can take over a minute), so a later visit can link straight
     * to the route.
     */
    async timetable(from: Place, to: Place): Promise<LegTimetable> {
      const outcome = await getTimetable(from, to);
      // After the leg, which may already have taught us both slugs.
      names.ensure(from);
      names.ensure(to);
      return { outcome, slugs: { from: names.slugOf(from.id), to: names.slugOf(to.id) } };
    },
    resolveNext: () => resolver.runOnce(),
    /** Keeps popular legs' timetables ready, those between places whose 12Go names are known. */
    warmTimetables: () => warm(timetableLegs().filter(({ from, to }) => names.slugOf(from.id) && names.slugOf(to.id))),
    /** JSON text, laid out as the files in data/ are, so an export can replace one. */
    adminExport(view: AdminView): string {
      const data = view === "names" ? resolver.learnedNames() : view === "lookups" ? resolver.lookups() : resolver.progress();
      return `${JSON.stringify(data, null, 2)}\n`;
    },
  };
}
