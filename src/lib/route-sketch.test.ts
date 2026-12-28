import { describe, expect, it } from "vitest";
import { routeSketch, SKETCH } from "./route-sketch";

const gaps = (dots: { x: number; y: number }[]) =>
  dots.flatMap((a, i) => dots.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
const inside = (dots: { x: number; y: number }[], radius: number) =>
  dots.every(({ x, y }) => x >= radius && y >= radius && x <= SKETCH.width - radius && y <= SKETCH.height - radius);

describe("route sketch", () => {
  it("keeps north up and east right, with one arc a leg", () => {
    const { dots, path } = routeSketch([{ lat: 18.8, lng: 99 }, { lat: 7.9, lng: 98.4 }, { lat: -8.5, lng: 115.3 }]);
    expect(dots[0].y).toBeLessThan(dots[1].y);
    expect(dots[1].y).toBeLessThan(dots[2].y);
    expect(dots[2].x).toBeGreaterThan(dots[0].x);
    expect(path.match(/M/g)).toHaveLength(2);
  });

  it("bows to the right of the way travelled, like the map: eastwards that is south", () => {
    const { dots, path } = routeSketch([{ lat: 10, lng: 100 }, { lat: 10, lng: 110 }]);
    expect(Number(/Q\S+ (\S+)/.exec(path)![1])).toBeGreaterThan(dots[0].y);
  });

  it("puts a single stop in the middle", () => {
    expect(routeSketch([{ lat: 8, lng: 98 }])).toMatchObject({ dots: [{ x: SKETCH.width / 2, y: SKETCH.height / 2 }], path: "" });
  });

  it("separates neighbours on a long trip, and places in one spot", () => {
    const krabi = [{ lat: 8.03, lng: 98.82 }, { lat: 8.01, lng: 98.84 }, { lat: 7.74, lng: 98.77 }, { lat: 7.62, lng: 99.03 }];
    for (const stops of [[...krabi, { lat: -8.5, lng: 115.3 }], Array(3).fill(krabi[0])]) {
      const { dots, radius } = routeSketch(stops);
      expect(Math.min(...gaps(dots))).toBeGreaterThanOrEqual(radius * 2);
      expect(inside(dots, radius)).toBe(true);
    }
  });

  it("copes with the longest trip", () => {
    const { dots, radius } = routeSketch(Array.from({ length: 60 }, (_, i) => ({ lat: 8 + (i % 7) / 50, lng: 98 + i / 90 })));
    expect(inside(dots, radius)).toBe(true);
    expect(dots.every((d) => Number.isFinite(d.x + d.y))).toBe(true);
  });
});
