// SERVER ONLY. Which places to suggest: worked out from their tags, never by the AI.

import { distanceKm } from "../geo";
import type { PlaceTransport } from "../legs";
import type { SearchEntry } from "../place-search";
import { TRAVELLER_PLACE_IDS } from "../suggest-places";
import type { Place } from "../types";
import { type IdeasRequest, MAX_IDEAS, MIN_IDEAS } from "./describe";
import { NEAR_KM } from "./near-stops";
import { tagsOf } from "./place-tags";
import { RELATED, type Tag, tagsAmong } from "./tags";

/** Places further than this from every starting point only make up the numbers. */
export const REACH_KM = 1000;
/** So that a start in Phuket isn't answered with six of its beaches: no more than this many ideas so close together. */
export const MAX_CLOSE_TOGETHER = 2;
/** In landmasses.json: too big for "the same piece of land" to mean much. */
const MAINLAND = "mainland";

export type Selected = {
  place: Place;
  /** The interests it was chosen for, or the related ones of a close match; without interests, all its tags. */
  matches: Tag[];
  /** None of the interests, but something like one of them: too few places had any. */
  close?: true;
  /** On the island of a starting point. Never set on the mainland. */
  sameIsland?: true;
  /** The nearest starting point, in a straight line, in whole km. Null with only a country. */
  nearest: { place: Place; km: number } | null;
};

/**
 * Up to 6 tagged places with any of the interests, best first: those on the same island,
 * then those that meet the most interests (or, with none given, where travellers mostly stay),
 * then the nearest. They are in the starting points' own countries, or in
 * the one asked for. At most 2 are within 20 km of each other. Fewer than 3 are made up to 3 with, in turn: those
 * left out for being close together; the nearest close
 * matches; matches in the same countries, further away; then matches across a border.
 */
export function selectPlaces(
  entries: SearchEntry[],
  anchors: Place[],
  { interests, countryCode }: Pick<IdeasRequest, "interests" | "countryCode">,
  transportOf: (placeId: string) => Pick<PlaceTransport, "landmass">,
): Selected[] {
  const islands = new Set(anchors.map((a) => transportOf(a.id).landmass).filter((land) => land && land !== MAINLAND));
  const countries = new Set(countryCode ? [countryCode] : anchors.map((a) => a.countryCode));
  const wanted = new Set(tagsAmong(interests));
  const related = new Set([...wanted].flatMap((tag) => RELATED[tag]));

  const all = entries.flatMap(({ place, hotelCount }) => {
    const tags = tagsOf(place.id);
    if (!tags.length || anchors.some((a) => a.id === place.id)) return [];
    const [nearest = null] = anchors.map((a) => ({ place: a, km: Math.round(distanceKm(a, place)) })).sort((a, b) => a.km - b.km);
    return [{
      place,
      hotelCount,
      nearest,
      km: nearest?.km ?? 0,
      sameIsland: islands.has(transportOf(place.id).landmass),
      matches: interests.length ? tags.filter((t) => wanted.has(t)) : [...tags],
      // Each interest once, however many of its tags the place has. Without any, all count the same.
      met: interests.filter((i) => i.some((t) => tags.includes(t))).length,
      // With nothing asked for, somewhere travellers mostly stay goes before a small place nearer by.
      wellKnown: interests.length > 0 || TRAVELLER_PLACE_IDS.has(place.id),
      similar: tags.filter((t) => related.has(t)),
      home: countries.has(place.countryCode),
      // A country asked for by name is wanted however far it is.
      near: Boolean(countryCode) || !nearest || nearest.km <= REACH_KM,
    }];
  });
  type Found = (typeof all)[number];
  const byDistance = (a: Found, b: Found) => a.km - b.km || b.hotelCount - a.hotelCount;
  const byIsland = (a: Found, b: Found) => Number(b.sameIsland) - Number(a.sameIsland);
  const suits = (c: Found) => c.matches.length > 0;

  const picked: (Found & { close?: true })[] = [];
  const crowded: Found[] = [];
  for (const c of all.filter((c) => c.home && c.near && suits(c)).sort((a, b) => byIsland(a, b) || b.met - a.met || Number(b.wellKnown) - Number(a.wellKnown) || byDistance(a, b))) {
    if (picked.length === MAX_IDEAS) break;
    const beside = picked.filter((p) => distanceKm(p.place, c.place) < NEAR_KM).length;
    (beside < MAX_CLOSE_TOGETHER ? picked : crowded).push(c);
  }
  const makeUp = (list: (Found & { close?: true })[]) => picked.push(...list.sort(byDistance).slice(0, Math.max(0, MIN_IDEAS - picked.length)));
  picked.push(...crowded.slice(0, Math.max(0, MIN_IDEAS - picked.length)));
  makeUp(all.filter((c) => c.home && c.near && !suits(c) && c.similar.length > 0).map((c) => ({ ...c, matches: c.similar, close: true })));
  makeUp(all.filter((c) => c.home && !c.near && suits(c)));
  if (!countryCode) makeUp(all.filter((c) => !c.home && suits(c)));

  return picked.map(({ place, matches, close, sameIsland, nearest }) => ({
    place,
    matches,
    nearest,
    ...(close && { close }),
    ...(sameIsland && { sameIsland: true as const }),
  }));
}
