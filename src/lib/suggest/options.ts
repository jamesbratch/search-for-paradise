import { z } from "zod";
import { MAX_TRIP_NIGHTS } from "../trip-logic";
import type { CountryCode } from "../types";

/** What the suggestion form offers. Safe for the browser. */
export const INTERESTS = {
  beaches: "Beaches",
  diving: "Diving & snorkelling",
  "island-hopping": "Island hopping",
  nightlife: "Nightlife",
  food: "Food",
  culture: "Culture & temples",
  nature: "Nature & hiking",
  surf: "Surf",
  relaxing: "Relaxing",
  budget: "Budget",
  luxury: "Luxury",
} as const;
export type Interest = keyof typeof INTERESTS;
export const MAX_INTERESTS = 4;

/** Turn on once we have price data to match Budget and Luxury to places. */
const OFFER_PRICE_INTERESTS: boolean = false;
const PRICE_INTERESTS: Interest[] = ["budget", "luxury"];
/** The interests the form shows. The server still takes them all. */
export const OFFERED_INTERESTS = (Object.keys(INTERESTS) as Interest[]).filter(
  (interest) => OFFER_PRICE_INTERESTS || !PRICE_INTERESTS.includes(interest),
);

export const PACES = {
  relaxed: { label: "Relaxed", hint: "fewer stops", minStops: 2, maxStops: 3 },
  balanced: { label: "Balanced", hint: null, minStops: 3, maxStops: 4 },
  packed: { label: "Packed", hint: null, minStops: 4, maxStops: 6 },
} as const;
export type Pace = keyof typeof PACES;

/** Every route needs two stops, so two nights at least. */
export const MIN_SUGGEST_NIGHTS = 2;
export const MAX_SUGGEST_STOPS = 6;

/** The stop counts to ask for: the pace's range, but never more stops than nights. */
export function stopRange(pace: Pace, nights: number, placeCount: number) {
  const cap = Math.min(nights, placeCount, MAX_SUGGEST_STOPS);
  const { minStops, maxStops } = PACES[pace];
  return { min: Math.min(minStops, cap), max: Math.min(maxStops, cap) };
}

/** The most nights one stop may have: half the trip, rounded up so that two stops can share an odd number. */
export const maxNightsAStop = (nights: number) => Math.ceil(nights / 2);

const COUNTRY_CODES = [
  "TH", "VN", "KH", "LA", "MM", "MY", "SG", "ID", "PH", "BN", "TL",
] as const satisfies readonly CountryCode[];
export const countryCodeSchema = z.enum(COUNTRY_CODES);

/** "Show different ideas" asks again at most this many times per visit. */
export const MAX_REFRESHES = 3;
/** Routes sent back as "avoid": everything shown in a visit (4 options × 4 sets). */
const MAX_AVOID_ROUTES = 16;

const placeIdSchema = z.string().regex(/^[a-z0-9-]{1,80}$/);

/** The body of POST /api/suggest. Nothing personal: no adults, no currency. */
export const suggestRequestSchema = z
  .strictObject({
  countryCode: countryCodeSchema,
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  interests: z
    .array(z.enum(Object.keys(INTERESTS) as [Interest, ...Interest[]]))
    .min(1)
    .max(MAX_INTERESTS)
    .refine((list) => new Set(list).size === list.length, "Duplicate interest"),
  pace: z.enum(Object.keys(PACES) as [Pace, ...Pace[]]),
  /** For "Show different ideas": which refresh this is, 1 to 3. */
  refresh: z.number().int().min(1).max(MAX_REFRESHES).optional(),
  /** The routes already shown, as place ids, so the new set doesn't repeat them. */
  avoid: z.array(z.array(placeIdSchema).min(1).max(MAX_SUGGEST_STOPS)).min(1).max(MAX_AVOID_ROUTES).optional(),
})
  .refine((r) => (r.refresh === undefined) === (r.avoid === undefined), "refresh and avoid go together");
export type SuggestRequest = z.infer<typeof suggestRequestSchema>;

export { MAX_TRIP_NIGHTS };
