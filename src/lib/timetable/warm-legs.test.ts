import { expect, it } from "vitest";
import { distanceKm } from "../geo";
import { timetableLegs } from "./warm-legs";

it("keeps ready the short legs between traveller places, both ways, and no flight legs", () => {
  const legs = timetableLegs();
  const keys = new Set(legs.map(({ from, to }) => `${from.id}>${to.id}`));
  for (const key of ["area-ubud>area-sanur", "area-sanur>area-ubud", "phuket>koh-phi-phi", "area-sanur>area-gili-trawangan"]) expect(keys, key).toContain(key);
  expect(keys).not.toContain("agoda-1622>area-el-nido");
  expect(keys.size).toBe(legs.length);
  for (const { from, to } of legs) {
    expect(from.countryCode).toBe(to.countryCode);
    expect(distanceKm(from, to)).toBeLessThan(250);
  }
});
