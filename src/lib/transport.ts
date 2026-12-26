// SERVER ONLY: this loads the airport and 12Go data for every place. Pages look up
// the places they need and pass the result to client components.

import { z } from "zod";
import rawOverrides from "../data/airport-overrides.json";
import rawFar from "../data/far-airports.json";
import rawLand from "../data/landmasses.json";
import rawOthers from "../data/other-airports.json";
import rawAirports from "../data/place-airports.json";
import { type Far, type FlightAirport, type FlightEnd, flightEnds } from "./flights/airports";
import { crossesWater } from "./islands";
import { AIRPORT_TOWN_KM, NO_TRANSPORT, type PlaceTransport } from "./legs";
import { getPlace } from "./place-index";
import { MAJOR_HUBS } from "./timetable/coverage";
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

/** For places without one: the airports within 300 km, nearest first (long legs only). */
const farAirports = z.record(z.string(), z.array(airportSchema.extend({ lat: z.number(), lng: z.number() })).min(1)).parse(rawFar);
const land: { places: Record<string, string>; airports: Record<string, string> } = rawLand;

/**
 * Where to search flights for a place, best first. Without an airport of its own, the
 * ones further away, marked so; none when there are none of those either.
 */
export function flightEndsFor(placeId: string): FlightEnd[] {
  const airport = airports[placeId];
  if (airport) return flightEnds([airport, ...(otherAirports[placeId] ?? [])]);
  // "" is no place: whether this place is cut off from everywhere else.
  const cutOff = crossesWater({ id: placeId }, { id: "" });
  return flightEnds(
    (farAirports[placeId] ?? []).map((a) => ({
      ...a,
      far: !cutOff && land.airports[a.iata] === land.places[placeId] ? "road" : "sea",
    })),
  );
}

/** An airport for a place, and what is left from there: a boat, or over 80 km of road. */
export type AirportNear = FlightAirport & { onward?: Far };

/** Every airport within `maxKm` of a place, its own first; of others, none with a boat after it when it has its own. */
export function airportsWithin(placeId: string, maxKm: number): AirportNear[] {
  const own = airports[placeId];
  const cutOff = crossesWater({ id: placeId }, { id: "" });
  // Not every airport's land is known: then only a place cut off from everywhere needs a boat.
  // Railay is on the mainland and still cut off; Koh Samui is an island with its own airport.
  const onLand = (iata: string) => {
    const airportLand = land.airports[iata];
    return airportLand === undefined || airportLand === "mainland" ? !cutOff && (!airportLand || airportLand === land.places[placeId]) : airportLand === land.places[placeId];
  };
  const near = own ? [own, ...(otherAirports[placeId] ?? [])] : (farAirports[placeId] ?? []);
  return near
    .filter((a) => a.distanceKm <= maxKm && (!own || a === own || onLand(a.iata)))
    .map(({ iata, name }) => ({ iata, name, ...(!onLand(iata) ? { onward: "sea" as const } : !own && { onward: "road" as const }) }));
}

const majorHubs = new Set(MAJOR_HUBS);

/** data/12go-names.json with the slugs learned while running, as at server start. */
const knownNames = mergeLearnedNames(fileNames, readLearnedNames((id) => getPlace(id)?.name));

export function transportFor(placeId: string): PlaceTransport {
  const airport = airports[placeId] ?? null;
  const names = knownNames.get(placeId);
  const slug = names?.status === "ok" ? names.slug : null;
  const landmass = land.places[placeId];
  if (!airport && !slug && !landmass) return NO_TRANSPORT;
  return {
    airport,
    twelveGoSlug: slug,
    landmass,
    hasFarAirport: !airport && placeId in farAirports,
    transferHub: majorHubs.has(placeId) || (airport !== null && airport.distanceKm <= AIRPORT_TOWN_KM),
  };
}

/** Transport for each id that has any, keyed by place id. */
export const transportForPlaces = (ids: string[]): Record<string, PlaceTransport> =>
  Object.fromEntries(
    [...new Set(ids)]
      .map((id) => [id, transportFor(id)] as const)
      .filter(([, t]) => t !== NO_TRANSPORT),
  );
