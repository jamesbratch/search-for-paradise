import { describe, expect, it } from "vitest";
import { isKnownPlace } from "../place-index";
import { parseTripParams } from "../trip-url";
import { routeTripPath, suggestPath } from "./links";

const values = { arrive: "2027-11-03", leave: "2027-11-24", adults: 3, currency: "GBP" } as const;

describe("routeTripPath", () => {
  it("opens the trip with the route's stops, nights, dates, adults and currency", () => {
    const path = routeTripPath(
      [{ placeId: "phuket", nights: 7 }, { placeId: "koh-phi-phi", nights: 6 }, { placeId: "area-ubud", nights: 8 }],
      values,
    );
    expect(path).toBe(
      "/trip?start=2027-11-03&end=2027-11-24&stops=phuket:7,koh-phi-phi:6,area-ubud:8&adults=3&currency=GBP",
    );
    const url = new URL(path, "http://localhost");
    expect(parseTripParams(url.searchParams, isKnownPlace)).toMatchObject({
      startDate: "2027-11-03",
      adults: 3,
      currency: "GBP",
      stops: [{ destinationId: "phuket", nights: 7 }, { destinationId: "koh-phi-phi", nights: 6 }, { destinationId: "area-ubud", nights: 8 }],
    });
  });
});

describe("suggestPath", () => {
  it("carries the form over", () => {
    expect(suggestPath("PH", values)).toBe(
      "/suggest?country=PH&start=2027-11-03&end=2027-11-24&adults=3&currency=GBP",
    );
  });

  it("leaves out dates not yet chosen", () => {
    expect(suggestPath("VN", { ...values, arrive: "", leave: "" })).toBe(
      "/suggest?country=VN&adults=3&currency=GBP",
    );
  });
});
