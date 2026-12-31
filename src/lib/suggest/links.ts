import { adultsSchema, currencySchema } from "../schemas";
import { DEFAULT_ADULTS, DEFAULT_CURRENCY, serializeTrip } from "../trip-url";
import type { CountryCode, Currency, TripStop } from "../types";
import { countryCodeSchema, type Interest, MAX_INTERESTS, OFFERED_INTERESTS, PACES, type Pace } from "./options";

export type FormValues = { arrive: string; leave: string; adults: number; currency: Currency };

/** What the suggestion form holds, all of it kept in the /suggest URL. */
export type SuggestState = FormValues & {
  countryCode: CountryCode;
  interests: Interest[];
  pace: Pace;
  /** True once routes were asked for: a refresh or Back shows them again. */
  showRoutes: boolean;
};

export const DEFAULT_PACE: Pace = "balanced";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The suggestion form's URL. Only what is chosen is included, in a fixed order:
 * country, dates, adults, currency, interests, pace, then view=routes.
 */
export function suggestPath(
  countryCode: CountryCode,
  values: FormValues,
  choices?: { interests: Interest[]; pace: Pace; showRoutes?: boolean },
): string {
  const params = new URLSearchParams({ country: countryCode });
  if (values.arrive && values.leave) {
    params.set("start", values.arrive);
    params.set("end", values.leave);
  }
  params.set("adults", String(values.adults));
  params.set("currency", values.currency);
  if (choices) {
    if (choices.interests.length) params.set("interests", choices.interests.join(","));
    params.set("pace", choices.pace);
    if (choices.showRoutes) params.set("view", "routes");
  }
  // Commas are safe in a query and easier to read than %2C.
  return `/suggest?${params.toString().replaceAll("%2C", ",")}`;
}

/** Reads the URL leniently: anything missing or invalid is left for the user to choose. */
export function parseSuggestParams(params: URLSearchParams): SuggestState | null {
  const country = countryCodeSchema.safeParse(params.get("country"));
  if (!country.success) return null;
  const date = (key: string) => {
    const value = params.get(key) ?? "";
    return ISO_DATE.test(value) ? value : "";
  };
  const adults = adultsSchema.safeParse(Number(params.get("adults")));
  const currency = currencySchema.safeParse(params.get("currency"));
  const interests = [
    ...new Set(
      (params.get("interests") ?? "")
        .split(",")
        // One with no chip could not be taken away again.
        .filter((i): i is Interest => (OFFERED_INTERESTS as string[]).includes(i)),
    ),
  ].slice(0, MAX_INTERESTS);
  const pace = params.get("pace") ?? "";
  return {
    countryCode: country.data,
    arrive: date("start"),
    leave: date("end"),
    adults: adults.success ? adults.data : DEFAULT_ADULTS,
    currency: currency.success ? currency.data : DEFAULT_CURRENCY,
    interests,
    pace: Object.hasOwn(PACES, pace) ? (pace as Pace) : DEFAULT_PACE,
    showRoutes: params.get("view") === "routes",
  };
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
