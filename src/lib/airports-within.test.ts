import { describe, expect, it } from "vitest";
import { airportsWithin } from "./transport";

describe("airports for a place reached by a direct flight", () => {
  it.each([
    ["agoda-669526", "LBJ", undefined], // Labuan Bajo
    ["agoda-17198", "USM", undefined], // Koh Samui: an island with its own
    ["area-el-nido", "ENI", undefined],
    ["agoda-15903", "MPH", "sea"], // Boracay
    ["area-railay", "KBV", "sea"],
    ["area-gili-air", "LOP", "sea"],
    ["agoda-17196", "CRK", "road"], // Baguio
  ])("%s: %s, then %s", (id, iata, onward) => {
    expect(airportsWithin(id, 150).find((a) => a.iata === iata)!.onward).toBe(onward);
  });

  it("offers no airport over water for a place with its own", () => {
    const codes = airportsWithin("area-tagbilaran", 150).map((a) => a.iata);
    expect(codes[0]).toBe("TAG");
    expect(codes).not.toContain("CEB");
  });
});
