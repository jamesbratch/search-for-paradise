// SERVER ONLY. Trip links as saved, and the pages sign-in may lead back to.

import { getPlace, isKnownPlace } from "../place-index";
import { parseTripParams, serializeTrip } from "../trip-url";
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
 * saved on arrival). Rebuilt from its parts, so it can't lead anywhere else.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/trip?")) return MY_TRIPS;
  const text = next.slice("/trip?".length);
  const trip = readTrip(text);
  if (!trip) return MY_TRIPS;
  return `/trip?${serializeTrip(trip)}${new URLSearchParams(text).get("save") === "1" ? "&save=1" : ""}`;
}

/** "Bangkok, Koh Lanta and 2 more" */
export function tripTitle(trip: PlannedTrip): string {
  const names = trip.stops.map((s) => getPlace(s.destinationId)?.name ?? "").filter(Boolean);
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
