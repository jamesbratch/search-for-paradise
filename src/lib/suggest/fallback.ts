// SERVER ONLY. A route from our own tagged places, for when the AI can't answer.

import { distanceKm } from "../geo";
import { buildLeg, legHint } from "../legs";
import type { SearchEntry } from "../place-search";
import { transportFor } from "../transport";
import { nightsBetween, splitNightsByWeight } from "../trip-logic";
import type { Place } from "../types";
import { type Interest, INTERESTS, type Pace, stopRange, type SuggestRequest } from "./options";
import { tagsOf } from "./place-tags";
import type { SuggestedRoute } from "./service";
import type { Tag } from "./tags";

/** The form's interests as our tags: any one of them meets the interest. */
const TAGS_FOR: Partial<Record<Interest, readonly Tag[]>> = {
  beaches: ["beaches", "quiet-beaches"],
  diving: ["diving-snorkelling"],
  nightlife: ["nightlife"],
  food: ["food"],
  culture: ["culture-temples"],
  nature: ["nature-waterfalls", "hiking"],
  surf: ["surf"],
  relaxing: ["quiet-beaches", "nature-waterfalls"],
};
/** Known from the map, not from tags: met by a route with stops on two islands or more. */
const HOPPING: Interest = "island-hopping";
/** Too big to be what anyone means by an island. In landmasses.json. */
const NOT_ISLANDS = new Set(["mainland", "luzon", "mindanao", "java", "sumatra", "borneo"]);

/** The nights a stop should get before another one is added, within the pace's range of stops. */
const NIGHTS_A_STOP: Record<Pace, number> = { relaxed: 5, balanced: 4, packed: 3 };

/** What makes a route better, in points. */
const NEW_INTEREST = 3;
const KM_A_POINT = 150;
/** Two stops this close by road are much the same place to stay. */
const TOO_CLOSE_KM = 15;
const TOO_CLOSE = 2;
/** For a stop that meets none of the interests. */
const FILLER = 3;

type Candidate = {
  place: Place;
  hotelCount: number;
  /** The interests its tags meet, each once. */
  met: Interest[];
  land: string | undefined;
  island: string | null;
};

/** An area is part of its city: a route never has both. */
const overlaps = (a: Place, b: Place) => {
  const isPart = (x: Place, y: Place) => x.kind === "area" && y.kind !== "area" && x.parentAgodaCityId === y.agodaCityId;
  return a.id === b.id || isPart(a, b) || isPart(b, a);
};

const islandsIn = (stops: Candidate[]) => new Set(stops.flatMap((s) => s.island ?? []));

/** The chosen interests a route meets, in the form's order. */
const coveredBy = (stops: Candidate[], interests: Interest[]) =>
  (Object.keys(INTERESTS) as Interest[]).filter(
    (i) => interests.includes(i) && (i === HOPPING ? islandsIn(stops).size >= 2 : stops.some((s) => s.met.includes(i))),
  );

/**
 * From each stop to the nearest one left, finishing an island before leaving it. Every
 * stop is tried as the first; the shortest way wins, then the one that starts nearest
 * to the country's biggest place.
 */
function inOrder(stops: Candidate[], biggest: Place): { stops: Candidate[]; km: number } {
  const ways = stops.map((first) => {
    const left = stops.filter((s) => s !== first);
    const ordered = [first];
    let km = 0;
    while (left.length) {
      const here = ordered[ordered.length - 1];
      const away = (s: Candidate) => distanceKm(here.place, s.place);
      const sameIsland = (s: Candidate) => Number(here.island !== null && s.island === here.island);
      left.sort((a, b) => sameIsland(b) - sameIsland(a) || away(a) - away(b));
      const next = left.shift()!;
      km += away(next);
      ordered.push(next);
    }
    return { stops: ordered, km };
  });
  return ways.sort((a, b) => Math.round(a.km - b.km) || distanceKm(a.stops[0].place, biggest) - distanceKm(b.stops[0].place, biggest))[0];
}

