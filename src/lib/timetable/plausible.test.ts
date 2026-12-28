import { describe, expect, it } from "vitest";
import { getPlace } from "../place-index";
import { withoutImpossibleDrives } from "./plausible";
import type { Range, Timetable, TransportType } from "./types";

const row = (type: TransportType, min: number, max: number, className = type as string) => ({
  type, priceUsd: { min: 9, max: 12 }, durationMinutes: { min, max }, classes: [{ name: className, departures: ["08:00"] }],
});
const durations = (from: string, to: string, ...rows: ReturnType<typeof row>[]) => {
  const before: Timetable = { routes: [{ name: "A - B", link: null, rows }, { name: "Near A - B", link: null, rows: [row("van", 1, 2)] }] };
  const after = withoutImpossibleDrives(before, getPlace(from)!, getPlace(to)!);
  // All else is 12Go's own, prices above all.
  expect(after.routes[0].rows.map((r) => ({ ...r, durationMinutes: null }))).toEqual(rows.map((r) => ({ ...r, durationMinutes: null })));
  expect(after.routes[1]).toEqual(before.routes[1]);
  return after.routes[0].rows.map((r): Range | null => r.durationMinutes);
};

describe("12Go's durations", () => {
  it("lose a van too fast for Indonesia's roads, and keep the taxi: Ubud to Sanur", () => {
    expect(durations("area-ubud", "area-sanur", row("van", 15, 25), row("taxi", 45, 75))).toEqual([null, { min: 45, max: 75 }]);
  });

  it("are held to each country's own cap", () => {
    // About 119 km in a straight line: 100 minutes is 71 km/h, under Thailand's 85 but over Indonesia's 55.
    expect(durations("agoda-9395", "agoda-8584", row("bus", 100, 120))).toEqual([{ min: 100, max: 120 }]);
    expect(durations("agoda-9395", "agoda-8584", row("bus", 50, 120))).toEqual([null]);
  });

  it("keep boats, boats with a van, trains and flights, whatever their speed", () => {
    const rows = [row("ferry", 10, 20), row("van", 10, 20, "Van + Ferry"), row("train", 10, 20), row("flight", 10, 20)];
    expect(durations("area-sanur", "area-gili-trawangan", ...rows)).toEqual(rows.map((r) => r.durationMinutes));
  });

  it("leave a timetable without routes alone", () => {
    expect(withoutImpossibleDrives({ routes: [] }, getPlace("area-ubud")!, getPlace("area-sanur")!)).toEqual({ routes: [] });
  });
});
