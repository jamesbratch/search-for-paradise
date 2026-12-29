import { distanceKm } from "./geo";
import { crossesWater, needsBoat } from "./islands";
import { TWELVE_GO_AFFILIATE_ID } from "./timetable/names.mjs";
import type { Place } from "./types";

// Transport between stops. Nothing here states times, prices or schedules: the leg
// card gives a rough guide from distance and airports, and links to 12Go for the rest.

export { TWELVE_GO_AFFILIATE_ID };
const TWELVE_GO = "https://12go.asia/en";

/** Bookings through the leg card's route and search links show under this sub_id in 12Go's stats. */
export const DEEPLINK_SUB_ID = "sfp-deeplink";

export type Airport = { iata: string; name: string; distanceKm: number };

/** What the leg card knows about a place, looked up on the server (see transport.ts). */
export type PlaceTransport = {
  /** The nearest airport with scheduled flights within 80 km, in the same country. */
  airport: Airport | null;
  /** 12Go's slug for the place, only when resolved through the Timetable Service. */
  twelveGoSlug: string | null;
  /** The piece of land it is on (src/data/landmasses.json); two places on one have a road between them. */
  landmass?: string;
  /** No airport within 80 km, but one within 300 km: used on legs over FAR_AIRPORT_LEG_KM. */
  hasFarAirport?: boolean;
  /** An airport town (AIRPORT_TOWN_KM) or a major hub: private transfers are sold there. */
  transferHub?: boolean;
};

export const NO_TRANSPORT: PlaceTransport = { airport: null, twelveGoSlug: null };

/** Below this, a leg is usually by ferry, boat, bus or van. */
export const SHORT_LEG_KM = 250;

/** Over this, a place without an airport uses one up to 300 km away: a long trip there still pays. */
export const FAR_AIRPORT_LEG_KM = 500;

/** Below this, and with no water or border between, a leg is a local ride. */
export const LOCAL_TRIP_KM = 25;

/** A place this close to its airport is an airport town. */
export const AIRPORT_TOWN_KM = 15;

export type LegGuide = "local" | "short" | "flight" | "long";

export const LEG_GUIDE_TEXT: Record<LegGuide, string> = {
  local: "Short local trip · taxi or ride-hailing",
  short: "Usually ferry, boat, bus or van",
  flight: "Usually by flight",
  long: "Long journey: check options",
};

/** The short guide where a road goes all the way: no ferry or boat. */
export const BY_LAND_TEXT = "Usually bus or van";

/** Both on one piece of land, with no water between them that no road crosses. */
export const isByLand = (from: Pick<Place, "id">, to: Pick<Place, "id">, fromLand: string | undefined, toLand: string | undefined, km: number) =>
  fromLand !== undefined && fromLand === toLand && !crossesWater(from, to) && !(km < LOCAL_TRIP_KM && needsBoat(from, to));

export function legGuide(km: number, bothHaveAirports: boolean, local = false): LegGuide {
  if (local) return "local";
  if (km < SHORT_LEG_KM) return "short";
  return bothHaveAirports ? "flight" : "long";
}

/** Under 25 km in one country by road. Gili Trawangan to Gili Air is not: only boats go. */
export const isLocalTrip = (from: Pick<Place, "id" | "countryCode">, to: Pick<Place, "id" | "countryCode">, km: number) =>
  km < LOCAL_TRIP_KM && from.countryCode === to.countryCode && !needsBoat(from, to);

/** The card's rough guide for a leg. */
export const guideText = (leg: Pick<Leg, "guide" | "byLand">) =>
  leg.guide === "short" && leg.byLand ? BY_LAND_TEXT : LEG_GUIDE_TEXT[leg.guide];

/**
 * "Bohol-Panglao International Airport" → "Bohol-Panglao", "Clark International
 * Airport / Clark Air Base" → "Clark": the name without the military half or "Airport".
 */
export const shortAirportName = (name: string) =>
  name
    .replace(/\s*\/.*$/, "")
    .replace(/\s+(International\s+)?(Airport|Airfield|Aerodrome)$/i, "")
    .trim();

/** The flight line's wording. We know the nearest airports, never whether a route flies. */
export const flightAirportsText = (from: Airport, to: Airport) =>
  `Nearest airports: ${shortAirportName(from.name)} (${from.iata}) and ${shortAirportName(to.name)} (${to.iata})`;

/** For a pair of airports that recent searches found non-stop tickets between. Never a time or a price. */
export function directFlightText(from: { iata: string; name: string }, to: { iata: string; name: string; onward?: "road" | "sea" }): string {
  const then = to.onward && (to.onward === "road" ? ", then a long road trip" : ", then on by boat");
  return `Direct flights found: ${shortAirportName(from.name)} (${from.iata}) to ${shortAirportName(to.name)} (${to.iata})${then ?? ""}`;
}

