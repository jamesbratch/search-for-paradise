// Gentle arcs between a trip's stops and the icon at each leg's middle. The arcs show
// the order of the stops, not a path anyone travels.

import type { LegGuide } from "./legs";
import { rowMode, type Timetable, type TransportType } from "./timetable/types";

type Point = { lat: number; lng: number };

/**
 * How far an arc bows out at its middle, as a share of the leg's length: enough to
 * tell a curve from a road, not a swing across the sea.
 */
export const ARC_BEND = 0.12;
const ARC_POINTS = 48;

/**
 * A quadratic Bézier from a to b, bowing to the right of the direction of travel,
 * as [lng, lat] pairs for GeoJSON. Its middle (t = ½) lies `bend` × the leg's length
 * from the straight line, and is where the mode icon sits.
 */
export function arc(a: Point, b: Point, bend = ARC_BEND): [number, number][] {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  // The control point is twice as far out as the curve's middle.
  const control = { lng: (a.lng + b.lng) / 2 + dy * bend * 2, lat: (a.lat + b.lat) / 2 - dx * bend * 2 };
  return Array.from({ length: ARC_POINTS + 1 }, (_, i) => {
    const t = i / ARC_POINTS;
    const u = 1 - t;
    return [
      u * u * a.lng + 2 * u * t * control.lng + t * t * b.lng,
      u * u * a.lat + 2 * u * t * control.lat + t * t * b.lat,
    ];
  });
}

export const arcMiddle = (a: Point, b: Point, bend = ARC_BEND): [number, number] =>
  arc(a, b, bend)[ARC_POINTS / 2];

/** The compact credit's "i" button (24px) and its 10px margin, plus half a 28px pin. */
const CREDIT_ROOM = 48;

/**
 * A small map's room around its stops: 15% of each side, never under 24px, so no pin
 * is clipped; at the bottom, enough to keep pins clear of the map credit's button.
 */
export function miniMapPadding(width: number, height: number) {
  const x = Math.max(24, Math.round(width * 0.15));
  const y = Math.max(24, Math.round(height * 0.15));
  return { top: y, bottom: Math.max(y, CREDIT_ROOM), left: x, right: x };
}

/** The arcs of a trip, one per leg, as GeoJSON. */
export const tripArcs = (stops: Point[]) => ({
  type: "FeatureCollection" as const,
  features: stops.slice(1).map((to, i) => ({
    type: "Feature" as const,
    properties: {},
    geometry: { type: "LineString" as const, coordinates: arc(stops[i], to) },
  })),
});

export type LegMode = "local" | "flight" | "ferry" | "boat-road" | "road" | "unknown";

const ROAD: TransportType[] = ["bus", "van", "taxi"];

/**
 * The icon a leg earns. ✈ only for a leg the cards call a flight (usually flown,
 * between two different airports). Otherwise ferry or road only when 12Go's typical
 * timetable for this very leg lists nothing else; never guessed from the distance.
 */
export function legMode({
  guide,
  airports,
  timetable,
  crossesWater = false,
}: {
  guide: LegGuide;
  /** IATA codes of each end's nearest airport, if known. */
  airports: { from: string | null; to: string | null };
  timetable: Timetable | null;
  /** No road goes all the way (crossesWater in islands.ts). */
  crossesWater?: boolean;
}): LegMode {
  if (guide === "local") return "local";
  if (guide === "flight" && airports.from && airports.to && airports.from !== airports.to) {
    return "flight";
  }
  // The first route is the leg asked for; the rest leave from nearby places.
  const rows = timetable?.routes[0]?.rows ?? [];
  // "Boat 7pax" filed under vans is a boat.
  const types = rows.map((row) => (rowMode(row, crossesWater).label === "Boat" ? "ferry" : row.type));
  if (!types.length) return "unknown";
  if (types.every((type) => type === "ferry")) return "ferry";
  const boatAndRoad = rows.every((row, i) => types[i] === "ferry" || (ROAD.includes(types[i]) && (crossesWater || rowMode(row).boat)));
  if (boatAndRoad) return "boat-road";
  if (types.every((type) => ROAD.includes(type))) return "road";
  return "unknown";
}

export const LEG_MODE_ICON: Record<LegMode, { icon: string; label: string }> = {
  local: { icon: "🚕", label: "Short local trip" },
  flight: { icon: "✈", label: "Usually by flight" },
  ferry: { icon: "⛴", label: "12Go's timetable lists ferries only" },
  "boat-road": { icon: "⛴", label: "A boat and road transport" },
  road: { icon: "🚐", label: "12Go's timetable lists road transport only" },
  unknown: { icon: "", label: "Check transport options" },
};
