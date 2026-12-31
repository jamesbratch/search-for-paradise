import { describe, expect, it } from "vitest";
import { isKnownPlace } from "../place-index";
import { parseTripParams } from "../trip-url";
import { parseSuggestParams, routeTripPath, suggestPath } from "./links";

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

describe("interests and pace in the URL", () => {
  const choices = { interests: ["beaches", "diving"] as const, pace: "relaxed" as const };

  it("adds interests, pace and the routes view", () => {
    expect(suggestPath("TH", values, { interests: [...choices.interests], pace: choices.pace, showRoutes: true })).toBe(
      "/suggest?country=TH&start=2027-11-03&end=2027-11-24&adults=3&currency=GBP&interests=beaches,diving&pace=relaxed&view=routes",
    );
  });

  it("round-trips", () => {
    const path = suggestPath("TH", values, { interests: [...choices.interests], pace: "packed", showRoutes: true });
    expect(parseSuggestParams(new URL(path, "http://x").searchParams)).toEqual({
      countryCode: "TH", ...values, interests: ["beaches", "diving"], pace: "packed", showRoutes: true,
    });
  });

  it("reads old links and bad values leniently", () => {
    const parse = (q: string) => parseSuggestParams(new URLSearchParams(q));
    expect(parse("country=VN")).toEqual({
      countryCode: "VN", arrive: "", leave: "", adults: 2, currency: "USD", interests: [], pace: "balanced", showRoutes: false,
    });
    expect(parse("country=VN&interests=food,golf,food,surf,beaches,budget,luxury&pace=slow&adults=9&start=x")).toMatchObject({
      interests: ["food", "surf", "beaches"], pace: "balanced", adults: 2, arrive: "",
    });
    // Not offered for now: nobody could take them away again.
    expect(parse("country=VN&interests=luxury,budget")?.interests).toEqual([]);
    expect(parse("country=FR")).toBeNull();
    expect(parse("country=VN&interests=hasOwnProperty")?.interests).toEqual([]);
  });
});
