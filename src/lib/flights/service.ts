// SERVER ONLY. Recent flight prices from Aviasales' Data API (Travelpayouts) and
// partner links from Travelpayouts' Links API. The token goes in the
// X-Access-Token header, never in a URL, a log line or an answer to the browser;
// logs carry HTTP status codes only.
//
// Endpoints (Travelpayouts help centre):
//   GET  https://api.travelpayouts.com/aviasales/v3/prices_for_dates
//        cheapest tickets found by Aviasales users in the last 48 h; 600 a minute.
//   POST https://api.travelpayouts.com/graphql/v1/query
//        the same tickets with each flight and change: asked only for where the
//        changes are, when every ticket found has stops.
//   POST https://api.travelpayouts.com/links/v1/create
//        turns an Aviasales URL into a partner link; 100 a minute per marker.

import { z } from "zod";
import { createRateLimiter, createStoredLimiter } from "../rate-limit";
import { createMemoryStore, type Store } from "../store";
import { flightCity } from "./cities";
import { aviasalesSearchUrl, FLIGHT_SUB_ID, type FlightPreview } from "./preview";

const PRICES_URL = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
const GRAPHQL_URL = "https://api.travelpayouts.com/graphql/v1/query";
const LINKS_URL = "https://api.travelpayouts.com/links/v1/create";

const HOUR_MS = 60 * 60 * 1000;
export const PRICES_CACHE_MS = 12 * HOUR_MS;
/** How long to leave it before asking again where the changes are, after an error. */
export const VIA_RETRY_MS = HOUR_MS;
export const LINK_CACHE_MS = 24 * HOUR_MS;
/** Our own cap on Data API calls for everyone, well under Travelpayouts' 600 a minute. */
export const DEFAULT_DAILY_CALLS = 500;
/** Links API calls a minute: under Travelpayouts' 100 a minute per marker. */
export const LINK_CALLS_PER_MINUTE = 60;
/** After a 429 with no usable X-Rate-Limit-Reset. */
export const DEFAULT_BACKOFF_MS = 60_000;
const TIMEOUT_MS = 10_000;
/** How far from the leg's month to look for tickets when it has none. */
export const NEARBY_MONTHS = 2;
/** Tickets asked for: a month's cheapest, and every month's (the API's most) for the months nearby. */
const MONTH_LIMIT = 30;
const ANY_MONTH_LIMIT = 1000;
/** The market asked when the origin's own market has nothing (prices are kept per market). */
export const FALLBACK_MARKET = "us";

export type FlightEnv = {
  TRAVELPAYOUTS_TOKEN?: string;
  TRAVELPAYOUTS_MARKER?: string;
  TRAVELPAYOUTS_TRS?: string;
};

// Only the documented fields we use; others are ignored.
const ticketSchema = z.object({
  origin_airport: z.string(),
  destination_airport: z.string(),
  price: z.number().positive(),
  transfers: z.number().int().min(0),
  /** Time in the air only. */
  duration_to: z.number().positive().nullish(),
  /** The whole trip with the waits between flights (one-way tickets). */
  duration: z.number().nullish(),
  departure_at: z.string().optional(),
  airline: z.string().optional(),
  flight_number: z.union([z.string(), z.number()]).optional(),
});
type Ticket = z.infer<typeof ticketSchema>;

const routesSchema = z.object({
  data: z.object({
    prices_one_way: z.array(
      z.object({
        origin_airport_iata: z.string(),
        destination_airport_iata: z.string(),
        number_of_changes: z.number().int(),
        segments: z.array(z.object({ transfers: z.array(z.object({ at: z.string(), to: z.string() })) })),
      }),
    ),
  }),
});
/** One ticket's change airports in order; null when a change is between two airports or unclear. */
type Changes = string[] | null;

const pricesSchema = z.object({ success: z.literal(true), data: z.array(z.unknown()) });

const linksSchema = z.object({
  code: z.literal("success"),
  result: z.object({
    links: z.array(z.object({ url: z.string(), code: z.string(), partner_url: z.string().optional() })),
  }),
});

export type FlightQuery = {
  origin: string;
  destination: string;
  /** The travel day, YYYY-MM-DD. Prices are asked for its month. */
  date: string;
  adults: number;
  /** Two-letter market for the Data API: the origin's country. */
  market: string;
};

type Api = "prices" | "routes" | "links";
type Lookup = { tickets: Ticket[] } | { error: "busy" | "failed" };
/** Tickets of one month only; `partial` when the months nearby couldn't be asked. */
type Found = { month: string; tickets: Ticket[]; partial?: true };

