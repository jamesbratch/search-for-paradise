import rawDestinations from "../data/destinations.json";
import { destinationsSchema } from "./schemas";
import type { Destination } from "./types";

/** Validated on import: invalid catalogue data throws, failing the build. */
export const destinations: Destination[] =
  destinationsSchema.parse(rawDestinations);

const byId = new Map(destinations.map((d) => [d.id, d]));

export const isKnownDestination = (id: string) => byId.has(id);

/** Throws on unknown ids; check untrusted input with isKnownDestination first. */
export function getDestination(id: string): Destination {
  const destination = byId.get(id);
  if (!destination) throw new Error(`Unknown destination: ${id}`);
  return destination;
}
