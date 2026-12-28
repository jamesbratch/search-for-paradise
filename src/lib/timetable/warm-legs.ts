// SERVER ONLY. The legs whose timetables the cron run keeps ready (worker/index.ts).

import { distanceKm } from "../geo";
import { buildLeg, isFlightLeg, SHORT_LEG_KM } from "../legs";
import { transportFor } from "../transport";
import type { Place } from "../types";
import { coveragePlaces } from "./coverage";

export type TimetableLeg = { from: Place; to: Place };

let legs: TimetableLeg[] | undefined;

/**
 * Both ways between traveller places in one country under SHORT_LEG_KM apart, unless
 * usually flown: where 12Go's times lead the card. The shortest first.
 */
export function timetableLegs(): TimetableLeg[] {
  if (legs) return legs;
  const places = coveragePlaces.filter((p) => p.traveller).map(({ place }) => ({ place, transport: transportFor(place.id) }));
  const found = places.flatMap((a) =>
    places.flatMap((b) => {
      const [from, to] = [a.place, b.place];
      if (from.id === to.id || from.countryCode !== to.countryCode) return [];
      const km = distanceKm(from, to);
      if (km >= SHORT_LEG_KM) return [];
      return isFlightLeg(buildLeg({ from, to, fromTransport: a.transport, toTransport: b.transport, date: "" })) ? [] : [{ from, to, km }];
    }),
  );
  return (legs = found.sort((a, b) => a.km - b.km).map(({ from, to }) => ({ from, to })));
}
