import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AREAS, areaId, assignHotels, buildPlaces, median, pinOf, wholeWords } from "./build-places.mjs";

// The fixture (made-up hotels) starts with a byte-order mark, as Agoda's file does,
// and has a quoted overview containing a comma, a newline and quotes.
const FIXTURE = fileURLToPath(new URL("./fixtures/hotels.csv", import.meta.url));

describe("build-places", async () => {
  // The made-up file is small, so an area needs only one matched hotel here.
  const result = await buildPlaces(FIXTURE, "2026-12-20", { minMatches: 1 });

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

  it("counts a common name only near its town", () => {
    const at = (lat: number, lng: number) => ({ lat, lng, searchText: "Jl. Munduk", city: "Bali" });
    const munduk = AREAS.find((a) => a.name === "Munduk");
    expect(assignHotels([at(-8.266, 115.06), at(-8.65, 115.14)], [munduk]).assigned.get("Munduk")).toHaveLength(1);
  });

  it("pins a place with scattered hotels on its main village, others on the median", () => {
    const bromo = [-7.9217, -7.9218, -7.9216].map((lat) => ({ lat, lng: 112.9655 }));
    const elsewhere = [1, 2, 3, 4].map((n) => ({ lat: -7.9, lng: 113 + n / 50 }));
    expect(pinOf(716194, [...bromo, ...elsewhere])).toEqual({ lat: -7.9217, lng: 112.9655 });
    expect(pinOf(1, [...bromo, ...elsewhere])).toEqual({ lat: -7.9, lng: 113.02 });
    // An area by its name: Ekas, not halfway to the resorts south of it.
    const ekas = [-8.875, -8.8751, -8.8753].map((lat) => ({ lat, lng: 116.4547 }));
    expect(pinOf("Ekas", [...ekas, ...[1, 2, 3, 4].map((n) => ({ lat: -8.9 - n / 1000, lng: 116.451 }))])).toEqual({ lat: -8.8751, lng: 116.4547 });
    // Nothing there any more: the median, never an empty pin.
    expect(pinOf(716194, elsewhere)).toEqual({ lat: -7.9, lng: 113.05 });
  });

  it("takes every hotel on a small island, whatever its address says", () => {
    const at = (lat: number, searchText: string) => ({ lat, lng: 99.2076, searchText, city: "Krabi" });
    const ngai = AREAS.find((a) => a.name === "Koh Ngai");
    expect(assignHotels([at(7.42, "140/2 Rongrien Road"), at(7.6, "Lanta")], [ngai]).assigned.get("Koh Ngai")).toHaveLength(1);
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

  it("leaves out an area with fewer than 10 matched hotels, and says so", async () => {
    const strict = await buildPlaces(FIXTURE, "2026-12-20");
    expect(strict.areas.find((a) => a.name === "Ubud")).toBeUndefined();
    expect(strict.report.find((r) => r.name === "Ubud")).toMatchObject({
      matches: 5,
      warning: "left out: fewer than 10 matched hotels",
    });
  });

  it("leaves out an area whose hotels centre far from its town", async () => {
    const config = [
      // Coron's three hotels, checked against El Nido's centre, 110 km away.
      { name: "Coron", countryCode: "PH", terms: ["coron"], parent: "Palawan", centre: [11.17, 119.39] },
    ];
    const result = await buildPlaces(FIXTURE, "2026-12-20", { areas: config, minMatches: 1 });
    expect(result.areas).toEqual([]);
    expect(result.report[0].warning).toMatch(/^left out: hotels centre 1\d\d(\.\d)? km from the town$/);
  });

  it("ignores the exclude phrases before matching", async () => {
    const config = [
      { name: "Pantai", countryCode: "ID", terms: ["pantai"], exclude: ["pantai 0", "pantai 1"], parent: "Bali", centre: [-8.67, 115.13] },
    ];
    const result = await buildPlaces(FIXTURE, "2026-12-20", { areas: config, minMatches: 1 });
    expect(result.areas[0].hotelCount).toBe(3);
  });

  it("gives each hotel to one area only, the nearest of those it names", async () => {
    const config = [
      { name: "Beach", countryCode: "ID", terms: ["beach hotel"], parent: "Bali", centre: [-8.68, 115.12] },
      // "Pantai 4" is Beach Hotel 4's street, so that hotel names both areas.
      { name: "Hills", countryCode: "ID", terms: ["ubud", "pantai 4"], parent: "Bali", centre: [-8.5, 115.26] },
    ];
    const result = await buildPlaces(FIXTURE, "2026-12-20", { areas: config, minMatches: 1 });
    const [beach, hills] = result.areas;
    // Beach Hotel 4 is nearer the other beach hotels than the hill hotels.
    expect(beach.hotelCount).toBe(5);
    expect(hills.hotelCount).toBe(5);
  });

  describe("assignHotels", () => {
    type TestHotel = { searchText: string; lat: number; lng: number; city: string };
    const hotel = (searchText: string, lat: number, lng = 119.17, city = "Palawan"): TestHotel => ({
      searchText,
      lat,
      lng,
      city,
    });
    const portBarton = [1, 2, 3].map((n) => hotel(`Port Barton ${n}`, 10.4 + n * 0.001));
    const names = (assigned: Map<string, TestHotel[]>, area: string) =>
      assigned.get(area)?.map((h) => h.searchText);

    it("counts a nearby word only within its distance of the area's own hotels", () => {
      const config = [
        { name: "Port Barton", terms: ["port barton"], nearby: { terms: ["san vicente"], withinKm: 5 } },
      ];
      const nearTown = hotel("Inn, San Vicente", 10.43); // about 3 km away
      const farTown = hotel("Inn, Poblacion San Vicente", 10.55); // about 15 km away
      const { assigned } = assignHotels([...portBarton, nearTown, farTown], config);
      expect(names(assigned, "Port Barton")).toEqual([
        "Port Barton 1",
        "Port Barton 2",
        "Port Barton 3",
        "Inn, San Vicente",
      ]);
    });

    it("gives an area every hotel of its other Agoda cities, whatever the address", () => {
      const config = [
        { name: "Mactan", terms: ["mactan"], alsoCities: ["Lapu-Lapu City"] },
        { name: "Cebu City", terms: ["cebu city"] },
      ];
      const hotels = [
        hotel("Newtown Boulevard", 10.31, 123.95, "Lapu-Lapu City"),
        hotel("Resort, Mactan", 10.3, 123.98, "Cebu"),
        hotel("Osmeña Blvd, Cebu City", 10.31, 123.89, "Cebu"),
      ];
      const { assigned } = assignHotels(hotels, config);
      expect(names(assigned, "Mactan")).toEqual(["Newtown Boulevard", "Resort, Mactan"]);
      expect(names(assigned, "Cebu City")).toEqual(["Osmeña Blvd, Cebu City"]);
    });
  });

  it("makes ids from names, brackets and all", () => {
    expect(areaId("Kuta (Lombok)")).toBe("area-kuta-lombok");
    expect(areaId("Bantayan Island")).toBe("area-bantayan-island");
  });

  it("gives every configured area a town centre to check against", () => {
    for (const area of AREAS) expect(area.centre, area.name).toHaveLength(2);
    expect(new Set(AREAS.map((a) => areaId(a.name))).size).toBe(AREAS.length);
  });

  it("finds medians of odd and even lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