const listOf = (words: string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** Only what our tags and the map say: which stops are on our list for which interest. */
function summaryOf(stops: Candidate[], interests: Interest[], covered: Interest[]): string {
  const says = covered.map((i) => {
    if (i === HOPPING) return `${INTERESTS[i]}: stops on ${islandsIn(stops).size} islands.`;
    const at = stops.filter((s) => s.met.includes(i));
    return `${INTERESTS[i]}: ${at.length === stops.length ? "every stop" : listOf(at.map((s) => s.place.name))}.`;
  });
  if (!covered.length) says.push("Places on our list that are near each other.");
  const missed = interests.filter((i) => !covered.includes(i)).map((i) => INTERESTS[i]);
  if (missed.length) says.push(`Not matched: ${listOf(missed)}.`);
  return says.join(" ");
}

/**
 * One route for the request, or null where our list has fewer than two places to use.
 *
 * Only places with tags are used, and only those with hotels. Leaving a place's tags empty
 * is how we hold it back, for UK travel advice say (place-tags.json), so none of those can
 * be here. Each interest counts once for a place, however many of its tags fit. No journey
 * times: only the same rough guides as the trip's own leg cards.
 */
export function fallbackRoute(request: SuggestRequest, entries: SearchEntry[]): SuggestedRoute | null {
  const range = nightsBetween(request.startDate, request.endDate);
  if (!range.ok) return null;
  const { nights } = range;
  const { interests, pace } = request;

  const candidates = entries.flatMap(({ place, hotelCount }): Candidate[] => {
    const tags = tagsOf(place.id);
    if (place.countryCode !== request.countryCode || !tags.length || hotelCount < 1) return [];
    const land = transportFor(place.id).landmass;
    return [{
      place,
      hotelCount,
      met: interests.filter((i) => TAGS_FOR[i]?.some((tag) => tags.includes(tag))),
      land,
      island: land && !NOT_ISLANDS.has(land) ? land : null,
    }];
  });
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

  /** Grown from one place, adding the best next one each time. */
  function grow(first: Candidate) {
    const route = [first];
    let points = worth([], first);
    while (route.length < wantedStops) {
      const options = candidates
        .filter((c) => !route.some((s) => overlaps(s.place, c.place)))
        .map((c) => {
          const [nearest] = route.map((s) => ({ s, km: distanceKm(s.place, c.place) })).sort((a, b) => a.km - b.km);
          const tooClose = nearest.km < TOO_CLOSE_KM && nearest.s.land === c.land ? TOO_CLOSE : 0;
          return { c, points: worth(route, c) - nearest.km / KM_A_POINT - tooClose };
        })
        // One that meets nothing only makes up the fewest stops for the pace.
        .filter(({ c }) => suits(c) || route.length < stops.min)
        .sort((a, b) => Number(suits(b.c)) - Number(suits(a.c)) || b.points - a.points);
      if (!options.length) break;
      route.push(options[0].c);
      points += options[0].points;
    }
    return { route, points: points + (hopping && islandsIn(route).size >= 2 ? NEW_INTEREST : 0) };
  }

  const [best] = candidates.map(grow).filter(({ route }) => route.length >= 2).sort((a, b) => b.points - a.points);
  if (!best) return null;
  const biggest = candidates.reduce((a, b) => (b.hotelCount > a.hotelCount ? b : a)).place;
  const ordered = inOrder(best.route, biggest).stops;
  // A little longer where more of the interests are met.
  const split = splitNightsByWeight(nights, ordered.map((s) => 4 + s.met.length));
  if (!split.ok) return null;

  const covered = coveredBy(ordered, interests);
  return {
    title: `${ordered[0].place.name} to ${ordered[ordered.length - 1].place.name}`,
    chips: covered.slice(0, 4).map((i) => INTERESTS[i]),
    summary: summaryOf(ordered, interests, covered),
    seasonNote: null,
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
