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

/** "US$13–57", rounded outwards so the range never looks narrower than 12Go's. */
export function formatPriceRange({ min, max }: Range): string {
  const low = Math.floor(min);
  const high = Math.ceil(max);
  return low === high ? `US$${low}` : `US$${low}–${high}`;
}

const spanning = (ranges: Range[]): Range | null =>
  ranges.length
    ? { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) }
    : null;

const ROAD: TransportType[] = ["bus", "van", "taxi"];

/**
 * A route's rows in the order to show them: boats first when it has both boats and
 * road transport, otherwise 12Go's own order. Sorted when shown, not when parsed, so
 * timetables already in the cache get it too.
 */
export function boatsFirst(rows: TimetableRow[]): TimetableRow[] {
  if (!rows.some((r) => ROAD.includes(r.type))) return rows;
  return [...rows.filter((r) => r.type === "ferry"), ...rows.filter((r) => r.type !== "ferry")];
}

/**
 * The leg card's summary, one line per kind of transport on the route asked for,
 * each with its own price and duration ranges, e.g.
 * "⛴ Ferry · US$13–57 · 50 min–4 h 15" and "🚐 Van · US$20–47 · 2 h 45–4 h 30".
 */
export function timetableSummary(timetable: Timetable): string[] {
  const rows = boatsFirst(timetable.routes[0]?.rows ?? []);
  const types = [...new Set(rows.map((r) => r.type))];
  return types.map((type) => {
    const ofType = rows.filter((r) => r.type === type);
    const price = spanning(ofType.flatMap((r) => (r.priceUsd ? [r.priceUsd] : [])));
    const duration = spanning(ofType.flatMap((r) => (r.durationMinutes ? [r.durationMinutes] : [])));
    return [
      `${TRANSPORT_ICON[type]} ${TRANSPORT_LABEL[type]}`,
      price && formatPriceRange(price),
      duration && formatDurationRange(duration),
    ]
      .filter(Boolean)
      .join(" · ");
  });
}
