import { describe, expect, it } from "vitest";
import { distanceKm } from "./geo";
import {
  addStop,
  assignedNights,
  buildStops,
  changeNights,
  checkTripDates,
  isPastTrip,
  localToday,
  moveStop,
  nightsBetween,
  reorderStop,
  replaceStop,
  nightsStatus,
  removeStop,
  splitNights,
  splitNightsByWeight,
  stopDates,
  suggestOrder,
  tripStatus,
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

describe("past dates", () => {
  const today = "2026-12-20";

  it("uses the local calendar date, at either end of the day", () => {
    expect(localToday(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
    expect(localToday(new Date(2026, 11, 20, 23, 59))).toBe("2026-12-20");
  });

  it("rejects arriving before today, even without a leave date", () => {
    const error = { ok: false, error: "arrive-in-past" };
    expect(checkTripDates("2026-12-19", "2026-12-27", today)).toEqual(error);
    expect(checkTripDates("2026-12-19", "", today)).toEqual(error);
  });

  it("accepts arriving today or later", () => {
    expect(checkTripDates(today, "2026-12-27", today)).toEqual({
      ok: true,
      nights: 7,
    });
    expect(checkTripDates("2027-01-03", "2027-01-05", today).ok).toBe(true);
  });

  it("still applies the other date rules", () => {
    expect(checkTripDates("", "", today)).toEqual({
      ok: false,
      error: "invalid-date",
    });
    expect(checkTripDates("2027-01-03", "2027-01-03", today)).toEqual({
      ok: false,
      error: "leave-not-after-arrive",
    });
  });

  it("treats a trip as past only after its leave date", () => {
    expect(isPastTrip({ endDate: "2026-12-19" }, today)).toBe(true);
    expect(isPastTrip({ endDate: "2026-12-20" }, today)).toBe(false);
    expect(isPastTrip({ endDate: "2026-12-21" }, today)).toBe(false);
  });
});

describe("tripStatus", () => {
  const trip = { startDate: "2027-03-01", endDate: "2027-03-11" };
  it.each([
    ["2026-12-28", { is: "ahead", days: 63 }],
    ["2027-02-28", { is: "ahead", days: 1 }],
    ["2027-03-01", { is: "now" }],
    ["2027-03-11", { is: "now" }],
    ["2027-03-12", { is: "past" }],
  ])("on %s", (today, status) => expect(tripStatus(trip, today)).toEqual(status));
});

describe("suggestOrder", () => {
  // On a line, so distances are easy to read off.
  const lngs: Record<string, number> = { a: 100, b: 101, c: 103, d: 106 };
  const positionOf = (id: string) => ({ lat: 0, lng: lngs[id] });

  it("goes to the nearest unvisited stop, starting from the first", () => {
    const stops = makeStops(["b", 2], ["d", 5], ["a", 3], ["c", 4]);
    expect(suggestOrder(stops, positionOf)).toEqual(
      makeStops(["b", 2], ["a", 3], ["c", 4], ["d", 5]),
    );
  });

  it("never changes the first stop or its input", () => {
    const stops = makeStops(["d", 1], ["a", 1], ["b", 1], ["c", 1]);
    const copy = structuredClone(stops);
    expect(ids(suggestOrder(stops, positionOf))).toEqual(["d", "c", "b", "a"]);
    expect(stops).toEqual(copy);
  });

  it("handles one stop and none", () => {
    expect(suggestOrder([], positionOf)).toEqual([]);
    expect(suggestOrder(makeStops(["a", 2]), positionOf)).toEqual(
      makeStops(["a", 2]),
    );
  });
});

describe("distanceKm", () => {
  it("measures great-circle distance", () => {
    const bangkok = { lat: 13.7563, lng: 100.5018 };
    const singapore = { lat: 1.3521, lng: 103.8198 };
    expect(distanceKm(bangkok, bangkok)).toBe(0);
    expect(distanceKm(bangkok, singapore)).toBeGreaterThan(1400);
    expect(distanceKm(bangkok, singapore)).toBeLessThan(1450);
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

describe("buildStops", () => {
  const custom = makeStops(["koh-lipe", 7], ["phuket", 2], ["koh-lanta", 3]);

  it("keeps the order places were added and splits nights evenly", () => {
    expect(buildStops([], ["koh-lipe", "agoda-9395", "area-ubud"], 10)).toEqual({
      ok: true,
      stops: makeStops(["koh-lipe", 4], ["agoda-9395", 3], ["area-ubud", 3]),
    });
  });

  it.each([12, 20, 5])(
    "keeps custom order and nights for the same places over %i nights",
    (total) => {
      expect(
        buildStops(custom, ["koh-lipe", "phuket", "koh-lanta"], total),
      ).toEqual({ ok: true, stops: custom });
    },
  );

  it("keeps nights but follows the list when a place is removed and re-added", () => {
    expect(
      buildStops(custom, ["phuket", "koh-lanta", "koh-lipe"], 12),
    ).toEqual({
      ok: true,
      stops: makeStops(["phuket", 2], ["koh-lanta", 3], ["koh-lipe", 7]),
    });
  });

  it("re-splits after a removal, an addition or a swap", () => {
    expect(buildStops(custom, ["koh-lipe", "phuket"], 9)).toEqual({
      ok: true,
      stops: makeStops(["koh-lipe", 5], ["phuket", 4]),
    });
    expect(
      buildStops(custom, ["koh-lipe", "phuket", "koh-lanta", "area-ubud"], 12),
    ).toEqual({
      ok: true,
      stops: makeStops(
        ["koh-lipe", 3],
        ["phuket", 3],
        ["koh-lanta", 3],
        ["area-ubud", 3],
      ),
    });
    expect(
      buildStops(custom, ["koh-lipe", "phuket", "area-ubud"], 10),
    ).toEqual({
      ok: true,
      stops: makeStops(["koh-lipe", 4], ["phuket", 3], ["area-ubud", 3]),
    });
  });

  it("rejects more places than nights, even for the same places", () => {
    expect(
      buildStops(custom, ["koh-lipe", "phuket", "koh-lanta"], 2),
    ).toEqual({ ok: false, error: "more-stops-than-nights" });
  });
});

describe("editing stops", () => {
  const stops = makeStops(["phuket", 5], ["koh-lanta", 3], ["koh-lipe", 6]);

  it("adds a 1-night stop at the end and ignores duplicates", () => {
    expect(addStop(stops, "krabi-ao-nang")).toEqual([
      ...stops,
      { destinationId: "krabi-ao-nang", order: 3, nights: 1 },
    ]);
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

  it("drags a stop to any position, keeping its nights", () => {
    expect(reorderStop(stops, "koh-lipe", 0)).toEqual(
      makeStops(["koh-lipe", 6], ["phuket", 5], ["koh-lanta", 3]),
    );
    expect(reorderStop(stops, "phuket", 2)).toEqual(
      makeStops(["koh-lanta", 3], ["koh-lipe", 6], ["phuket", 5]),
    );
    expect(assignedNights(reorderStop(stops, "koh-lipe", 0))).toBe(14);
  });

  it("leaves the stops alone for a drop in place or off the list", () => {
    expect(reorderStop(stops, "koh-lanta", 1)).toBe(stops);
    expect(reorderStop(stops, "koh-lanta", 3)).toBe(stops);
    expect(reorderStop(stops, "koh-lanta", -1)).toBe(stops);
    expect(reorderStop(stops, "bangkok", 0)).toBe(stops);
  });

  it("still suggests an order after a drag, from the new first stop", () => {
    const lngs: Record<string, number> = { a: 100, b: 101, c: 103 };
    const positionOf = (id: string) => ({ lat: 0, lng: lngs[id] });
    const dragged = reorderStop(makeStops(["a", 2], ["b", 3], ["c", 4]), "c", 0);
    expect(suggestOrder(dragged, positionOf)).toEqual(
      makeStops(["c", 4], ["b", 3], ["a", 2]),
    );
  });

  it("changes nights within 1 to 60", () => {
    expect(assignedNights(changeNights(stops, "phuket", 1))).toBe(15);
    expect(changeNights(stops, "phuket", -99)[0].nights).toBe(1);
    expect(changeNights(stops, "phuket", 99)[0].nights).toBe(60);
  });
});

describe("splitNightsByWeight", () => {
  it.each([
    [10, [1, 1, 1], [4, 3, 3]],
    [6, [2, 4, 6], [1, 2, 3]],
    [4, [1, 20], [1, 3]],
    [5, [1, 1, 100], [1, 1, 3]],
    [21, [3, 3, 1], [9, 9, 3]],
  ])("splits %s nights by %j", (total, weights, nights) => {
    expect(splitNightsByWeight(total, weights)).toEqual({ ok: true, nights });
  });

  it("matches splitNights for equal weights", () => {
    for (let total = 1; total <= 20; total++) {
      for (let stops = 1; stops <= total; stops++) {
        expect(splitNightsByWeight(total, Array(stops).fill(5))).toEqual(splitNights(total, stops));
      }
    }
  });

  it("refuses more stops than nights", () => {
    expect(splitNightsByWeight(2, [1, 1, 1])).toEqual({ ok: false, error: "more-stops-than-nights" });
  });
});

describe("replaceStop", () => {
  const stops = [
    { destinationId: "agoda-16185", order: 0, nights: 4 },
    { destinationId: "koh-lipe", order: 1, nights: 3 },
  ];

  it("puts a town in a split region's place, keeping its nights and position", () => {
    expect(replaceStop(stops, "agoda-16185", "area-el-nido")).toEqual([
      { destinationId: "area-el-nido", order: 0, nights: 4 },
      { destinationId: "koh-lipe", order: 1, nights: 3 },
    ]);
  });

  it("adds the nights to the town when it is already a stop", () => {
    expect(replaceStop(stops, "agoda-16185", "koh-lipe")).toEqual([
      { destinationId: "koh-lipe", order: 0, nights: 7 },
    ]);
  });

  it("changes nothing for a stop that is not in the trip", () => {
    expect(replaceStop(stops, "nowhere", "area-el-nido")).toBe(stops);
  });
});
