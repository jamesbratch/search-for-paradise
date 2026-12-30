import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hotelsSchema } from "../src/lib/schemas";
import { isMisfiled } from "./agoda-csv.mjs";
import { buildHotels } from "./build-hotels.mjs";

// Made-up hotels.
const FIXTURE = fileURLToPath(
  new URL("./fixtures/hotel-details.csv", import.meta.url),
);

describe("build-hotels", async () => {
  const { cities, summary } = await buildHotels(FIXTURE);

  it("leaves out the Makassar hotels Agoda files under Cunca Wulang", () => {
    expect(isMisfiled(737559, { lat: -4.817, lng: 119.528 })).toBe(true);
    expect(isMisfiled(737559, { lat: -8.59, lng: 119.987 })).toBe(false);
    expect(isMisfiled(1, { lat: -4.817, lng: 119.528 })).toBe(false);
  });

  it("groups hotels by city, most reviewed first", () => {
    expect([...cities.keys()]).toEqual([500, 600]);
    expect(cities.get(500)).toEqual([
      {
        agodaHotelId: 102,
        name: "Busy Beach Hotel",
        lat: 7.2,
        lng: 98.8,
        starRating: 0,
        reviewScore: null,
        reviewCount: 900,
        accommodationType: "Hotel",
        photoUrl: null,
      },
      {
        agodaHotelId: 101,
        name: "Quiet Bay Resort",
        lat: 7.12346,
        lng: 98.76543,
        starRating: 4.5,
        reviewScore: 8.7,
        reviewCount: 20,
        accommodationType: "Resort, Hotel",
        photoUrl: "https://pix8.agoda.net/a.jpg?s=312x",
      },
    ]);
  });

  it("drops too few reviews, missing coordinates and other countries", () => {
    expect(summary).toEqual({
      TH: { kept: 2, dropped: 3 },
      ID: { kept: 1, dropped: 0 },
    });
  });

  it("writes hotels that the app accepts", () => {
    for (const hotels of cities.values()) {
      expect(hotelsSchema.safeParse(hotels).success).toBe(true);
    }
  });
});
