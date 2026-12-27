// SERVER ONLY. Road distances and drive times from openrouteservice (HeiGIT, on
// OpenStreetMap data). The key goes in the Authorization header, never in a URL, a log
// line or an answer to the browser; logs carry HTTP status codes, and what the cron run
// stored, never a visitor's successful lookup. Only two places' coordinates are sent. Without ORS_API_KEY nothing is ever asked.
//
//   POST https://api.heigit.org/openrouteservice/v2/directions/driving-car/json
//        (api.openrouteservice.org, in older examples, is switched off)

import { z } from "zod";
import type { RoadInfo } from "../leg-transport";
import { createStoredLimiter } from "../rate-limit";
import { createMemoryStore, FOREVER, type Store } from "../store";
import type { Place } from "../types";
import { isPlausibleDrive } from "./speed";

const URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json";
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/**
 * Half of the free plan's 40 a minute and 2,000 a day: our windows and theirs don't start
 * together, so two of ours can fall within one of theirs.
 */
export const CALLS_PER_MINUTE = 20;
export const CALLS_PER_DAY = 1000;
/** Kept for good, and still used while this old, but asked about once more. */
export const RECHECK_MS = 90 * DAY_MS;
/** After an error about one leg. */
export const RETRY_MS = 10 * MINUTE_MS;
/** After a refusal that is about us, not the leg: too many requests, or the key. */
export const BACKOFF_MS = 60 * MINUTE_MS;
const TIMEOUT_MS = 10_000;
/** Lookups in one cron run: at most 480 a day, leaving over half the daily cap to visitors. */
export const WARM_PER_RUN = 5;
/** Until a cron run asks again about a leg that failed. */
export const WARM_RETRY_MS = DAY_MS;
/** How far from a place's point its nearest road may be: beach places sit off the road. */
const SNAP_METRES = 5000;
/** openrouteservice's codes for "no road there", an answer worth keeping. */
const NO_ROUTE = [2009, 2010, 2016];

const answerSchema = z.object({
  routes: z.array(z.object({ summary: z.object({ distance: z.number().positive(), duration: z.number().positive() }) })).min(1),
});
const problemSchema = z.object({ error: z.object({ code: z.number() }) });

/** Null: openrouteservice knows no road between them. */
type Stored = { road: { metres: number; seconds: number } | null; checkedAt: number };
type Point = Pick<Place, "id" | "lat" | "lng" | "countryCode">;
type PointLeg = { from: Point; to: Point };
/** How far the cron runs are through a list of legs, known by its checksum. */
type Progress = { list: number; next: number; failed: { id: string; after: number }[] };

/** One for both directions. */
const legId = ({ from, to }: PointLeg) => (from.id < to.id ? `${from.id}>${to.id}` : `${to.id}>${from.id}`);

/** Places whose pin has moved, and how often: answers stored for the old pin are no longer used. */
const MOVED_PINS: Record<string, number> = {
  "agoda-19476": 1, // Banaue
  "agoda-716194": 1, // Bromo
  "agoda-512968": 1, // Samosir
};
const roadKey = (id: string) =>
  `road:${id.split(">").map((place) => (MOVED_PINS[place] ? `${place}#${MOVED_PINS[place]}` : place)).join(">")}`;

/** Differs, all but surely, when a leg is added, removed or moved. */
function checksum(ids: string[]) {
  let sum = 0;
  for (const id of ids) for (let i = 0; i < id.length; i++) sum = (Math.imul(sum, 31) + id.charCodeAt(i)) | 0;
  return sum;
}

/**
 * To the kilometre and to 5 minutes: it is a rough guide. A time that is too fast for the
 * country's roads stays stored but is left out: never adjusted, only shown or not.
 */
const roadInfo = ({ road }: Stored, leg: PointLeg): RoadInfo | null =>
  road && {
    distanceKm: Math.max(1, Math.round(road.metres / 1000)),
    ...(isPlausibleDrive(leg, road) && { driveTimeMin: Math.max(5, Math.round(road.seconds / 300) * 5) }),
  };

