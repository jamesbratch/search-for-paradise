import { describe, expect, it } from "vitest";
import { isKnownPlace } from "./place-index";
import {
  hotelsPath,
  parseStopNumber,
  parseTripParams,
  serializeTrip,
  toUrlSearchParams,
} from "./trip-url";
import { reorderStop, stopDates } from "./trip-logic";

const parse = (query: string) => parseTripParams(new URLSearchParams(query), isKnownPlace);

const QUERY =
  "start=2026-11-03&end=2026-11-24&stops=phuket:5,koh-phi-phi:4,koh-lanta:6,koh-lipe:6&adults=3&currency=THB";
const DATES = "start=2026-11-03&end=2026-11-24";

describe("trip URL", () => {
  it("parses a valid trip", () => {
    expect(parse(QUERY)).toEqual({
      id: "draft",
      startDate: "2026-11-03",
      endDate: "2026-11-24",
      stops: [
        { destinationId: "phuket", order: 0, nights: 5 },
        { destinationId: "koh-phi-phi", order: 1, nights: 4 },
        { destinationId: "koh-lanta", order: 2, nights: 6 },
        { destinationId: "koh-lipe", order: 3, nights: 6 },
      ],
      adults: 3,
      currency: "THB",
    });
  });

  it("gives older links, without adults or currency, 2 adults and USD", () => {
    const trip = parse(`${DATES}&stops=phuket:5`)!;
    expect(trip).toMatchObject({ adults: 2, currency: "USD" });
    expect(serializeTrip(trip)).toBe(
      `${DATES}&stops=phuket:5&adults=2&currency=USD`,
    );
  });

  it("links to a stop's hotels, keeping the whole trip", () => {
    const trip = parse(QUERY)!;
    const url = new URL(hotelsPath(trip, 2), "http://localhost");
    expect(url.pathname).toBe("/trip/hotels");
    expect(parseTripParams(url.searchParams, isKnownPlace)).toEqual(trip);
    expect(parseStopNumber(url.searchParams, 4)).toBe(2);
  });

  it.each(["", "stop=0", "stop=5", "stop=1.5", "stop=x"])(
    "falls back to the first stop for '%s'",
    (query) => {
      expect(parseStopNumber(new URLSearchParams(query), 4)).toBe(1);
    },
  );

  it("round-trips", () => {
    const trip = parse(QUERY)!;
    expect(serializeTrip(trip)).toBe(QUERY);
    expect(parse(serializeTrip(trip))).toEqual(trip);
  });

  it("round-trips a mix of curated, Agoda and area stops", () => {
    const query = `${DATES}&stops=agoda-9395:3,koh-lanta:8,area-ubud:10&adults=2&currency=USD`;
    const trip = parse(query)!;
    expect(trip.stops.map((s) => s.destinationId)).toEqual([
      "agoda-9395",
      "koh-lanta",
      "area-ubud",
    ]);
    expect(serializeTrip(trip)).toBe(query);
  });

  it("reads the searchParams object a page receives", () => {
    const params = toUrlSearchParams({ a: "1", b: ["2", "3"], c: undefined });
    expect(params.toString()).toBe("a=1&b=2&b=3");
  });

  it("accepts percent-encoded links and nights that do not match the dates", () => {
    expect(parse(`${DATES}&stops=phuket%3A2%2Ckoh-lipe%3A1`)?.stops).toHaveLength(2);
  });

  it.each([
    ["nothing", ""],
    ["no stops", DATES],
    ["empty stops", `${DATES}&stops=`],
    ["no dates", "stops=phuket:5"],
    ["malformed date", "start=3-11-2026&end=2026-11-24&stops=phuket:5"],
    ["impossible date", "start=2026-02-30&end=2026-03-04&stops=phuket:2"],
    ["leave before arrive", "start=2026-11-24&end=2026-11-03&stops=phuket:5"],
    ["leave on arrival day", "start=2026-11-03&end=2026-11-03&stops=phuket:1"],
    ["over 60 nights", "start=2026-01-01&end=2026-04-01&stops=phuket:5"],
    ["unknown destination", `${DATES}&stops=atlantis:5`],
    ["unknown Agoda city", `${DATES}&stops=agoda-1:5`],
    ["unknown area", `${DATES}&stops=area-atlantis:5`],
    ["duplicate destination", `${DATES}&stops=phuket:5,phuket:3`],
    ["zero nights", `${DATES}&stops=phuket:0`],
    ["negative nights", `${DATES}&stops=phuket:-1`],
    ["fractional nights", `${DATES}&stops=phuket:1.5`],
    ["huge nights", `${DATES}&stops=phuket:99999999999999999999`],
    ["missing nights", `${DATES}&stops=phuket`],
    ["no adults", `${DATES}&stops=phuket:5&adults=0`],
    ["9 adults", `${DATES}&stops=phuket:5&adults=9`],
    ["adults as text", `${DATES}&stops=phuket:5&adults=two`],
    ["unknown currency", `${DATES}&stops=phuket:5&currency=XXX`],
    ["trailing comma", `${DATES}&stops=phuket:5,`],
    ["markup", `${DATES}&stops=<script>:5`],
  ])("rejects %s", (_, query) => {
    expect(parse(query)).toBeNull();
  });
});

