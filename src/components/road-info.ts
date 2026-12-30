// Road distances and drive times, from /api/road, shared by the cards and the credit under
// the route. Only the card of a leg with a road asks.

import type { RoadInfo } from "@/lib/leg-transport";

export const legKey = (fromId: string, toId: string) => `${fromId}>${toId}`;

const requests = new Map<string, Promise<void>>();
/** Answers that have arrived. Replaced (never changed) so React sees each update. */
let loaded: ReadonlyMap<string, RoadInfo> = new Map();
const listeners = new Set<() => void>();

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** One request per leg per page load. Without an answer nothing is kept, and the card goes without. */
export function loadRoad(fromId: string, toId: string): Promise<void> {
  const key = legKey(fromId, toId);
  let request = requests.get(key);
  if (!request) {
    request = fetch(`/api/road?${new URLSearchParams({ from: fromId, to: toId })}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { road?: Partial<RoadInfo> | null } | null) => {
        const { distanceKm, driveTimeMin } = body?.road ?? {};
        if (!positive(distanceKm)) return;
        loaded = new Map(loaded).set(key, { distanceKm, ...(positive(driveTimeMin) && { driveTimeMin }) });
        listeners.forEach((listener) => listener());
      })
      .catch(() => {});
    requests.set(key, request);
  }
  return request;
}

/** For useSyncExternalStore. */
export function subscribeRoadInfo(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const loadedRoadInfo = () => loaded;

const NOTHING_LOADED: ReadonlyMap<string, RoadInfo> = new Map();
export const noRoadInfoOnServer = () => NOTHING_LOADED;

/** Tests only. */
export function resetRoadInfo() {
  requests.clear();
  loaded = new Map();
}
