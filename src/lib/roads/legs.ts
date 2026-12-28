// SERVER ONLY. Every leg the cron run may look up a road for (worker/index.ts).

import { distanceKm } from "../geo";
import { buildLeg, isRoadLeg } from "../legs";
import { coveragePlaces, LATEST_PLACES, NEW_PLACES } from "../timetable/coverage";
import { transportFor } from "../transport";
import type { Place } from "../types";

export type RoadLeg = { from: Place; to: Place };

/**
 * Each pair of places whose card may show a drive time, by the card's own test, so never
 * an island or flight leg. Between two traveller places first (those of LATEST_PLACES,
 * then NEW_PLACES, before the others), then from one, then the rest; the shortest first in each.
 */
export function roadLegs(): RoadLeg[] {
  const places = coveragePlaces.map(({ place, traveller }) => ({ place, traveller, transport: transportFor(place.id) }));
  const newness = new Map([...NEW_PLACES.map((id): [string, number] => [id, 1]), ...LATEST_PLACES.map((id): [string, number] => [id, 2])]);
  const legs = places.flatMap((a, i) =>
    places.slice(i + 1).flatMap((b) => {
      // Most pairs share no land: a quick way past them.
      if (a.transport.landmass !== b.transport.landmass) return [];
      const [from, to] = [a.place, b.place];
      if (!isRoadLeg(buildLeg({ from, to, fromTransport: a.transport, toTransport: b.transport, date: "" }))) return [];
      const travellers = Number(a.traveller) + Number(b.traveller);
      const first = travellers === 2 ? Math.max(newness.get(from.id) ?? 0, newness.get(to.id) ?? 0) : 0;
      return [{ from, to, travellers, first, km: distanceKm(from, to) }];
    }),
  );
  return legs.sort((a, b) => b.travellers - a.travellers || b.first - a.first || a.km - b.km).map(({ from, to }) => ({ from, to }));
}
