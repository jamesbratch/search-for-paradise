// SERVER ONLY. The order of a suggested route's stops, for the AI's routes and our own.

import { distanceKm } from "../geo";
import { transportFor } from "../transport";
import type { Place } from "../types";

/**
 * The distance rule: every stop must be within this of another stop on the route, in a
 * straight line. Bangkok to Phuket (693 km) and Hue to Ho Chi Minh City (639) are; a stop
 * in the south on a route round the north of Vietnam (1,098) isn't.
 */
export const MAX_STOP_KM = 700;

/** Too big to be what anyone means by an island. In landmasses.json. */
const NOT_ISLANDS = new Set(["mainland", "luzon", "mindanao", "java", "sumatra", "borneo"]);

/** The island a place is on, or null. */
export function islandOf(placeId: string): string | null {
  const land = transportFor(placeId).landmass;
  return land && !NOT_ISLANDS.has(land) ? land : null;
}

/** The first stop too far from all the others, if there is one. */
export const tooFar = (places: Place[]): Place | undefined =>
  places.find((p) => places.length > 1 && !places.some((other) => other !== p && distanceKm(p, other) <= MAX_STOP_KM));

function* orders<T>(items: T[]): Generator<T[]> {
  if (items.length < 2) return yield items;
  for (const [i, first] of items.entries()) {
    for (const rest of orders(items.toSpliced(i, 1))) yield [first, ...rest];
  }
}

/**
 * For a route with stops. The shortest way through all the stops (six at most, so every order is tried), without
 * coming back to an island once it is left. A way and its reverse are as long as each
 * other: the one that starts nearer to `startNear` is used.
 */
export function inShortestOrder<T extends { place: Place }>(stops: T[], startNear: Place): T[] {
  const islands = new Map(stops.map(({ place }) => [place.id, islandOf(place.id)]));
  let best: { way: T[]; returns: number; km: number; start: number } | null = null;
  for (const way of orders(stops)) {
    let km = 0;
    let returns = 0;
    const left = new Set<string>();
    for (let i = 1; i < way.length; i++) {
      const [from, to] = [way[i - 1].place, way[i].place];
      km += distanceKm(from, to);
      const [was, is] = [islands.get(from.id), islands.get(to.id)];
      if (was && was !== is) left.add(was);
      if (is && is !== was && left.has(is)) returns++;
    }
    // To the metre: the same way backwards may differ in the last decimal.
    km = Math.round(km * 1000) / 1000;
    const start = distanceKm(way[0].place, startNear);
    if (!best || (returns - best.returns || km - best.km || start - best.start) < 0) best = { way, returns, km, start };
  }
  return best!.way;
}
