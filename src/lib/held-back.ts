// SERVER ONLY. The one list of places held back for UK travel advice: used for the AI's
// list of places, for checking its reply, and for our own routes and ideas.

import { z } from "zod";
import raw from "../data/held-back.json";
import type { CountryCode } from "./types";

const { areas, checked } = z
  .object({
    checked: z.iso.date(),
    areas: z.array(z.object({ countryCode: z.string(), source: z.url(), wording: z.string().min(1), places: z.record(z.string(), z.string()) })),
  })
  .parse(raw);

const HELD_BACK: ReadonlyMap<string, { name: string; countryCode: string }> = new Map(
  areas.flatMap(({ countryCode, places }) => Object.entries(places).map(([id, name]) => [id, { name, countryCode }] as const)),
);

/** The day the list was last checked against GOV.UK. */
export const HELD_BACK_CHECKED = checked;
export const heldBackIds = [...HELD_BACK.keys()];
export const isHeldBack = (placeId: string) => HELD_BACK.has(placeId);
export const heldBackIn = (countryCode: CountryCode) =>
  [...HELD_BACK].filter(([, place]) => place.countryCode === countryCode).map(([id, { name }]) => ({ id, name }));
