import { describe, expect, it } from "vitest";
import { createStoredLimiter } from "./rate-limit";
import { createMemoryStore } from "./store";

const NOW = Date.parse("2027-01-10T00:00:00Z");
const HOUR = 3_600_000;

describe("createMemoryStore", () => {
  it("keeps values until they expire, and drops the oldest when full", () => {
    const store = createMemoryStore(2);
    store.set("a", 1, NOW + 10);
    expect([store.get("a", NOW), store.get("a", NOW + 10)]).toEqual([1, undefined]);
    store.set("b", 2, NOW + 10);
    store.set("c", 3, NOW + 10);
    expect([store.get("a", NOW), store.get("b", NOW), store.get("c", NOW)]).toEqual([undefined, 2, 3]);
  });
});

// On Cloudflare the store outlives the code using it: a second copy stands for a restart.
describe("after a restart with the same store", () => {
  it("daily caps keep their count, until the day is over", () => {
    const store = createMemoryStore();
    const limiter = () => createStoredLimiter(store, "calls", 2, 24 * HOUR);
    expect([limiter()("all", NOW), limiter()("all", NOW + HOUR), limiter()("all", NOW + 2 * HOUR)]).toEqual([true, true, false]);
    expect(limiter()("all", NOW + 24 * HOUR)).toBe(true);
  });
});
