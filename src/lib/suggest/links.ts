import { serializeTrip } from "../trip-url";
import type { CountryCode, Currency, TripStop } from "../types";

type FormValues = { arrive: string; leave: string; adults: number; currency: Currency };

/** The suggestion form for a country, filled in with what the user already chose. */
export function suggestPath(countryCode: CountryCode, values: FormValues): string {
  const params = new URLSearchParams({ country: countryCode });
  if (values.arrive && values.leave) {
    params.set("start", values.arrive);
    params.set("end", values.leave);
  }
  params.set("adults", String(values.adults));
  params.set("currency", values.currency);
  return `/suggest?${params}`;
}

/** "Use this route": the trip screen with the route's stops, nights and the form's choices. */
export function routeTripPath(
  stops: { placeId: string; nights: number }[],
  values: FormValues,
): string {
  const tripStops: TripStop[] = stops.map(({ placeId, nights }, order) => ({
    destinationId: placeId,
    order,
    nights,
  }));
  return `/trip?${serializeTrip({
    startDate: values.arrive,
    endDate: values.leave,
    stops: tripStops,
    adults: values.adults,
    currency: values.currency,
  })}`;
}
