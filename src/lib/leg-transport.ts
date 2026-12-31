import { FLIGHT_BUTTON } from "./flights/preview";
import { needsRoadToHarbour } from "./harbours";
import { klookSearchUrl } from "./klook";
import { legLink } from "./leg-links";
import { isFlightLeg, type Leg } from "./legs";

// What one leg's card shows, as one object. Nothing here is estimated: road distances are
// only ever a routing provider's, and nothing comes from 12Go, whose own form or link is all it gets.

/**
 * In order: "flight" (usually flown: Aviasales leads), "road" (a road goes all the way)
 * and "boat" (none does).
 */
export type LegTier = "flight" | "road" | "boat";

/** The card's one way to 12Go: a hand-made link for the leg (leg-links.ts), else (null) their search form. */
export type TwelveGoCta = { provider: "12go"; href: string | null };

export type PartnerCta = { provider: "klook" | "aviasales"; href: string; label: string };

/** From openrouteservice (roads/service.ts), once looked up. No time when it isn't plausible (roads/speed.ts). */
export type RoadInfo = { distanceKm: number; driveTimeMin?: number };

export type ModeSummary = { icon: string; label: string };

export type LegTransport = {
  tier: LegTier;
  modes: ModeSummary[];
  /** "road" only, from a routing provider: never estimated from the straight line. */
  roadDistanceKm?: number;
  driveTimeMin?: number;
  /** By road and under BUS_ROAD_KM: few book ahead, so the way to 12Go is a quiet one. */
  local: boolean;
  primaryCta: TwelveGoCta;
  secondaryCta?: PartnerCta;
};

const mode = (icon: string, label: string): ModeSummary => ({ icon, label });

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
export const BOAT_TIER_TEXT = "Usually by boat";
/** Where the harbour is a road trip away (harbours.ts). */
export const BOAT_ROAD_TIER_TEXT = "Boat + van";
export const boatTierText = ({ modes }: LegTransport) => (modes === BOAT_ROAD_MODES ? BOAT_ROAD_TIER_TEXT : BOAT_TIER_TEXT);

/** Said with the options, once a card. */
export const ROUGH_GUIDE_TEXT = "This is a rough guide.";
export const BOAT_ROUGH_GUIDE_TEXT = "This is a rough guide: check locally or search 12Go.";

export const KLOOK_TRANSFER_LABEL = "Private transfers on Klook";

export function legTransport({
  leg,
  liveFlightsUrl = null,
  road = null,
}: {
  leg: Leg;
  /** Aviasales' search for the leg, as a partner link. */
  liveFlightsUrl?: string | null;
  road?: RoadInfo | null;
}): LegTransport {
  const { from, to } = leg;
  const isFlight = isFlightLeg(leg);
  const aviasales: PartnerCta | null =
    isFlight && liveFlightsUrl ? { provider: "aviasales", href: liveFlightsUrl, label: FLIGHT_BUTTON } : null;

  const local = leg.byLand && !isFlight && !isBusRoad(leg, road);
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
    local,
    primaryCta: { provider: "12go", href: legLink(from.id, to.id, leg.date) },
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