/** One line on how to get there, from the same facts as the leg card, for a place not yet in the trip. */
export function legHint(leg: Leg): string {
  if (isFlightLeg(leg)) return LEG_GUIDE_TEXT.flight;
  if (leg.guide === "local") return LEG_GUIDE_TEXT.local;
  if (leg.byLand) return BY_LAND_TEXT;
  // The same airport at both ends is no flight.
  return leg.guide === "flight" ? LEG_GUIDE_TEXT.long : LEG_GUIDE_TEXT[leg.guide];
}

export type TwelveGoLink = { href: string; label: string };

/** Adds the travel date to a 12Go link unless it has passed (or `today` is unknown: keep it). */
export function withTravelDate(href: string, date: string, today: string | null): string {
  const url = new URL(href);
  url.searchParams.delete("date");
  if (!today || date >= today) url.searchParams.set("date", date);
  url.searchParams.set("z", TWELVE_GO_AFFILIATE_ID);
  const subId = url.searchParams.get("sub_id");
  if (subId) {
    // After z, as 12Go writes it.
    url.searchParams.delete("sub_id");
    url.searchParams.set("sub_id", subId);
  }
  return url.toString();
}

/**
 * 12Go's page for the route, when its slugs for both places are known (resolved through
 * the Timetable Service, never guessed: a wrong slug gives a 404 on 12Go); else null. A
 * slug is only ever the place itself, never a parent region, so there is nothing to
 * explain about where the ticket goes. The date is left out when it has passed.
 */
export function twelveGoLink({
  fromSlug,
  toSlug,
  date,
  today,
}: {
  fromSlug: string | null;
  toSlug: string | null;
  date: string;
  today: string | null;
}): TwelveGoLink | null {
  if (!fromSlug || !toSlug || fromSlug === toSlug) return null;
  return {
    href: withTravelDate(`${TWELVE_GO}/travel/${fromSlug}/${toSlug}?sub_id=${DEEPLINK_SUB_ID}`, date, today),
    label: "See times & book on 12Go",
  };
}

/** 12Go's own front page, for a leg without a route page we know of. */
export const TWELVE_GO_HOME = `https://12go.asia/?z=${TWELVE_GO_AFFILIATE_ID}&sub_id=${DEEPLINK_SUB_ID}`;

export type Leg = {
  from: Place;
  to: Place;
  /** The day of travel: check-out from `from`. */
  date: string;
  km: number;
  guide: LegGuide;
  /** Shown only on legs that are usually flown, between two different airports. */
  flight: { from: Airport; to: Airport } | null;
  /**
   * A long leg whose place without an airport of its own has one further away. Which
   * one is known once prices are in: the nearest with tickets for the leg.
   */
  farFlight: boolean;
  /** Whether a road goes all the way. */
  byLand: boolean;
  /** 12Go's confirmed slugs, where known. */
  slugs: { from: string | null; to: string | null };
  /** Which ends are an airport town or a major hub. */
  hubs: { from: boolean; to: boolean };
};

/** Usually flown: recent flight prices are asked for, and lead the card. */
export const isFlightLeg = (leg: Pick<Leg, "flight" | "farFlight">) => leg.flight !== null || leg.farFlight;

/** By road all the way and not usually flown: the only legs a road distance is looked up for. */
export const isRoadLeg = (leg: Pick<Leg, "flight" | "farFlight" | "byLand">) => leg.byLand && !isFlightLeg(leg);

export function buildLeg({
  from,
  to,
  fromTransport,
  toTransport,
  date,
}: {
  from: Place;
  to: Place;
  fromTransport: PlaceTransport;
  toTransport: PlaceTransport;
  date: string;
}): Leg {
  const km = Math.round(distanceKm(from, to));
  const a = fromTransport.airport;
  const b = toTransport.airport;
  const guide = legGuide(km, a !== null && b !== null, isLocalTrip(from, to, km));
  return {
    from,
    to,
    date,
    km,
    guide,
    farFlight:
      guide === "long" && km > FAR_AIRPORT_LEG_KM && [fromTransport, toTransport].every((t) => t.airport !== null || t.hasFarAirport === true),
    byLand: isByLand(from, to, fromTransport.landmass, toTransport.landmass, km),
    flight: guide === "flight" && a && b && a.iata !== b.iata ? { from: a, to: b } : null,
    slugs: { from: fromTransport.twelveGoSlug, to: toTransport.twelveGoSlug },
    hubs: { from: fromTransport.transferHub === true, to: toTransport.transferHub === true },
  };
}