describe("a dragged stop in the URL", () => {
  it("writes the new order with each stop's own nights, and moves the dates", () => {
    const trip = parse(QUERY)!;
    const stops = reorderStop(trip.stops, "koh-lipe", 0);
    expect(serializeTrip({ ...trip, stops })).toBe(
      "start=2026-11-03&end=2026-11-24&stops=koh-lipe:6,phuket:5,koh-phi-phi:4,koh-lanta:6&adults=3&currency=THB",
    );
    expect(stopDates(trip.startDate, stops)[0]).toEqual({
      checkIn: "2026-11-03",
      checkOut: "2026-11-09",
    });
    expect(stopDates(trip.startDate, stops)[1].checkIn).toBe("2026-11-09");
  });
});

describe("older links", () => {
  it("still open with a region since split up, or the retired Gili Islands", () => {
    const trip = parse(`${DATES}&stops=agoda-16185:10,area-gili-islands:11`);
    expect(trip?.stops.map((s) => s.destinationId)).toEqual(["agoda-16185", "area-gili-islands"]);
  });

  it("open Lapu-Lapu City as Mactan, which replaced it", () => {
    const trip = parse(`${DATES}&stops=agoda-175418:7,phuket:14`);
    expect(trip?.stops).toEqual([
      { destinationId: "area-mactan-lapu-lapu", order: 0, nights: 7 },
      { destinationId: "phuket", order: 1, nights: 14 },
    ]);
  });

  it("make one Mactan stop of Lapu-Lapu City and Mactan, with both stays' nights", () => {
    const trip = parse(`${DATES}&stops=agoda-175418:5,phuket:10,area-mactan-lapu-lapu:6`);
    expect(trip?.stops).toEqual([
      { destinationId: "area-mactan-lapu-lapu", order: 0, nights: 11 },
      { destinationId: "phuket", order: 1, nights: 10 },
    ]);
  });

  it("open a town once listed twice as the one that is left", () => {
    const ids = (stops: string) => parse(`${DATES}&stops=${stops}`)?.stops.map((s) => [s.destinationId, s.nights]);
    expect(ids("agoda-512911:7,phuket:14")).toEqual([["agoda-512930", 7], ["phuket", 14]]);
    expect(ids("agoda-716262:7,phuket:14")).toEqual([["agoda-212144", 7], ["phuket", 14]]);
    expect(ids("agoda-212144:7,phuket:8,agoda-716262:6")).toEqual([["agoda-212144", 13], ["phuket", 8]]);
  });

  it("still reject any other place named twice", () => {
    expect(parse(`${DATES}&stops=phuket:5,koh-lanta:6,phuket:10`)).toBeNull();
  });
});
