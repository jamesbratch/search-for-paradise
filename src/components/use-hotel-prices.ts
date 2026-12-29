import { useCallback, useEffect, useState } from "react";
import type { PriceRequest } from "@/lib/price-request";
import type { HotelPrice } from "@/lib/types";

/** Lets quick filter taps settle into one request. */
const DEBOUNCE_MS = 200;
/** The most /api/prices takes: comparing 100 hotels is then three requests. */
const MAX_PER_REQUEST = 40;
/** Longer than the server waits for Agoda. */
const TIMEOUT_MS = 15_000;

type Prices = ReadonlyMap<number, HotelPrice>;
const NONE: Prices = new Map();

/**
 * Fetches live prices for the given hotels, once each. Hotels missing from the
 * result are still loading. One that couldn't be asked for is "failed", never a guess,
 * until `retry`. Prices belong to their search: another date starts afresh.
 * Pass a null search to fetch nothing.
 */
export function useHotelPrices(
  hotelIds: number[],
  search: Omit<PriceRequest, "hotelIds"> | null,
): { prices: Prices; retry: () => void } {
  const searchKey = JSON.stringify(search);
  const [found, setFound] = useState({ searchKey, prices: NONE });
  const prices = found.searchKey === searchKey ? found.prices : NONE;
  const missing = hotelIds
    .filter((id) => !prices.has(id))
    .slice(0, MAX_PER_REQUEST);
  // Text, so that the effect only runs again when the request would differ.
  const request =
    search && missing.length
      ? JSON.stringify({ hotelIds: missing, ...search })
      : null;

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    let left = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let received: HotelPrice[] = [];
      try {
        const response = await fetch("/api/prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Prices failed: ${response.status}`);
        const answer = (await response.json())?.prices;
        if (Array.isArray(answer)) received = answer;
      } catch {
        // Every hotel is then marked as failed below.
      }
      clearTimeout(timeout);
      if (left) return;
      const answers = new Map(received.map((p) => [p.hotelId, p]));
      setFound((current) => ({
        searchKey,
        prices: new Map([
          ...(current.searchKey === searchKey ? current.prices : NONE),
          ...(JSON.parse(request) as PriceRequest).hotelIds.map(
            (hotelId): [number, HotelPrice] => [
              hotelId,
              answers.get(hotelId) ?? { hotelId, unavailable: true, failed: true },
            ],
          ),
        ]),
      }));
    }, DEBOUNCE_MS);
    return () => {
      left = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request, searchKey]);

  const retry = useCallback(
    () =>
      setFound((current) => ({
        ...current,
        prices: new Map([...current.prices].filter(([, price]) => !("failed" in price))),
      })),
    [],
  );

  return { prices, retry };
}
