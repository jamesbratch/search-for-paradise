// SERVER ONLY: built from the full place list.

import { distanceKm } from "../geo";
import { isHeldBack } from "../held-back";
import type { SearchEntry } from "../place-search";
import { isPickerOnly } from "../regions";
import type { CountryCode, Place } from "../types";

export const MAX_CANDIDATES = 80;
export const MIN_CANDIDATE_HOTELS = 50;
/** The places other candidates are described as being near. */
const HUBS = 12;
const NEAR_KM = 150;

/** One place the AI may choose from. */
export type Candidate = {
  id: string;
  name: string;
  region: string;
  hotelCount: number;
  /** For an area, the id of the city it is part of. Never sent to the AI. */
  parentId?: string;
};

const cityIdOf = (place: Place) =>
  place.kind === "area" ? place.parentAgodaCityId : place.agodaCityId;

/**
 * The places in a country that the AI may suggest: every full guide and area, then
 * Agoda places with at least 50 hotels, most hotels first, at most 80. Regions that
 * are never a stop (Palawan, Cebu…) are left out: their towns are candidates instead.
 * So is every place held back for travel advice (held-back.ts).
 */
export function buildCandidates(
  countryCode: CountryCode,
  entries: SearchEntry[],
): Candidate[] {
  const inCountry = entries.filter((e) => e.place.countryCode === countryCode && !isHeldBack(e.place.id));
  const rank = (e: SearchEntry) =>
    e.place.kind === "curated" ? 0 : e.place.kind === "area" ? 1 : 2;
  const chosen = inCountry
    .filter((e) => !isPickerOnly(e.place.id))
    .filter((e) => e.place.kind !== "agoda" || e.hotelCount >= MIN_CANDIDATE_HOTELS)
    .sort((a, b) => rank(a) - rank(b) || b.hotelCount - a.hotelCount)
    .slice(0, MAX_CANDIDATES);

  const cities = inCountry.filter((e) => e.place.kind !== "area");
  const hubs = cities
    .toSorted((a, b) => b.hotelCount - a.hotelCount)
    .slice(0, HUBS)
    .map((e) => e.place);
  const cityByAgodaId = new Map(cities.map((e) => [cityIdOf(e.place), e.place]));

  function region(place: Place): string {
    if (place.kind === "area") {
      const parent = cityByAgodaId.get(place.parentAgodaCityId);
      if (parent) return `area within ${parent.name}`;
    }
    const nearest = hubs
      .filter((hub) => hub.id !== place.id)
      .map((hub) => ({ hub, km: distanceKm(place, hub) }))
      .sort((a, b) => a.km - b.km)[0];
    return nearest && nearest.km <= NEAR_KM
      ? `near ${nearest.hub.name}`
      : `${place.lat.toFixed(1)}, ${place.lng.toFixed(1)}`;
  }

  return chosen.map(({ place, hotelCount }) => {
    const parent =
      place.kind === "area" ? cityByAgodaId.get(place.parentAgodaCityId) : undefined;
    return {
      id: place.id,
      name: place.name,
      region: region(place),
      hotelCount,
      ...(parent && { parentId: parent.id }),
    };
  });
}
