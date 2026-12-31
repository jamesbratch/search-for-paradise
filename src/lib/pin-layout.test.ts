import { describe, expect, it } from "vitest";
import { placeEntries } from "./place-index";
import { type Box, fitStops, namesThatFit, placeExtraPins, placeNames, type Point, spread, touches } from "./pin-layout";

const closest = (pins: Point[]) => Math.min(...pins.flatMap((a, i) => pins.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
const place = (id: string) => placeEntries.find((e) => e.place.id === id)!.place;

/** The trip map at 390 × 844, as RouteMap measures it: the panel's height, then what lies over the map. */
const HEIGHT = 803;
const phone = (covered: number) => ({
  width: 390,
  height: HEIGHT,
  inset: { left: 6, right: 6, top: 6, bottom: covered + 24 },
  obstacles: [
    { left: 4, top: HEIGHT - covered - 56, right: 196, bottom: HEIGHT - covered - 24 },
    { left: 247, top: 4, right: 386, bottom: 56 },
  ] satisfies Box[],
  radius: 18,
  gap: 44,
  maxZoom: 10,
});
const SIZES: [string, number][] = [["small", 591], ["half", 422], ["large", 95], ["full screen", 0]];

describe("pins that would hide each other", () => {
  it("move apart, and the others stay", () => {
    const far = { x: 300, y: 300 };
    const pins = spread([{ x: 100, y: 100 }, { x: 103, y: 100 }, far], 44);
    expect(closest(pins)).toBeGreaterThanOrEqual(43);
    expect(pins[2]).toEqual(far);
    // Evenly, each to its own side.
    expect(pins[0].x + pins[1].x).toBeCloseTo(203);
    expect(pins[0].x).toBeLessThan(pins[1].x);
  });

  it("even in one spot, and many of them", () => {
    expect(closest(spread(Array(3).fill({ x: 50, y: 50 }), 44))).toBeGreaterThan(40);
    expect(closest(spread(Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 5, y: i })), 44))).toBeGreaterThan(36);
  });
});

describe("fitting the stops on a 390 px phone", () => {
  // The live route that showed it, then every so many places in our list, near and far apart.
  const cebu = ["area-coron", "area-cebu-city", "area-moalboal", "area-malapascua", "area-loboc", "area-panglao"].map(place);
  const all = placeEntries.map((e) => e.place);
  const neighbours = (from: number, count: number) =>
    all.toSorted((a, b) => Math.hypot(a.lat - all[from].lat, a.lng - all[from].lng) - Math.hypot(b.lat - all[from].lat, b.lng - all[from].lng)).slice(0, count);
  const routes = [cebu, ...[0, 40, 90, 150, 200].flatMap((n) => [neighbours(n % all.length, 5), [...neighbours(n % all.length, 3), all[(n * 7 + 13) % all.length], all[(n * 3 + 29) % all.length]]])];

  it.each(SIZES)("%s map: every pin whole, apart, and under nothing", (_, covered) => {
    const view = phone(covered);
    for (const stops of routes) {
      const { pins } = fitStops(stops, view);
      const names = stops.map((s) => s.name).join();
      expect(closest(pins), names).toBeGreaterThanOrEqual(36);
      for (const pin of pins) {
        expect(view.obstacles.some((o) => touches(pin, 17.5, o)), names).toBe(false);
        expect(pin.x, names).toBeGreaterThanOrEqual(23);
        expect(pin.x, names).toBeLessThanOrEqual(367);
        expect(pin.y, names).toBeGreaterThanOrEqual(23);
        expect(pin.y, names).toBeLessThanOrEqual(HEIGHT - covered - 41);
      }
    }
  });

  it("gives the view the pins are for", () => {
    const view = { ...phone(0), obstacles: [], inset: { left: 0, right: 0, top: 0, bottom: 0 } };
    const one = fitStops([{ lat: 8, lng: 98 }], view);
    expect(one).toMatchObject({ zoom: 10, pins: [{ x: 195, y: HEIGHT / 2 }] });
    expect(one.center[0]).toBeCloseTo(98);
    expect(one.center[1]).toBeCloseTo(8);
  });

  it("does its best with more stops than there is room for, quickly", () => {
    const started = performance.now();
    const { pins } = fitStops(Array.from({ length: 60 }, (_, i) => ({ lat: 8 + (i % 7) / 50, lng: 98 + i / 90 })), phone(591));
    expect(pins.every((p) => p.x >= 24 && p.x <= 366 && p.y >= 24)).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

it("shows a name only where it covers no number and no other name", () => {
  const pins = [{ x: 100, y: 100 }, { x: 110, y: 145 }, { x: 300, y: 100 }, { x: 330, y: 105 }];
  expect(namesThatFit(pins, ["Cebu City", "Moalboal", "Loboc", "Panglao"], 18)).toEqual([false, true, false, true]);
});

it("offers another place only where its pin has room", () => {
  const at = (x: number): Point => ({ x, y: 0 });
  const place = (stop: string | null, ...extra: Point[]) =>
    placeExtraPins([{ spot: at(0), name: stop }], extra.map((spot) => ({ spot, name: "Ekas" })), { radius: 18, gap: 40 });
  expect(place(null, at(39), at(40), at(79), at(300))).toEqual(["hidden", "named", "hidden", "named"]);
  // Under a stop's name; and clear of it, but with a name of its own that would cover it.
  expect(place("Kuta (Lombok)", { x: 45, y: 30 }, { x: 50, y: -10 })).toEqual(["hidden", "pin"]);
});

describe("names round their pins", () => {
  const bounds = { left: 0, top: 0, right: 300, bottom: 200 };
  const size = { width: 80, height: 20 };

  it("go below when there is room", () => {
    expect(placeNames([{ x: 150, y: 100 }], [size], { radius: 18, bounds })).toEqual([{ left: 110, top: 120, right: 190, bottom: 140 }]);
  });

  it("move to another side by an edge, an obstacle or another pin", () => {
    const [atBottom] = placeNames([{ x: 150, y: 180 }], [size], { radius: 18, bounds });
    expect(atBottom!.bottom).toBeLessThan(180 - 18);
    const [atEdge] = placeNames([{ x: 280, y: 100 }], [size], { radius: 18, bounds });
    expect(atEdge!.right).toBeLessThanOrEqual(300);
    const three = placeNames([{ x: 100, y: 80 }, { x: 144, y: 80 }, { x: 122, y: 118 }], [size, size, size], { radius: 18, bounds });
    expect(three.every(Boolean)).toBe(true);
  });

  it("are left out without room", () => {
    expect(placeNames([{ x: 20, y: 20 }], [size], { radius: 18, bounds: { left: 0, top: 0, right: 40, bottom: 40 } })).toEqual([null]);
  });
});
