import { isKnownDestination } from "./destinations";
import { tripSchema } from "./schemas";
import { MAX_TRIP_NIGHTS, nightsBetween } from "./trip-logic";
import type { PlannedTrip } from "./types";

/** URL trips are not stored anywhere, so they all share one placeholder id. */
export const DRAFT_TRIP_ID = "draft";

/** Where to send someone whose trip link cannot be read. */
export const INVALID_TRIP_PATH = "/?notice=invalid-trip";

type ReadableParams = Pick<URLSearchParams, "get">;

/** Returns null for anything missing, malformed, unknown or out of range. */
export function parseTripParams(params: ReadableParams): PlannedTrip | null {
  const startDate = params.get("start");
  const endDate = params.get("end");
  const stops = params.get("stops");
  if (!startDate || !endDate || !stops) return null;

  const result = tripSchema.safeParse({
    id: DRAFT_TRIP_ID,
    startDate,
    endDate,
    stops: stops.split(",").map((part, order) => {
      const [, destinationId, nights] = /^([^:]+):(\d+)$/.exec(part) ?? [];
      return { destinationId, order, nights: Number(nights) };
    }),
  });
  if (!result.success) return null;

  const trip = result.data;
  const ids = trip.stops.map((s) => s.destinationId);
  const valid =
    nightsBetween(startDate, endDate).ok &&
    ids.every(isKnownDestination) &&
    new Set(ids).size === ids.length &&
    trip.stops.every((s) => s.nights >= 1 && s.nights <= MAX_TRIP_NIGHTS);
  return valid ? { ...trip, startDate, endDate } : null;
}

/** Built by hand because URLSearchParams would escape ":" and ",". */
export function serializeTrip(
  trip: Pick<PlannedTrip, "startDate" | "endDate" | "stops">,
): string {
  const stops = trip.stops
    .map((s) => `${s.destinationId}:${s.nights}`)
    .join(",");
  return `start=${trip.startDate}&end=${trip.endDate}&stops=${stops}`;
}
