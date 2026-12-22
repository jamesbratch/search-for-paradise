// SERVER ONLY: loads every place's Klook id. Pages pass on the ones they need.

import { z } from "zod";
import rawDestinations from "../../data/klook-destinations.json";
import type { KlookDestination } from "./klook";

export const klookDestinations: KlookDestination[] = z
  .array(
    z.strictObject({
      placeId: z.string().min(1),
      klookId: z.int().positive(),
      kind: z.enum(["city", "place"]),
      slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
      sourceUrl: z.url().startsWith("https://www.klook.com/"),
      linkName: z.string().min(1).optional(),
    }),
  )
  .parse(rawDestinations);

const byPlace = new Map(klookDestinations.map((d) => [d.placeId, d]));

/** The Klook destination of each id that has one, keyed by place id. */
export const klookDestinationsFor = (ids: string[]): Record<string, KlookDestination> =>
  Object.fromEntries(
    [...new Set(ids)].flatMap((id) => {
      const destination = byPlace.get(id);
      return destination ? [[id, destination] as const] : [];
    }),
  );
