import { describe, expect, it } from "vitest";
import areas from "../data/areas.json";
import destinations from "../data/destinations.json";
import travellerPlaces from "../data/traveller-places.json";
import { getPlace, hotelIdsOf, isKnownPlace, placeEntries } from "./place-index";
import type { SearchEntry } from "./place-search";
import {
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
    // Not wave 1's, picked by hand: they come after these.
    expect(travellerPlaces.areas).toEqual(areas.filter((a) => !hotelIdsOf(a.id)).map((a) => a.id));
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
    expect(found.slice(0, 3)).toEqual(["area-gili-meno", "area-gili-air", "area-gerupuk"]);
    expect(found.every((id) => TRAVELLER_PLACE_IDS.has(id))).toBe(true);
    expect(ids(nearbyPlaces(placeEntries, real("area-ubud")))).not.toContain("agoda-717279"); // Badung
  });
});

describe("popular in Southeast Asia", () => {
  const FEATURED = [
    "Phuket",
    "Koh Phi Phi",
    "Ubud",
    "Gili Trawangan",
    "El Nido",
    "Siargao Island",
    "Langkawi",
    "Hoi An",
  ];

  it("is the hand-picked list, in its order, every id known", () => {
    expect(travellerPlaces.featured.filter((id) => !isKnownPlace(id))).toEqual([]);
    const popular = popularPlaces(placeEntries);
    expect(popular.map((s) => s.place.name)).toEqual(FEATURED);
    expect(ids(popular)).toEqual(travellerPlaces.featured);
    expect(popular.every((s) => s.km === null)).toBe(true);
  });

  it("ignores hotel counts: the list's order wins", () => {
    const entries = [at("small", 100, 5), at("big", 101, 5000)];
    expect(ids(popularPlaces(entries, ["small", "big"]))).toEqual(["small", "big"]);
  });

  it("skips an id it doesn't know, and never puts another place in its place", () => {
    const entries = [at("a", 100, 50), at("b", 101, 50), at("c", 102, 50)];
    expect(ids(popularPlaces(entries, ["a", "gone", "b"]))).toEqual(["a", "b"]);
  });

  it("is what an empty list shows; anything chosen shows places near it", () => {
    expect(suggestPlaces(placeEntries, [])).toMatchObject({ heading: "Popular in Southeast Asia" });
    expect(ids(suggestPlaces(placeEntries, []).places)).toEqual(travellerPlaces.featured);
    expect(suggestPlaces(placeEntries, real("area-ubud")).heading).toBe("Near your places");
  });
});

describe("the map's places to add", () => {
  it("are near a Bali and Lombok trip, all in Indonesia, and none already in it", () => {
    const trip = real("area-ubud", "area-sanur", "area-kuta-lombok", "area-gili-trawangan");
    const places = nearbyPlaces(placeEntries, trip).map((s) => s.place);
    expect(places).toHaveLength(6);
    for (const place of places) {
      expect(place.countryCode).toBe("ID");
      expect(trip).not.toContain(place);
    }
  });
});
