// SERVER ONLY. Trip links as saved, and the pages sign-in may lead back to.

import { getPlace, isKnownPlace } from "../place-index";
import { keptParams, parseTripParams, serializeTrip } from "../trip-url";
import type { PlannedTrip } from "../types";

export const MY_TRIPS = "/trips";
const MAX_TRIP_TEXT = 4000;

/** The trip in the text after "/trip?"; null when it isn't a valid one. */
export function readTrip(text: unknown): PlannedTrip | null {
  if (typeof text !== "string" || text.length > MAX_TRIP_TEXT) return null;
  return parseTripParams(new URLSearchParams(text), isKnownPlace);
}

/**
 * Where to go after signing in: My trips, or a trip (with "save=1" when it is to be
 * saved as a new one on arrival). Rebuilt from its parts, so it can't lead anywhere else.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/trip?")) return MY_TRIPS;
  const text = next.slice("/trip?".length);
  const trip = readTrip(text);
  if (!trip) return MY_TRIPS;
  const params = new URLSearchParams(text);
  return `/trip?${serializeTrip(trip)}${keptParams(params).text}${params.get("save") === "1" ? "&save=1" : ""}`;
}

/** A stored trip as the planner writes it now, to tell whether it has been edited. "" when it can't be read. */
export function savedText(tripUrl: string): string {
  const trip = readTrip(tripUrl);
  return trip ? serializeTrip(trip) : "";
}

/** The name after an edit: a new one from the places, unless the person chose it. */
export function titleAfterEdit(before: { title: string; tripUrl: string }, trip: PlannedTrip): string {
  const old = readTrip(before.tripUrl);
  return old && before.title === tripTitle(old) ? tripTitle(trip) : before.title;
}

/** "Bangkok, Koh Lanta and 2 more" */
export function tripTitle(trip: PlannedTrip): string {
  const names = trip.stops.map((s) => getPlace(s.destinationId)?.name ?? "").filter(Boolean);
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
