import { describe, expect, it } from "vitest";
import rawAreas from "../src/data/areas.json";
import { buildPickedAreas, isPicked } from "./build-picked-areas.mjs";
import config from "./picked-areas.json";

const hotel = (id: number, lat: number, lng: number, text = "", countryCode = "PH") => ({ id, countryCode, lat, lng, text: ` ${text} ` });
const place = (part: object) => ({ id: "area-x", name: "X", countryCode: "PH", ...part });
const build = (places: object[], hotels: object[], listed: number[], others: object[] = []) =>
  buildPickedAreas(places, hotels, new Map(listed.map((id) => [id, 7])), "2026-12-30", others, new Map([["agoda-1", 1]]));

describe("a place picked by hand", () => {
  it("has the hotels that name it near its centre, and any other within 2 km", () => {
    const x = place({ terms: ["don khone"], withinKm: 10, centre: [10, 120] });
    const hotels = [hotel(1, 10, 120, "don khone"), hotel(2, 10.05, 120, "don khone"), hotel(3, 10.5, 120, "don khone"), hotel(4, 10.03, 120.01), hotel(5, 10.05, 120, "don khonex"), hotel(6, 10, 120, "don khone", "TH")];
    const [area] = build([x], hotels, [1, 2, 3, 4, 5, 6]);
    expect(area.hotelIds).toEqual([1, 2, 4]);
    expect(area.lat).toBe(10.025);
    // Beside another area, that one's.
    expect(build([x], hotels, [1, 2, 4], [{ lat: 10.03, lng: 120.01 }])[0].hotelIds).toEqual([1, 2]);
  });

  it("counts every hotel, but lists only those with a file of ours", () => {
    const [area] = build([place({ terms: ["x"], withinKm: 5, centre: [10, 120] })], [hotel(1, 10, 120, "x"), hotel(2, 10, 120, "x")], [1]);
    expect(area).toMatchObject({ hotelCount: 2, hotelIds: [1], parentAgodaCityId: 7 });
  });

  it("stops the build if it has none and names no base", () => {
    expect(() => build([place({ terms: ["x"], withinKm: 5, centre: [10, 120] })], [hotel(1, 10, 120, "x")], [])).toThrow("X");
    const [area] = build([place({ pin: [10, 120], noHotels: { baseId: "agoda-1" } })], [], []);
    expect(area).toMatchObject({ hotelCount: 0, parentAgodaCityId: 1, noHotels: { baseId: "agoda-1" }, provenance: { source: expect.stringContaining("GeoNames") } });
    expect(() => build([place({ pin: [10, 120], noHotels: { baseId: "agoda-2" } })], [], [])).toThrow("agoda-2");
  });

  it("is in areas.json, in the config's order", () => {
    expect(rawAreas.filter(isPicked).map((a) => a.id)).toEqual(config.map((c) => c.id));
  });
});
