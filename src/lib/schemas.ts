import { z } from "zod";
import type {
  AgodaPlaceRecord,
  AreaRecord,
  Currency,
  DayTrip,
  Destination,
  Hotel,
  Provenance,
  TransferLeg,
  Trip,
  TripStop,
} from "./types";

// `satisfies z.ZodType<T>` makes typecheck fail if a schema drifts from its type.
// Objects are strict so misspelled or unexpected keys are rejected.

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be a slug");
const text = z.string().trim().min(1);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const positiveInt = z.int().positive();

const countryCode = z.enum([
  "TH",
  "VN",
  "KH",
  "LA",
  "MM",
  "MY",
  "SG",
  "ID",
  "PH",
  "BN",
  "TL",
]);

export const provenanceSchema = z.strictObject({
  source: text,
  lastChecked: z.iso.date().nullable(),
  confidence: z.enum(["verified", "indicative", "ai_suggested", "unverified"]),
}) satisfies z.ZodType<Provenance>;

export const destinationSchema = z.strictObject({
  id: slug,
  name: text,
  region: text,
  countryCode,
  country: text,
  agodaCityId: positiveInt,
  lat,
  lng,
  shortDescription: text,
  bestFor: z.array(text),
  seasonNote: text.nullable(),
  provenance: provenanceSchema,
}) satisfies z.ZodType<Destination>;

export const destinationsSchema = z.array(destinationSchema);

export const agodaPlacesSchema = z.array(
  z.strictObject({
    id: z.string().regex(/^agoda-\d+$/),
    agodaCityId: positiveInt,
    name: text,
    countryCode,
    country: text,
    lat,
    lng,
    hotelCount: positiveInt,
  }),
) satisfies z.ZodType<AgodaPlaceRecord[]>;

export const areasSchema = z.array(
  z.strictObject({
    id: slug.startsWith("area-"),
    name: text,
    countryCode,
    country: text,
    parentAgodaCityId: positiveInt,
    extraAgodaCityIds: z.array(positiveInt).min(1).optional(),
    lat,
    lng,
    /** 0 only with noHotels. */
    hotelCount: z.int().nonnegative(),
    spreadKm: z.number().nonnegative(),
    hotelRadiusKm: z.number().positive().optional(),
    hotelIds: z.array(positiveInt).min(1).optional(),
    noHotels: z.strictObject({ baseId: slug, camping: z.literal(true).optional() }).optional(),
    aliases: z.array(text).min(1).optional(),
    provenance: provenanceSchema,
  }),
).refine((areas) => areas.every((a) => (a.hotelCount === 0) === Boolean(a.noHotels)), "Only an area with noHotels has no hotels") satisfies z.ZodType<AreaRecord[]>;

export const dayTripsSchema = z.array(
  z
    .strictObject({ id: slug.startsWith("day-"), name: text, countryCode, baseId: slug, aliases: z.array(text).min(1).optional(), lat: lat.optional(), lng: lng.optional() })
    .refine((d) => (d.lat === undefined) === (d.lng === undefined), "A position is both or neither"),
) satisfies z.ZodType<DayTrip[]>;

export const tripStopSchema = z.strictObject({
  destinationId: slug,
  order: z.int().nonnegative(),
  nights: z.int().nonnegative(),
}) satisfies z.ZodType<TripStop>;

export const CURRENCIES = ["USD", "GBP", "EUR", "AUD", "THB"] as const;
export const MAX_ADULTS = 8;

export const currencySchema = z.enum(CURRENCIES) satisfies z.ZodType<Currency>;
export const adultsSchema = z.int().min(1).max(MAX_ADULTS);

export const tripSchema = z
  .strictObject({
    id: text,
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
    stops: z.array(tripStopSchema),
    adults: adultsSchema,
    currency: currencySchema,
    dayTripIds: z.array(slug).optional(),
  })
  .refine((t) => !t.startDate || !t.endDate || t.startDate <= t.endDate, {
    path: ["endDate"],
    message: "endDate must not be before startDate",
  }) satisfies z.ZodType<Trip>;

export const transferLegSchema = z
  .strictObject({
    fromDestinationId: slug,
    toDestinationId: slug,
    mode: z.enum([
      "ferry",
      "speedboat",
      "longtail",
      "road",
      "flight",
      "combined",
    ]),
    departurePoint: text,
    arrivalPoint: text,
    durationMinutesMin: positiveInt,
    durationMinutesMax: positiveInt,
    priceThbMin: z.number().nonnegative().nullable(),
    priceThbMax: z.number().nonnegative().nullable(),
    seasonality: text.nullable(),
    bookingUrl: z.url({ protocol: /^https?$/ }).nullable(),
    provenance: provenanceSchema,
  })
  .refine((l) => l.durationMinutesMin <= l.durationMinutesMax, {
    path: ["durationMinutesMax"],
    message: "durationMinutesMax must be at least durationMinutesMin",
  })
  .refine(
    (l) =>
      l.priceThbMin === null ||
      l.priceThbMax === null ||
      l.priceThbMin <= l.priceThbMax,
    {
      path: ["priceThbMax"],
      message: "priceThbMax must be at least priceThbMin",
    },
  ) satisfies z.ZodType<TransferLeg>;

export const hotelsSchema = z.array(
  z.strictObject({
    agodaHotelId: positiveInt,
    name: text,
    lat,
    lng,
    starRating: z.number().min(0).max(5),
    reviewScore: z.number().min(0).max(10).nullable(),
    reviewCount: z.int().nonnegative(),
    accommodationType: z.string(),
    photoUrl: z.url({ protocol: /^https$/ }).nullable(),
  }),
) satisfies z.ZodType<Hotel[]>;
