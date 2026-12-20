import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildPlaces, median, wholeWords } from "./build-places.mjs";

// The fixture (made-up hotels) starts with a byte-order mark, as Agoda's file does,
// and has a quoted overview containing a comma, a newline and quotes.
const FIXTURE = fileURLToPath(new URL("./fixtures/hotels.csv", import.meta.url));

describe("build-places", async () => {
  const result = await buildPlaces(FIXTURE, "2026-12-20");

  it("keeps Southeast Asian cities with at least 10 listings", () => {
    expect(result.places).toEqual([
      {
        id: "agoda-17193",
        agodaCityId: 17193,
        name: "Bali",
        countryCode: "ID",
        country: "Indonesia",
        // The median ignores the 0,0 and blank rows, which still count as listings.
        lat: -8.582,
        lng: 115.2,
        hotelCount: 12,
      },
    ]);
  });

  it("counts kept and dropped places per country", () => {
    expect(result.summary.PH).toEqual({ kept: 0, dropped: 1 });
    expect(result.summary.ID).toEqual({ kept: 1, dropped: 1 });
    expect(result.summary.TH).toEqual({ kept: 0, dropped: 1 });
    expect(result.summary).not.toHaveProperty("IE");
  });

  it("locates areas from matching hotels in the parent city only", () => {
    expect(result.areas.find((a) => a.name === "Ubud")).toEqual(
      {
        id: "area-ubud",
        name: "Ubud",
        countryCode: "ID",
        country: "Indonesia",
        parentAgodaCityId: 17193,
        lat: -8.502,
        lng: 115.262,
        hotelCount: 5,
        spreadKm: 0.3,
        provenance: {
          source: "derived from Agoda hotel addresses",
          lastChecked: "2026-12-20",
          confidence: "indicative",
        },
      },
    );
    expect(result.report.find((r) => r.name === "Canggu")?.matches).toBe(0);
  });

  it("matches area terms as whole words only", () => {
    // Three hotels in Coron, and three at Corong Corong beach, 110 km away.
    expect(result.areas.find((a) => a.name === "Coron")).toMatchObject({
      lat: 12,
      lng: 120.2,
      hotelCount: 3,
    });
    expect(result.report.find((r) => r.name === "Coron")?.spreadKm).toBeLessThan(5);

    const pattern = wholeWords(["coron", "gili air"]);
    for (const text of ["CORON", "Coron, Palawan", "a-coron-b", "Gili Air\nX"]) {
      expect(text).toMatch(pattern);
    }
    for (const text of ["Corong Corong", "Macoron", "Coronñ", "Gili Airport"]) {
      expect(text).not.toMatch(pattern);
    }
  });

  it("fails clearly when the file is missing", async () => {
    await expect(buildPlaces("/no/such.csv", "2026-12-20")).rejects.toThrow(
      "ENOENT",
    );
  });

  it("finds medians of odd and even lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
