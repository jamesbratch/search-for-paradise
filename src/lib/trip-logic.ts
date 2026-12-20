import { getDestination } from "./destinations";
import type { PlannedTrip, TripStop } from "./types";

export const MAX_TRIP_NIGHTS = 60;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Dates are plain YYYY-MM-DD strings, always handled as UTC midnight so the
// user's timezone and daylight saving can never shift them by a day.
const toUtcMs = (isoDate: string) =>
  ISO_DATE.test(isoDate) ? Date.parse(`${isoDate}T00:00:00Z`) : NaN;

const addDays = (isoDate: string, days: number) =>
  new Date(toUtcMs(isoDate) + days * MS_PER_DAY).toISOString().slice(0, 10);

export type NightsResult =
  | { ok: true; nights: number }
  | { ok: false; error: "invalid-date" | "leave-not-after-arrive" | "too-long" };

export function nightsBetween(start: string, end: string): NightsResult {
  const nights = (toUtcMs(end) - toUtcMs(start)) / MS_PER_DAY;
  if (Number.isNaN(nights)) return { ok: false, error: "invalid-date" };
  if (nights < 1) return { ok: false, error: "leave-not-after-arrive" };
  if (nights > MAX_TRIP_NIGHTS) return { ok: false, error: "too-long" };
  return { ok: true, nights };
}

/** Today as YYYY-MM-DD in the user's own timezone. */
export function localToday(now = new Date()): string {
  const pad = (value: number, length: number) =>
    String(value).padStart(length, "0");
  return [
    pad(now.getFullYear(), 4),
    pad(now.getMonth() + 1, 2),
    pad(now.getDate(), 2),
  ].join("-");
}

/** The date rules for planning a trip: nightsBetween, plus no past arrivals. */
export function checkTripDates(
  arrive: string,
  leave: string,
  today: string,
): NightsResult | { ok: false; error: "arrive-in-past" } {
  if (ISO_DATE.test(arrive) && arrive < today) {
    return { ok: false, error: "arrive-in-past" };
  }
  return nightsBetween(arrive, leave);
}

/** True once the leave date has passed; a trip still under way is not past. */
export const isPastTrip = (trip: Pick<PlannedTrip, "endDate">, today: string) =>
  trip.endDate < today;

/**
 * Orders destinations north to south by latitude.
 *
 * PLACEHOLDER: this ignores how people actually travel. Replace it once real
 * ferry connections exist in the data.
 */
export function suggestOrder(destinationIds: string[]): string[] {
  return [...destinationIds].sort(
    (a, b) => getDestination(b).lat - getDestination(a).lat,
  );
}

export type SplitResult =
  | { ok: true; nights: number[] }
  | { ok: false; error: "no-stops" | "more-stops-than-nights" };

/** Splits nights evenly; any remainder goes to the earliest stops. */
export function splitNights(
  totalNights: number,
  stopCount: number,
): SplitResult {
  if (stopCount < 1) return { ok: false, error: "no-stops" };
  if (stopCount > totalNights) {
    return { ok: false, error: "more-stops-than-nights" };
  }
  const base = Math.floor(totalNights / stopCount);
  const remainder = totalNights % stopCount;
  return {
    ok: true,
    nights: Array.from(
      { length: stopCount },
      (_, i) => base + (i < remainder ? 1 : 0),
    ),
  };
}

export type StopDates = { checkIn: string; checkOut: string };

/** Travel happens on check-out day, so each check-in is the previous check-out. */
export function stopDates(
  start: string,
  stops: Pick<TripStop, "nights">[],
): StopDates[] {
  let checkIn = start;
  return stops.map(({ nights }) => {
    const dates = { checkIn, checkOut: addDays(checkIn, nights) };
    checkIn = dates.checkOut;
    return dates;
  });
}

export const assignedNights = (stops: Pick<TripStop, "nights">[]) =>
  stops.reduce((sum, stop) => sum + stop.nights, 0);

export type NightsStatus =
  | { status: "matches" }
  | { status: "under" | "over"; nights: number };

/** Compares the nights given to stops with the nights between the trip dates. */
export function nightsStatus(
  trip: Pick<PlannedTrip, "startDate" | "endDate" | "stops">,
): NightsStatus {
  const available =
    (toUtcMs(trip.endDate) - toUtcMs(trip.startDate)) / MS_PER_DAY;
  const left = available - assignedNights(trip.stops);
  if (left === 0) return { status: "matches" };
  return { status: left > 0 ? "under" : "over", nights: Math.abs(left) };
}

// Edits. Each returns a new list whose `order` values match its positions.

const renumber = (stops: TripStop[]): TripStop[] =>
  stops.map((stop, order) => ({ ...stop, order }));

/**
 * Adds a 1-night stop before the first stop that lies further south. This agrees
 * with suggestOrder while leaving any manual reordering of other stops alone.
 */
export function addStop(stops: TripStop[], destinationId: string): TripStop[] {
  if (stops.some((s) => s.destinationId === destinationId)) return stops;
  const { lat } = getDestination(destinationId);
  const next = stops.findIndex((s) => getDestination(s.destinationId).lat < lat);
  const index = next === -1 ? stops.length : next;
  return renumber(
    stops.toSpliced(index, 0, { destinationId, order: index, nights: 1 }),
  );
}

export type BuildResult =
  | { ok: true; stops: TripStop[] }
  | Extract<SplitResult, { ok: false }>;

/**
 * Turns the selected islands into stops, keeping earlier work where possible:
 * - same islands as before: order and nights are kept as they are;
 * - islands added or removed: remaining islands keep their order, new ones go in
 *   their suggested position, and the nights are split evenly again;
 * - no earlier stops: suggested order with an even split.
 */
export function buildStops(
  previous: TripStop[],
  selectedIds: string[],
  totalNights: number,
): BuildResult {
  const split = splitNights(totalNights, selectedIds.length);
  if (!split.ok) return split;

  const kept = previous.filter((s) => selectedIds.includes(s.destinationId));
  const addedIds = selectedIds.filter(
    (id) => !previous.some((s) => s.destinationId === id),
  );
  if (kept.length === previous.length && addedIds.length === 0) {
    return { ok: true, stops: previous };
  }

  const stops = suggestOrder(addedIds).reduce(addStop, kept);
  return {
    ok: true,
    stops: renumber(stops).map((s, i) => ({ ...s, nights: split.nights[i] })),
  };
}

/** A trip always keeps at least one stop. */
export function removeStop(
  stops: TripStop[],
  destinationId: string,
): TripStop[] {
  if (stops.length <= 1) return stops;
  return renumber(stops.filter((s) => s.destinationId !== destinationId));
}

export function moveStop(
  stops: TripStop[],
  destinationId: string,
  offset: -1 | 1,
): TripStop[] {
  const from = stops.findIndex((s) => s.destinationId === destinationId);
  const to = from + offset;
  if (from === -1 || to < 0 || to >= stops.length) return stops;
  const reordered = [...stops];
  [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
  return renumber(reordered);
}

export function changeNights(
  stops: TripStop[],
  destinationId: string,
  delta: number,
): TripStop[] {
  return stops.map((s) =>
    s.destinationId === destinationId
      ? {
          ...s,
          nights: Math.min(Math.max(s.nights + delta, 1), MAX_TRIP_NIGHTS),
        }
      : s,
  );
}
