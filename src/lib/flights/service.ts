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
import type { FlightEnd } from "./airports";
import { flightCity } from "./cities";
import { aviasalesSearchUrl, FLIGHT_SUB_ID, type FlightAirports, type FlightPreview, USUAL_TICKETS } from "./preview";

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
/** Whether an airport has any flight data at all changes rarely. */
export const SILENT_CACHE_MS = 7 * 24 * HOUR_MS;
/** Where an airport has direct flights to. */
export const DIRECT_CACHE_MS = 24 * HOUR_MS;
/** Pairs tried for a place whose airports are all far: enough to get from Sagada to Manila's. */
export const MAX_FAR_PAIRS = 10;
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
/** With the airports the ticket flies between. */
type TicketChanges = { from: string; to: string; at: Changes };

const pricesSchema = z.object({ success: z.literal(true), data: z.array(z.unknown()) });

const linksSchema = z.object({
  code: z.literal("success"),
  result: z.object({
    links: z.array(z.object({ url: z.string(), code: z.string(), partner_url: z.string().optional() })),
  }),
});

export type FlightQuery = {
  /** Where to search for each end, best first (flightEndsFor in transport.ts); never empty. */
  from: FlightEnd[];
  to: FlightEnd[];
  /** The travel day, YYYY-MM-DD. Prices are asked for its month. */
  date: string;
  adults: number;
  /** Two-letter market for the Data API: the origin's country. */
  market: string;
};

type Api = "prices" | "routes" | "links";
/** One pair of searches: a city's code covers its airports. */
type Route = { from: FlightEnd; to: FlightEnd; market: string };
/** `unknown`: a code Travelpayouts has no airport for. */
type Problem = { error: "busy" | "failed" } | { unknown: string };
type Lookup = { tickets: Ticket[] } | Problem;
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
): Pick<FlightPreview, "status" | "direct" | "withStops"> {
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
  const timed = tickets.filter((t) => (t.duration ?? 0) > (t.duration_to ?? 0));
  const totals = timed.map((t) => t.duration!);
  const priceUsd = Math.min(...tickets.map((t) => t.price));
  const cheapest = timed.filter((t) => t.price === priceUsd).map((t) => t.duration!);
  const other = tickets.length < USUAL_TICKETS ? tickets.find((t) => t.transfers !== transfers) : undefined;
  return {
    status: "ok",
    direct: null,
    withStops: {
      priceUsd,
      tickets: tickets.length,
      transfers,
      ...(other && { otherTransfers: other.transfers }),
      via: usualChanges(changes, transfers),
      totalMinutes: totals.length
        ? { shortest: Math.min(...totals), longest: Math.max(...totals), ...(cheapest.length && { cheapest: Math.min(...cheapest) }) }
        : null,
    },
  };
}

/** A direct ticket before any with stops, then the lowest price. */
const cheapest = (tickets: Ticket[]): Ticket | undefined =>
  tickets.toSorted((a, b) => Number(a.transfers > 0) - Number(b.transfers > 0) || a.price - b.price)[0];

