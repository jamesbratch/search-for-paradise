import { describe, expect, it } from "vitest";
import { isKnownPlace } from "./place-index";
import { parseTripParams, serializeTrip, toUrlSearchParams } from "./trip-url";

const parse = (query: string) => parseTripParams(new URLSearchParams(query), isKnownPlace);

const QUERY =
  "start=2026-11-03&end=2026-11-24&stops=phuket:5,koh-phi-phi:4,koh-lanta:6,koh-lipe:6";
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
    });
  });

  it("round-trips", () => {
    const trip = parse(QUERY)!;
    expect(serializeTrip(trip)).toBe(QUERY);
    expect(parse(serializeTrip(trip))).toEqual(trip);
  });

  it("round-trips a mix of curated, Agoda and area stops", () => {
    const query = `${DATES}&stops=agoda-9395:3,koh-lanta:8,area-ubud:10`;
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
    ["trailing comma", `${DATES}&stops=phuket:5,`],
    ["markup", `${DATES}&stops=<script>:5`],
  ])("rejects %s", (_, query) => {
    expect(parse(query)).toBeNull();
  });
});