/** "2027-02" → 2027-03, 2027-01, 2027-04, 2026-12: nearest first, the later one of a pair first. */
export function nearbyMonths(month: string): string[] {
  const [year, m] = month.split("-").map(Number);
  return Array.from({ length: NEARBY_MONTHS }, (_, i) => [i + 1, -(i + 1)])
    .flat()
    .map((offset) => new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7));
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const mostCommon = (values: number[]) => {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Ties go to fewer stops.
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
};

/**
 * The card's figures from both answers (non-stop only, and any number of stops):
 * a non-stop ticket from either means direct flights were found.
 */
export function summarise(
  tickets: Ticket[],
  changes: Changes[] = [],
): Omit<FlightPreview, "month" | "liveUrl"> {
  if (tickets.length === 0) return { status: "none", direct: null, withStops: null };
  const direct = tickets.filter((t) => t.transfers === 0);
  if (direct.length) {
    const durations = direct.map((t) => t.duration_to).filter((d): d is number => typeof d === "number");
    return {
      status: "ok",
      direct: {
        priceUsd: Math.min(...direct.map((t) => t.price)),
        // "about": the median non-stop time, to the nearest 5 minutes.
        durationMinutes: durations.length ? Math.round(median(durations) / 5) * 5 : null,
      },
      withStops: null,
    };
  }
  const transfers = mostCommon(tickets.map((t) => t.transfers));
  // Never shorter than the flying time: that would not be the whole trip.
  const totals = tickets
    .filter((t) => t.transfers === transfers && (t.duration ?? 0) > (t.duration_to ?? 0))
    .map((t) => t.duration!);
  return {
    status: "ok",
    direct: null,
    withStops: {
      priceUsd: Math.min(...tickets.map((t) => t.price)),
      transfers,
      via: usualChanges(changes, transfers),
      totalMinutes: totals.length ? { shortest: Math.min(...totals), longest: Math.max(...totals) } : null,
    },
  };
}

/** The changes most tickets with that many stops share, as cities; null without a clear majority. */
function usualChanges(changes: Changes[], transfers: number): string[] | null {
  const counts = new Map<string, number>();
  for (const at of changes) if (at?.length === transfers) counts.set(at.join(), (counts.get(at.join()) ?? 0) + 1);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] > total / 2 ? top[0].split(",").map(flightCity) : null;
}

