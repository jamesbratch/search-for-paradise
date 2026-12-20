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

export type Destination = {
  /** URL-safe slug, e.g. "koh-lipe". */
  id: string;
  name: string;
  region: string;
  agodaCityId: number;
  lat: number;
  lng: number;
  shortDescription: string;
  bestFor: string[];
  seasonNote: string | null;
  provenance: Provenance;
};

export type TripStop = {
  destinationId: string;
  /** Zero-based position in the trip. */
  order: number;
  nights: number;
};

export type Trip = {
  id: string;
  /** ISO date (YYYY-MM-DD). */
  startDate: string | null;
  /** ISO date (YYYY-MM-DD). */
  endDate: string | null;
  stops: TripStop[];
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

export type Hotel = {
  agodaHotelId: number;
  destinationId: string;
  name: string;
  lat: number;
  lng: number;
  starRating: number;
  reviewScore: number | null;
  provenance: Provenance;
};
