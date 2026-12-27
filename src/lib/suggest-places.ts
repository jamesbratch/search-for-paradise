// Places to offer as chips under "Your places", worked out from our own data only:
// positions, countries and hotel counts. No descriptions and no claims about them.

import travellerPlaces from "../data/traveller-places.json";
import { distanceKm } from "./geo";
import type { SearchEntry } from "./place-search";
import { isPickerOnly, REGIONS } from "./regions";
import type { CountryCode, Place } from "./types";

/** Where travellers stay: the full guides, every area and the popular places (Task 7's list). */
export const TRAVELLER_PLACE_IDS: ReadonlySet<string> = new Set([
  ...travellerPlaces.fullGuides,
  ...travellerPlaces.areas,
  ...travellerPlaces.popular,
]);

export const NEARBY_KM = 150;
export const MAX_NEARBY = 6;
/** Below this, "Near your places" looks further: see nearbyPlaces. */
export const MIN_NEARBY = 3;
/** Other places, outside the traveller set, need this many hotels to be offered. */
export const MIN_HOTELS_OTHER = 30;

export type Suggestion = { place: Place; km: number | null };
export type Suggestions = {
  heading: "Near your places" | "Popular in Southeast Asia";
  places: Suggestion[];
};

/** Bali and Lombok, once one of their towns is chosen: their note would ask to remove them. */
function coveredRegions(chosenIds: Set<string>): Set<string> {
  return new Set(
    REGIONS.filter((r) => r.addable && r.optionIds.some((id) => chosenIds.has(id))).map((r) => r.id),
  );
}

/** `km`: to the nearest of the chosen places, in a straight line. */
type Candidate = { place: Place; km: number; nearest: Place; hotelCount: number; traveller: boolean };
const byDistance = (a: Candidate, b: Candidate) => a.km - b.km || b.hotelCount - a.hotelCount;

/**
 * Every place we would offer beside the chosen ones, with its distance to the nearest of
 * them in the same country; with `countryCode`, every one in that country instead,
 * wherever the chosen ones are.
 */
export function nearestPlaces(
  entries: SearchEntry[],
  chosen: Place[],
  { travellerIds = TRAVELLER_PLACE_IDS, countryCode }: { travellerIds?: ReadonlySet<string>; countryCode?: CountryCode } = {},
): Candidate[] {
  const chosenIds = new Set(chosen.map((p) => p.id));
  const covered = coveredRegions(chosenIds);
  return entries.flatMap(({ place, hotelCount }) => {
    if (chosenIds.has(place.id) || isPickerOnly(place.id) || covered.has(place.id)) return [];
    const traveller = travellerIds.has(place.id);
    if (!traveller && hotelCount < MIN_HOTELS_OTHER) return [];
    if (countryCode && place.countryCode !== countryCode) return [];
    const [closest] = chosen
      .filter((c) => countryCode || c.countryCode === place.countryCode)
      .map((c) => ({ nearest: c, km: Math.round(distanceKm(c, place)) }))
      .sort((a, b) => a.km - b.km);
    return closest ? [{ place, ...closest, hotelCount, traveller }] : [];
  });
}

/**
 * Up to 6 places near the chosen ones, in the same country as the chosen place they
 * are nearest to, ranked by distance (whole km) and then hotel count. In turn, until
 * there are 3:
 *   1. traveller places within 150 km;
 *   2. other places with 30+ hotels within 150 km;
 *   3. traveller places further away in the same country;
 *   4. other places with 30+ hotels further away in the same country.
 */
export function nearbyPlaces(
  entries: SearchEntry[],
  chosen: Place[],
  travellerIds: ReadonlySet<string> = TRAVELLER_PLACE_IDS,
): Suggestion[] {
  const candidates = nearestPlaces(entries, chosen, { travellerIds });

  const near = (c: Candidate) => c.km <= NEARBY_KM;
  const tiers = [
    (c: Candidate) => c.traveller && near(c),
    (c: Candidate) => !c.traveller && near(c),
    (c: Candidate) => c.traveller && !near(c),
    (c: Candidate) => !c.traveller && !near(c),
  ];
  const picked: Candidate[] = [];
  for (const tier of tiers) {
    if (picked.length >= MIN_NEARBY) break;
    picked.push(...candidates.filter(tier).sort(byDistance));
  }
  return picked
    .slice(0, MAX_NEARBY)
    .sort(byDistance)
    .map(({ place, km }) => ({ place, km }));
}

/**
 * For an empty trip: the hand-picked list in traveller-places.json ("featured"), in
 * its order. An id we don't know is skipped, never replaced by another place.
 */
export function popularPlaces(
  entries: SearchEntry[],
  featuredIds: readonly string[] = travellerPlaces.featured,
): Suggestion[] {
  const byId = new Map(entries.map((entry) => [entry.place.id, entry.place]));
  return featuredIds.flatMap((id) => {
    const place = byId.get(id);
    return place ? [{ place, km: null }] : [];
  });
}

export function suggestPlaces(entries: SearchEntry[], chosen: Place[]): Suggestions {
  return chosen.length
    ? { heading: "Near your places", places: nearbyPlaces(entries, chosen) }
    : { heading: "Popular in Southeast Asia", places: popularPlaces(entries) };
}
