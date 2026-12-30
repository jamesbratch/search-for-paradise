import { dayTripsFor } from "./day-trips";
import { currentPlaceId } from "./regions";
import { tripSchema } from "./schemas";
import { MAX_TRIP_NIGHTS, nightsBetween } from "./trip-logic";
import type { Currency, PlannedTrip } from "./types";

/** URL trips are not stored anywhere, so they all share one placeholder id. */
export const DRAFT_TRIP_ID = "draft";

/** Used when a link has no adults or currency, as older links do not. */
export const DEFAULT_ADULTS = 2;
export const DEFAULT_CURRENCY: Currency = "USD";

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
    stops: mergeMoved(
      stops.split(",").map((part) => {
        const [, id, nights] = /^([^:]+):(\d+)$/.exec(part) ?? [];
        return { id, nights: Number(nights) };
      }),
    ).map((stop, order) => ({ ...stop, order })),
    adults: Number(params.get("adults") ?? DEFAULT_ADULTS),
    currency: params.get("currency") ?? DEFAULT_CURRENCY,
  });
  if (!result.success) return null;

  const trip = result.data;
  const ids = trip.stops.map((s) => s.destinationId);
  const valid =
    nightsBetween(startDate, endDate).ok &&
    ids.every(isKnownPlace) &&
    new Set(ids).size === ids.length &&
    trip.stops.every((s) => s.nights >= 1 && s.nights <= MAX_TRIP_NIGHTS);
  if (!valid) return null;
  // One we don't know, or whose base isn't a stop, is left out: the rest of the trip still opens.
  const dayTripIds = dayTripsFor(params.get("days")?.split(","), ids).map((d) => d.id);
  return { ...trip, startDate, endDate, ...(dayTripIds.length && { dayTripIds }) };
}

/**
 * A place since replaced (Lapu-Lapu City) opens as its replacement (Mactan). If the
 * link names both, they become one stop, where the first was, with both stays'
 * nights. Any other repeated place is left for validation to reject.
 */
function mergeMoved(stops: { id: string | undefined; nights: number }[]) {
  const merged: { destinationId: string | undefined; nights: number; moved: boolean }[] = [];
  for (const { id, nights } of stops) {
    const destinationId = id && currentPlaceId(id);
    const moved = destinationId !== id;
    const earlier = merged.find((s) => s.destinationId === destinationId);
    if (destinationId && earlier && (moved || earlier.moved)) {
      earlier.nights = Math.min(earlier.nights + nights, MAX_TRIP_NIGHTS);
    } else {
      merged.push({ destinationId, nights, moved });
    }
  }
  return merged.map(({ destinationId, nights }) => ({ destinationId, nights }));
}

/**
 * Built by hand because URLSearchParams would escape ":" and ",". A day trip whose base is no
 * longer a stop goes with it.
 */
export function serializeTrip(trip: Omit<PlannedTrip, "id">): string {
  const stops = trip.stops
    .map((s) => `${s.destinationId}:${s.nights}`)
    .join(",");
  const days = dayTripsFor(trip.dayTripIds, trip.stops.map((s) => s.destinationId)).map((d) => d.id).join(",");
  return `start=${trip.startDate}&end=${trip.endDate}&stops=${stops}&adults=${trip.adults}&currency=${trip.currency}${days && `&days=${days}`}`;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * What a trip link may say about where the trip came from: "saved", its id in My trips,
 * or "copy", when it was opened from a share link. `text` goes after serializeTrip's, on
 * every link that stays with the same trip. An id proves nothing: the server looks up
 * whose it is.
 */
export function keptParams(params: URLSearchParams): { savedId: string | null; copy: boolean; text: string } {
  const id = params.get("saved");
  if (id && UUID.test(id)) return { savedId: id, copy: false, text: `&saved=${id}` };
  const copy = params.get("copy") === "1";
  return { savedId: null, copy, text: copy ? "&copy=1" : "" };
}

/** The hotels screen for one stop, numbered from 1 as on the map. `kept` is keptParams' text. */
export const hotelsPath = (trip: PlannedTrip, stopNumber: number, kept = "") =>
  `/trip/hotels?${serializeTrip(trip)}&stop=${stopNumber}${kept}`;

/** The same screen with another place's hotels, for a stop that has none: `baseId` is its nearest base. */
export const baseHotelsPath = (trip: PlannedTrip, stopNumber: number, baseId: string, kept = "") =>
  `${hotelsPath(trip, stopNumber, kept)}&base=${baseId}`;

/** The stop in a hotels link; anything missing or out of range means the first. */
export function parseStopNumber(
  params: URLSearchParams,
  stopCount: number,
): number {
  const stopNumber = Number(params.get("stop"));
  return Number.isInteger(stopNumber) &&
    stopNumber >= 1 &&
    stopNumber <= stopCount
    ? stopNumber
    : 1;
}
