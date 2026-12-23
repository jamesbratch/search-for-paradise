// What the leg cards learn about each leg from /api/timetable, shared with the map.
// Only the cards ask (once each is on screen); the map reads what has arrived and
// never starts a request of its own.

import type { Timetable } from "@/lib/timetable/types";

export type LegInfo = {
  /**
   * "none": 12Go has no timetable for the leg. "unavailable": it couldn't be had
   * right now (blocked, timeout, error, or our own API failed).
   */
  status: "ok" | "none" | "unavailable";
  timetable: Timetable | null;
  /** 12Go's slugs, when the server knows them (resolved, never guessed). */
  slugs: { from: string | null; to: string | null };
};

export const NO_LEG_INFO: LegInfo = { status: "none", timetable: null, slugs: { from: null, to: null } };
const UNAVAILABLE: LegInfo = { ...NO_LEG_INFO, status: "unavailable" };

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
      .then((body: Partial<LegInfo> | null): LegInfo => {
        if (!body) return UNAVAILABLE;
        const timetable = body.timetable ?? null;
        const status = timetable ? "ok" : body.status === "none" ? "none" : "unavailable";
        return {
          status,
          timetable,
          slugs: { from: body.slugs?.from ?? null, to: body.slugs?.to ?? null },
        };
      })
      .catch(() => UNAVAILABLE)
      .then((info) => {
        loaded = new Map(loaded).set(key, info);
        listeners.forEach((listener) => listener());
        // Unavailable is about now: a card shown later (another visit to the trip
        // screen) may ask again. The server's own cache and block gate still apply.
        if (info.status === "unavailable") requests.delete(key);
        return info;
      });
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
