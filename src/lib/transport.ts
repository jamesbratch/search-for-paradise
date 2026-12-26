// SERVER ONLY: this loads the airport and 12Go data for every place. Pages look up
// the places they need and pass the result to client components.

import { z } from "zod";
import rawOverrides from "../data/airport-overrides.json";
import rawOthers from "../data/other-airports.json";
import rawAirports from "../data/place-airports.json";
import { type FlightEnd, flightEnds } from "./flights/airports";
import { NO_TRANSPORT, type PlaceTransport } from "./legs";
import { getPlace } from "./place-index";
import { mergeLearnedNames, readLearnedNames } from "./timetable/learned-names";
import { fileNames } from "./timetable/name-store";

/** Places whose airport was chosen by hand (src/data/airport-overrides.json). */
const overridden = new Set(rawOverrides.map((o) => o.placeId));

const airportSchema = z.strictObject({
  iata: z.string().regex(/^[A-Z]{3}$/),
  name: z.string().min(1),
  distanceKm: z.number().min(0),
});

const airports = z
  .record(z.string(), airportSchema)
  // Only an override may be further than the 80 km the build script looks.
  .refine((all) => Object.entries(all).every(([id, a]) => a.distanceKm <= 80 || overridden.has(id)))
  .parse(rawAirports);

/** The other airports within 80 km (or chosen by hand), nearest first. */
const otherAirports = z.record(z.string(), z.array(airportSchema).min(1)).parse(rawOthers);

/** Where to search flights for a place, best first; none when it has no airport. */
export function flightEndsFor(placeId: string): FlightEnd[] {
  const airport = airports[placeId];
  return airport ? flightEnds([airport, ...(otherAirports[placeId] ?? [])]) : [];
}

/** data/12go-names.json with the slugs learned while running, as at server start. */
const knownNames = mergeLearnedNames(fileNames, readLearnedNames((id) => getPlace(id)?.name));

export function transportFor(placeId: string): PlaceTransport {
  const airport = airports[placeId] ?? null;
  const names = knownNames.get(placeId);
  const slug = names?.status === "ok" ? names.slug : null;
  if (!airport && !slug) return NO_TRANSPORT;
  return { airport, twelveGoSlug: slug };
}

/** Transport for each id that has any, keyed by place id. */
export const transportForPlaces = (ids: string[]): Record<string, PlaceTransport> =>
  Object.fromEntries(
    [...new Set(ids)]
      .map((id) => [id, transportFor(id)] as const)
      .filter(([, t]) => t !== NO_TRANSPORT),
  );
