import { FLIGHT_BUTTON } from "./flights/preview";
import { needsRoadToHarbour } from "./harbours";
import { crossesWater } from "./islands";
import { klookSearchUrl } from "./klook";
import { isFlightLeg, type Leg, TWELVE_GO_HOME, twelveGoLink } from "./legs";
import { type ModeSummary, type Range, spanning, type Timetable, timetableModes } from "./timetable/types";

// What one leg's card shows, as one object. Nothing here is estimated: times and prices
// are 12Go's typical ones, and road distances only ever a routing provider's.

/**
 * In order: "timetable" (12Go has typical times, whatever the distance), then without
 * them "flight" (usually flown: Aviasales leads), "road" (a road goes all the way) and
 * "boat" (none does).
 */
export type LegTier = "timetable" | "flight" | "road" | "boat";

/**
 * The card's one 12Go button: the route's own page beside 12Go's times, or a search. A
 * search is a link to `href` (the route's page where we know it, else 12Go's front page);
 * with TWELVE_GO_FORM on, 12Go's own form, filled in with `from` and `to`.
 */
export type TwelveGoCta =
  | { provider: "12go"; kind: "route"; href: string; label: string }
  | { provider: "12go"; kind: "search"; href: string; from: string; to: string };

export type PartnerCta = { provider: "klook" | "aviasales"; href: string; label: string };

/** From openrouteservice (roads/service.ts), once looked up. No time when it isn't plausible (roads/speed.ts). */
export type RoadInfo = { distanceKm: number; driveTimeMin?: number };

export type LegTransport = {
  tier: LegTier;
  /** With 12Go's typical price and time for each when tier is "timetable". */
  modes: ModeSummary[];
  /** Shortest to longest over every mode, in minutes: from 12Go's timetable only. */
  duration?: Range;
  /** "road" only, from a routing provider: never estimated from the straight line. */
  roadDistanceKm?: number;
  driveTimeMin?: number;
  source: "12go" | "rough-guide";
  /** By road and under BUS_ROAD_KM: few book ahead, so the 12Go link is a quiet one. */
  local: boolean;
  primaryCta: TwelveGoCta;
  secondaryCta?: PartnerCta;
};

const mode = (icon: string, label: string): ModeSummary => ({ icon, label, priceUsd: null, durationMinutes: null });

const GUIDE_MODES: Record<"flight" | "boat", ModeSummary[]> = {
  flight: [mode("✈", "Flight")],
  boat: [mode("⛴", "Boat")],
};

const BOAT_ROAD_MODES = [mode("⛴🚐", "Boat + van")];
const LOCAL_MODES = [mode("🚕", "Taxi"), mode("🚐", "Van")];
/** Tricycles are the Philippines' own. */
const PH_LOCAL_MODES = [mode("🛺", "Tricycle"), ...LOCAL_MODES];
const BUS_MODES = [mode("🚌", "Bus"), mode("🚐", "Van")];

/** By road, from this far on, a leg is no local trip. */
export const BUS_ROAD_KM = 30;
export const LOCAL_ROAD_TEXT = "Local trip · usually taxi or van";
export const PH_LOCAL_ROAD_TEXT = "Local trip · usually tricycle, taxi or van";
export const BUS_ROAD_TEXT = "Usually bus or van";

/**
 * By the road's length. Until that is known, a leg already this long in a straight line is
 * longer by road; a shorter one is called local.
 */
const isBusRoad = (leg: Leg, road: RoadInfo | null) => (road?.distanceKm ?? leg.km) >= BUS_ROAD_KM;

const localModes = ({ from, to }: Leg) => (from.countryCode === "PH" && to.countryCode === "PH" ? PH_LOCAL_MODES : LOCAL_MODES);

export const roadTierText = ({ modes }: LegTransport) =>
  modes === BUS_MODES ? BUS_ROAD_TEXT : modes === PH_LOCAL_MODES ? PH_LOCAL_ROAD_TEXT : LOCAL_ROAD_TEXT;
export const BOAT_TIER_TEXT = "Usually by boat · check locally or search 12Go";
/** Where the harbour is a road trip away (harbours.ts). */
export const BOAT_ROAD_TIER_TEXT = "Boat + van · check locally or search 12Go";
export const boatTierText = ({ modes }: LegTransport) => (modes === BOAT_ROAD_MODES ? BOAT_ROAD_TIER_TEXT : BOAT_TIER_TEXT);

export const KLOOK_TRANSFER_LABEL = "Private transfers on Klook";

export function legTransport({
  leg,
  timetable = null,
  checking = false,
  today = null,
  liveFlightsUrl = null,
  road = null,
}: {
  leg: Leg;
  /** 12Go's typical timetable, once loaded and if it has one. */
  timetable?: Timetable | null;
  /** 12Go hasn't answered yet, which can take a minute: a route page we know of is offered meanwhile. */
  checking?: boolean;
  /** Null while rendering on the server, which cannot know the user's date. */
  today?: string | null;
  /** Aviasales' search for the leg, as a partner link. */
  liveFlightsUrl?: string | null;
  road?: RoadInfo | null;
}): LegTransport {
  const { from, to } = leg;
  const isFlight = isFlightLeg(leg);
  const aviasales: PartnerCta | null =
    isFlight && liveFlightsUrl ? { provider: "aviasales", href: liveFlightsUrl, label: FLIGHT_BUTTON } : null;

  const link = twelveGoLink({ fromSlug: leg.slugs.from, toSlug: leg.slugs.to, date: leg.date, today });
  const route: TwelveGoCta | null = link && { provider: "12go", kind: "route", ...link };
  const search: TwelveGoCta = { provider: "12go", kind: "search", href: link?.href ?? TWELVE_GO_HOME, from: from.name, to: to.name };
  const local = leg.byLand && !isFlight && !isBusRoad(leg, road);
  const modes = timetable ? timetableModes(timetable, crossesWater(from, to)) : [];
  if (modes.length > 0) {
    const duration = spanning(modes.flatMap((m) => (m.durationMinutes ? [m.durationMinutes] : [])));
    return {
      tier: "timetable",
      modes,
      ...(duration && { duration }),
      source: "12go",
      local,
      primaryCta: route ?? search,
      ...(aviasales && { secondaryCta: aviasales }),
    };
  }

  const tier = isFlight ? "flight" : leg.byLand ? "road" : "boat";
  // Klook's private transfers are cars: only where a road goes all the way.
  const secondaryCta = isFlight ? aviasales : tier === "road" ? klookTransfer(leg) : null;
  const modesOf = {
    flight: () => GUIDE_MODES.flight,
    road: () => (isBusRoad(leg, road) ? BUS_MODES : localModes(leg)),
    boat: () => (needsRoadToHarbour(from, to) ? BOAT_ROAD_MODES : GUIDE_MODES.boat),
  };
  return {
    tier,
    modes: modesOf[tier](),
    ...(tier === "road" && road && { roadDistanceKm: road.distanceKm, ...(road.driveTimeMin && { driveTimeMin: road.driveTimeMin }) }),
    source: "rough-guide",
    local,
    primaryCta: checking && !isFlight && route ? route : search,
    ...(secondaryCta && { secondaryCta }),
  };
}

/**
 * Klook's search for private transfers at the end that is an airport town or a major
 * hub: Klook has no page per route to link to, and none is guessed.
 */
function klookTransfer({ from, to, hubs }: Leg): PartnerCta | null {
  const hub = hubs.from ? from : hubs.to ? to : null;
  return hub && { provider: "klook", href: klookSearchUrl(`${hub.name} private transfer`), label: KLOOK_TRANSFER_LABEL };
}
