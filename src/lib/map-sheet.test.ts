import { describe, expect, it } from "vitest";
import { pullsSheet, sheetHeights, SNAPS, snapFor, stepSnap, tapSnap } from "./map-sheet";

const HEIGHTS = sheetHeights({ viewport: 844, room: 785, header: 57 });

describe("the route panel's three heights", () => {
  it("leaves a strip of map above the full list, and is never lower than half", () => {
    expect(HEIGHTS).toEqual({ full: 665, half: 422, collapsed: 57 });
    expect(sheetHeights({ viewport: 300, room: 240, header: 57 }).full).toBe(150);
  });

  it("settles at the nearest when let go", () => {
    expect([665, 560, 530, 430, 270, 230, 57].map((height) => snapFor(height, 0, HEIGHTS))).toEqual(["full", "full", "half", "half", "half", "collapsed", "collapsed"]);
  });

  it("goes on the way it was flicked", () => {
    expect(snapFor(422, 1, HEIGHTS)).toBe("full");
    expect(snapFor(422, -1.5, HEIGHTS)).toBe("collapsed");
  });

  it("a tap goes between half and full, the arrow keys through all three", () => {
    expect(SNAPS.map(tapSnap)).toEqual(["half", "full", "half"]);
    expect([stepSnap("collapsed", -1), stepSnap("half", -1), stepSnap("full", -1), stepSnap("collapsed", 1)]).toEqual(["half", "full", "full", "collapsed"]);
  });

  it("the list scrolls, except from its top: down, or up at half", () => {
    const at = { snap: "full" as const, scrollTop: 0, dx: 0, dy: 10 };
    expect(pullsSheet(at)).toBe(true);
    expect(pullsSheet({ ...at, scrollTop: 40 })).toBe(false);
    expect(pullsSheet({ ...at, dy: -10 })).toBe(false);
    expect(pullsSheet({ ...at, dy: -10, snap: "half" })).toBe(true);
    expect(pullsSheet({ ...at, dy: -10, snap: "half", scrollTop: 40 })).toBe(false);
    expect(pullsSheet({ ...at, dx: 20 })).toBe(false);
  });
});
