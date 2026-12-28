// SERVER ONLY. Works through the places without a 12Go name, one per run: Cloudflare
// runs it every 15 minutes inside the 12Go Durable Object (worker/index.ts), so it
// shares the block gate and the names with the live app.

import { FOREVER, type Store } from "../store";
import type { BlockGate } from "./block-gate";
import {
  type CoveragePlace,
  type CoverageStatus,
  type Lookup,
  type Neighbour,
  neighboursOf,
  type Priority,
  sameNamePlaces,
  statusOf,
} from "./coverage";
import { isStale, MAX_AGE_DAYS, type NameEntry, type NameStore } from "./name-store";
import { lookUpByPair, MAX_CANDIDATES, nameCandidates } from "./names.mjs";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Between two requests for the same place, as the build script does. */
export const PAUSE_MS = 30_000;
/**
 * Enough for two unknown names and then all six neighbours. At 60 s each plus the
 * pauses a run stays under 12 minutes: a cron run may last 15.
 */
export const MAX_REQUESTS = 8;
/** After a timeout or error: a day, doubling each time in a row, at most 30 days. */
export const failedWaitMs = (failures: number) => Math.min(DAY_MS * 2 ** (failures - 1), MAX_AGE_DAYS * DAY_MS);
/** Failures in a row, whatever the place, that mean 12Go itself is struggling. */
export const FAILURES_BEFORE_REST = 3;
/** Then no lookups for an hour, doubling with each further failure, at most a day. */
export const restMs = (inARow: number) => Math.min(HOUR_MS * 2 ** (inARow - FAILURES_BEFORE_REST), DAY_MS);
const RECENT = 20;

/** `at` and `failures` in a row are this resolver's own; the file has neither. */
type StoredLookup = Lookup & { at: number; failures: number };
type State = { failuresInARow: number; restUntil: number; lastRun: string | null; recent: string[] };

/** First to last. */
export const TIERS = [
  "asked for by hand",
  "traveller places never tried",
  "no route from neighbours",
  "timed out",
  "other places never tried",
  "older than 30 days",
] as const;

function tierOf(status: CoverageStatus, traveller: boolean, stale: boolean): number | null {
  if (status === "never_tried") return traveller ? 1 : 4;
  if (status === "no_route_from_neighbours") return 2;
  if (status === "timed_out") return 3;
  return stale ? 5 : null;
}

export class GateClosed extends Error {}

