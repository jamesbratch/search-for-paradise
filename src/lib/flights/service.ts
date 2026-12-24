// SERVER ONLY. Recent flight prices from Aviasales' Data API (Travelpayouts) and
// partner links from Travelpayouts' Links API. The token goes in the
// X-Access-Token header, never in a URL, a log line or an answer to the browser;
// logs carry HTTP status codes only.
//
// Endpoints (Travelpayouts help centre):
//   GET  https://api.travelpayouts.com/aviasales/v3/prices_for_dates
//        cheapest tickets found by Aviasales users in the last 48 h; 600 a minute.
//   POST https://api.travelpayouts.com/links/v1/create
//        turns an Aviasales URL into a partner link; 100 a minute per marker.

import { z } from "zod";
import { createRateLimiter } from "../rate-limit";
import { aviasalesSearchUrl, FLIGHT_SUB_ID, type FlightPreview } from "./preview";

const PRICES_URL = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
const LINKS_URL = "https://api.travelpayouts.com/links/v1/create";

const HOUR_MS = 60 * 60 * 1000;
export const PRICES_CACHE_MS = 12 * HOUR_MS;
export const LINK_CACHE_MS = 24 * HOUR_MS;
/** Our own cap on Data API calls for everyone, well under Travelpayouts' 600 a minute. */
export const DEFAULT_DAILY_CALLS = 500;
/** Links API calls a minute: under Travelpayouts' 100 a minute per marker. */
export const LINK_CALLS_PER_MINUTE = 60;
/** After a 429 with no usable X-Rate-Limit-Reset. */
export const DEFAULT_BACKOFF_MS = 60_000;
const TIMEOUT_MS = 10_000;
const MAX_CACHE_ENTRIES = 1000;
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
  duration_to: z.number().positive().nullish(),
  departure_at: z.string().optional(),
  airline: z.string().optional(),
  flight_number: z.union([z.string(), z.number()]).optional(),
});
type Ticket = z.infer<typeof ticketSchema>;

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

type Cached<T> = { value: T; expires: number };

function cacheOf<T>() {
  const entries = new Map<string, Cached<T>>();
  return {
    get(key: string, now: number) {
      const hit = entries.get(key);
      return hit && hit.expires > now ? hit.value : undefined;
    },
    set(key: string, value: T, expires: number) {
      if (entries.size >= MAX_CACHE_ENTRIES) entries.delete(entries.keys().next().value!);
      entries.delete(key);
      entries.set(key, { value, expires });
    },
  };
}

type Lookup = { tickets: Ticket[] } | { error: "busy" | "failed" };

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
export function summarise(tickets: Ticket[]): Pick<FlightPreview, "status" | "direct" | "withStops"> {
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
  return {
    status: "ok",
    direct: null,
    withStops: {
      priceUsd: Math.min(...tickets.map((t) => t.price)),
      transfers: mostCommon(tickets.map((t) => t.transfers)),
    },
  };
}

export function createFlightService({
  env = process.env as FlightEnv,
  fetchFn = fetch,
  dailyCalls = DEFAULT_DAILY_CALLS,
  now = Date.now,
}: {
  env?: FlightEnv;
  fetchFn?: typeof fetch;
  dailyCalls?: number;
  now?: () => number;
} = {}) {
  const prices = cacheOf<Ticket[]>();
  const links = cacheOf<string>();
  const inFlight = new Map<string, Promise<Lookup>>();
  const dailyCap = createRateLimiter(dailyCalls, 24 * HOUR_MS);
  const linkLimit = createRateLimiter(LINK_CALLS_PER_MINUTE, 60_000);
  /** Set by a 429 from Travelpayouts: no calls to that API until then. */
  const pausedUntil = { prices: 0, links: 0 };

  const backOff = (api: keyof typeof pausedUntil, response: Response) => {
    const reset = Number(response.headers.get("X-Rate-Limit-Reset"));
    pausedUntil[api] = now() + (reset > 0 && reset <= 3600 ? reset * 1000 : DEFAULT_BACKOFF_MS);
  };

  async function askPrices(token: string, q: FlightQuery, month: string, direct: boolean, market: string): Promise<Lookup> {
    if (now() < pausedUntil.prices || !dailyCap("all", now())) return { error: "busy" };
    const url = new URL(PRICES_URL);
    url.search = new URLSearchParams({
      origin: q.origin,
      destination: q.destination,
      departure_at: month,
      one_way: "true",
      direct: String(direct),
      currency: "usd",
      market,
      sorting: "price",
      limit: "30",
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

  async function lookUp(token: string, q: FlightQuery, month: string): Promise<Lookup> {
    const both = async (market: string): Promise<Lookup> => {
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
    };
    const first = await both(q.market);
    if ("tickets" in first && first.tickets.length === 0 && q.market !== FALLBACK_MARKET) {
      return both(FALLBACK_MARKET);
    }
    return first;
  }

  async function partnerLink(env: Required<FlightEnv>, q: FlightQuery): Promise<string | null> {
    const key = `${q.origin}|${q.destination}|${q.date}|${q.adults}`;
    const cached = links.get(key, now());
    if (cached) return cached;
    if (now() < pausedUntil.links || !linkLimit("all", now())) return null;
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
      links.set(key, partnerUrl, now() + LINK_CACHE_MS);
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
      return { status: "unavailable", direct: null, withStops: null, liveUrl: null };
    }
    const month = q.date.slice(0, 7);
    const key = `${q.origin}|${q.destination}|${month}`;
    let tickets = prices.get(key, now());
    let unavailable = false;
    if (!tickets) {
      let request = inFlight.get(key);
      if (!request) {
        request = lookUp(token, q, month).finally(() => inFlight.delete(key));
        inFlight.set(key, request);
      }
      const result = await request;
      if ("tickets" in result) {
        tickets = result.tickets;
        prices.set(key, tickets, now() + PRICES_CACHE_MS);
      } else {
        // Not remembered, so a later visit asks again.
        unavailable = true;
      }
    }
    // Without a partner link there is no button: never a plain Aviasales link.
    const liveUrl =
      marker && trs && /^\d+$/.test(marker) && /^\d+$/.test(trs)
        ? await partnerLink({ TRAVELPAYOUTS_TOKEN: token, TRAVELPAYOUTS_MARKER: marker, TRAVELPAYOUTS_TRS: trs }, q)
        : null;
    if (unavailable || !tickets) return { status: "unavailable", direct: null, withStops: null, liveUrl };
    return { ...summarise(tickets), liveUrl };
  }

  return { getFlightPreview };
}
