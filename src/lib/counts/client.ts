import type { CountedEvent } from "./events";

export const COUNT_PATH = "/api/count";

/** Adds one to today's total. It holds up nothing, and nothing depends on it arriving. */
export function count(event: CountedEvent) {
  try {
    navigator.sendBeacon(COUNT_PATH, event);
  } catch {
    // A browser without it, or that refuses: not counted.
  }
}
