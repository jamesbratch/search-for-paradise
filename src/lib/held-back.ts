// SERVER ONLY. The one list of places held back for UK travel advice. They are never
// suggested: not by the AI (its list of places, its reply), our own routes and ideas, nor
// the chips and map. Someone may still add one by hand, with a warning (Place.advice).

import { z } from "zod";
import raw from "../data/held-back.json";
import type { CountryCode, TravelAdvice } from "./types";

const { areas, checked } = z
  .object({
    checked: z.iso.date(),
    areas: z.array(
      z.object({
        countryCode: z.string(),
        source: z.url(),
        level: z.enum(["all", "all-but-essential"]),
        partly: z.literal(true).optional(),
        wording: z.string().min(1),
        places: z.record(z.string(), z.string()),
      }),
    ),
  })
  .parse(raw);

const HELD_BACK: ReadonlyMap<string, { name: string; countryCode: string; advice: TravelAdvice }> = new Map(
  areas.flatMap(({ countryCode, places, source, level, partly }) =>
    Object.entries(places).map(([id, name]) => [id, { name, countryCode, advice: { level, url: source, ...(partly && { partly }) } }] as const),
  ),
);

/** The day the list was last checked against GOV.UK. */
export const HELD_BACK_CHECKED = checked;
export const heldBackIds = [...HELD_BACK.keys()];
export const isHeldBack = (placeId: string) => HELD_BACK.has(placeId);
export const adviceFor = (placeId: string): TravelAdvice | undefined => HELD_BACK.get(placeId)?.advice;
export const heldBackIn = (countryCode: CountryCode) =>
  [...HELD_BACK].filter(([, place]) => place.countryCode === countryCode).map(([id, { name }]) => ({ id, name }));
