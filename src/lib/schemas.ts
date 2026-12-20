import { z } from "zod";
import type {
  AgodaPlaceRecord,
  AreaRecord,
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
    lat,
    lng,
    hotelCount: positiveInt,
    provenance: provenanceSchema,
  }),
) satisfies z.ZodType<AreaRecord[]>;

export const tripStopSchema = z.strictObject({
  destinationId: slug,
  order: z.int().nonnegative(),
  nights: z.int().nonnegative(),
}) satisfies z.ZodType<TripStop>;

export const tripSchema = z
  .strictObject({
    id: text,
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
    stops: z.array(tripStopSchema),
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

export const hotelSchema = z.strictObject({
  agodaHotelId: positiveInt,
  destinationId: slug,
  name: text,
  lat,
  lng,
  starRating: z.number().min(0).max(5),
  reviewScore: z.number().min(0).max(10).nullable(),
  provenance: provenanceSchema,
}) satisfies z.ZodType<Hotel>;
