// SERVER ONLY. Everything that talks to 12Go, sharing one block gate and one store.

import type { Place } from "../types";
import { createMemoryStore, type Store } from "../store";
import { createBlockGate } from "./block-gate";
import { createNameStore, type NameEntry } from "./name-store";
import { createTimetableService, type TimetableOutcome } from "./service";

export type LegTimetable = {
  outcome: TimetableOutcome;
  /** 12Go's slugs for both places, when they are known. */
  slugs: { from: string | null; to: string | null };
};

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
  const names = createNameStore({ entries, gate, persist, store });
  const { getTimetable } = createTimetableService({ names, gate, store });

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
  };
}
