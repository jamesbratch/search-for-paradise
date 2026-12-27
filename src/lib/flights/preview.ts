// What a flight leg card shows from Aviasales' Data API (Travelpayouts). Plain
// functions and types, safe for the browser: the token and the API calls stay on
// the server (service.ts). The data is from searches made by Aviasales users in
// the last 48 hours, never live, and we never say a flight does not exist.

import { shortAirportName } from "../legs";
import type { Far, FlightAirport } from "./airports";

/** Bookings through the "See live flights" button show under this sub_id in Travelpayouts' stats. */
export const FLIGHT_SUB_ID = "sfp-flight";

export type FlightStops = {
  /** The cheapest ticket with stops. */
  priceUsd: number;
  /** How many tickets the figures are from: "usually" needs USUAL_TICKETS. */
  tickets: number;
  /** The most common number of stops. */
  transfers: number;
  /** With too few tickets for "usually": the other's number of stops, where the two differ. */
  otherTransfers?: number;
  /** Where those tickets usually change, in order ("Ho Chi Minh City"); null when the data doesn't say. */
  via: string[] | null;
  /**
   * The whole trip with the waits, from the shortest to the longest of the tickets, and
   * the cheapest one's where known; null when the data doesn't say.
   */
  totalMinutes: { shortest: number; longest: number; cheapest?: number } | null;
};

/** From this many tickets on, the card says "usually". */
export const USUAL_TICKETS = 3;

export type FlightAirports = {
  /** Those of the cheapest ticket, which every figure is for; without tickets, the main ones. */
  from: FlightAirport;
  to: FlightAirport;
  /** The place's nearest airport has no flight data in any month: this is the next one that has. */
  fromReplaced: boolean;
  toReplaced: boolean;
  /** The place has no airport near it: this one is a long trip away, by road or with a boat. */
  fromFar?: Far;
  toFar?: Far;
  /** The search covered several airports of a city, so the card says which one the ticket uses. */
  several: boolean;
};

export type FlightPreview = {
  /**
   * "ok": recent searches found tickets. "none": they found none for the month, nor
   * for the months around it.
   * "unavailable": the API couldn't be asked (not set up, our daily cap, its rate
   * limit, an error).
   */
  status: "ok" | "none" | "unavailable";
  /**
   * The month every figure here is for, YYYY-MM: the leg's own, or the nearest one with
   * tickets when that has none; null without tickets.
   */
  month: string | null;
  /** The airports searched; null when nothing could be asked. */
  airports: FlightAirports | null;
  /** The cheapest non-stop ticket found, and the typical (median) non-stop flight time when given. */
  direct: { priceUsd: number; durationMinutes: number | null } | null;
  /** Connecting tickets, when no non-stop one was found. */
  withStops: FlightStops | null;
  /** Aviasales' search for the leg as a Travelpayouts partner link; null when it couldn't be made. */
  liveUrl: string | null;
};

export const NO_FLIGHT_PREVIEW: FlightPreview = { status: "none", month: null, airports: null, direct: null, withStops: null, liveUrl: null };

/** "Puerto Princesa International Airport / PAF …" → "Puerto Princesa (PPS)". */
const airportLabel = ({ name, iata }: FlightAirport) => `${shortAirportName(name)} (${iata})`;

/** For an end whose nearest airport has no flight data: which airport is used instead. */
export function replacedAirportLines({ airports }: FlightPreview): string[] {
  if (!airports) return [];
  const line = (way: string, airport: FlightAirport) =>
    `Flights ${way} ${airportLabel(airport)}, the nearest airport with flight data`;
  return [
    ...(airports.fromReplaced ? [line("from", airports.from)] : []),
    ...(airports.toReplaced ? [line("to", airports.to)] : []),
  ];
}

/** "Nearest airport with flights: Manila (MNL), a long road trip from Sagada". Never how long. */
export function farAirportLines({ airports }: FlightPreview, from: string, to: string): string[] {
  const line = (airport: FlightAirport, place: string, far: Far) =>
    `Nearest airport with flights: ${airportLabel(airport)}, a long ${far === "road" ? "road trip" : "trip by boat and road"} from ${place}`;
  return [
    ...(airports?.fromFar ? [line(airports.from, from, airports.fromFar)] : []),
    ...(airports?.toFar ? [line(airports.to, to, airports.toFar)] : []),
  ];
}

