// Places to see from a stop, with no nights of their own: they can be found and added, and
// each shows beside the stop it is reached from. Built from the approved lists, with GeoNames
// positions; one whose position isn't confirmed has none. Small enough for the browser.

import rawDayTrips from "../data/day-trips.json";
import { matchQuality, MIN_QUERY_LENGTH, normalizeWords } from "./place-search";
import type { DayTrip } from "./types";

export const dayTrips: readonly DayTrip[] = rawDayTrips as DayTrip[];
const byId = new Map(dayTrips.map((d) => [d.id, d]));

export const MAX_DAY_TRIP_RESULTS = 5;

/** Said wherever one is added: we know neither boats nor who may land. */
export const DAY_TRIP_NOTE = "Check boats and access before you go.";

/** "Day trip from Panglao" */
export const dayTripFrom = (baseName: string) => `Day trip from ${baseName}`;

/** Of these ids, the day trips from the stops given, each once; any other id is left out. */
export function dayTripsFor(ids: readonly string[] | undefined, stopIds: readonly string[]): DayTrip[] {
  return [...new Set(ids)].flatMap((id) => {
    const trip = byId.get(id);
    return trip && stopIds.includes(trip.baseId) ? [trip] : [];
  });
}

/** Those whose name matches, best first. */
export function searchDayTrips(query: string): DayTrip[] {
  const compact = normalizeWords(query).join("");
  if (compact.length < MIN_QUERY_LENGTH) return [];
  return dayTrips
    .flatMap((trip) => {
      const qualities = [trip.name, ...(trip.aliases ?? [])].flatMap((name) => matchQuality(name, compact) ?? []);
      return qualities.length ? [{ trip, quality: Math.min(...qualities) }] : [];
    })
    .sort((a, b) => a.quality - b.quality || a.trip.name.localeCompare(b.trip.name))
    .slice(0, MAX_DAY_TRIP_RESULTS)
    .map(({ trip }) => trip);
}
