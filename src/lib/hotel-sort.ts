import type { Hotel, HotelPrice } from "./types";

export const HOTEL_SORTS = {
  reviewed: "Most reviewed",
  cheapest: "Cheapest",
  rated: "Highest rated",
  value: "Best value",
} as const;
export type HotelSort = keyof typeof HOTEL_SORTS;

/** These compare live prices, so they are asked for first. */
export const needsPrices = (sort: HotelSort) => sort === "cheapest" || sort === "value";

/** How many hotels, the most reviewed ones, have their prices compared: a place can have 500. */
export const COMPARED_HOTELS = 100;

type Prices = ReadonlyMap<number, HotelPrice>;

const rateOf = (hotel: Hotel, prices: Prices) => {
  const price = prices.get(hotel.agodaHotelId);
  return price && !("unavailable" in price) ? price.dailyRate : null;
};

/** 1 for the best, and the same place for equals. */
const placeIn = <T>(items: T[], value: number, valueOf: (item: T) => number) => 1 + items.filter((item) => valueOf(item) < value).length;

/**
 * `hotels` come most reviewed first, which also settles ties. Best value: each hotel has a
 * place from cheapest to dearest and one from highest to lowest review score, and the two
 * are added; the lowest sum comes first. A hotel without what is compared comes last.
 */
export function sortHotels(hotels: Hotel[], sort: HotelSort, prices: Prices): Hotel[] {
  if (sort === "reviewed") return hotels;
  if (sort === "rated") return hotels.toSorted((a, b) => (b.reviewScore ?? 0) - (a.reviewScore ?? 0));

  const priced = hotels.flatMap((hotel) => {
    const rate = rateOf(hotel, prices);
    return rate === null || (sort === "value" && hotel.reviewScore === null) ? [] : [{ hotel, rate, score: hotel.reviewScore ?? 0 }];
  });
  const rest = hotels.filter((hotel) => !priced.some((p) => p.hotel === hotel));
  const sorted =
    sort === "cheapest"
      ? priced.toSorted((a, b) => a.rate - b.rate)
      : priced
          .map((p) => ({ ...p, sum: placeIn(priced, p.rate, (o) => o.rate) + placeIn(priced, -p.score, (o) => -o.score) }))
          .toSorted((a, b) => a.sum - b.sum || a.rate - b.rate);
  return [...sorted.map((p) => p.hotel), ...rest];
}

/** What the list shows, in words; null when the sort's name says it all. */
export function sortNote(sort: HotelSort, matching: number): string | null {
  if (!needsPrices(sort)) return null;
  const among = matching > COMPARED_HOTELS ? ` Compares the ${COMPARED_HOTELS} most-reviewed hotels.` : "";
  return sort === "cheapest"
    ? `Lowest nightly price first, before taxes and fees.${among}`
    : `Half price, half review score: hotels are ranked on each, and the best two ranks together come first.${among}`;
}
