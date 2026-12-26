// Typical timetables from 12Go's official Timetable Service, as plain data. Safe for
// the browser: the service itself is in service.ts (server only).

export type TransportType = "flight" | "ferry" | "bus" | "van" | "taxi" | "train" | "other";

export type Range = { min: number; max: number };

export type TimetableRow = {
  type: TransportType;
  /** US dollars, as the service is asked for them. */
  priceUsd: Range | null;
  durationMinutes: Range | null;
  /** Departure times ("06:30") by class ("Speedboat"); a class may list none. */
  classes: { name: string; departures: string[] }[];
};

export type TimetableRoute = {
  /** 12Go's name for the route, e.g. "Bali - Gili Trawangan". */
  name: string;
  /** The route's "More info / Tickets" link, checked and with our affiliate id. */
  link: string | null;
  rows: TimetableRow[];
};

/** The first route is the one asked for; others are nearby departure points. */
export type Timetable = { routes: TimetableRoute[] };

export const TRANSPORT_LABEL: Record<TransportType, string> = {
  flight: "Flight",
  ferry: "Ferry",
  bus: "Bus",
  van: "Van",
  taxi: "Taxi",
  train: "Train",
  other: "Other",
};

export const TRANSPORT_ICON: Record<TransportType, string> = {
  flight: "✈",
  ferry: "⛴",
  bus: "🚌",
  van: "🚐",
  taxi: "🚕",
  train: "🚆",
  other: "•",
};

const DAY = 24 * 60;

/**
 * "50 min", "4 h", "4 h 15". A day or more follows 12Go's own wording ("1days 20m"):
 * "1 day 20 min", "2 days 3 h 5 min".
 */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < DAY) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
  }
  const days = Math.floor(minutes / DAY);
  const hours = Math.floor((minutes % DAY) / 60);
  const rest = minutes % 60;
  return [`${days} ${days === 1 ? "day" : "days"}`, hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(" ");
}

/** "50 min–4 h 15", or one value when both ends match. */
export const formatDurationRange = ({ min, max }: Range) =>
  min === max ? formatMinutes(min) : `${formatMinutes(min)}–${formatMinutes(max)}`;

const usd = new Intl.NumberFormat("en-GB");

/** "US$13–57", "US$12–1,051", rounded outwards so the range never looks narrower than 12Go's. */
export function formatPriceRange({ min, max }: Range): string {
  const low = Math.floor(min);
  const high = Math.ceil(max);
  return low === high ? `US$${usd.format(low)}` : `US$${usd.format(low)}–${usd.format(high)}`;
}

/** Past this many times the lowest price, the top one (a private boat, say) says little. */
const WIDE_PRICE = 3;

/** On the card's summary lines: a wide range is only "from US$12". The timetable keeps it whole. */
export const formatPriceSummary = (range: Range) =>
  range.max > range.min * WIDE_PRICE ? `from US$${usd.format(Math.floor(range.min))}` : formatPriceRange(range);

/** From the lowest to the highest of them all; null for none. */
export const spanning = (ranges: Range[]): Range | null =>
  ranges.length
    ? { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) }
    : null;

const ROAD: TransportType[] = ["bus", "van", "taxi"];
const LAND: TransportType[] = [...ROAD, "train"];

const BOAT_WORDS = /ferry|boat|catamaran|hydrofoil|long.?tail/i;
const LAND_WORDS = /van|bus|taxi|train|\bcar\b|[+&/]/i;

/**
 * How a row travels. 12Go files a trip with a boat in it under its land part, and only
 * the class names say so: "Van + Ferry" beside "Minivan" for Koh Rong to Kep, "Boat 7pax"
 * under a van. `crossesWater`: no road goes there, so one class naming a boat speaks for
 * the row; elsewhere every class must, as the others may well go by land all the way.
 */
export function rowMode(row: TimetableRow, crossesWater = false): { icon: string; label: string; boat: boolean } {
  const plain = { icon: TRANSPORT_ICON[row.type], label: TRANSPORT_LABEL[row.type], boat: row.type === "ferry" };
  if (!LAND.includes(row.type)) return plain;
  const boats = row.classes.filter((c) => BOAT_WORDS.test(c.name));
  if (boats.length === 0 || (boats.length < row.classes.length && !crossesWater)) return plain;
  if (boats.length === row.classes.length && boats.every((c) => !LAND_WORDS.test(c.name))) {
    return { icon: TRANSPORT_ICON.ferry, label: "Boat", boat: true };
  }
  return { icon: TRANSPORT_ICON.ferry + plain.icon, label: `Boat + ${plain.label.toLowerCase()}`, boat: true };
}

/** Whether the leg's own route has land transport and no boat anywhere in it. */
export function listsNoBoat(timetable: Timetable, crossesWater = false): boolean {
  const rows = timetable.routes[0]?.rows ?? [];
  return rows.some((r) => LAND.includes(r.type)) && !rows.some((r) => rowMode(r, crossesWater).boat);
}

/**
 * A route's rows in the order to show them: boats first when it has both boats and
 * road transport, otherwise 12Go's own order. Sorted when shown, not when parsed, so
 * timetables already in the cache get it too.
 */
export function boatsFirst(rows: TimetableRow[], crossesWater = false): TimetableRow[] {
  if (!rows.some((r) => ROAD.includes(r.type))) return rows;
  const boat = (r: TimetableRow) => rowMode(r, crossesWater).boat;
  const first = rows.filter((r) => r.type === "ferry");
  return [...first, ...rows.filter((r) => r.type !== "ferry" && boat(r)), ...rows.filter((r) => !boat(r))];
}

/** A kind of transport on a route, with 12Go's typical price and duration ranges for it. */
export type ModeSummary = { icon: string; label: string; priceUsd: Range | null; durationMinutes: Range | null };

/** One per kind of transport on the route asked for, boats first. */
export function timetableModes(timetable: Timetable, crossesWater = false): ModeSummary[] {
  const rows = boatsFirst(timetable.routes[0]?.rows ?? [], crossesWater);
  const modeOf = (r: TimetableRow) => rowMode(r, crossesWater);
  return [...new Set(rows.map((r) => modeOf(r).label))].map((label) => {
    const ofMode = rows.filter((r) => modeOf(r).label === label);
    return {
      icon: modeOf(ofMode[0]).icon,
      label,
      priceUsd: spanning(ofMode.flatMap((r) => (r.priceUsd ? [r.priceUsd] : []))),
      durationMinutes: spanning(ofMode.flatMap((r) => (r.durationMinutes ? [r.durationMinutes] : []))),
    };
  });
}

/** "⛴ Ferry · from US$13 · 50 min–4 h 15", "🚐 Van · US$20–47 · 2 h 45–4 h 30". */
export const modeLine = ({ icon, label, priceUsd, durationMinutes }: ModeSummary): string =>
  [`${icon} ${label}`, priceUsd && formatPriceSummary(priceUsd), durationMinutes && formatDurationRange(durationMinutes)]
    .filter(Boolean)
    .join(" · ");
