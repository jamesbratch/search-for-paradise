// SERVER ONLY. A route from our own tagged places, for when the AI can't answer.

import { distanceKm } from "../geo";
import { buildLeg, legHint } from "../legs";
import type { SearchEntry } from "../place-search";
import { TRAVELLER_PLACE_IDS } from "../suggest-places";
import { transportFor } from "../transport";
import { LATEST_PLACES } from "../traveller-places";
import { nightsBetween, splitNightsByWeight } from "../trip-logic";
import type { CountryCode, Place } from "../types";
import { coveredBy, HOPPING, meets, summaryOf } from "./interest-tags";
import { type Interest, INTERESTS, type Pace, stopRange, type SuggestRequest } from "./options";
import { isSameStay, resortFor } from "./near-stops";
import { tagsOf } from "./place-tags";
import { inShortestOrder, islandOf, MAX_STOP_KM } from "./route-order";
import type { SuggestedRoute } from "./service";

/** The nights a stop should get before another one is added, within the pace's range of stops. */
const NIGHTS_A_STOP: Record<Pace, number> = { relaxed: 5, balanced: 4, packed: 3 };

/** What makes a route better, in points. */
const NEW_INTEREST = 3;
const KM_A_POINT = 150;
/** Two full areas side by side (near-stops.ts) are allowed, but somewhere new is better. */
const TOO_CLOSE_KM = 15;
const TOO_CLOSE = 2;
/** For a stop that meets none of the interests. */
const FILLER = 3;

/**
 * Where a country is best known for an interest, chosen by us, for when tags and hotels can't tell:
 * Phuket and Krabi are tagged for diving too. A route for that interest has at least one of these,
 * as far as its number of stops and the distance rule allow. Each must be tagged for the interest.
 */
export const BEST_KNOWN: Partial<Record<CountryCode, Partial<Record<Interest, readonly string[]>>>> = {
  PH: {
    beaches: ["agoda-15903", "area-el-nido"], // Boracay
    diving: ["area-moalboal", "area-coron", "area-malapascua"],
    surf: ["agoda-18041"], // Siargao
    // Banaue, and Panglao for Bohol: the base for the Chocolate Hills, Loboc river and tarsier sanctuary as day trips.
    nature: ["agoda-19476", "area-panglao"],
  },
  TH: {
    beaches: ["koh-phi-phi", "krabi-ao-nang", "area-railay", "agoda-17198"], // Koh Samui
    diving: ["agoda-17389", "agoda-17191"], // Koh Tao, and Khao Lak for the Similan Islands
    nature: ["agoda-7401", "agoda-105996"], // Chiang Mai, Khao Sok
    culture: ["agoda-7401", "agoda-17704"], // Chiang Mai, Ayutthaya
  },
  ID: {
    beaches: ["area-gili-trawangan", "area-nusa-lembongan"],
    diving: ["area-gili-trawangan", "area-nusa-penida", "area-nusa-lembongan"],
    surf: ["area-uluwatu", "area-kuta-lombok"],
    nature: ["area-ubud", "agoda-716194"], // Bromo
    culture: ["area-ubud", "agoda-14018"], // Yogyakarta
  },
  VN: { culture: ["agoda-16552", "agoda-3738"] }, // Hoi An, Hue
};

/**
 * A route of our own keeps to where travellers mostly stay: the lists we have checked routes
 * from. Other tagged places are offered beside a trip instead, as ideas and chips, and to the AI.
 */
const isForRoutes = (placeId: string) =>
  TRAVELLER_PLACE_IDS.has(placeId) || LATEST_PLACES.includes(placeId) || ALSO_FOR_ROUTES.has(placeId);
const ALSO_FOR_ROUTES: ReadonlySet<string> = new Set([
  "agoda-671651", // Baler
  "agoda-688629", // Catanduanes
  "agoda-512984", // Mentawai Island
  "agoda-710778", // Pangkalan Bun
  "agoda-669494", // Bitung
  "agoda-702158", // San Jose (Mindoro)
  "agoda-12384", // Lampang
  "agoda-21253", // Lamphun
  "agoda-669514", // Wiang Kaen
]);

type Candidate = {
  place: Place;
  hotelCount: number;
  /** The interests its tags meet, each once. */
  met: Interest[];
  island: string | null;
};

const islandsIn = (stops: Candidate[]) => new Set(stops.flatMap((s) => s.island ?? []));

/**
 * One route for the request, or null where our list has fewer than two places to use.
 *
 * Only places with tags are used, and only those with hotels. A place held back for travel
 * advice (held-back.ts) has no tags, so none of those can be here. Each interest counts once for a place, however many of its tags fit. No journey
 * times: only the same rough guides as the trip's own leg cards.
 */
