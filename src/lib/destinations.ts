import rawDestinations from "../data/destinations.json";
import { destinationsSchema } from "./schemas";
import type { Destination, Place } from "./types";

/** Validated on import: invalid catalogue data throws, failing the build. */
export const destinations: Destination[] =
  destinationsSchema.parse(rawDestinations);

/** The curated places as map and itinerary stops. Small enough for the client. */
export const fullGuidePlaces: Place[] = destinations.map((d) => ({
  id: d.id,
  name: d.name,
  countryCode: d.countryCode,
  country: d.country,
  lat: d.lat,
  lng: d.lng,
  kind: "curated",
  coverage: "full-guide",
  agodaCityId: d.agodaCityId,
}));
