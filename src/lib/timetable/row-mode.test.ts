import { describe, expect, it } from "vitest";
import { boatsFirst, listsNoBoat, rowMode, type TimetableRow, modeLine, timetableModes, type TransportType } from "./types";

const timetableSummary = (...args: Parameters<typeof timetableModes>) => timetableModes(...args).map(modeLine);

const row = (type: TransportType, ...classes: string[]): TimetableRow => ({
  type,
  priceUsd: { min: 26.33, max: 26.84 },
  durationMinutes: { min: 270, max: 310 },
  classes: classes.map((name) => ({ name, departures: ["06:30"] })),
});
const timetable = (...rows: TimetableRow[]) => ({ routes: [{ name: "A - B", link: null, rows }] });
/** Koh Rong to Kep, as 12Go gave it in December 2026: one "van" row. */
const KOH_RONG_KEP = row("van", "Minivan", "Van 15pax", "Van + Ferry");

describe("rowMode", () => {
  it("shows the boat 12Go names only in a class, on a leg no road covers", () => {
    expect(rowMode(KOH_RONG_KEP, true)).toEqual({ icon: "⛴🚐", label: "Boat + van", boat: true });
    // The figures stay 12Go's own.
    expect(timetableSummary(timetable(KOH_RONG_KEP), true)).toEqual(["⛴🚐 Boat + van · US$26–27 · 4 h 30–5 h 10"]);
  });

  it("elsewhere needs every class to name a boat, as the others may go by land", () => {
    expect(rowMode(KOH_RONG_KEP).label).toBe("Van");
    expect(rowMode(row("bus", "VIP Bus + Ferry", "Bus + Catamaran")).label).toBe("Boat + bus");
  });

  it("calls a van row with only a boat in it a boat", () => {
    expect(rowMode(row("van", "Boat 7pax"))).toEqual({ icon: "⛴", label: "Boat", boat: true }); // Malapascua to Bantayan
  });

  it("leaves ferries, flights and rows without a boat or without classes alone", () => {
    expect(rowMode(row("ferry", "Speedboat & Van"), true).label).toBe("Ferry");
    expect(rowMode(row("flight", "Economy"), true).label).toBe("Flight");
    expect(rowMode(row("van", "Minivan"), true).label).toBe("Van");
    expect(rowMode(row("van"), true).label).toBe("Van");
  });

  it("puts boats first, then trips with a boat in them", () => {
    const rows = [row("taxi", "SUV"), KOH_RONG_KEP, row("ferry", "Ferry")];
    expect(boatsFirst(rows, true).map((r) => r.type)).toEqual(["ferry", "van", "taxi"]);
  });
});

describe("listsNoBoat", () => {
  it("is true only for land transport with no boat named anywhere", () => {
    expect(listsNoBoat(timetable(row("van", "Minivan")), true)).toBe(true);
    expect(listsNoBoat(timetable(KOH_RONG_KEP), true)).toBe(false);
    expect(listsNoBoat(timetable(row("van", "Minivan"), row("ferry", "Ferry")), true)).toBe(false);
    expect(listsNoBoat(timetable(row("flight", "Economy")), true)).toBe(false);
    expect(listsNoBoat({ routes: [] }, true)).toBe(false);
  });
});
