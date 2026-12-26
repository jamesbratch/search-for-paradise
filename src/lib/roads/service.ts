// SERVER ONLY. Road distances and drive times from openrouteservice (HeiGIT, on
// OpenStreetMap data). The key goes in the Authorization header, never in a URL, a log
// line or an answer to the browser; logs carry HTTP status codes only. Only two places'
// coordinates are sent. Without ORS_API_KEY nothing is ever asked.
//
//   POST https://api.heigit.org/openrouteservice/v2/directions/driving-car/json
//        (api.openrouteservice.org, in older examples, is switched off)

import { z } from "zod";
import type { RoadInfo } from "../leg-transport";
import { createStoredLimiter } from "../rate-limit";
import { createMemoryStore, FOREVER, type Store } from "../store";
import type { Place } from "../types";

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
type Point = Pick<Place, "id" | "lat" | "lng">;

/** To the kilometre and to 5 minutes: it is a rough guide. */
const roadInfo = ({ road }: Stored): RoadInfo | null =>
  road && {
    distanceKm: Math.max(1, Math.round(road.metres / 1000)),
    driveTimeMin: Math.max(5, Math.round(road.seconds / 300) * 5),
  };

export function createRoadService({
  env = process.env as { ORS_API_KEY?: string },
  fetchFn = fetch,
  now = Date.now,
  log = (line: string) => console.warn(line),
  store = createMemoryStore(),
}: {
  env?: { ORS_API_KEY?: string };
  fetchFn?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  /** `road:`: answers. `road-retry:`: legs to leave for now. `road-pause`: all of them. */
  store?: Store;
} = {}) {
  const inFlight = new Map<string, Promise<Stored | null>>();
  const minuteAllowed = createStoredLimiter(store, "ors-minute", CALLS_PER_MINUTE, MINUTE_MS);
  const dayAllowed = createStoredLimiter(store, "ors-day", CALLS_PER_DAY, DAY_MS);

  /** Null when it couldn't be asked, or didn't answer. */
  async function ask(key: string, id: string, from: Point, to: Point): Promise<Stored | null> {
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
      store.set(`road:${id}`, answer, FOREVER);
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

  /**
   * The road between two places, looked up once for both directions; null when there is
   * none to show. The caller asks only for legs with a road all the way (isRoadLeg).
   */
  async function getRoad(from: Point, to: Point): Promise<RoadInfo | null> {
    const key = env.ORS_API_KEY;
    const [a, b] = from.id < to.id ? [from, to] : [to, from];
    const id = `${a.id}>${b.id}`;
    const known = store.get<Stored>(`road:${id}`, now());
    if (known && (!key || now() - known.checkedAt < RECHECK_MS)) return roadInfo(known);
    if (!key) return null;
    let request = inFlight.get(id);
    if (!request) {
      request = ask(key, id, a, b).finally(() => inFlight.delete(id));
      inFlight.set(id, request);
    }
    // An old answer is shown at once, and stays if the new one can't be had.
    if (known) return roadInfo(known);
    const answer = await request;
    return answer && roadInfo(answer);
  }

  return { getRoad };
}
