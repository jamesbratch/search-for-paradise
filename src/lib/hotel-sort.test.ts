import { describe, expect, it } from "vitest";
import { formatStayTotal } from "./format";
import { type HotelSort, sortHotels, sortNote } from "./hotel-sort";
import type { Hotel, HotelPrice } from "./types";

const hotel = (agodaHotelId: number, reviewScore: number | null) => ({ agodaHotelId, reviewScore }) as Hotel;
const live = (hotelId: number, dailyRate: number) => ({ hotelId, dailyRate, currency: "USD" }) as HotelPrice;
/** Most reviewed first. */
const HOTELS = [hotel(1, 8), hotel(2, 9.5), hotel(3, 9), hotel(4, null), hotel(5, 9.5), hotel(6, 7)];
const PRICES = new Map<number, HotelPrice>([
  [1, live(1, 40)],
  [2, live(2, 200)],
  [3, live(3, 50)],
  [4, live(4, 20)],
  [5, { hotelId: 5, unavailable: true }],
  [6, live(6, 30)],
]);
const order = (sort: HotelSort) => sortHotels(HOTELS, sort, PRICES).map((h) => h.agodaHotelId);

describe("sortHotels", () => {
  it("cheapest: by live price, hotels without one last", () => expect(order("cheapest")).toEqual([4, 6, 1, 3, 2, 5]));
  it("highest rated: hotels with a live price first, then by score; ties stay most reviewed first, no score last", () => {
    expect(order("rated")).toEqual([2, 3, 1, 6, 4, 5]);
    expect(sortHotels(HOTELS, "rated", new Map()).map((h) => h.agodaHotelId)).toEqual([2, 5, 3, 1, 6, 4]);
  });
  it.each(["rated", "value"] as const)("%s: every hotel with a live price comes before every one without, each group in its own order", (sort) => {
    // Without a price: "none for these dates", "couldn't ask" and "not answered". With one but no score: 8.
    const hotels = [hotel(1, 9.9), hotel(2, null), hotel(3, 7), hotel(4, 9.8), hotel(5, 8), hotel(6, 9.7), hotel(8, null)];
    const prices = new Map<number, HotelPrice>([
      [1, { hotelId: 1, unavailable: true }], [3, live(3, 90)], [4, { hotelId: 4, unavailable: true, failed: true }], [5, live(5, 50)], [8, live(8, 10)],
    ]);
    const ids = sortHotels(hotels, sort, prices).map((h) => h.agodaHotelId);
    expect(ids.slice(0, 3)).toEqual([5, 3, 8]);
    expect(ids.slice(3)).toEqual(sort === "rated" ? [1, 4, 6, 2] : [1, 2, 4, 6]);
  });
  it("best value: the place by price and the place by score, added", () => {
    // By price 6, 1, 3, 2; by score 2, 3, 1, 6. All sums are 5: then the cheaper first.
    expect(order("value")).toEqual([6, 1, 3, 2, 4, 5]);
    const better = new Map([...PRICES, [2, live(2, 45)] as const]);
    // Hotel 2 is now third by price and first by score.
    expect(sortHotels(HOTELS, "value", better)[0].agodaHotelId).toBe(2);
  });
  it("leaves the list it was given alone", () => {
    order("cheapest");
    expect(HOTELS.map((h) => h.agodaHotelId)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

it("says how it compares, and when not every hotel is compared", () => {
  expect(sortNote("reviewed", 500)).toBeNull();
  expect(sortNote("cheapest", 60)).not.toContain("100");
  expect(sortNote("cheapest", 101)).toContain("Compares the 100 most-reviewed hotels.");
  expect(sortNote("rated", 101)).toContain("Compares the 100 highest-rated hotels.");
  expect(sortNote("value", 60)).toContain("Half price, half review score");
});

it("rounds a stay's total, and says about", () => {
  expect(formatStayTotal(63.33, 3, "USD")).toBe("about US$190");
  expect(formatStayTotal(1500.4, 2, "THB")).toBe("about THB\u00a03,001");
});
