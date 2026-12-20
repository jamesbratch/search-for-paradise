import rawDestinations from "../data/destinations.json";
import { destinationsSchema } from "./schemas";
import type { Destination } from "./types";

/** Validated on import: invalid catalogue data throws, failing the build. */
export const destinations: Destination[] =
  destinationsSchema.parse(rawDestinations);
