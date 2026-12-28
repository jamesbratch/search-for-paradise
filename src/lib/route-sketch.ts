// A trip drawn as a small still picture, to lie over a map of the same view (RoutePreview).

import { fitStops } from "./pin-layout";
import { ARC_BEND } from "./route-arcs";

export const SKETCH = { width: 320, height: 150 };

/** Room for the map credit at the bottom, and the same at the other edges. */
const EDGE = 14;

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Each stop's dot, the arcs between them as an SVG path, and the map view they are drawn
 * for. Dots which would overlap are pushed apart.
 */
export function routeSketch(stops: { lat: number; lng: number }[]) {
  const many = stops.length > 12;
  const radius = many ? 8 : 11;
  const { center, zoom, pins } = fitStops(stops, {
    ...SKETCH,
    inset: { left: EDGE, top: EDGE, right: EDGE, bottom: EDGE },
    radius,
    // Far enough to see the arc between two neighbours, unless there are too many to fit.
    gap: radius * 2 + (many ? 2 : 10),
    maxZoom: 9,
  });
  const dots = pins.map((d) => ({ x: round(d.x), y: round(d.y) }));
  const arcs = dots.slice(1).map((to, i) => {
    const from = dots[i];
    // The same bow, to the right of the way travelled, as arc() has on the map.
    const control = {
      x: (from.x + to.x) / 2 - (to.y - from.y) * ARC_BEND * 2,
      y: (from.y + to.y) / 2 + (to.x - from.x) * ARC_BEND * 2,
    };
    return `M${from.x} ${from.y}Q${round(control.x)} ${round(control.y)} ${to.x} ${to.y}`;
  });
  return { dots, path: arcs.join(""), radius, center, zoom };
}
