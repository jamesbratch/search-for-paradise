import type { Hotel } from "./types";

export type HotelFilters = {
  minStars: 3 | 4 | 5 | null;
  minScore: 8 | 9 | null;
  /** Only hotels and resorts, leaving out apartments, guesthouses and so on. */
  hotelsOnly: boolean;
};

export const NO_FILTERS: HotelFilters = {
  minStars: null,
  minScore: null,
  hotelsOnly: false,
};

const isHotelOrResort = (hotel: Hotel) =>
  hotel.accommodationType
    .split(", ")
    .some((type) => type === "Hotel" || type === "Resort");

export const filterHotels = (hotels: Hotel[], filters: HotelFilters) =>
  hotels.filter(
    (h) =>
      h.starRating >= (filters.minStars ?? 0) &&
      (h.reviewScore ?? 0) >= (filters.minScore ?? 0) &&
      (!filters.hotelsOnly || isHotelOrResort(h)),
  );
