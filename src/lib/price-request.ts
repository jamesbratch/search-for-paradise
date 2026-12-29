import { z } from "zod";
import { adultsSchema, currencySchema } from "./schemas";
import { nightsBetween } from "./trip-logic";

/** Two screens of cards. The hotels screen asks for as many when it compares prices. */
const MAX_HOTELS = 40;

/** The body of POST /api/prices. */
export const priceRequestSchema = z
  .strictObject({
    hotelIds: z.array(z.int().positive()).min(1).max(MAX_HOTELS),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    adults: adultsSchema,
    currency: currencySchema,
  })
  .refine((r) => nightsBetween(r.checkIn, r.checkOut).ok, {
    path: ["checkOut"],
    message: "checkOut must be 1 to 60 nights after checkIn",
  });

export type PriceRequest = z.infer<typeof priceRequestSchema>;
