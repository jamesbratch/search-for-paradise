// What a flight leg card shows from Aviasales' Data API (Travelpayouts). Plain
// functions and types, safe for the browser: the token and the API calls stay on
// the server (service.ts). The data is from searches made by Aviasales users in
// the last 48 hours, never live, and we never say a flight does not exist.

/** Bookings through the "See live flights" button show under this sub_id in Travelpayouts' stats. */
export const FLIGHT_SUB_ID = "sfp-flight";

export type FlightStops = {
  /** The cheapest ticket with stops. */
  priceUsd: number;
  /** The most common number of stops. */
  transfers: number;
  /** Where those tickets usually change, in order ("Ho Chi Minh City"); null when the data doesn't say. */
  via: string[] | null;
  /**
   * The whole trip with the waits, from the shortest to the longest of the tickets
   * with that many stops; null when the data doesn't say.
   */
  totalMinutes: { shortest: number; longest: number } | null;
};

export type FlightPreview = {
  /**
   * "ok": recent searches found tickets. "none": they found none for the month.
   * "unavailable": the API couldn't be asked (not set up, our daily cap, its rate
   * limit, an error).
   */
  status: "ok" | "none" | "unavailable";
  /** The cheapest non-stop ticket found, and the typical (median) non-stop flight time when given. */
  direct: { priceUsd: number; durationMinutes: number | null } | null;
  /** Connecting tickets, when no non-stop one was found. */
  withStops: FlightStops | null;
  /** Aviasales' search for the leg as a Travelpayouts partner link; null when it couldn't be made. */
  liveUrl: string | null;
};

export const NO_FLIGHT_PREVIEW: FlightPreview = { status: "none", direct: null, withStops: null, liveUrl: null };

/** Under every price: the tickets are for the leg's whole month, not only its day. */
export function flightSourceNote(date: string): string {
  const month = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return `From recent searches in ${month} on Aviasales, not live.`;
}
export const FLIGHT_CHECKING = "Checking recent flight prices…";
export const FLIGHT_NO_DATA_SEARCH = "No recent flight data: search live below.";
export const FLIGHT_NO_DATA = "No recent flight data.";
export const FLIGHT_UNAVAILABLE_SEARCH = "Recent flight prices unavailable right now: search live below.";
export const FLIGHT_UNAVAILABLE = "Recent flight prices unavailable right now.";
export const FLIGHT_BUTTON = "See live flights";

/** "50 min", "1 h", "1 h 30 min". */
export function formatFlightTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * "about 4 h 10 min" when the trips take much the same time, else "3 h 10 min to
 * 13 h 10 min": one figure would hide an overnight wait.
 */
function totalTime({ shortest, longest }: { shortest: number; longest: number }): string {
  const [from, to] = [shortest, longest].map((m) => Math.round(m / 5) * 5);
  return longest <= shortest * 1.25
    ? `about ${formatFlightTime(Math.round((shortest + longest) / 10) * 5)}`
    : `${formatFlightTime(from)} to ${formatFlightTime(to)}`;
}

const usd = (price: number) => `US$${Math.round(price)}`;

/**
 * The card's flight line, only from what the data says:
 * "Direct flights found · about 1 h 30 min · from US$31" or
 * "No direct flights found in recent searches · usually 1 stop via Ho Chi Minh City ·
 * about 4 h 10 min · from US$108".
 * Null when there is nothing found (the card says so in its own words).
 */
export function flightPreviewText(preview: FlightPreview): string | null {
  if (preview.status !== "ok") return null;
  if (preview.direct) {
    const { priceUsd, durationMinutes } = preview.direct;
    return [
      "Direct flights found",
      durationMinutes !== null && `about ${formatFlightTime(durationMinutes)}`,
      `from ${usd(priceUsd)}`,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (preview.withStops) {
    const { priceUsd, transfers, via, totalMinutes } = preview.withStops;
    return [
      "No direct flights found in recent searches",
      `usually ${transfers} ${transfers === 1 ? "stop" : "stops"}${via ? ` via ${via.join(" and ")}` : ""}`,
      totalMinutes && totalTime(totalMinutes),
      `from ${usd(priceUsd)}`,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return null;
}

/** "MNL0402CEB2": Aviasales' search code, origin + DDMM + destination + adults (economy). */
export function aviasalesSearchCode(origin: string, destination: string, date: string, adults: number): string {
  const [, month, day] = date.split("-");
  return `${origin}${day}${month}${destination}${adults}`;
}

/** Aviasales' search results for a one-way leg, before it becomes a partner link. */
export const aviasalesSearchUrl = (origin: string, destination: string, date: string, adults: number) =>
  `https://www.aviasales.com/search/${aviasalesSearchCode(origin, destination, date, adults)}`;
