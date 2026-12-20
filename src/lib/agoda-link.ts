import type { Currency, Place } from "./types";

const PARTNER_SEARCH = "https://www.agoda.com/partners/partnersearch.aspx";

type Search = {
  cid: string;
  currency: Currency;
  adults: number;
  /** Left out when the dates cannot be booked, so Agoda asks for new ones. */
  stay: { checkIn: string; checkOut: string } | null;
};

/** Agoda's partner search link. `target` is `hid` for a hotel or `city` for a city. */
function partnerSearchLink(
  target: { hid: number } | { city: number },
  { cid, currency, adults, stay }: Search,
): string {
  const params = new URLSearchParams({
    cid,
    ...Object.fromEntries(
      Object.entries(target).map(([key, id]) => [key, String(id)]),
    ),
    currency,
    ...(stay && { checkin: stay.checkIn, checkout: stay.checkOut }),
    NumberofAdults: String(adults),
    NumberofChildren: "0",
    Rooms: "1",
  });
  return `${PARTNER_SEARCH}?${params}`;
}

/**
 * A hotel's page on Agoda with our affiliate id (CID), in the same format as the
 * `landingURL` in Agoda's API responses. Used when there is no live price.
 */
export const buildAgodaLink = ({
  hotelId,
  ...search
}: Search & { hotelId: number }) => partnerSearchLink({ hid: hotelId }, search);

/** Agoda's search results for a whole city, for places where we list no hotels. */
export const buildAgodaCityLink = ({
  cityId,
  ...search
}: Search & { cityId: number }) => partnerSearchLink({ city: cityId }, search);

/** The Agoda city a place's hotels come from. An area uses its parent city. */
export const agodaCityIdOf = (place: Place) =>
  place.kind === "area" ? place.parentAgodaCityId : place.agodaCityId;
