import { describe, expect, it } from "vitest";
import { filterHotels, NO_FILTERS } from "./hotel-filters";
import { areaRadiusKm, getHotels, selectHotels } from "./hotels";
import { getPlace } from "./place-index";
import type { Hotel, Place } from "./types";

const ubud = getPlace("area-ubud")!;
const KM_PER_DEGREE = 111.2;

const hotel = (agodaHotelId: number, changes: Partial<Hotel> = {}): Hotel => ({
  agodaHotelId,
  name: `Hotel ${agodaHotelId}`,
  lat: ubud.lat,
  lng: ubud.lng,
  starRating: 3,
  reviewScore: 8,
  reviewCount: 100,
  accommodationType: "Hotel",
  photoUrl: null,
  ...changes,
});

const at = (id: number, kmNorth: number) =>
  hotel(id, { lat: ubud.lat + kmNorth / KM_PER_DEGREE });
const area = (spreadKm: number) => ({ ...ubud, spreadKm }) as Place;
const ids = (hotels: Hotel[]) => hotels.map((h) => h.agodaHotelId);

describe("areaRadiusKm", () => {
  it.each([
    [0.3, 2],
    [5.5, 5.5],
    [19.5, 10],
  ])("a spread of %s km gives a radius of %s km", (spread, radius) => {
    expect(areaRadiusKm(spread)).toBe(radius);
  });
});

describe("selectHotels", () => {
  const hotels = [at(1, 0), at(2, 1.9), at(3, 2.1), at(4, 9.9), at(5, 10.1)];

  it("keeps an area's hotels within its radius", () => {
    expect(ids(selectHotels(hotels, area(0.3)))).toEqual([1, 2]);
    expect(ids(selectHotels(hotels, area(5)))).toEqual([1, 2, 3]);
    expect(ids(selectHotels(hotels, area(50)))).toEqual([1, 2, 3, 4]);
  });

  it("gives a hotel only to the nearest of the areas that reach it", () => {
    // Two areas 3 km apart, each reaching 2–5 km: a hotel between them goes to one.
    const west = { ...ubud, id: "area-west", spreadKm: 5 } as Place;
    const east = { ...ubud, id: "area-east", lat: ubud.lat + 3 / KM_PER_DEGREE, spreadKm: 5 } as Place;
    const between = [at(1, 0.5), at(2, 1.4), at(3, 1.6), at(4, 2.9)];
    expect(ids(selectHotels(between, west, [west, east]))).toEqual([1, 2]);
    expect(ids(selectHotels(between, east, [west, east]))).toEqual([3, 4]);
    // Without neighbours, both would have all four.
    expect(ids(selectHotels(between, west))).toEqual([1, 2, 3, 4]);
  });

  it("keeps Kuta's and Seminyak's hotel lists apart", async () => {
    const kuta = await getHotels(getPlace("area-kuta")!);
    const seminyak = new Set((await getHotels(getPlace("area-seminyak")!)).map((h) => h.agodaHotelId));
    expect(kuta.length).toBeGreaterThan(50);
    expect(kuta.filter((h) => seminyak.has(h.agodaHotelId))).toEqual([]);
  });

  it("keeps every hotel in a city, however far out", () => {
    expect(selectHotels(hotels, getPlace("phuket")!)).toHaveLength(5);
  });

  it("returns at most 500, most reviewed first", () => {
    const many = Array.from({ length: 600 }, (_, i) =>
      hotel(i, { reviewCount: i }),
    );
    const selected = selectHotels(many, getPlace("phuket")!);
    expect(selected).toHaveLength(500);
    expect(selected[0].reviewCount).toBe(599);
    expect(selected[499].reviewCount).toBe(100);
  });
});

describe("getHotels", () => {
  it.each(["phuket", "koh-phi-phi", "koh-lanta", "area-ubud"])(
    "finds hotels for %s",
    async (id) => {
      expect((await getHotels(getPlace(id)!)).length).toBeGreaterThan(50);
    },
  );

  it("shows Mactan the hotels of Agoda's own Lapu-Lapu City too", async () => {
    const mactan = await getHotels(getPlace("area-mactan-lapu-lapu")!);
    // Filed under Lapu-Lapu City, not Cebu, and 3.6 km from Mactan's centre.
    expect(ids(mactan)).toContain(59814819);
    expect(mactan.length).toBeGreaterThan(50);
  });

  it("shows a town Agoda lists twice the hotels of both", async () => {
    const hotels = ids(await getHotels(getPlace("agoda-212144")!));
    expect(hotels).toEqual(expect.arrayContaining([7386857, 255149]));
    expect(hotels).toHaveLength(35);
  });

  it("returns none for a city without a file", async () => {
    const place = { ...getPlace("phuket")!, agodaCityId: 1 } as Place;
    expect(await getHotels(place)).toEqual([]);
  });
});

describe("filterHotels", () => {
  const hotels = [
    hotel(1, { starRating: 5, reviewScore: 9.2, accommodationType: "Resort" }),
    hotel(2, { starRating: 4.5, reviewScore: 8 }),
    hotel(3, { starRating: 0, reviewScore: null }),
    hotel(4, { starRating: 4, accommodationType: "Capsule Hotel" }),
    hotel(5, { starRating: 2, accommodationType: "Homestay, Hotel" }),
  ];
  it.each([
    ["nothing", {}, [1, 2, 3, 4, 5]],
    ["stars", { minStars: 4 as const }, [1, 2, 4]],
    ["5 stars", { minStars: 5 as const }, [1]],
    ["score", { minScore: 9 as const }, [1]],
    ["type", { hotelsOnly: true }, [1, 2, 3, 5]],
    ["all at once", { minStars: 4, minScore: 8, hotelsOnly: true } as const, [1, 2]],
  ])("filters by %s", (_, filters, expected) => {
    expect(ids(filterHotels(hotels, { ...NO_FILTERS, ...filters }))).toEqual(
      expected,
    );
  });
});

describe("places without hotels", () => {
  it("returns none for Badung, which has no hotel file", async () => {
    expect(await getHotels(getPlace("agoda-717279")!)).toEqual([]);
  });
});
