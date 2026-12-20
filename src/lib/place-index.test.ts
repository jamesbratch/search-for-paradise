import { describe, expect, it } from "vitest";
import rawPlaces from "../data/places.json";
import { destinations, fullGuidePlaces } from "./destinations";
import { getPlace, isKnownPlace, placeEntries } from "./place-index";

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
    expect(cityIds).toHaveLength(rawPlaces.length);
    expect(isKnownPlace("agoda-16056")).toBe(false);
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
