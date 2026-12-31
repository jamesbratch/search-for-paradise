// SERVER ONLY: built from the full place list.

import { distanceKm } from "../geo";
import { isHeldBack } from "../held-back";
import type { SearchEntry } from "../place-search";
import { isPickerOnly } from "../regions";
import { TRAVELLER_PLACE_IDS } from "../suggest-places";
import { isHiddenTown } from "../hidden-towns";
import { LATEST_PLACES } from "../traveller-places";
import type { CountryCode, Place } from "../types";
import { COUNTRY_CHOICES } from "./countries";
import { tagsOf } from "./place-tags";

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
};

const cityIdOf = (place: Place) =>
  place.kind === "area" ? place.parentAgodaCityId : place.agodaCityId;

/**
 * The places in a country that the AI may suggest, at most 80: every full guide, where
 * travellers mostly stay, other places with tags, then any with at least 50 hotels; within
 * each, most hotels first. Regions that are never a stop (Palawan, Cebu…) are left out:
 * their towns are candidates instead. So is every place held back for travel advice
 * (held-back.ts), hidden (hidden-towns.ts) or without hotels.
 */
export function buildCandidates(
  countryCode: CountryCode,
  entries: SearchEntry[],
): Candidate[] {
  const inCountry = entries.filter((e) => e.place.countryCode === countryCode && !isHeldBack(e.place.id));
  const rank = ({ place }: SearchEntry) => {
    if (place.kind === "curated") return 0;
    if (TRAVELLER_PLACE_IDS.has(place.id) || LATEST_PLACES.includes(place.id)) return 1;
    return tagsOf(place.id).length ? 2 : 3;
  };
  const chosen = inCountry
    .filter((e) => !isPickerOnly(e.place.id) && !isHiddenTown(e.place.id) && e.hotelCount > 0)
    .filter((e) => rank(e) < 3 || e.hotelCount >= MIN_CANDIDATE_HOTELS)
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

  return chosen.map(({ place, hotelCount }) => ({ id: place.id, name: place.name, region: region(place), hotelCount }));
}

/** Whether we know enough places in a country to suggest routes there. */
export const hasRouteIdeas = (countryCode: CountryCode, entries: SearchEntry[]): boolean =>
  buildCandidates(countryCode, entries).length >= 2;

/** Those the home page names first; any other follows. */
const FIRST: CountryCode[] = ["PH", "TH", "ID", "VN", "MY"];

/** The countries with route ideas, for the home page's buttons. */
export function routeIdeaCountries(entries: SearchEntry[]): { code: CountryCode; name: string }[] {
  const known = COUNTRY_CHOICES.filter(({ code }) => hasRouteIdeas(code, entries));
  return [
    ...FIRST.flatMap((code) => known.filter((c) => c.code === code)),
    ...known.filter((c) => !FIRST.includes(c.code)),
  ];
}
