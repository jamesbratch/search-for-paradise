import { tripSchema } from "./schemas";
import { MAX_TRIP_NIGHTS, nightsBetween } from "./trip-logic";
import type { PlannedTrip } from "./types";

/** URL trips are not stored anywhere, so they all share one placeholder id. */
export const DRAFT_TRIP_ID = "draft";

/** Where to send someone whose trip link cannot be read. */
export const INVALID_TRIP_PATH = "/?notice=invalid-trip";

/** Converts the `searchParams` a Next.js page receives. */
export function toUrlSearchParams(
  searchParams: Record<string, string | string[] | undefined>,
): URLSearchParams {
  return new URLSearchParams(
    Object.entries(searchParams).flatMap(([key, value]) =>
      [value ?? []].flat().map((item) => [key, item]),
    ),
  );
}

/**
 * Returns null for anything missing, malformed, unknown or out of range.
 * `isKnownPlace` is passed in because only the server has the full place list.
 */
export function parseTripParams(
  params: URLSearchParams,
  isKnownPlace: (id: string) => boolean,
): PlannedTrip | null {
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
    ids.every(isKnownPlace) &&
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
