// A trip drawn as a small still picture: no map, only where its stops lie from each other.

import { ARC_BEND } from "./route-arcs";

export const SKETCH = { width: 320, height: 150 };

type Dot = { x: number; y: number };

/** Room for a dot at the edge and for an arc bowing out beyond it. */
const PADDING = { x: 28, y: 32 };

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Each stop's dot, and the arcs between them as an SVG path. North is up and distances
 * keep their proportions, except that dots which would overlap are pushed apart.
 */
export function routeSketch(stops: { lat: number; lng: number }[]): { dots: Dot[]; path: string; radius: number } {
  const radius = stops.length > 12 ? 8 : 11;
  const middle = (Math.min(...stops.map((s) => s.lat)) + Math.max(...stops.map((s) => s.lat))) / 2;
  const flat = stops.map((s) => ({ x: s.lng * Math.cos((middle * Math.PI) / 180), y: -s.lat }));
  const range = (values: number[]) => ({ from: Math.min(...values), size: Math.max(...values) - Math.min(...values) });
  const x = range(flat.map((p) => p.x));
  const y = range(flat.map((p) => p.y));
  const inner = { width: SKETCH.width - 2 * PADDING.x, height: SKETCH.height - 2 * PADDING.y };
  // One stop, or all in one spot: nothing to scale.
  const scale = x.size || y.size ? Math.min(inner.width / (x.size || 1e-9), inner.height / (y.size || 1e-9)) : 0;
  const dots = flat.map((p) => ({
    x: SKETCH.width / 2 + (p.x - x.from - x.size / 2) * scale,
    y: SKETCH.height / 2 + (p.y - y.from - y.size / 2) * scale,
  }));
  // Far enough to see the arc between two neighbours, unless there are too many to fit.
  pushApart(dots, radius * 2 + (stops.length > 12 ? 4 : 16));

  const arcs = dots.slice(1).map((to, i) => {
    const from = dots[i];
    // The same bow, to the right of the way travelled, as arc() has on the map.
    const control = {
      x: (from.x + to.x) / 2 - (to.y - from.y) * ARC_BEND * 2,
      y: (from.y + to.y) / 2 + (to.x - from.x) * ARC_BEND * 2,
    };
    return `M${round(from.x)} ${round(from.y)}Q${round(control.x)} ${round(control.y)} ${round(to.x)} ${round(to.y)}`;
  });
  return { dots: dots.map((d) => ({ x: round(d.x), y: round(d.y) })), path: arcs.join(""), radius };
}

/** Moves dots nearer than `gap` away from each other, a little at a time, inside the picture. */
function pushApart(dots: Dot[], gap: number) {
  const clamp = (value: number, max: number) => Math.min(Math.max(value, gap / 2), max - gap / 2);
  for (let round = 0, moved = true; moved && round < 60; round++) {
    moved = false;
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const [a, b] = [dots[i], dots[j]];
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance >= gap - 0.5) continue;
        moved = true;
        // In the same spot there is no direction to keep: each pair gets its own.
        const angle = distance < 0.01 ? i + j : Math.atan2(b.y - a.y, b.x - a.x);
        const step = (gap - distance) / 2;
        for (const [dot, sign] of [[a, -1], [b, 1]] as const) {
          dot.x = clamp(dot.x + sign * step * Math.cos(angle), SKETCH.width);
          dot.y = clamp(dot.y + sign * step * Math.sin(angle), SKETCH.height);
        }
      }
    }
  }
}
