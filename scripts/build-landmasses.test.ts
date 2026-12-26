import { describe, expect, it } from "vitest";
import { coastlines, landAt, nameLands } from "./build-landmasses.mjs";

const square = (x: number, y: number, size: number) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
const feature = (...rings: number[][][]) => ({ geometry: { type: "MultiPolygon", coordinates: rings.map((r) => [r]) } });
const lands = coastlines([{ features: [feature(square(120, 10, 1), square(130, 20, 1)), feature(square(0, 50, 5))] }] as never);

describe("landmasses", () => {
  it("keeps the coastlines in the area", () => expect(lands).toHaveLength(2));

  it("finds the land a point is on, or the nearest when it is just off it", () => {
    expect(landAt(lands, 120.5, 10.5)).toBe(lands[0]);
    expect(landAt(lands, 129.9, 20.5)).toBe(lands[1]);
    expect(landAt(lands, 125, 15)).toBeUndefined();
  });

  it("gives points on one land one name, and follows the list by hand", () => {
    const names = nameLands(lands, [
      { id: "a", lng: 120.2, lat: 10.2 }, { id: "b", lng: 120.8, lat: 10.8 }, { id: "c", lng: 130.5, lat: 20.5 }, { id: "phuket", lng: 130.5, lat: 20.5 },
    ]);
    expect(names).toEqual({ a: "isle-a", b: "isle-a", c: "isle-c", phuket: "mainland" });
  });
});
