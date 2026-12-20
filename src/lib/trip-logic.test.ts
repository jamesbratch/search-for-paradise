import { describe, expect, it } from "vitest";
import {
  addStop,
  assignedNights,
  changeNights,
  moveStop,
  nightsBetween,
  nightsStatus,
  removeStop,
  splitNights,
  stopDates,
  suggestOrder,
} from "./trip-logic";
import type { TripStop } from "./types";

const makeStops = (...entries: [string, number][]): TripStop[] =>
  entries.map(([destinationId, nights], order) => ({
    destinationId,
    order,
    nights,
  }));
const ids = (stops: TripStop[]) => stops.map((s) => s.destinationId);

describe("nightsBetween", () => {
  it.each([
    ["2026-11-03", "2026-11-24", 21],
    ["2026-11-03", "2026-11-04", 1],
    ["2026-01-30", "2026-02-02", 3],
    ["2026-12-30", "2027-01-02", 3],
    ["2028-02-28", "2028-03-01", 2], // leap year
    ["2026-03-28", "2026-03-30", 2], // EU clocks change
    ["2026-01-01", "2026-03-02", 60],
  ])("%s to %s is %i nights", (start, end, nights) => {
    expect(nightsBetween(start, end)).toEqual({ ok: true, nights });
  });

  it.each([
    ["2026-11-24", "2026-11-03", "leave-not-after-arrive"],
    ["2026-11-03", "2026-11-03", "leave-not-after-arrive"],
    ["2026-01-01", "2026-03-03", "too-long"],
    ["", "2026-11-03", "invalid-date"],
    ["2026-13-01", "2026-13-04", "invalid-date"],
  ])("%s to %s is rejected as %s", (start, end, error) => {
    expect(nightsBetween(start, end)).toEqual({ ok: false, error });
  });
});

describe("suggestOrder", () => {
  it("sorts north to south without changing its input", () => {
    const input = [
      "koh-lipe",
      "koh-lanta",
      "phuket",
      "koh-phi-phi",
      "krabi-ao-nang",
    ];
    const copy = [...input];
    expect(suggestOrder(input)).toEqual([
      "krabi-ao-nang",
      "phuket",
      "koh-phi-phi",
      "koh-lanta",
      "koh-lipe",
    ]);
    expect(input).toEqual(copy);
  });
});

describe("splitNights", () => {
  it.each([
    [20, 4, [5, 5, 5, 5]],
    [21, 4, [6, 5, 5, 5]],
    [23, 4, [6, 6, 6, 5]],
    [3, 3, [1, 1, 1]],
  ])("splits %i nights over %i stops", (total, count, nights) => {
    expect(splitNights(total, count)).toEqual({ ok: true, nights });
  });

  it("returns an error when there are more stops than nights", () => {
    expect(splitNights(2, 3)).toEqual({
      ok: false,
      error: "more-stops-than-nights",
    });
  });

  it("returns an error when there are no stops", () => {
    expect(splitNights(5, 0)).toEqual({ ok: false, error: "no-stops" });
  });
});

describe("stopDates", () => {
  const trip = {
    startDate: "2026-11-24",
    endDate: "2026-12-08",
    stops: makeStops(["phuket", 5], ["koh-lanta", 3], ["koh-lipe", 6]),
  };
  const dates = stopDates(trip.startDate, trip.stops);

  it("starts on the trip start and runs without gaps", () => {
    expect(dates).toEqual([
      { checkIn: "2026-11-24", checkOut: "2026-11-29" },
      { checkIn: "2026-11-29", checkOut: "2026-12-02" },
      { checkIn: "2026-12-02", checkOut: "2026-12-08" },
    ]);
  });

  it("ends on the trip end when the nights match", () => {
    expect(nightsStatus(trip)).toEqual({ status: "matches" });
    expect(dates.at(-1)?.checkOut).toBe(trip.endDate);
  });
});

describe("nightsStatus", () => {
  it.each([
    [10, { status: "matches" }],
    [8, { status: "under", nights: 2 }],
    [11, { status: "over", nights: 1 }],
  ])("%i of 10 nights assigned", (nights, expected) => {
    expect(
      nightsStatus({
        startDate: "2026-11-03",
        endDate: "2026-11-13",
        stops: makeStops(["phuket", nights]),
      }),
    ).toEqual(expected);
  });
});

describe("editing stops", () => {
  const stops = makeStops(["phuket", 5], ["koh-lanta", 3], ["koh-lipe", 6]);

  it("adds a 1-night stop in its suggested position", () => {
    const result = addStop(stops, "koh-phi-phi");
    expect(ids(result)).toEqual(suggestOrder(ids(result)));
    expect(result[1]).toEqual({
      destinationId: "koh-phi-phi",
      order: 1,
      nights: 1,
    });
    expect(result.map((s) => s.order)).toEqual([0, 1, 2, 3]);
  });

  it("adds at the start and the end, and ignores duplicates", () => {
    expect(ids(addStop(stops, "krabi-ao-nang"))[0]).toBe("krabi-ao-nang");
    expect(ids(addStop(stops.slice(0, 2), "koh-lipe")).at(-1)).toBe("koh-lipe");
    expect(addStop(stops, "phuket")).toEqual(stops);
  });

  it("removes a stop but never the last one", () => {
    expect(removeStop(stops, "phuket")).toEqual(
      makeStops(["koh-lanta", 3], ["koh-lipe", 6]),
    );
    const single = makeStops(["phuket", 2]);
    expect(removeStop(single, "phuket")).toEqual(single);
  });

  it("moves stops and stops at either end", () => {
    expect(moveStop(stops, "koh-lipe", -1)).toEqual(
      makeStops(["phuket", 5], ["koh-lipe", 6], ["koh-lanta", 3]),
    );
    expect(moveStop(stops, "phuket", -1)).toEqual(stops);
    expect(moveStop(stops, "koh-lipe", 1)).toEqual(stops);
  });

  it("changes nights within 1 to 60", () => {
    expect(assignedNights(changeNights(stops, "phuket", 1))).toBe(15);
    expect(changeNights(stops, "phuket", -99)[0].nights).toBe(1);
    expect(changeNights(stops, "phuket", 99)[0].nights).toBe(60);
  });
});
