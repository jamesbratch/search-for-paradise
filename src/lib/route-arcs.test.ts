import { describe, expect, it } from "vitest";
import { getPlace } from "./place-index";
import { ARC_BEND, arc, arcMiddle, LEG_MODE_ICON, legMode, miniMapPadding, tripArcs } from "./route-arcs";
import type { Timetable, TransportType } from "./timetable/types";

/** How far each point is from the straight line a→b, as a share of its length. */
function bows(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const length = Math.hypot(dx, dy);
  return arc(a, b).map(([lng, lat]) => Math.abs((lng - a.lng) * dy - (lat - a.lat) * dx) / length / length);
}

describe("route arcs", () => {
  const a = { lat: 10, lng: 120 };
  const b = { lat: 10, lng: 122 };

  it("run from one stop to the next", () => {
    const points = arc(a, b);
    expect(points[0]).toEqual([120, 10]);
    expect(points.at(-1)).toEqual([122, 10]);
    const [lng] = arcMiddle(a, b);
    expect(lng).toBeCloseTo(121);
  });

  it("bend gently: 10–15% of the leg's length at most", () => {
    expect(ARC_BEND).toBeGreaterThanOrEqual(0.1);
    expect(ARC_BEND).toBeLessThanOrEqual(0.15);
    const widest = Math.max(...bows(a, b));
    expect(widest).toBeCloseTo(ARC_BEND, 2);
    expect(widest).toBeLessThanOrEqual(0.15);
  });

  it("keep El Nido → Panglao north of Negros' southern tip (Dumaguete)", () => {
    const elNido = getPlace("area-el-nido")!;
    const panglao = getPlace("area-panglao")!;
    const dumaguete = getPlace("agoda-18871")!;
    expect(dumaguete.name).toBe("Dumaguete");
    const lowest = Math.min(...arc(elNido, panglao).map(([, lat]) => lat));
    expect(lowest).toBeGreaterThan(dumaguete.lat + 0.15);
    // Barely below Panglao itself: no swing out across the sea.
    expect(lowest).toBeGreaterThan(panglao.lat - 0.05);
  });

  it("leave room around a mini map's stops: 15% of each side, at least 24px, and clear of the credit", () => {
    expect(miniMapPadding(343, 160)).toEqual({ top: 24, bottom: 48, left: 51, right: 51 });
    expect(miniMapPadding(488, 400)).toEqual({ top: 60, bottom: 60, left: 73, right: 73 });
    expect(miniMapPadding(100, 100)).toEqual({ top: 24, bottom: 48, left: 24, right: 24 });
  });

  it("make one line per leg", () => {
    const arcs = tripArcs([a, b, { lat: 11, lng: 123 }]);
    expect(arcs.features).toHaveLength(2);
    expect(arcs.features[1].geometry.coordinates[0]).toEqual([122, 10]);
  });
});

describe("legMode (the icon at a leg's middle)", () => {
  const timetable = (...types: TransportType[]): Timetable => ({
    routes: [
      {
        name: "A - B",
        link: null,
        rows: types.map((type) => ({ type, priceUsd: null, durationMinutes: null, classes: [] })),
      },
    ],
  });
  const noAirports = { from: null, to: null };

  it("is a flight only for legs the cards call flights, between two different airports", () => {
    const airports = { from: "ENI", to: "TAG" };
    expect(legMode({ guide: "flight", airports, timetable: null })).toBe("flight");
    expect(legMode({ guide: "flight", airports, timetable: timetable("ferry") })).toBe("flight");
    expect(legMode({ guide: "flight", airports: { from: "MPH", to: "MPH" }, timetable: null })).toBe("unknown");
    expect(legMode({ guide: "short", airports, timetable: timetable("flight") })).toBe("unknown");
    expect(LEG_MODE_ICON.flight.icon).toBe("✈");
  });

  it("is a taxi on a local trip, whatever else is known", () => {
    expect(legMode({ guide: "local", airports: { from: "A", to: "B" }, timetable: timetable("ferry") })).toBe("local");
    expect(LEG_MODE_ICON.local).toEqual({ icon: "🚕", label: "Short local trip" });
  });

  it("is a ferry only when 12Go's timetable for the leg lists ferries and nothing else", () => {
    expect(legMode({ guide: "short", airports: noAirports, timetable: timetable("ferry", "ferry") })).toBe("ferry");
    expect(legMode({ guide: "long", airports: noAirports, timetable: timetable("ferry") })).toBe("ferry");
    expect(legMode({ guide: "short", airports: noAirports, timetable: timetable("ferry", "van") })).toBe("unknown");
    expect(LEG_MODE_ICON.ferry.icon).toBe("⛴");
  });

  it("is road only when the timetable lists buses, vans or taxis and nothing else", () => {
    expect(legMode({ guide: "short", airports: noAirports, timetable: timetable("van", "bus") })).toBe("road");
    expect(legMode({ guide: "long", airports: noAirports, timetable: timetable("taxi") })).toBe("road");
    expect(legMode({ guide: "short", airports: noAirports, timetable: timetable("bus", "train") })).toBe("unknown");
    expect(LEG_MODE_ICON.road.icon).toBe("🚐");
  });

  it("is a boat and road trip when no road goes all the way", () => {
    const mode = (crossesWater: boolean, ...types: TransportType[]) =>
      legMode({ guide: "short", airports: noAirports, timetable: timetable(...types), crossesWater });
    expect(mode(true, "van")).toBe("boat-road");
    expect(mode(true, "ferry", "bus")).toBe("boat-road");
    expect(mode(true, "ferry")).toBe("ferry");
    expect(mode(true, "van", "flight")).toBe("unknown");
    expect(mode(false, "van")).toBe("road");
  });

  it("is the neutral dot otherwise, whatever the distance: never guessed", () => {
    for (const guide of ["short", "long"] as const) {
      expect(legMode({ guide, airports: noAirports, timetable: null })).toBe("unknown");
      expect(legMode({ guide, airports: noAirports, timetable: { routes: [] } })).toBe("unknown");
      expect(legMode({ guide, airports: noAirports, timetable: timetable() })).toBe("unknown");
    }
    expect(LEG_MODE_ICON.unknown.icon).toBe("");
  });

  it("reads only the leg's own route, not nearby departure points", () => {
    const withNearby: Timetable = {
      routes: [...timetable("ferry").routes, { name: "C - B", link: null, rows: timetable("bus").routes[0].rows }],
    };
    expect(legMode({ guide: "short", airports: noAirports, timetable: withNearby })).toBe("ferry");
  });
});