export function createFlightService({
  env = process.env as FlightEnv,
  fetchFn = fetch,
  dailyCalls = DEFAULT_DAILY_CALLS,
  now = Date.now,
  store = createMemoryStore(),
}: {
  env?: FlightEnv;
  fetchFn?: typeof fetch;
  dailyCalls?: number;
  now?: () => number;
  /** `month:`, `via:` and `link:` answers, today's call count, and `pause:` after a 429. */
  store?: Store;
} = {}) {
  /** Requests in progress, shared between visitors: on Cloudflare only inside the Durable Object. */
  const inFlight = new Map<string, Promise<Found | null>>();
  const changesInFlight = new Map<string, Promise<Changes[]>>();
  const dailyCap = createStoredLimiter(store, "flight-calls", dailyCalls, 24 * HOUR_MS);
  const linkLimit = createRateLimiter(LINK_CALLS_PER_MINUTE, 60_000);
  /** After a 429 from Travelpayouts: no calls to that API for a while. */
  const isPaused = (api: Api) => store.get<true>(`pause:${api}`, now()) === true;

  const backOff = (api: Api, response: Response) => {
    const reset = Number(response.headers.get("X-Rate-Limit-Reset"));
    store.set(`pause:${api}`, true, now() + (reset > 0 && reset <= 3600 ? reset * 1000 : DEFAULT_BACKOFF_MS));
  };

  async function askPrices(token: string, q: FlightQuery, month: string | null, direct: boolean, market: string): Promise<Lookup> {
    if (isPaused("prices") || !dailyCap("all", now())) return { error: "busy" };
    const url = new URL(PRICES_URL);
    url.search = new URLSearchParams({
      origin: q.origin,
      destination: q.destination,
      ...(month && { departure_at: month }),
      one_way: "true",
      direct: String(direct),
      currency: "usd",
      market,
      sorting: "price",
      limit: String(month ? MONTH_LIMIT : ANY_MONTH_LIMIT),
    }).toString();
    try {
      const response = await fetchFn(url, {
        headers: { "X-Access-Token": token, "Accept-Encoding": "gzip" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429) backOff("prices", response);
      if (!response.ok) {
        console.warn(`[flights] prices_for_dates HTTP ${response.status}`);
        return { error: response.status === 429 ? "busy" : "failed" };
      }
      const body = pricesSchema.safeParse(await response.json());
      if (!body.success) {
        console.warn("[flights] prices_for_dates: unexpected answer");
        return { error: "failed" };
      }
      const tickets = body.data.data
        .map((row) => ticketSchema.safeParse(row))
        .filter((r) => r.success)
        .map((r) => r.data)
        // That airport pair only (a city code could bring in its other airports).
        .filter((t) => t.origin_airport === q.origin && t.destination_airport === q.destination);
      return { tickets };
    } catch (error) {
      console.warn(`[flights] prices_for_dates ${error instanceof Error && error.name === "TimeoutError" ? "timeout" : "error"}`);
      return { error: "failed" };
    }
  }

  /** Tickets for a month (null: any month), non-stop and any stops, in one market. */
  async function askBoth(token: string, q: FlightQuery, month: string | null, market: string): Promise<Lookup> {
    const answers = await Promise.all([true, false].map((direct) => askPrices(token, q, month, direct, market)));
    const failed = answers.find((a) => "error" in a);
    if (failed) return failed;
    // The two answers share most non-stop tickets: count each flight once.
    const seen = new Set<string>();
    const tickets = answers
      .flatMap((a) => ("tickets" in a ? a.tickets : []))
      .filter((t) => {
        if (!t.departure_at || !t.airline || t.flight_number === undefined) return true;
        const key = `${t.departure_at}|${t.airline}|${t.flight_number}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    return { tickets };
  }

  /** The leg's month, else the nearest month with tickets; null when the leg's month can't be asked. */
  async function lookUp(token: string, q: FlightQuery, month: string): Promise<Found | null> {
    const markets = q.market === FALLBACK_MARKET ? [q.market] : [q.market, FALLBACK_MARKET];
    for (const market of markets) {
      const answer = await askBoth(token, q, month, market);
      if ("error" in answer) return null;
      if (answer.tickets.length) return { month, tickets: answer.tickets };
    }
    // One search without a date has every month's tickets: cheaper than a search a month.
    const byMarket: Ticket[][] = [];
    for (const market of markets) {
      const answer = await askBoth(token, q, null, market);
      if ("error" in answer) return { month, tickets: [], partial: true };
      byMarket.push(answer.tickets);
      if (answer.tickets.some((t) => t.departure_at?.startsWith(nearbyMonths(month)[0]))) break;
    }
    const thisMonth = new Date(now()).toISOString().slice(0, 7);
    for (const near of nearbyMonths(month).filter((m) => m >= thisMonth)) {
      for (const all of byMarket) {
        const tickets = all.filter((t) => t.departure_at?.startsWith(near));
        if (tickets.length) return { month: near, tickets };
      }
    }
    return { month, tickets: [] };
  }

  /**
   * Where the tickets with stops change; none when it can't be had, and the card
   * then leaves it out.
   */
  async function askChanges(token: string, q: FlightQuery, month: string): Promise<Changes[]> {
    const key = `via:${q.origin}|${q.destination}|${month}`;
    const cached = store.get<Changes[]>(key, now());
    if (cached) return cached;
    if (isPaused("routes") || !dailyCap("all", now())) return [];
    let found: Changes[] | null = null;
    try {
      const response = await fetchFn(GRAPHQL_URL, {
        method: "POST",
        headers: { "X-Access-Token": token, "Content-Type": "application/json", "Accept-Encoding": "gzip" },
        // Airport codes and a month from our own data, never the visitor's text.
        body: JSON.stringify({
          query: `{prices_one_way(params:{origin:"${q.origin}",destination:"${q.destination}",depart_months:"${month}-01"},paging:{limit:30,offset:0}){origin_airport_iata destination_airport_iata number_of_changes segments{transfers{at to}}}}`,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429) backOff("routes", response);
      const body = response.ok ? routesSchema.safeParse(await response.json()) : null;
      if (body?.success) {
        found = body.data.data.prices_one_way
          .filter((t) => t.origin_airport_iata === q.origin && t.destination_airport_iata === q.destination)
          .map((t) => {
            const at = t.segments.flatMap((s) => s.transfers);
            return at.length === t.number_of_changes && at.every((c) => c.at === c.to && /^[A-Z]{3}$/.test(c.at))
              ? at.map((c) => c.at)
              : null;
          });
      } else {
        console.warn(`[flights] graphql ${response.ok ? "unexpected answer" : `HTTP ${response.status}`}`);
      }
    } catch (error) {
      console.warn(`[flights] graphql ${error instanceof Error && error.name === "TimeoutError" ? "timeout" : "error"}`);
    }
    store.set(key, found ?? [], now() + (found ? PRICES_CACHE_MS : VIA_RETRY_MS));
    return found ?? [];
  }

  async function partnerLink(env: Required<FlightEnv>, q: FlightQuery): Promise<string | null> {
    const key = `${q.origin}|${q.destination}|${q.date}|${q.adults}`;
    const cached = store.get<string>(`link:${key}`, now());
    if (cached) return cached;
    if (isPaused("links") || !linkLimit("all", now())) return null;
    const url = aviasalesSearchUrl(q.origin, q.destination, q.date, q.adults);
    try {
      const response = await fetchFn(LINKS_URL, {
        method: "POST",
        headers: {
          "X-Access-Token": env.TRAVELPAYOUTS_TOKEN,
          "Content-Type": "application/json",
          "Accept-Encoding": "gzip",
        },
        body: JSON.stringify({
          trs: Number(env.TRAVELPAYOUTS_TRS),
          marker: Number(env.TRAVELPAYOUTS_MARKER),
          shorten: false,
          links: [{ url, sub_id: FLIGHT_SUB_ID }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429) backOff("links", response);
      if (!response.ok) {
        console.warn(`[flights] links/v1/create HTTP ${response.status}`);
        return null;
      }
      const body = linksSchema.safeParse(await response.json());
      const link = body.success ? body.data.result.links.find((l) => l.url === url) : undefined;
      const partnerUrl = link?.code === "success" ? link.partner_url : undefined;
      if (!partnerUrl || !URL.canParse(partnerUrl) || new URL(partnerUrl).protocol !== "https:") {
        console.warn("[flights] links/v1/create: no partner link");
        return null;
      }
      store.set(`link:${key}`, partnerUrl, now() + LINK_CACHE_MS);
      return partnerUrl;
    } catch {
      console.warn("[flights] links/v1/create error");
      return null;
    }
  }

  /** The flight preview for a leg; never throws. */
  async function getFlightPreview(q: FlightQuery): Promise<FlightPreview> {
    const { TRAVELPAYOUTS_TOKEN: token, TRAVELPAYOUTS_MARKER: marker, TRAVELPAYOUTS_TRS: trs } = env;
    if (!token) {
      console.warn("[flights] TRAVELPAYOUTS_TOKEN is not set");
      return { status: "unavailable", month: null, direct: null, withStops: null, liveUrl: null };
    }
    const month = q.date.slice(0, 7);
    const key = `${q.origin}|${q.destination}|${month}`;
    let found: Found | null = store.get<Found>(`month:${key}`, now()) ?? null;
    if (!found) {
      let request = inFlight.get(key);
      if (!request) {
        request = lookUp(token, q, month).finally(() => inFlight.delete(key));
        inFlight.set(key, request);
      }
      found = await request;
      // An error isn't remembered, so a later visit asks again.
      if (found && !found.partial) store.set(`month:${key}`, found, now() + PRICES_CACHE_MS);
    }
    // Without a partner link there is no button: never a plain Aviasales link.
    const liveUrl =
      marker && trs && /^\d+$/.test(marker) && /^\d+$/.test(trs)
        ? await partnerLink({ TRAVELPAYOUTS_TOKEN: token, TRAVELPAYOUTS_MARKER: marker, TRAVELPAYOUTS_TRS: trs }, q)
        : null;
    if (!found) return { status: "unavailable", month: null, direct: null, withStops: null, liveUrl };
    const { tickets } = found;
    let changes: Changes[] = [];
    if (tickets.length && tickets.every((t) => t.transfers > 0)) {
      const viaKey = `${q.origin}|${q.destination}|${found.month}`;
      let request = changesInFlight.get(viaKey);
      if (!request) {
        // The same month as the prices: a card never mixes months.
        request = askChanges(token, q, found.month).finally(() => changesInFlight.delete(viaKey));
        changesInFlight.set(viaKey, request);
      }
      changes = await request;
    }
    return { ...summarise(tickets, changes), month: tickets.length ? found.month : null, liveUrl };
  }

  return { getFlightPreview };
}
