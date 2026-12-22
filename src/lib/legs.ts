import { distanceKm } from "./geo";
import { TWELVE_GO_AFFILIATE_ID } from "./timetable/names.mjs";
import type { Place } from "./types";

// Transport between stops. Nothing here states times, prices or schedules: the leg
// card gives a rough guide from distance and airports, and links to 12Go for the rest.

export { TWELVE_GO_AFFILIATE_ID };
const TWELVE_GO = "https://12go.asia/en";

export type Airport = { iata: string; name: string; distanceKm: number };

/** What the leg card knows about a place, looked up on the server (see transport.ts). */
export type PlaceTransport = {
  /** The nearest airport with scheduled flights within 80 km, in the same country. */
  airport: Airport | null;
  /** 12Go's slug for the place, only when resolved through the Timetable Service. */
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

export type LinkSource = "known-slugs" | "search";

export type TwelveGoLink = {
  href: string;
  label: string;
  source: LinkSource;
  /**
   * Where 12Go's ticket really starts or ends, when that is not the stop itself,
   * e.g. "via Gili Trawangan" for the Gili Islands. Null when the stops match.
   */
  note: string | null;
};

/** 12Go's place name from its slug: "gili-trawangan" → "Gili Trawangan". */
export const placeNameFromSlug = (slug: string) =>
  slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const squash = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^koh?\b/, "ko")
    .replace(/[^a-z0-9]/g, "");

/**
 * 12Go's name for the place a slug stands for, when it is a different place from
 * our stop: Canggu → "Bali", but not Phu Quoc Island → phu-quoc or Dalat → da-lat.
 */
export function slugPlaceIfDifferent(name: string, slug: string | null): string | null {
  if (!slug) return null;
  const bracket = /\(([^)]+)\)/.exec(name)?.[1];
  const variants = [
    name,
    name.replace(/\s*\([^)]*\)/, ""),
    ...(bracket ? [bracket] : []),
    name.replace(/\s+(island|islands|city|province)$/i, ""),
  ];
  const wanted = squash(slug);
  return variants.some((v) => squash(v) === wanted) ? null : placeNameFromSlug(slug);
}

/** Adds the travel date to a 12Go link unless it has passed (or `today` is unknown: keep it). */
export function withTravelDate(href: string, date: string, today: string | null): string {
  const url = new URL(href);
  url.searchParams.delete("date");
  if (!today || date >= today) url.searchParams.set("date", date);
  url.searchParams.set("z", TWELVE_GO_AFFILIATE_ID);
  return url.toString();
}

/**
 * The route page when 12Go's slugs for both places are known (resolved through
 * the Timetable Service, never guessed), otherwise 12Go's search page. A wrong
 * slug gives a 404 on 12Go. The date is left out when it has passed. `today` is
 * null while rendering on the server, which cannot know the user's date.
 */
export function twelveGoLink({
  fromSlug,
  toSlug,
  fromName,
  toName,
  date,
  today,
}: {
  fromSlug: string | null;
  toSlug: string | null;
  /** Our stops' names, to say when 12Go's place is a different one. */
  fromName: string;
  toName: string;
  date: string;
  today: string | null;
}): TwelveGoLink {
  const fromAs = slugPlaceIfDifferent(fromName, fromSlug);
  const toAs = slugPlaceIfDifferent(toName, toSlug);
  if (fromSlug && toSlug && fromSlug !== toSlug) {
    const parts = [fromAs && `from ${fromAs}`, toAs && `via ${toAs}`].filter(Boolean);
    return {
      href: withTravelDate(`${TWELVE_GO}/travel/${fromSlug}/${toSlug}`, date, today),
      label: "See times & book on 12Go",
      source: "known-slugs",
      note: parts.length > 0 ? parts.join(", ") : null,
    };
  }
  const search = { href: `${TWELVE_GO}/?z=${TWELVE_GO_AFFILIATE_ID}`, source: "search" as const };
  // Both stops are one place on 12Go (e.g. Canggu and Uluwatu are both Bali).
  if (fromSlug && fromSlug === toSlug) {
    return { ...search, label: "Search on 12Go", note: `12Go lists both as ${placeNameFromSlug(fromSlug)}` };
  }
  return {
    ...search,
    label: toAs ? `Search 12Go to ${toAs}` : "Search on 12Go",
    note: fromAs ? `from ${fromAs}` : null,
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
      fromName: from.name,
      toName: to.name,
      date,
      today,
    }),
  };
}
