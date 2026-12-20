import type { Currency } from "./types";

/**
 * A hotel's page on Agoda with our affiliate id (CID), in the same format as the
 * `landingURL` in Agoda's API responses. Used when there is no live price.
 */
export function buildAgodaLink({
  cid,
  hotelId,
  currency,
  adults,
  stay,
}: {
  cid: string;
  hotelId: number;
  currency: Currency;
  adults: number;
  /** Left out when the dates cannot be booked, so Agoda asks for new ones. */
  stay: { checkIn: string; checkOut: string } | null;
}): string {
  const params = new URLSearchParams({
    cid,
    hid: String(hotelId),
    currency,
    ...(stay && { checkin: stay.checkIn, checkout: stay.checkOut }),
    NumberofAdults: String(adults),
    NumberofChildren: "0",
    Rooms: "1",
  });
  return `https://www.agoda.com/partners/partnersearch.aspx?${params}`;
}