/** "Cheapest ticket: Phuket (HKT) to Suvarnabhumi (BKK)", when a city's airports were searched together, or one is far. */
export const ticketAirportsText = ({ status, airports }: FlightPreview): string | null =>
  status === "ok" && airports && (airports.several || airports.fromFar || airports.toFar) ? `Cheapest ticket: ${airportLabel(airports.from)} to ${airportLabel(airports.to)}` : null;

/** "2027-02" → "February 2027". */
const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The prices' month when it isn't the leg's own, else null. */
const otherMonth = (preview: FlightPreview, date: string) =>
  preview.month && preview.month !== date.slice(0, 7) ? preview.month : null;

/** Under every price: the tickets are for a whole month, not only the leg's day. */
export function flightSourceNote(preview: FlightPreview, date: string): string {
  const legMonth = monthName(date.slice(0, 7));
  return otherMonth(preview, date)
    ? `No recent data for ${legMonth}. Prices are from Aviasales, not live.`
    : `From recent searches in ${legMonth} on Aviasales, not live.`;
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

const toFive = (minutes: number) => Math.round(minutes / 5) * 5;

/**
 * "about 4 h 10 min · from US$108" when the trips take much the same time, else "fastest
 * 3 h 10 min · from US$108, taking 13 h 10 min": the cheapest may have an overnight wait.
 */
function timeAndPrice(total: FlightStops["totalMinutes"], price: string): string[] {
  if (!total) return [price];
  const { shortest, longest, cheapest } = total;
  if (longest <= shortest * 1.25) return [`about ${formatFlightTime(toFive((shortest + longest) / 2))}`, price];
  const differs = cheapest !== undefined && toFive(cheapest) !== toFive(shortest);
  return [`fastest ${formatFlightTime(toFive(shortest))}`, differs ? `${price}, taking ${formatFlightTime(toFive(cheapest))}` : price];
}

/** "usually 1 stop via Ho Chi Minh City"; from one or two tickets, never "usually". */
function stopsText({ tickets, transfers, otherTransfers, via }: FlightStops): string {
  if (otherTransfers) return `${Math.min(transfers, otherTransfers)} or ${Math.max(transfers, otherTransfers)} stops`;
  const stops = `${transfers} ${transfers === 1 ? "stop" : "stops"}${via ? ` via ${via.join(" and ")}` : ""}`;
  return tickets >= USUAL_TICKETS ? `usually ${stops}` : stops;
}

const usd = (price: number) => `US$${Math.round(price)}`;

/**
 * The card's flight line, only from what the data says:
 * "Direct flights found · about 1 h 30 min · from US$31" or
 * "No direct flights found in recent searches · usually 1 stop via Ho Chi Minh City ·
 * about 4 h 10 min · from US$108", ending " · from 1 recent search" when that is all.
 * With tickets from another month than the leg's, " · from recent searches in March
 * 2027" follows. Null when there is nothing found (the card says so in its own words).
 */
export function flightPreviewText(preview: FlightPreview, date: string): string | null {
  if (preview.status !== "ok") return null;
  const other = otherMonth(preview, date);
  const elsewhen = other && `from recent searches in ${monthName(other)}`;
  if (preview.direct) {
    const { priceUsd, durationMinutes } = preview.direct;
    return [
      "Direct flights found",
      durationMinutes !== null && `about ${formatFlightTime(durationMinutes)}`,
      `from ${usd(priceUsd)}`,
      elsewhen,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (preview.withStops) {
    const { priceUsd, tickets, totalMinutes } = preview.withStops;
    const few = tickets > 0 && tickets < USUAL_TICKETS;
    return [
      "No direct flights found in recent searches",
      stopsText(preview.withStops),
      ...timeAndPrice(totalMinutes, `from ${usd(priceUsd)}`),
      few ? `from ${tickets} recent ${tickets === 1 ? "search" : "searches"}${other ? ` in ${monthName(other)}` : ""}` : elsewhen,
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
