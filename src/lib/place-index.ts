// SERVER ONLY: this loads every place. Client components must not import it, or
// the whole list ends up in the browser bundle. Pass them the places they need.

import rawAreas from "../data/areas.json";
import rawPlaces from "../data/places.json";
import { destinations, fullGuidePlaces } from "./destinations";
import type { SearchEntry } from "./place-search";
import { agodaPlacesSchema, areasSchema } from "./schemas";
import type { Place } from "./types";

const agodaPlaces = agodaPlacesSchema.parse(rawPlaces);
const areas = areasSchema.parse(rawAreas);

const hotelCountByCity = new Map(
  agodaPlaces.map((p) => [p.agodaCityId, p.hotelCount]),
);
const guideCityIds = new Set(destinations.map((d) => d.agodaCityId));

/** Every place once: an Agoda city with a full guide appears only as the guide. */
export const placeEntries: SearchEntry[] = [
  ...destinations.map(({ agodaCityId }, index) => ({
    place: fullGuidePlaces[index],
    hotelCount: hotelCountByCity.get(agodaCityId) ?? 0,
  })),
  ...agodaPlaces
    .filter((p) => !guideCityIds.has(p.agodaCityId))
    .map(({ hotelCount, ...place }) => ({
      place: { ...place, kind: "agoda", coverage: "map-hotels" } as const,
      hotelCount,
    })),
  ...areas.map((area) => ({
    place: {
      id: area.id,
      name: area.name,
      countryCode: area.countryCode,
      country: area.country,
      lat: area.lat,
      lng: area.lng,
      kind: "area",
      coverage: "map-hotels",
      parentAgodaCityId: area.parentAgodaCityId,
    } as const,
    hotelCount: area.hotelCount,
  })),
];

const byId = new Map(placeEntries.map(({ place }) => [place.id, place]));

export const getPlace = (id: string): Place | undefined => byId.get(id);
export const isKnownPlace = (id: string) => byId.has(id);
