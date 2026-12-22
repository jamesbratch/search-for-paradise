// SERVER ONLY: this loads the airport and 12Go data for every place. Pages look up
// the places they need and pass the result to client components.

import { z } from "zod";
import rawAirports from "../data/place-airports.json";
import { NO_TRANSPORT, type PlaceTransport } from "./legs";
import { fileNames } from "./timetable/name-store";

const airports = z
  .record(
    z.string(),
    z.strictObject({
      iata: z.string().regex(/^[A-Z]{3}$/),
      name: z.string().min(1),
      distanceKm: z.number().min(0).max(80),
    }),
  )
  .parse(rawAirports);

export function transportFor(placeId: string): PlaceTransport {
  const airport = airports[placeId] ?? null;
  const names = fileNames.get(placeId);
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