export function createResolver({
  places,
  entries,
  lookups,
  names,
  gate,
  store,
  recheck = new Set(),
  priority = new Map(),
  now = Date.now,
  fetchFn = (...args) => fetch(...args),
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (line) => console.info(line),
}: {
  places: readonly CoveragePlace[];
  /** The committed names, for which places a person has reviewed. */
  entries: ReadonlyMap<string, NameEntry>;
  /** data/12go-lookups.json. Its places are due at once, in their tier's order. */
  lookups: ReadonlyMap<string, Lookup>;
  names: NameStore;
  gate: BlockGate;
  store: Store;
  /** Reviewed places to ask about again, before all others (RECHECK). */
  recheck?: ReadonlySet<string>;
  /** Other places to look up first (PRIORITY). */
  priority?: ReadonlyMap<string, Priority>;
  now?: () => number;
  fetchFn?: typeof fetch;
  pause?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
}) {
  const sameName = sameNamePlaces(places, entries);
  let running = false;

  const isoDate = () => new Date(now()).toISOString().slice(0, 10);
  const own = (id: string) => store.get<StoredLookup>(`lookup:${id}`, now());
  const lookupOf = (id: string): Lookup | undefined => own(id) ?? lookups.get(id);
  const readState = (): State =>
    store.get<State>("resolver", now()) ?? { failuresInARow: 0, restUntil: 0, lastRun: null, recent: [] };

  function isWaiting(id: string) {
    const last = own(id);
    if (!last || last.at < (priority.get(id)?.since ?? 0)) return false;
    const wait = last.outcome === "failed" ? failedWaitMs(last.failures) : MAX_AGE_DAYS * DAY_MS;
    return now() < last.at + wait;
  }

  /** Every place's entry, read once: looking for neighbours needs them over and over. */
  function snapshot() {
    const known = new Map(places.map(({ place }) => [place.id, names.get(place.id)]));
    return (id: string) => known.get(id);
  }

  /** Every place that could be asked about now, first one first. */
  function queue(entryOf: (id: string) => NameEntry | undefined) {
    return places
      .flatMap((item) => {
        const { id } = item.place;
        const entry = entryOf(id);
        if (sameName.has(id) || isWaiting(id)) return [];
        if (entry?.source === "reviewed") return recheck.has(id) ? [{ ...item, tier: 0, checked: "" }] : [];
        const status = statusOf(entry, lookupOf(id));
        const usual = tierOf(status, item.traveller, entry !== undefined && isStale(entry, now()));
        const tier = priority.has(id) && !entry?.slug ? 0 : usual;
        return tier === null ? [] : [{ ...item, tier, checked: tier === 5 ? entry!.verifiedAt : "" }];
      })
      .sort(
        (a, b) =>
          a.tier - b.tier ||
          Number(priority.get(b.place.id)?.first ?? false) - Number(priority.get(a.place.id)?.first ?? false) ||
          a.checked.localeCompare(b.checked) ||
          Number(b.traveller) - Number(a.traveller) ||
          b.hotels - a.hotels,
      );
  }

  /** The first in the queue that has somewhere to be asked from. */
  function next() {
    const entryOf = snapshot();
    for (const item of queue(entryOf)) {
      const neighbours = neighboursOf(item.place, places, entryOf, priority.get(item.place.id)?.askFrom);
      if (neighbours.length) return { ...item, neighbours };
    }
    return null;
  }

  /** The current name first (12Go's own may differ from ours), then the usual spellings. */
  const candidatesFor = (item: CoveragePlace) =>
    [...new Set([names.get(item.place.id)?.timetableName ?? "", ...nameCandidates(item.place)])]
      .filter(Boolean)
      .slice(0, MAX_CANDIDATES);

  async function lookUp(item: CoveragePlace & { neighbours: Neighbour[] }) {
    const { place, neighbours } = item;
    const started = now();
    let requests = 0;
    const result = await lookUpByPair({
      place,
      neighbours,
      candidates: candidatesFor(item),
      fetchFn,
      maxNeighbours: neighbours.length,
      maxRequests: MAX_REQUESTS,
      beforeRequest: async () => {
        if (requests > 0) await pause(PAUSE_MS);
        // A visitor's request may have been blocked meanwhile.
        if (!gate.isOpen()) throw new GateClosed();
        requests++;
      },
    }).catch((error: unknown) => {
      if (error instanceof GateClosed) return { status: "gate_closed" as const };
      throw error;
    });

    const state = readState();
    let said: string;
    const keep = (outcome: Lookup["outcome"], failures: number, detail?: string) =>
      store.set(
        `lookup:${place.id}`,
        { placeId: place.id, outcome, date: isoDate(), ...(detail ? { detail } : {}), at: now(), failures } satisfies StoredLookup,
        FOREVER,
      );
    if (result.status === "gate_closed") {
      said = "stopped: 12Go blocked another request meanwhile";
    } else if (result.status === "blocked") {
      gate.block(result.reason);
      said = `blocked (${result.reason})`;
    } else if (result.status === "error") {
      const detail =
        result.httpStatus === null ? `${result.reason}, no HTTP status` : `${result.reason}, HTTP ${result.httpStatus}`;
      keep("failed", (own(place.id)?.failures ?? 0) + 1, detail);
      state.failuresInARow++;
      if (state.failuresInARow >= FAILURES_BEFORE_REST) state.restUntil = now() + restMs(state.failuresInARow);
      said = `failed (${detail})`;
    } else {
      gate.answered();
      state.failuresInARow = 0;
      if (result.status === "ok") {
        names.record(place.id, result);
        store.set(`lookup:${place.id}`, null, 0);
        said = `ok, ${result.timetableName} → ${result.slug}, from ${result.via}`;
      } else {
        if (result.status === "not_found") names.record(place.id, null);
        keep(result.status, 0);
        said = result.status === "not_found" ? "not found" : "no route from its neighbours";
      }
    }
    const seconds = Math.round((now() - started) / 1000);
    const line = `${place.id} (${place.name}): ${said}; ${requests} requests, ${seconds} s`;
    log(`[12go-resolver] ${line}`);
    state.lastRun = new Date(now()).toISOString();
    state.recent = [`${state.lastRun} ${line}`, ...state.recent].slice(0, RECENT);
    store.set("resolver", state, FOREVER);
  }

  return {
    /** Looks up one place at most. Safe to call at any time. */
    async runOnce(): Promise<void> {
      if (running || !gate.isOpen() || now() < readState().restUntil) return;
      const item = next();
      if (!item) return;
      running = true;
      try {
        await lookUp(item);
      } finally {
        running = false;
      }
    },

    /** Slugs confirmed while running, in the form of data/12go-names-learned.json. */
    learnedNames: (): NameEntry[] =>
      places
        .flatMap(({ place }) => names.get(place.id) ?? [])
        .filter((entry) => entry.status === "ok" && entry.slug && entry.source === "runtime")
        .sort((a, b) => a.placeId.localeCompare(b.placeId)),

    /** Lookups without a slug, in the form of data/12go-lookups.json. */
    lookups: (): Lookup[] =>
      places
        .flatMap(({ place }) => {
          const last = lookupOf(place.id);
          if (!last || names.slugOf(place.id)) return [];
          const { placeId, outcome, date, detail } = last;
          return [{ placeId, outcome, date, ...(detail ? { detail } : {}) }];
        })
        .sort((a, b) => a.placeId.localeCompare(b.placeId)),

    progress() {
      const entryOf = snapshot();
      const count = (items: readonly CoveragePlace[]) => {
        const counts: Partial<Record<CoverageStatus, number>> = {};
        for (const { place } of items) {
          const status = statusOf(entryOf(place.id), lookupOf(place.id));
          counts[status] = (counts[status] ?? 0) + 1;
        }
        return { total: items.length, ...counts };
      };
      const due = queue(entryOf);
      const canAsk = due.filter(({ place }) => neighboursOf(place, places, entryOf, priority.get(place.id)?.askFrom).length > 0);
      const { restUntil, lastRun, recent } = readState();
      const time = (ms: number | null) => (ms !== null && ms > now() ? new Date(ms).toISOString() : null);
      return {
        travellerPlaces: count(places.filter((p) => p.traveller)),
        allPlaces: count(places),
        waitingInLine: Object.fromEntries(TIERS.map((name, i) => [name, canAsk.filter((d) => d.tier === i).length])),
        next: canAsk.slice(0, 5).map(({ place }) => `${place.id} (${place.name})`),
        noConfirmedPlaceInCountry: due.length - canAsk.length,
        needReviewByHand: places.filter((p) => sameName.has(p.place.id) && !entryOf(p.place.id)?.slug).map((p) => `${p.place.id} (${p.place.name})`),
        blockedBy12GoUntil: time(gate.blockedUntil()),
        restingAfterFailuresUntil: time(restUntil),
        lastRun,
        recent,
      };
    },
  };
}
