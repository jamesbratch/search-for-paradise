// What the leg cards learn about each leg from /api/timetable, shared with the map.
// Only the cards ask (once each is on screen); the map reads what has arrived and
// never starts a request of its own.

import type { Timetable } from "@/lib/timetable/types";

export type LegInfo = {
  timetable: Timetable | null;
  /** 12Go's slugs, when the server knows them (resolved, never guessed). */
  slugs: { from: string | null; to: string | null };
};

export const NO_LEG_INFO: LegInfo = { timetable: null, slugs: { from: null, to: null } };

export const legKey = (fromId: string, toId: string) => `${fromId}>${toId}`;

/** One request per leg per page load, shared by every card showing that leg. */
const requests = new Map<string, Promise<LegInfo>>();

/** Answers that have arrived. Replaced (never changed) so React sees each update. */
let loaded: ReadonlyMap<string, LegInfo> = new Map();
const listeners = new Set<() => void>();

export function loadLeg(fromId: string, toId: string): Promise<LegInfo> {
  const key = legKey(fromId, toId);
  let request = requests.get(key);
  if (!request) {
    const query = new URLSearchParams({ from: fromId, to: toId });
    request = fetch(`/api/timetable?${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: Partial<LegInfo> | null) => ({
        timetable: body?.timetable ?? null,
        slugs: { from: body?.slugs?.from ?? null, to: body?.slugs?.to ?? null },
      }))
      .catch(() => NO_LEG_INFO)
      .then((info) => {
        loaded = new Map(loaded).set(key, info);
        listeners.forEach((listener) => listener());
        return info;
      });
    // A failed request may be retried on the next page load, not straight away.
    requests.set(key, request);
  }
  return request;
}

/** For useSyncExternalStore. */
export function subscribeLegInfo(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const loadedLegInfo = () => loaded;

const NOTHING_LOADED: ReadonlyMap<string, LegInfo> = new Map();
export const noLegInfoOnServer = () => NOTHING_LOADED;

/** Tests only. */
export function resetLegInfo() {
  requests.clear();
  loaded = new Map();
}