export function createRoadService({
  env = process.env as { ORS_API_KEY?: string },
  fetchFn = fetch,
  now = Date.now,
  log = (line: string) => console.warn(line),
  info = (line: string) => console.info(line),
  store = createMemoryStore(),
}: {
  env?: { ORS_API_KEY?: string };
  fetchFn?: typeof fetch;
  now?: () => number;
  /** Failures. */
  log?: (line: string) => void;
  /** What the cron run did. */
  info?: (line: string) => void;
  /** `road:`: answers. `road-retry:`: legs to leave for now. `road-pause`: all of them. `road-warm`: Progress. */
  store?: Store;
} = {}) {
  const inFlight = new Map<string, Promise<Stored | null>>();
  const minuteAllowed = createStoredLimiter(store, "ors-minute", CALLS_PER_MINUTE, MINUTE_MS);
  const dayAllowed = createStoredLimiter(store, "ors-day", CALLS_PER_DAY, DAY_MS);

  /** Null when it couldn't be asked, or didn't answer. */
  async function send(key: string, id: string, from: Point, to: Point): Promise<Stored | null> {
    const start = now();
    if (store.get("road-pause", start) || store.get(`road-retry:${id}`, start)) return null;
    if (!minuteAllowed("all", start) || !dayAllowed("all", start)) return null;
    const failed = (what: string) => {
      log(`[roads] ${id}: ${what}`);
      store.set(`road-retry:${id}`, true, now() + RETRY_MS);
      return null;
    };
    const keep = (road: Stored["road"]): Stored => {
      const answer = { road, checkedAt: now() };
      store.set(roadKey(id), answer, FOREVER);
      return answer;
    };
    try {
      const response = await fetchFn(URL, {
        method: "POST",
        headers: { Authorization: key, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          coordinates: [from, to].map((p) => [p.lng, p.lat]),
          radiuses: [SNAP_METRES, SNAP_METRES],
          // Only legs a road goes all the way on are asked for: no short cut by sea.
          options: { avoid_features: ["ferries"] },
          instructions: false,
          geometry: false,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const answer = answerSchema.safeParse(body);
        if (!answer.success) return failed("unexpected answer");
        const { distance, duration } = answer.data.routes[0].summary;
        return keep({ metres: distance, seconds: duration });
      }
      const problem = problemSchema.safeParse(body);
      if (response.status === 404 && problem.success && NO_ROUTE.includes(problem.data.error.code)) return keep(null);
      if ([401, 403, 429].includes(response.status)) store.set("road-pause", true, now() + BACKOFF_MS);
      return failed(`HTTP ${response.status}`);
    } catch (error) {
      return failed(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network error");
    }
  }

  /** Asks about a leg, once for everyone asking at the same time. */
  function ask(key: string, leg: PointLeg): Promise<Stored | null> {
    const id = legId(leg);
    let request = inFlight.get(id);
    if (!request) {
      const [a, b] = leg.from.id < leg.to.id ? [leg.from, leg.to] : [leg.to, leg.from];
      request = send(key, id, a, b).finally(() => inFlight.delete(id));
      inFlight.set(id, request);
    }
    return request;
  }

  /**
   * The road between two places, looked up once for both directions; null when there is
   * none to show. The caller asks only for legs with a road all the way (isRoadLeg).
   */
  async function getRoad(from: Point, to: Point): Promise<RoadInfo | null> {
    const key = env.ORS_API_KEY;
    const known = store.get<Stored>(roadKey(legId({ from, to })), now());
    if (known && (!key || now() - known.checkedAt < RECHECK_MS)) return roadInfo(known, { from, to });
    if (!key) return null;
    const request = ask(key, { from, to });
    // An old answer is shown at once, and stays if the new one can't be had.
    if (known) return roadInfo(known, { from, to });
    const answer = await request;
    return answer && roadInfo(answer, { from, to });
  }

  /**
   * The cron run: looks up the next WARM_PER_RUN legs without an answer, one after the
   * other, in the order given (road legs only: roadLegs). Under the same caps as visits,
   * and stops when they or a refusal leave nothing to ask with. A leg that fails is asked
   * about again a day later. Once every leg has an answer it asks nothing.
   */
  async function warm(legs: readonly PointLeg[]): Promise<void> {
    const key = env.ORS_API_KEY;
    if (!key) return;
    const ids = legs.map(legId);
    const list = checksum(ids);
    const saved = store.get<Progress>("road-warm", now());
    let { next, failed } = saved?.list === list ? saved : { next: 0, failed: [] };
    const isStored = (id: string) => store.get(roadKey(id), now()) !== undefined;

    let asked = 0;
    let stored = 0;
    /** False when nothing can be asked for now. */
    const lookUp = async (index: number) => {
      const id = ids[index];
      const answer = await ask(key, legs[index]);
      const refused = store.get("road-pause", now()) !== undefined;
      // Neither an answer nor an error of its own: a cap was reached.
      if (!answer && (refused || !store.get(`road-retry:${id}`, now()))) return false;
      asked++;
      failed = failed.filter((f) => f.id !== id);
      if (answer) {
        stored++;
        const road = roadInfo(answer, legs[index]);
        info(`[roads] warm-up: ${id} stored, ${road ? `${road.distanceKm} km, ${road.driveTimeMin ? `${road.driveTimeMin} min` : "time hidden: too fast"}` : "no road found"}`);
      } else failed = [...failed, { id, after: now() + WARM_RETRY_MS }];
      return true;
    };

    let canAsk = true;
    for (const { id, after } of failed) {
      if (!canAsk || asked >= WARM_PER_RUN) break;
      if (isStored(id)) failed = failed.filter((f) => f.id !== id);
      else if (after <= now()) canAsk = await lookUp(ids.indexOf(id));
    }
    while (canAsk && next < ids.length) {
      if (!isStored(ids[next])) {
        if (asked >= WARM_PER_RUN) break;
        canAsk = await lookUp(next);
        if (!canAsk) break;
      }
      next++;
    }

    const before = saved?.list === list ? saved : null;
    if (before?.next === next && asked === 0 && before.failed.length === failed.length) {
      if (!canAsk) info("[roads] warm-up: paused, or at a cap");
      return;
    }
    store.set("road-warm", { list, next, failed } satisfies Progress, FOREVER);
    info(`[roads] warm-up: ${stored} stored, ${asked - stored} failed; at leg ${next} of ${ids.length}, ${failed.length} to retry${canAsk ? "" : "; paused, or at a cap"}`);
  }

  return { getRoad, warm };
}