/** By airports, not codes: places may use different airports of one city. */
const routeKey = ({ from, to }: Route) =>
  [from, to].map((end) => end.airports.map((a) => a.iata).toSorted().join("+")).join("|");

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
  /** `month2:`, `via2:`, `silent:`, `direct:` and `link:` answers, today's call count, and `pause:` after a 429. */
  store?: Store;
} = {}) {
  /** Requests in progress, shared between visitors: on Cloudflare only inside the Durable Object. */
  const inFlight = new Map<string, Promise<Found | Problem>>();
  const changesInFlight = new Map<string, Promise<TicketChanges[]>>();
  const dailyCap = createStoredLimiter(store, "flight-calls", dailyCalls, 24 * HOUR_MS);
  const linkLimit = createRateLimiter(LINK_CALLS_PER_MINUTE, 60_000);
  /** After a 429 from Travelpayouts: no calls to that API for a while. */
  const isPaused = (api: Api) => store.get<true>(`pause:${api}`, now()) === true;

  const backOff = (api: Api, response: Response) => {
    const reset = Number(response.headers.get("X-Rate-Limit-Reset"));
    store.set(`pause:${api}`, true, now() + (reset > 0 && reset <= 3600 ? reset * 1000 : DEFAULT_BACKOFF_MS));
  };

  /** One search. Without a month, any; with one end only, any flight from or to it. */
  async function askPrices(token: string, params: Record<string, string>): Promise<Lookup> {
    if (isPaused("prices") || !dailyCap("all", now())) return { error: "busy" };
    const url = new URL(PRICES_URL);
    url.search = new URLSearchParams({
      ...params,
      one_way: "true",
      currency: "usd",
      sorting: "price",
    }).toString();
    try {
      const response = await fetchFn(url, {
        headers: { "X-Access-Token": token, "Accept-Encoding": "gzip" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429) backOff("prices", response);
      if (response.status === 400) {
        const code = /unknown location code\W+([A-Z]{3})/.exec(await response.text())?.[1];
        if (code) return { unknown: code };
      }
      if (!response.ok) {
        console.warn(`[flights] prices_for_dates HTTP ${response.status}`);
        return { error: response.status === 429 ? "busy" : "failed" };
      }
      const body = pricesSchema.safeParse(await response.json());
      if (!body.success) {
        console.warn("[flights] prices_for_dates: unexpected answer");
        return { error: "failed" };
      }
      return {
        tickets: body.data.data
          .map((row) => ticketSchema.safeParse(row))
          .filter((r) => r.success)
          .map((r) => r.data),
      };
    } catch (error) {
      console.warn(`[flights] prices_for_dates ${error instanceof Error && error.name === "TimeoutError" ? "timeout" : "error"}`);
      return { error: "failed" };
    }
  }

  /** Tickets for a month (null: any month), non-stop and any stops, in one market. */
  async function askBoth(token: string, { from, to }: Route, month: string | null, market: string): Promise<Lookup> {
    const answers = await Promise.all([true, false].map((direct) =>
      askPrices(token, {
        origin: from.code,
        destination: to.code,
        ...(month && { departure_at: month }),
        direct: String(direct),
        market,
        limit: String(month ? MONTH_LIMIT : ANY_MONTH_LIMIT),
      }),
    ));
    const failed = answers.find((a) => !("tickets" in a));
    if (failed) return failed;
    // These places' airports only: "BKK" is Bangkok's code as well as Suvarnabhumi's.
    const ours = (t: Ticket) =>
      from.airports.some((a) => a.iata === t.origin_airport) && to.airports.some((a) => a.iata === t.destination_airport);
    // The two answers share most non-stop tickets: count each flight once.
    const seen = new Set<string>();
    const tickets = answers
      .flatMap((a) => ("tickets" in a ? a.tickets.filter(ours) : []))
      .filter((t) => {
        if (!t.departure_at || !t.airline || t.flight_number === undefined) return true;
        const key = `${t.departure_at}|${t.airline}|${t.flight_number}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    return { tickets };
  }

  /** The leg's month, else the nearest month with tickets; the problem when the leg's month can't be asked. */
  async function lookUp(token: string, q: Route, month: string): Promise<Found | Problem> {
    const markets = q.market === FALLBACK_MARKET ? [q.market] : [q.market, FALLBACK_MARKET];
    for (const market of markets) {
      const answer = await askBoth(token, q, month, market);
      if (!("tickets" in answer)) return answer;
      if (answer.tickets.length) return { month, tickets: answer.tickets };
    }
    // One search without a date has every month's tickets: cheaper than a search a month.
    const byMarket: Ticket[][] = [];
    for (const market of markets) {
      const answer = await askBoth(token, q, null, market);
      if (!("tickets" in answer)) return { month, tickets: [], partial: true };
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
  async function askChanges(token: string, q: Route, month: string): Promise<TicketChanges[]> {
    const key = `via2:${routeKey(q)}|${month}`;
    const cached = store.get<TicketChanges[]>(key, now());
    if (cached) return cached;
    if (isPaused("routes") || !dailyCap("all", now())) return [];
    let found: TicketChanges[] | null = null;
    try {
      const response = await fetchFn(GRAPHQL_URL, {
        method: "POST",
        headers: { "X-Access-Token": token, "Content-Type": "application/json", "Accept-Encoding": "gzip" },
        // Airport codes and a month from our own data, never the visitor's text.
        body: JSON.stringify({
          query: `{prices_one_way(params:{origin:"${q.from.code}",destination:"${q.to.code}",depart_months:"${month}-01"},paging:{limit:30,offset:0}){origin_airport_iata destination_airport_iata number_of_changes segments{transfers{at to}}}}`,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429) backOff("routes", response);
      const body = response.ok ? routesSchema.safeParse(await response.json()) : null;
      if (body?.success) {
        found = body.data.data.prices_one_way.map((t) => {
          const at = t.segments.flatMap((s) => s.transfers);
          const clear = at.length === t.number_of_changes && at.every((c) => c.at === c.to && /^[A-Z]{3}$/.test(c.at));
          return { from: t.origin_airport_iata, to: t.destination_airport_iata, at: clear ? at.map((c) => c.at) : null };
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

  /**
   * Whether Travelpayouts has no ticket at all from or to an airport (San Vicente), or
   * doesn't know it (Koh Rong's). False when it can't be asked.
   */
  async function isSilent(token: string, { code }: FlightEnd, market: string): Promise<boolean> {
    const known = store.get<boolean>(`silent:${code}`, now());
    if (known !== undefined) return known;
    for (const end of ["origin", "destination"]) {
      const answer = await askPrices(token, { [end]: code, direct: "false", market, limit: String(MONTH_LIMIT) });
      if ("error" in answer) return false;
      if ("tickets" in answer && answer.tickets.length === 0) continue;
      store.set(`silent:${code}`, "unknown" in answer, now() + SILENT_CACHE_MS);
      return "unknown" in answer;
    }
    store.set(`silent:${code}`, true, now() + SILENT_CACHE_MS);
    return true;
  }

  /** The route's tickets, from the cache or Travelpayouts. */
  async function findTickets(token: string, route: Route, month: string): Promise<Found | Problem> {
    const key = `${routeKey(route)}|${month}`;
    const cached = store.get<Found>(`month2:${key}`, now());
    if (cached) return cached;
    let request = inFlight.get(key);
    if (!request) {
      request = lookUp(token, route, month).finally(() => inFlight.delete(key));
      inFlight.set(key, request);
    }
    const found = await request;
    // An error isn't remembered, so a later visit asks again.
    if ("tickets" in found && !found.partial) store.set(`month2:${key}`, found, now() + PRICES_CACHE_MS);
    return found;
  }

  /**
   * The leg's tickets. When there are none and an end's airport has no flight data at
   * all, the next nearest airport takes its place; one without tickets only for this
   * route does not.
   */
  async function findRoute(token: string, q: FlightQuery, month: string): Promise<{ route: Route; found: Found | Problem }> {
    const known = (end: FlightEnd) => store.get<boolean>(`silent:${end.code}`, now()) === true;
    for (;;) {
      const from = q.from.find((end) => !known(end));
      const to = q.to.find((end) => !known(end));
      // No airport left, or the same one for both: nothing to search.
      if (!from || !to || from.airports.some((a) => to.airports.some((b) => b.iata === a.iata))) {
        return { route: { from: q.from[0], to: q.to[0], market: q.market }, found: { month, tickets: [] } };
      }
      const route = { from, to, market: q.market };
      const found = await findTickets(token, route, month);
      if ("unknown" in found) {
        // Not one of ours: asking again would give the same answer.
        if (found.unknown !== from.code && found.unknown !== to.code) return { route, found: { error: "failed" } };
        store.set(`silent:${found.unknown}`, true, now() + SILENT_CACHE_MS);
        continue;
      }
      if ("error" in found || found.tickets.length || found.partial) return { route, found };
      // Only worth asking for an end with another airport to turn to.
      const silent = await Promise.all([
        q.from.at(-1) !== from && isSilent(token, from, q.market),
        q.to.at(-1) !== to && isSilent(token, to, q.market),
      ]);
      if (!silent.includes(true)) return { route, found };
    }
  }

  /**
   * For a place with no airport near it: the nearest of the further ones with tickets for
   * the leg's month or those around it. One search each, for every month, remembered for
   * 7 days; when none has any, nothing is claimed about any airport.
   */
  async function findFarRoute(token: string, q: FlightQuery, month: string): Promise<{ route: Route; found: Found | Problem } | null> {
    const thisMonth = new Date(now()).toISOString().slice(0, 7);
    const wanted = [month, ...nearbyMonths(month).filter((m) => m >= thisMonth)];
    // An airport of the place's own is replaced only as findRoute does: its first not known to be silent.
    const open = (ends: FlightEnd[]) => {
      const left = ends.filter((end) => store.get<boolean>(`silent:${end.code}`, now()) !== true);
      return left[0]?.far ? left : left.slice(0, 1);
    };
    const pairs = open(q.from)
      .flatMap((from, i) => open(q.to).map((to, j) => ({ from, to, rank: i + j })))
      .filter(({ from, to }) => !from.airports.some((a) => to.airports.some((b) => b.iata === a.iata)))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MAX_FAR_PAIRS);
    for (const { from, to } of pairs) {
      if ([from, to].some((end) => store.get<boolean>(`silent:${end.code}`, now()) === true)) continue;
      const route = { from, to, market: q.market };
      const key = `served:${routeKey(route)}`;
      let months = store.get<string[]>(key, now());
      if (!months) {
        const answer = await askPrices(token, { origin: from.code, destination: to.code, direct: "false", market: q.market, limit: String(ANY_MONTH_LIMIT) });
        if ("error" in answer) return { route, found: answer };
        if ("unknown" in answer) store.set(`silent:${answer.unknown}`, true, now() + SILENT_CACHE_MS);
        months = "tickets" in answer ? [...new Set(answer.tickets.flatMap((t) => t.departure_at?.slice(0, 7) ?? []))] : [];
        store.set(key, months, now() + SILENT_CACHE_MS);
      }
      if (!months.some((m) => wanted.includes(m))) continue;
      const found = await findTickets(token, route, month);
      if (!("tickets" in found) || found.tickets.length) return { route, found };
    }
    return null;
  }

  async function partnerLink(env: Required<FlightEnv>, q: { origin: string; destination: string; date: string; adults: number }): Promise<string | null> {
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
      return { status: "unavailable", month: null, airports: null, direct: null, withStops: null, liveUrl: null };
    }
    const month = q.date.slice(0, 7);
    const isFar = q.from[0]?.far !== undefined || q.to[0]?.far !== undefined;
    const search = await (isFar ? findFarRoute : findRoute)(token, q, month);
    if (!search) return { status: "none", month: null, airports: null, direct: null, withStops: null, liveUrl: null };
    const { route, found } = search;
    // Without a partner link there is no button: never a plain Aviasales link.
    const liveUrl =
      marker && trs && /^\d+$/.test(marker) && /^\d+$/.test(trs)
        ? await partnerLink(
            { TRAVELPAYOUTS_TOKEN: token, TRAVELPAYOUTS_MARKER: marker, TRAVELPAYOUTS_TRS: trs },
            { origin: route.from.code, destination: route.to.code, date: q.date, adults: q.adults },
          )
        : null;
    if (!("tickets" in found)) {
      return { status: "unavailable", month: null, airports: null, direct: null, withStops: null, liveUrl };
    }
    const best = cheapest(found.tickets);
    // Every figure is for the cheapest ticket's two airports, which the card names.
    const tickets = found.tickets.filter(
      (t) => t.origin_airport === best?.origin_airport && t.destination_airport === best.destination_airport,
    );
    let changes: TicketChanges[] = [];
    if (best && best.transfers > 0) {
      const viaKey = `${routeKey(route)}|${found.month}`;
      let request = changesInFlight.get(viaKey);
      if (!request) {
        // The same month as the prices: a card never mixes months.
        request = askChanges(token, route, found.month).finally(() => changesInFlight.delete(viaKey));
        changesInFlight.set(viaKey, request);
      }
      changes = (await request).filter((t) => t.from === best.origin_airport && t.to === best.destination_airport);
    }
    const airport = ({ airports }: FlightEnd, iata?: string) => airports.find((a) => a.iata === iata) ?? airports[0];
    const airports: FlightAirports = {
      from: airport(route.from, best?.origin_airport),
      to: airport(route.to, best?.destination_airport),
      fromReplaced: !route.from.far && route.from !== q.from[0],
      toReplaced: !route.to.far && route.to !== q.to[0],
      ...(route.from.far && { fromFar: route.from.far }),
      ...(route.to.far && { toFar: route.to.far }),
      several: route.from.airports.length > 1 || route.to.airports.length > 1,
    };
    return {
      ...summarise(tickets, changes.map((t) => t.at)),
      month: best ? found.month : null,
      airports,
      liveUrl,
    };
  }

  /**
   * The airports that recent searches found non-stop tickets to, from an airport (or a
   * city's airports), in any month. Null when it couldn't be asked: never "none".
   */
  async function getDirectAirports(from: FlightEnd, market: string): Promise<string[] | null> {
    const token = env.TRAVELPAYOUTS_TOKEN;
    if (!token) return null;
    const key = `direct:${from.airports.map((a) => a.iata).toSorted().join("+")}`;
    const cached = store.get<string[]>(key, now());
    if (cached) return cached;
    const answers = await Promise.all(
      [...new Set([market, FALLBACK_MARKET])].map((m) =>
        // "unique": the cheapest ticket to each destination, not a thousand to one.
        askPrices(token, { origin: from.code, direct: "true", unique: "true", market: m, limit: String(ANY_MONTH_LIMIT) }),
      ),
    );
    const tickets = answers.flatMap((a) => ("tickets" in a ? a.tickets : []));
    const found = [
      ...new Set(
        tickets
          .filter((t) => t.transfers === 0 && from.airports.some((a) => a.iata === t.origin_airport))
          .map((t) => t.destination_airport),
      ),
    ];
    const failed = answers.some((a) => "error" in a);
    if (failed && !found.length) return null;
    // Half an answer is used but not remembered.
    if (!failed) store.set(key, found, now() + DIRECT_CACHE_MS);
    return found;
  }

  return { getFlightPreview, getDirectAirports };
}