export function fallbackRoute(request: SuggestRequest, entries: SearchEntry[]): SuggestedRoute | null {
  const range = nightsBetween(request.startDate, request.endDate);
  if (!range.ok) return null;
  const { nights } = range;
  const { interests, pace } = request;

  const all = entries.flatMap(({ place, hotelCount }): Candidate[] => {
    const tags = tagsOf(place.id);
    if (place.countryCode !== request.countryCode || !tags.length || hotelCount < 1 || !isForRoutes(place.id)) return [];
    return [{
      place,
      hotelCount,
      met: meets(place.id, interests),
      island: islandOf(place.id),
    }];
  });
  // Our stays are long ones: a city gives way to a beach or resort place near it (near-stops.ts).
  const candidates = all.filter((c) => !resortFor(c.place, all, interests));
  const stops = stopRange(pace, nights, candidates.length);
  if (stops.max < 2) return null;
  const wantedStops = Math.min(Math.max(Math.floor(nights / NIGHTS_A_STOP[pace]), stops.min), stops.max);
  const hopping = interests.includes(HOPPING);

  const suits = (c: Candidate) => c.met.length > 0 || (hopping && c.island !== null);
  /** What a place adds to a route, but for how far away it is. */
  const worth = (route: Candidate[], c: Candidate) => {
    const covered = new Set(route.flatMap((s) => s.met));
    const newIsland = hopping && c.island !== null && !islandsIn(route).has(c.island);
    return (
      c.met.filter((i) => !covered.has(i)).length * NEW_INTEREST +
      c.met.length +
      Number(newIsland) -
      (suits(c) ? 0 : FILLER) +
      // Only decides between places that are otherwise alike.
      Math.log10(c.hotelCount) / 5
    );
  };

  const bestKnown = interests.flatMap((i) => {
    const ids = BEST_KNOWN[request.countryCode]?.[i];
    return ids ? [ids] : [];
  });

  /** Of the chosen interests with best-known places, those that none of these is one for. */
  const missingFrom = (route: Candidate[]) => bestKnown.filter((ids) => !route.some((s) => ids.includes(s.place.id)));

  /** Grown from one place, adding the best next one each time: first, one best known for each interest. */
  function grow(first: Candidate) {
    const route = [first];
    while (route.length < wantedStops) {
      const options = candidates
        .filter((c) => !route.some((s) => isSameStay(s, c)))
        .map((c) => {
          const [nearest] = route.map((s) => ({ s, km: distanceKm(s.place, c.place) })).sort((a, b) => a.km - b.km);
          const sameLand = transportFor(nearest.s.place.id).landmass === transportFor(c.place.id).landmass;
          const tooClose = nearest.km < TOO_CLOSE_KM && sameLand ? TOO_CLOSE : 0;
          return { c, km: nearest.km, points: worth(route, c) - nearest.km / KM_A_POINT - tooClose };
        })
        // The distance rule.
        .filter(({ km }) => km <= MAX_STOP_KM)
        // One that meets nothing only makes up the fewest stops for the pace.
        .filter(({ c }) => suits(c) || route.length < stops.min)
        .sort((a, b) => Number(suits(b.c)) - Number(suits(a.c)) || b.points - a.points);
      if (!options.length) break;
      const missing = missingFrom(route);
      const fills = (c: Candidate) => missing.filter((ids) => ids.includes(c.place.id)).length;
      route.push(options.reduce((a, b) => (fills(b.c) > fills(a.c) ? b : a)).c);
    }
    return route;
  }

  // Outward from the strongest place that has another within reach: most interests met, then most hotels.
  const matched = (c: Candidate) => c.met.length + Number(hopping && c.island !== null);
  const ranked = candidates.toSorted((a, b) => matched(b) - matched(a) || b.hotelCount - a.hotelCount);
  // From the next strongest only where that one leaves out more of the best-known places.
  let best: Candidate[] | undefined;
  for (const first of ranked) {
    const route = grow(first);
    if (route.length >= 2 && (!best || missingFrom(route).length < missingFrom(best).length)) best = route;
    if (best && !missingFrom(best).length) break;
  }
  if (!best) return null;
  const biggest = candidates.reduce((a, b) => (b.hotelCount > a.hotelCount ? b : a)).place;
  const ordered = inShortestOrder(best, biggest);
  // A little longer where more of the interests are met; two stops share the nights evenly, so neither has over half.
  const split = splitNightsByWeight(nights, ordered.map((s) => (ordered.length === 2 ? 1 : 4 + s.met.length)));
  if (!split.ok) return null;

  const places = ordered.map((s) => s.place);
  return {
    title: `${ordered[0].place.name} to ${ordered[ordered.length - 1].place.name}`,
    chips: coveredBy(places, interests).slice(0, 4).map((i) => INTERESTS[i]),
    summary: summaryOf(places, interests),
    stops: ordered.map(({ place }, i) => {
      const from = ordered[i - 1]?.place;
      return {
        place,
        nights: split.nights[i],
        ...(from && {
          travel: legHint(buildLeg({ from, to: place, fromTransport: transportFor(from.id), toTransport: transportFor(place.id), date: request.startDate })),
        }),
      };
    }),
  };
}
