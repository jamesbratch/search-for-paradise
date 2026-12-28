import { describe, expect, it } from "vitest";
import { sheetHeights, SNAPS, snapFor, stepSnap, tapSnap } from "./map-sheet";

const HEIGHTS = sheetHeights(844, 95);

describe("the route panel's three heights", () => {
  it("settles at the nearest when let go", () => {
    expect([800, 560, 500, 430, 270, 240, 0].map((height) => snapFor(height, 0, HEIGHTS))).toEqual(["small", "small", "half", "half", "half", "large", "large"]);
  });

  it("goes on the way it was flicked", () => {
    expect(snapFor(422, 0.8, HEIGHTS)).toBe("small");
    expect(snapFor(422, -1.5, HEIGHTS)).toBe("large");
  });

  it("a tap goes between half and large, the arrow keys through all three", () => {
    expect(SNAPS.map(tapSnap)).toEqual(["large", "large", "half"]);
    expect([stepSnap("large", -1), stepSnap("half", -1), stepSnap("small", -1), stepSnap("large", 1)]).toEqual(["half", "small", "small", "large"]);
  });
});
