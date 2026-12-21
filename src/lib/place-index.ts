// SERVER ONLY: this loads every place. Client components must not import it, or
// the whole list ends up in the browser bundle. Pass them the places they need.

import rawAreas from "../data/areas.json";
import rawPlaces from "../data/places.json";
import { destinations, fullGuidePlaces } from "./destinations";
import type { SearchEntry } from "./place-search";
import { agodaPlacesSchema, areasSchema } from "./schemas";
import type { CountryCode, Place } from "./types";

const agodaPlaces = agodaPlacesSchema.parse(rawPlaces);
const areas = areasSchema.parse(rawAreas);

const hotelCountByCity = new Map(
  agodaPlaces.map((p) => [p.agodaCityId, p.hotelCount]),
);
const guideCityIds = new Set(destinations.map((d) => d.agodaCityId));

/**
 * Thai islands are always shown as "Koh", matching the curated places. Agoda's own
 * spelling stays in places.json and is what search matches against.
 */
export const displayName = (name: string, countryCode: CountryCode) =>
  countryCode === "TH" ? name.replace(/^Ko /, "Koh ") : name;

/** Every place once: an Agoda city with a full guide appears only as the guide. */
export const placeEntries: SearchEntry[] = [
  ...destinations.map(({ agodaCityId }, index) => ({
    place: fullGuidePlaces[index],
    searchName: fullGuidePlaces[index].name,
    hotelCount: hotelCountByCity.get(agodaCityId) ?? 0,
  })),
  ...agodaPlaces
    .filter((p) => !guideCityIds.has(p.agodaCityId))
    .map(({ hotelCount, ...place }) => ({
      place: {
        ...place,
        name: displayName(place.name, place.countryCode),
        kind: "agoda",
        coverage: "map-hotels",
      } as const,
      searchName: place.name,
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
      spreadKm: area.spreadKm,
    } as const,
    searchName: area.name,
    hotelCount: area.hotelCount,
  })),
];

const byId = new Map(placeEntries.map(({ place }) => [place.id, place]));

export const getPlace = (id: string): Place | undefined => byId.get(id);
export const isKnownPlace = (id: string) => byId.has(id);

const cityByAgodaId = new Map(
  placeEntries
    .map(({ place }) => place)
    .filter((p) => p.kind !== "area")
    .map((p) => [p.agodaCityId, p]),
);

/** The city an area belongs to, as a place (a full guide when there is one). */
export const parentCity = (place: Place): Place | undefined =>
  place.kind === "area" ? cityByAgodaId.get(place.parentAgodaCityId) : undefined;
