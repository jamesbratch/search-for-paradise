import { describe, expect, it } from "vitest";
import rawPlaces from "../data/places.json";
import { destinations, fullGuidePlaces } from "./destinations";
import { displayName, extraAgodaCityIdsOf, getPlace, isKnownPlace, placeEntries } from "./place-index";

const places = placeEntries.map((e) => e.place);

describe("place index", () => {
  it("has unique ids", () => {
    expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
  });

  it("links every curated place to an Agoda city in the data", () => {
    const cityIds = new Set(rawPlaces.map((p) => p.agodaCityId));
    expect(destinations.map((d) => d.agodaCityId)).toEqual([
      16056, 14865, 15878, 17026, 105662,
    ]);
    for (const d of destinations) expect(cityIds).toContain(d.agodaCityId);
  });

  it("lists each Agoda city once, with the curated place winning", () => {
    const cityIds = places.flatMap((p) => (p.kind === "area" ? [] : p.agodaCityId));
    expect(new Set(cityIds).size).toBe(cityIds.length);
    // Less Lapu-Lapu City, which the Mactan area has replaced, and two towns listed twice.
    expect(cityIds).toHaveLength(rawPlaces.length - 3);
    expect(cityIds).not.toContain(175418);
    expect(isKnownPlace("agoda-16056")).toBe(false);
  });

  it("has one Pagadian and one Tanjong Malim, with both listings' hotels", () => {
    const named = (text: string) => placeEntries.filter((e) => e.place.name.startsWith(text)).map((e) => [e.place.id, e.place.name, e.hotelCount]);
    expect(named("Pagadian")).toEqual([["agoda-512930", "Pagadian", 46]]);
    expect(named("Tanjong Malim")).toEqual([["agoda-212144", "Tanjong Malim", 65]]);
    expect(extraAgodaCityIdsOf("agoda-212144")).toEqual([716262]);
    expect(extraAgodaCityIdsOf("area-mactan-lapu-lapu")).toEqual([175418]);
    // Two different towns, 30 km apart.
    expect(named("Phu Tho")).toHaveLength(2);
  });

  it("gets all three kinds of place", () => {
    expect(getPlace("koh-lipe")).toMatchObject({
      kind: "curated",
      coverage: "full-guide",
      name: "Koh Lipe",
      agodaCityId: 105662,
      countryCode: "TH",
    });
    expect(getPlace("agoda-17193")).toMatchObject({
      kind: "agoda",
      coverage: "map-hotels",
      name: "Bali",
      countryCode: "ID",
    });
    expect(getPlace("area-ubud")).toMatchObject({
      kind: "area",
      coverage: "map-hotels",
      name: "Ubud",
      parentAgodaCityId: 17193,
    });
    expect(getPlace("atlantis")).toBeUndefined();
  });

  it("shows Thai islands as Koh but keeps Agoda's spelling for search", () => {
    const entry = placeEntries.find((e) => e.place.id === "agoda-17389");
    expect(entry?.place.name).toBe("Koh Tao");
    expect(entry?.searchName).toBe("Ko Tao");
    expect(getPlace("agoda-17402")?.name).toBe("Koh Pha-ngan");
    expect(
      places.filter((p) => p.countryCode === "TH" && p.name.startsWith("Ko ")),
    ).toEqual([]);
  });

  it.each([
    ["Ko Tao", "TH", "Koh Tao"],
    ["Koh Samui", "TH", "Koh Samui"],
    ["Kosum Phisai", "TH", "Kosum Phisai"],
    ["Laem Ko Tao", "TH", "Laem Ko Tao"],
    ["Ko Example", "KH", "Ko Example"],
  ] as const)("displayName(%s, %s) is %s", (name, countryCode, expected) => {
    expect(displayName(name, countryCode)).toBe(expected);
  });

  it("uses the same curated places as the client", () => {
    expect(places.filter((p) => p.kind === "curated")).toEqual(fullGuidePlaces);
  });

  it("places everything inside Southeast Asia", () => {
    for (const { lat, lng } of places) {
      expect(lat).toBeGreaterThan(-12);
      expect(lat).toBeLessThan(29);
      expect(lng).toBeGreaterThan(91);
      expect(lng).toBeLessThan(142);
    }
  });
});
