import { distanceKm } from "./geo";
import type { Place } from "./types";

// Transport between stops. Nothing here states times, prices or schedules: the leg
// card gives a rough guide from distance and airports, and links to 12Go for the rest.

export const TWELVE_GO_AFFILIATE_ID = "17995494";
const TWELVE_GO = "https://12go.asia/en";

export type Airport = { iata: string; name: string; distanceKm: number };

/** What the leg card knows about a place, looked up on the server (see transport.ts). */
export type PlaceTransport = {
  /** The nearest airport with scheduled flights within 80 km, in the same country. */
  airport: Airport | null;
  /** 12Go's slug for the place, only when it has been verified. */
  twelveGoSlug: string | null;
};

export const NO_TRANSPORT: PlaceTransport = { airport: null, twelveGoSlug: null };

/** Below this, a leg is usually by ferry, boat, bus or van. */
export const SHORT_LEG_KM = 250;

export type LegGuide = "short" | "flight" | "long";

export const LEG_GUIDE_TEXT: Record<LegGuide, string> = {
  short: "Usually ferry, boat, bus or van",
  flight: "Usually by flight",
  long: "Long journey: check options",
};

export function legGuide(km: number, bothHaveAirports: boolean): LegGuide {
  if (km < SHORT_LEG_KM) return "short";
  return bothHaveAirports ? "flight" : "long";
}

export type TwelveGoLink = { href: string; label: string };

/**
 * The route page when 12Go's slugs for both places are verified, otherwise 12Go's
 * search page. The date is left out when it has passed. `today` is null while
 * rendering on the server, which cannot know the user's date.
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
}): TwelveGoLink {
  if (!fromSlug || !toSlug || fromSlug === toSlug) {
    return {
      href: `${TWELVE_GO}/?z=${TWELVE_GO_AFFILIATE_ID}`,
      label: "Search on 12Go",
    };
  }
  const params = new URLSearchParams();
  if (!today || date >= today) params.set("date", date);
  params.set("z", TWELVE_GO_AFFILIATE_ID);
  return {
    href: `${TWELVE_GO}/travel/${fromSlug}/${toSlug}?${params}`,
    label: "See times & book on 12Go",
  };
}

export type Leg = {
  from: Place;
  to: Place;
  /** The day of travel: check-out from `from`. */
  date: string;
  km: number;
  guide: LegGuide;
  /** Shown only on legs that are usually flown, between two different airports. */
  flight: { from: Airport; to: Airport } | null;
  link: TwelveGoLink;
};

export function buildLeg({
  from,
  to,
  fromTransport,
  toTransport,
  date,
  today,
}: {
  from: Place;
  to: Place;
  fromTransport: PlaceTransport;
  toTransport: PlaceTransport;
  date: string;
  today: string | null;
}): Leg {
  const km = Math.round(distanceKm(from, to));
  const a = fromTransport.airport;
  const b = toTransport.airport;
  const guide = legGuide(km, a !== null && b !== null);
  return {
    from,
    to,
    date,
    km,
    guide,
    flight: guide === "flight" && a && b && a.iata !== b.iata ? { from: a, to: b } : null,
    link: twelveGoLink({
      fromSlug: fromTransport.twelveGoSlug,
      toSlug: toTransport.twelveGoSlug,
      date,
      today,
    }),
  };
}
