import { useEffect, useState } from "react";
import type { PriceRequest } from "@/lib/price-request";
import type { HotelPrice } from "@/lib/types";

/** Lets quick filter taps settle into one request. */
const DEBOUNCE_MS = 200;
const MAX_PER_REQUEST = 20;

/**
 * Fetches live prices for the given hotels, once each. Hotels missing from the
 * result are still loading. Any failure counts as "unavailable", never a guess.
 * Pass a null search to fetch nothing.
 */
export function useHotelPrices(
  hotelIds: number[],
  search: Omit<PriceRequest, "hotelIds"> | null,
): ReadonlyMap<number, HotelPrice> {
  const [prices, setPrices] = useState<ReadonlyMap<number, HotelPrice>>(
    new Map(),
  );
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
    const timer = setTimeout(async () => {
      let received: HotelPrice[];
      try {
        const response = await fetch("/api/prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Prices failed: ${response.status}`);
        received = (await response.json()).prices;
      } catch {
        if (controller.signal.aborted) return;
        received = (JSON.parse(request) as PriceRequest).hotelIds.map(
          (hotelId) => ({ hotelId, unavailable: true }),
        );
      }
      setPrices(
        (current) =>
          new Map([
            ...current,
            ...received.map((p) => [p.hotelId, p] as const),
          ]),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  return prices;
}
