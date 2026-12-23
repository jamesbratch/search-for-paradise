// DEV ONLY (used by /dev/map-styles). The trip's legs as the real map draws them:
// gentle arcs and an icon at each middle (route-arcs.ts). The preview never asks 12Go
// for timetables, so legs that aren't flights show the plain dot.

import { distanceKm } from "@/lib/geo";
import { legGuide } from "@/lib/legs";
import { arcMiddle, type LegMode, legMode } from "@/lib/route-arcs";

export type PreviewStop = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  nights: number;
  /** IATA code of the nearest airport, if any. */
  airport: string | null;
};
export type PreviewLeg = { from: string; to: string; km: number; mode: LegMode; middle: [number, number] };

export function previewLegs(stops: PreviewStop[]): PreviewLeg[] {
  return stops.slice(1).map((to, i) => {
    const from = stops[i];
    const km = Math.round(distanceKm(from, to));
    return {
      from: from.id,
      to: to.id,
      km,
      mode: legMode({
        guide: legGuide(km, from.airport !== null && to.airport !== null),
        airports: { from: from.airport, to: to.airport },
        timetable: null,
      }),
      middle: arcMiddle(from, to),
    };
  });
}
