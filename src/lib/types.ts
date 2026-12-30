export type Confidence =
  | "verified"
  | "indicative"
  | "ai_suggested"
  | "unverified";

/** Where a real-world data item came from and how far it can be trusted. */
export type Provenance = {
  source: string;
  /** ISO date (YYYY-MM-DD), or null if never checked. */
  lastChecked: string | null;
  confidence: Confidence;
};

/** Southeast Asian countries covered by the app (ISO 3166-1 alpha-2). */
export type CountryCode =
  | "TH"
  | "VN"
  | "KH"
  | "LA"
  | "MM"
  | "MY"
  | "SG"
  | "ID"
  | "PH"
  | "BN"
  | "TL";

/** How much the app knows about a place. */
export type Coverage = "full-guide" | "map-hotels";

/** What the FCDO advises against for a place, from src/data/held-back.json. */
export type TravelAdvice = {
  level: "all" | "all-but-essential";
  /** Only part of the place is in the area advised against. */
  partly?: true;
  /** The country's page on GOV.UK. */
  url: string;
};

type PlaceBase = {
  /** "koh-lipe", "agoda-17193" or "area-ubud". Used as the stop id in trip URLs. */
  id: string;
  name: string;
  countryCode: CountryCode;
  country: string;
  lat: number;
  lng: number;
};

/** Anywhere that can be a stop in a trip. `advice`: UK travel advice is against going there. */
export type Place = PlaceBase & { advice?: TravelAdvice } &
  (
    | { kind: "curated"; coverage: "full-guide"; agodaCityId: number }
    | { kind: "agoda"; coverage: "map-hotels"; agodaCityId: number }
    | { kind: "area"; coverage: "map-hotels"; parentAgodaCityId: number; spreadKm: number; hotelRadiusKm?: number; noHotels?: NoHotels }
  );

/** A stop with no hotels we can list. `base`: the nearest place that has some. */
export type NoHotels = {
  base: { id: string; name: string };
  /** People do stay overnight there: camping or homestays. */
  camping?: true;
};

/**
 * Somewhere to see from a stop (`baseId`), with no nights of its own. Without a position,
 * ours isn't confirmed, so it is on no map.
 */
export type DayTrip = {
  /** "day-balicasag-island". Used in trip URLs. */
  id: string;
  name: string;
  countryCode: CountryCode;
  baseId: string;
  aliases?: string[];
  lat?: number;
  lng?: number;
};

/** An entry in places.json: an Agoda city. Built by scripts/build-places.mjs. */
export type AgodaPlaceRecord = PlaceBase & {
  agodaCityId: number;
  hotelCount: number;
};

/** An entry in areas.json: part of an Agoda city, located from hotel addresses. */
export type AreaRecord = PlaceBase & {
  parentAgodaCityId: number;
  /**
   * Other Agoda cities whose hotels all belong to the area, e.g. Agoda's small
   * "Lapu-Lapu City" for Mactan. Their hotels are shown along with the parent's.
   */
  extraAgodaCityIds?: number[];
  hotelCount: number;
  /** Distance within which 90% of the area's hotels lie. */
  spreadKm: number;
  /** Its page lists the hotels this far from its pin; without it, by spreadKm, at most 10 km. */
  hotelRadiusKm?: number;
  /** Picked by hand (scripts/build-picked-areas.mjs): its page lists exactly these hotels. */
  hotelIds?: number[];
  /** Or it has none. */
  noHotels?: { baseId: string; camping?: true };
  /** Other names to find it by. */
  aliases?: string[];
  provenance: Provenance;
};

/** One of the hand-written "Full guide" places. */
export type Destination = {
  /** URL-safe slug, e.g. "koh-lipe". */
  id: string;
  name: string;
  region: string;
  countryCode: CountryCode;
  country: string;
  agodaCityId: number;
  lat: number;
  lng: number;
  shortDescription: string;
  bestFor: string[];
  seasonNote: string | null;
  provenance: Provenance;
};

export type TripStop = {
  /** The id of any Place. */
  destinationId: string;
  /** Zero-based position in the trip. */
  order: number;
  nights: number;
};

export type Currency = "USD" | "GBP" | "EUR" | "AUD" | "THB";

export type Trip = {
  id: string;
  /** ISO date (YYYY-MM-DD). */
  startDate: string | null;
  /** ISO date (YYYY-MM-DD). */
  endDate: string | null;
  stops: TripStop[];
  adults: number;
  currency: Currency;
  /** Day trips from its stops, by id. Those whose base isn't a stop are never in a trip's link. */
  dayTripIds?: string[];
};

/** A trip whose dates have been chosen and validated. */
export type PlannedTrip = Trip & { startDate: string; endDate: string };

export type TransferMode =
  | "ferry"
  | "speedboat"
  | "longtail"
  | "road"
  | "flight"
  | "combined";

export type TransferLeg = {
  fromDestinationId: string;
  toDestinationId: string;
  mode: TransferMode;
  departurePoint: string;
  arrivalPoint: string;
  durationMinutesMin: number;
  durationMinutesMax: number;
  priceThbMin: number | null;
  priceThbMax: number | null;
  seasonality: string | null;
  bookingUrl: string | null;
  provenance: Provenance;
};

/** An entry in data/hotels/<agodaCityId>.json. Built by scripts/build-hotels.mjs. */
export type Hotel = {
  agodaHotelId: number;
  name: string;
  lat: number;
  lng: number;
  /** 0 when unrated. */
  starRating: number;
  reviewScore: number | null;
  reviewCount: number;
  /** One or more of Agoda's types, such as "Hotel" or "Hotel, Resort". */
  accommodationType: string;
  photoUrl: string | null;
};

/** A live price from Agoda, or a note that there is none. Never an estimate. */
export type HotelPrice =
  | {
      hotelId: number;
      /** Average per night for one room, before taxes and fees. */
      dailyRate: number;
      crossedOutRate: number | null;
      currency: Currency;
      /** Opens the hotel on Agoda for these dates, with our affiliate id. */
      landingURL: string;
      /** ISO date and time of the Agoda response. */
      fetchedAt: string;
    }
  /** `failed` when Agoda could not be asked, which says nothing about rooms. */
  | { hotelId: number; unavailable: true; failed?: true };
