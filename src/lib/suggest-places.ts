// Places to offer as chips under "Your places", worked out from our own data only:
// positions, countries and hotel counts. No descriptions and no claims about them.

import travellerPlaces from "../data/traveller-places.json";
import { distanceKm } from "./geo";
import type { SearchEntry } from "./place-search";
import { isPickerOnly, REGIONS, regionOf } from "./regions";
import type { Place } from "./types";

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
export const MAX_POPULAR = 8;
export const MAX_POPULAR_PER_COUNTRY = 2;
export const MIN_POPULAR_COUNTRIES = 4;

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

type Candidate = { place: Place; km: number; hotelCount: number; traveller: boolean };
const byDistance = (a: Candidate, b: Candidate) => a.km - b.km || b.hotelCount - a.hotelCount;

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
  const chosenIds = new Set(chosen.map((p) => p.id));
  const covered = coveredRegions(chosenIds);
  const candidates: Candidate[] = entries.flatMap(({ place, hotelCount }) => {
    if (chosenIds.has(place.id) || isPickerOnly(place.id) || covered.has(place.id)) return [];
    const traveller = travellerIds.has(place.id);
    if (!traveller && hotelCount < MIN_HOTELS_OTHER) return [];
    const sameCountry = chosen.filter((c) => c.countryCode === place.countryCode);
    if (sameCountry.length === 0) return [];
    const km = Math.round(Math.min(...sameCountry.map((c) => distanceKm(c, place))));
    return [{ place, km, hotelCount, traveller }];
  });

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
 * For an empty trip, from the traveller places: at most 8, at most 2 per country,
 * from at least 4 countries, the most hotels first. Thailand's are the full guides.
 * Whole regions (all of Bali) are left out: they're a question, not a stop.
 */
export function popularPlaces(
  entries: SearchEntry[],
  travellerIds: ReadonlySet<string> = TRAVELLER_PLACE_IDS,
): Suggestion[] {
  const pool = entries
    .filter(({ place }) => travellerIds.has(place.id) && !regionOf(place.id))
    .filter(({ place }) => place.countryCode !== "TH" || place.kind === "curated")
    .sort((a, b) => b.hotelCount - a.hotelCount);

  const picked: SearchEntry[] = [];
  const inCountry = (code: string) => picked.filter((e) => e.place.countryCode === code).length;
  for (const entry of pool) {
    if (picked.length >= MAX_POPULAR) break;
    if (inCountry(entry.place.countryCode) < MAX_POPULAR_PER_COUNTRY) picked.push(entry);
  }

  // Too few countries: swap the last second-of-a-country for the best of a new one.
  const countries = () => new Set(picked.map((e) => e.place.countryCode));
  for (const entry of pool) {
    if (countries().size >= MIN_POPULAR_COUNTRIES) break;
    if (countries().has(entry.place.countryCode)) continue;
    const second = picked.findLastIndex((e) => inCountry(e.place.countryCode) > 1);
    if (second === -1) break;
    picked.splice(second, 1);
    picked.push(entry);
  }
  return picked
    .sort((a, b) => b.hotelCount - a.hotelCount)
    .map(({ place }) => ({ place, km: null }));
}

export function suggestPlaces(entries: SearchEntry[], chosen: Place[]): Suggestions {
  return chosen.length
    ? { heading: "Near your places", places: nearbyPlaces(entries, chosen) }
    : { heading: "Popular in Southeast Asia", places: popularPlaces(entries) };
}
