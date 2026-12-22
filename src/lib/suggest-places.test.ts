import { describe, expect, it } from "vitest";
import areas from "../data/areas.json";
import destinations from "../data/destinations.json";
import travellerPlaces from "../data/traveller-places.json";
import { getPlace, isKnownPlace, placeEntries } from "./place-index";
import type { SearchEntry } from "./place-search";
import {
  MAX_POPULAR,
  nearbyPlaces,
  popularPlaces,
  suggestPlaces,
  TRAVELLER_PLACE_IDS,
} from "./suggest-places";
import type { Place } from "./types";

// Made-up places on the equator: 1° of longitude is about 111 km.
const at = (id: string, lng: number, hotelCount: number, countryCode = "ID"): SearchEntry => ({
  place: {
    id,
    name: id,
    countryCode,
    country: countryCode,
    lat: 0,
    lng,
    kind: "agoda",
    coverage: "map-hotels",
    agodaCityId: 1,
  } as Place,
  searchName: id,
  hotelCount,
});
const ids = (list: { place: Place }[]) => list.map((s) => s.place.id);
const real = (...placeIds: string[]) => placeIds.map((id) => getPlace(id)!);
const home = at("home", 100, 50);
/** Made-up traveller places: every id starting "t-". */
const travellers = (entries: SearchEntry[]) =>
  new Set(entries.map((e) => e.place.id).filter((id) => id.startsWith("t-")));
const near = (entries: SearchEntry[], chosen = [home.place]) =>
  ids(nearbyPlaces([home, ...entries], chosen, travellers(entries)));

describe("the traveller places file", () => {
  it("has the full guides, every area and the popular places, all known", () => {
    expect(travellerPlaces.fullGuides).toEqual(destinations.map((d) => d.id));
    expect(travellerPlaces.areas).toEqual(areas.map((a) => a.id));
    expect(travellerPlaces.popular.length).toBeGreaterThanOrEqual(60);
    expect([...TRAVELLER_PLACE_IDS].filter((id) => !isKnownPlace(id))).toEqual([]);
  });
});

describe("near your places", () => {
  it("ranks by distance, then by hotel count at the same distance", () => {
    expect(near([at("t-far", 101, 900), at("t-small", 100.1, 20), at("t-big", 100.1, 400), at("t-mid", 100.5, 30)])).toEqual([
      "t-big",
      "t-small",
      "t-mid",
      "t-far",
    ]);
  });

  it("uses only traveller places when 3 or more are within 150 km", () => {
    expect(near([at("t-1", 100.5, 20), at("t-2", 100.6, 20), at("t-3", 100.7, 20), at("other-big", 100.1, 900)])).toEqual([
      "t-1",
      "t-2",
      "t-3",
    ]);
  });

  it("adds other places with 30+ hotels within 150 km when fewer than 3 are found", () => {
    // Still only 2, so traveller places further away in the same country come too.
    expect(near([at("t-1", 100.5, 20), at("other-big", 100.1, 30), at("other-small", 100.05, 29), at("t-far", 104, 500)])).toEqual([
      "other-big",
      "t-1",
      "t-far",
    ]);
  });

  it("widens to the same country, traveller places first, when still fewer than 3", () => {
    expect(near([at("t-far", 104, 20), at("other-far", 103, 40), at("t-abroad", 100.1, 99, "TH")])).toEqual([
      "other-far",
      "t-far",
    ]);
  });

  it("shows at most 6, measured to the nearest chosen place", () => {
    const entries = Array.from({ length: 9 }, (_, i) => at(`t-${i}`, 104 + (i + 1) / 10, 20));
    const other = at("t-other", 104, 50);
    const found = nearbyPlaces([home, other, ...entries], [home.place, other.place], travellers(entries));
    expect(found).toHaveLength(6);
    expect(found[0]).toMatchObject({ km: 11 });
  });

  it("leaves out chosen places, picker-only regions and Lombok once a Lombok town is chosen", () => {
    const found = ids(nearbyPlaces(placeEntries, real("area-kuta-lombok", "area-gili-trawangan")));
    expect(found).not.toContain("area-gili-islands"); // retired, picker-only
    expect(found).not.toContain("agoda-16842"); // all of Lombok
    expect(found).not.toContain("area-kuta-lombok");
    expect(found).not.toContain("area-gili-trawangan");
    expect(found.slice(0, 3)).toEqual(["area-gili-meno", "area-gili-air", "area-senggigi"]);
    expect(found.every((id) => TRAVELLER_PLACE_IDS.has(id))).toBe(true);
    expect(ids(nearbyPlaces(placeEntries, real("area-ubud")))).not.toContain("agoda-717279"); // Badung
  });
});

describe("popular in Southeast Asia", () => {
  it("is 8 traveller places, at most 2 per country, from at least 4 countries", () => {
    const popular = popularPlaces(placeEntries);
    expect(popular).toHaveLength(MAX_POPULAR);
    expect(popular.every((s) => TRAVELLER_PLACE_IDS.has(s.place.id) && s.km === null)).toBe(true);
    const perCountry = new Map<string, number>();
    for (const { place } of popular) perCountry.set(place.countryCode, (perCountry.get(place.countryCode) ?? 0) + 1);
    expect([...perCountry.values()].every((n) => n <= 2)).toBe(true);
    expect(perCountry.size).toBeGreaterThanOrEqual(4);
  });

  it("offers only full guides for Thailand, and no whole regions", () => {
    const popular = popularPlaces(placeEntries);
    const thai = popular.filter((s) => s.place.countryCode === "TH");
    expect(thai.length).toBeGreaterThan(0);
    expect(thai.every((s) => s.place.kind === "curated")).toBe(true);
    expect(ids(popular)).not.toContain("agoda-17193"); // all of Bali
    expect(ids(popular)).not.toContain("agoda-9395"); // Bangkok: not a full guide
  });

  it("swaps in new countries when the biggest places are in too few", () => {
    const entries = [
      ...["a", "b", "c"].flatMap((c, i) => [at(`t-${c}1`, 100, 900 - i * 10, c.toUpperCase()), at(`t-${c}2`, 100, 800 - i * 10, c.toUpperCase())]),
      at("t-d1", 100, 5, "D"),
      at("t-e1", 100, 4, "E"),
    ];
    const popular = popularPlaces(entries, travellers(entries));
    expect(new Set(popular.map((s) => s.place.countryCode)).size).toBeGreaterThanOrEqual(4);
    expect(ids(popular)).toContain("t-d1");
  });

  it("is what an empty list shows; anything chosen shows places near it", () => {
    expect(suggestPlaces(placeEntries, []).heading).toBe("Popular in Southeast Asia");
    expect(suggestPlaces(placeEntries, real("area-ubud")).heading).toBe("Near your places");
  });
});
