import { distanceKm, type Position } from "./geo";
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

export type TripStatus = { is: "ahead"; days: number } | { is: "now" } | { is: "past" };

/** Where today falls: before the trip, during it (the leave day included) or after. */
export function tripStatus(trip: Pick<PlannedTrip, "startDate" | "endDate">, today: string): TripStatus {
  if (isPastTrip(trip, today)) return { is: "past" };
  const days = (toUtcMs(trip.startDate) - toUtcMs(today)) / MS_PER_DAY;
  return days > 0 ? { is: "ahead", days } : { is: "now" };
}

export type SplitResult =
  | { ok: true; nights: number[] }
  | { ok: false; error: "no-stops" | "more-stops-than-nights" };

/** Splits nights evenly; any remainder goes to the earliest stops. */
export function splitNights(
  totalNights: number,
  stopCount: number,
): SplitResult {
  return splitNightsByWeight(totalNights, Array(stopCount).fill(1));
}

/**
 * Splits nights in proportion to the weights, each stop getting at least one.
 * Rounding goes to the largest remainders, and to the earliest stops in a tie.
 */
export function splitNightsByWeight(
  totalNights: number,
  weights: number[],
): SplitResult {
  if (weights.length < 1) return { ok: false, error: "no-stops" };
  if (weights.length > totalNights) {
    return { ok: false, error: "more-stops-than-nights" };
  }
  const usable = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1));
  const sum = usable.reduce((a, b) => a + b, 0);
  const shares = usable.map((w) => (w / sum) * totalNights);
  const nights = shares.map((share) => Math.max(1, Math.floor(share)));
  const byRemainder = shares
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);

  let missing = totalNights - nights.reduce((a, b) => a + b, 0);
  for (let i = 0; missing > 0; i = (i + 1) % byRemainder.length) {
    nights[byRemainder[i].index]++;
    missing--;
  }
  // Too many only when minimums of 1 were added: take from the largest stays.
  while (missing < 0) {
    const largest = nights.indexOf(Math.max(...nights));
    nights[largest]--;
    missing++;
  }
  return { ok: true, nights };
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

export type BuildResult =
  | { ok: true; stops: TripStop[] }
  | Extract<SplitResult, { ok: false }>;

/**
 * Turns the chosen places into stops, in the order given. Coming back from Edit
 * with the same places keeps each one's nights; otherwise nights are split evenly.
 */
export function buildStops(
  previous: TripStop[],
  placeIds: string[],
  totalNights: number,
): BuildResult {
  const split = splitNights(totalNights, placeIds.length);
  if (!split.ok) return split;

  const nightsById = new Map(previous.map((s) => [s.destinationId, s.nights]));
  const samePlaces =
    placeIds.length === previous.length &&
    placeIds.every((id) => nightsById.has(id));

  return {
    ok: true,
    stops: placeIds.map((destinationId, order) => ({
      destinationId,
      order,
      nights: samePlaces
        ? nightsById.get(destinationId)!
        : split.nights[order],
    })),
  };
}

/** Adds a 1-night stop at the end. */
export function addStop(stops: TripStop[], destinationId: string): TripStop[] {
  if (stops.some((s) => s.destinationId === destinationId)) return stops;
  return [...stops, { destinationId, order: stops.length, nights: 1 }];
}

/**
 * Keeps the first stop, then repeatedly goes to the nearest stop not yet visited
 * (great-circle distance). Each stop keeps its nights.
 *
 * PLACEHOLDER until there is real transport data: straight-line distance says
 * nothing about whether, or how, people can travel between two places.
 */
export function suggestOrder(
  stops: TripStop[],
  positionOf: (destinationId: string) => Position,
): TripStop[] {
  const [first, ...remaining] = stops;
  if (!first) return stops;

  const ordered = [first];
  while (remaining.length) {
    const here = positionOf(ordered[ordered.length - 1].destinationId);
    const distances = remaining.map((s) =>
      distanceKm(here, positionOf(s.destinationId)),
    );
    const nearest = distances.indexOf(Math.min(...distances));
    ordered.push(...remaining.splice(nearest, 1));
  }
  return renumber(ordered);
}

/**
 * Puts another place in a stop's position, keeping its nights: how a stop at a
 * region that has since been split ("Palawan") becomes a town ("El Nido"). If the
 * place is already a stop, that stop gets the nights instead.
 */
export function replaceStop(
  stops: TripStop[],
  destinationId: string,
  replacementId: string,
): TripStop[] {
  const old = stops.find((s) => s.destinationId === destinationId);
  if (!old || destinationId === replacementId) return stops;
  if (stops.some((s) => s.destinationId === replacementId)) {
    return renumber(
      stops
        .filter((s) => s !== old)
        .map((s) =>
          s.destinationId === replacementId
            ? { ...s, nights: Math.min(s.nights + old.nights, MAX_TRIP_NIGHTS) }
            : s,
        ),
    );
  }
  return stops.map((s) => (s === old ? { ...s, destinationId: replacementId } : s));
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

/**
 * Moves a stop to another position (a drag and drop), keeping its nights. The
 * stops in between shift up or down by one.
 */
export function reorderStop(
  stops: TripStop[],
  destinationId: string,
  toIndex: number,
): TripStop[] {
  const from = stops.findIndex((s) => s.destinationId === destinationId);
  if (from === -1 || toIndex < 0 || toIndex >= stops.length || toIndex === from) {
    return stops;
  }
  const reordered = [...stops];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(toIndex, 0, moved);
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
