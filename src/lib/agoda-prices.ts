// SERVER ONLY: uses the Agoda API key.
//
// Agoda Affiliate Lite API V2.0, "Hotel List Search". The guide lists an http://
// address and says to ask Agoda about HTTPS. The same address answers over HTTPS,
// so that is used here and the key is never sent unencrypted.

import { z } from "zod";
import { buildAgodaLink } from "./agoda-link";
import type { PriceRequest } from "./price-request";
import type { HotelPrice } from "./types";

const ENDPOINT =
  "https://affiliateapi7643.agoda.com/affiliateservice/lt_v1";
/** The guide gives no maximum, so this matches the number of cards shown at once. */
export const BATCH_SIZE = 20;
const TIMEOUT_MS = 8_000;
const CACHE_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 10_000;
/** Not a failure: none of the hotels has a room for these dates. */
const NO_RESULTS_ERROR = 911;

const errorSchema = z.object({ error: z.object({ id: z.number() }) });
const resultsSchema = z.object({ results: z.array(z.unknown()) });
const hotelResultSchema = z.object({
  hotelId: z.int(),
  dailyRate: z.number().positive(),
  crossedOutRate: z.number().nullish(),
  currency: z.string(),
  landingURL: z.string().nullish(),
});

type Search = Omit<PriceRequest, "hotelIds">;

const isAgodaUrl = (url: string | null | undefined): url is string => {
  if (!url || !URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && hostname === "www.agoda.com";
};

/** Turns one Agoda result into a price, or null if it is not one we can trust. */
function toPrice(result: unknown, search: Search, cid: string, now: number) {
  const parsed = hotelResultSchema.safeParse(result);
  if (!parsed.success || parsed.data.currency !== search.currency) return null;

  const { hotelId, dailyRate, crossedOutRate, landingURL } = parsed.data;
  return {
    hotelId,
    dailyRate,
    // Agoda sends 0 when there is no higher rate to compare with.
    crossedOutRate:
      crossedOutRate && crossedOutRate > dailyRate ? crossedOutRate : null,
    currency: search.currency,
    landingURL: isAgodaUrl(landingURL)
      ? landingURL
      : buildAgodaLink({ ...search, cid, hotelId, stay: search }),
    fetchedAt: new Date(now).toISOString(),
  };
}

/** Logs a failure without the key, the request headers or Agoda's message. */
const logFailure = (details: Record<string, unknown>) =>
  console.error("Agoda price search failed", details);

/** Returns the raw results for one batch, or null if the search failed. */
async function searchBatch(
  hotelIds: number[],
  search: Search,
  siteId: string,
  apiKey: string,
): Promise<unknown[] | null> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Never forward the key to wherever a redirect points: a redirect is then an
      // answer that isn't ok. (Workers doesn't support "error".)
      redirect: "manual",
      headers: {
        Authorization: `${siteId}:${apiKey}`,
        "Accept-Encoding": "gzip,deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        criteria: {
          additional: {
            currency: search.currency,
            discountOnly: false,
            language: "en-us",
            occupancy: { numberOfAdult: search.adults, numberOfChildren: 0 },
          },
          checkInDate: search.checkIn,
          checkOutDate: search.checkOut,
          hotelId: hotelIds,
        },
      }),
    });
    const body: unknown = await response.json().catch(() => null);

    const errorId = errorSchema.safeParse(body).data?.error.id;
    if (errorId === NO_RESULTS_ERROR) return [];

    const results = resultsSchema.safeParse(body).data?.results;
    if (response.ok && results) return results;

    logFailure({ status: response.status, errorId: errorId ?? null });
  } catch (error) {
    logFailure({ reason: error instanceof Error ? error.name : "unknown" });
  }
  return null;
}

/**
 * Looks up live prices, remembering each hotel's answer for 15 minutes. Any hotel
 * without a trustworthy price comes back as unavailable, and as failed when Agoda gave no
 * answer; this never throws.
 */
export function createPriceFinder() {
  const cache = new Map<string, { price: HotelPrice; expires: number }>();

  function remember(key: string, price: HotelPrice, now: number) {
    // A Map keeps insertion order, so the first key is the oldest.
    if (cache.size >= MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value!);
    }
    cache.delete(key);
    cache.set(key, { price, expires: now + CACHE_MS });
  }

  return async function findPrices({
    hotelIds,
    ...search
  }: PriceRequest): Promise<HotelPrice[]> {
    const { checkIn, checkOut, adults, currency } = search;
    const keyOf = (id: number) =>
      [id, checkIn, checkOut, adults, currency].join("|");

    const found = new Map<number, HotelPrice>();
    for (const id of hotelIds) {
      const cached = cache.get(keyOf(id));
      if (cached && cached.expires > Date.now()) found.set(id, cached.price);
    }

    const siteId = process.env.AGODA_SITE_ID;
    const apiKey = process.env.AGODA_API_KEY;
    const missing = [...new Set(hotelIds)].filter((id) => !found.has(id));

    if (missing.length && (!siteId || !apiKey)) {
      logFailure({ reason: "AGODA_SITE_ID or AGODA_API_KEY is not set" });
    } else if (siteId && apiKey) {
      const batches = Array.from(
        { length: Math.ceil(missing.length / BATCH_SIZE) },
        (_, i) => missing.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE),
      );
      await Promise.all(
        batches.map(async (batch) => {
          const results = await searchBatch(batch, search, siteId, apiKey);
          // Failures are not remembered, so the next request tries again.
          if (!results) return;
          const now = Date.now();
          const prices = new Map(
            results
              .map((result) => toPrice(result, search, siteId, now))
              .filter((price) => price !== null)
              .map((price) => [price.hotelId, price]),
          );
          for (const id of batch) {
            const price: HotelPrice = prices.get(id) ?? {
              hotelId: id,
              unavailable: true,
            };
            found.set(id, price);
            remember(keyOf(id), price, now);
          }
        }),
      );
    }

    return hotelIds.map(
      (id) => found.get(id) ?? { hotelId: id, unavailable: true, failed: true },
    );
  };
}
