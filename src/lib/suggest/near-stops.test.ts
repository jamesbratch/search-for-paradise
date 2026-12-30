import { describe, expect, it } from "vitest";
import { placeEntries } from "../place-index";
import type { Interest } from "./options";
import { FULL_AREA_HOTELS, isSameStay, LONG_STAY_NIGHTS, NEAR_KM, resortFor, tidyStops } from "./near-stops";

const entry = (name: string) => placeEntries.filter((e) => e.place.name === name).toSorted((a, b) => b.hotelCount - a.hotelCount)[0];
const LIST = placeEntries.filter((e) => ["PH", "ID", "TH"].includes(e.place.countryCode));
const tidy = (stops: [string, number][], interests: Interest[] = ["diving"], list = LIST) =>
  tidyStops(stops.map(([name, nights]) => ({ place: entry(name).place, nights })), list, interests).map((s) => [s.place.name, s.nights]);
const same = (a: string, b: string) => isSameStay(entry(a), entry(b));

describe("the same stay", () => {
  it("is within 20 km on the same land, or a city and an area in it", () => {
    expect(NEAR_KM).toBe(20);
    expect(same("El Nido", "Nacpan Beach")).toBe(true); // 14.8 km
    expect(same("Port Barton", "Long Beach (San Vicente)")).toBe(false); // 21.1 km
    expect(same("Siargao Island", "Pacifico")).toBe(true);
    expect(same("Krabi (Ao Nang)", "Railay")).toBe(true);
  });

  it("is never two full areas, each with 50 hotels and tags of its own", () => {
    expect(FULL_AREA_HOTELS).toBe(50);
    for (const [a, b] of [["Seminyak", "Jimbaran"], ["Jimbaran", "Uluwatu"], ["Seminyak", "Canggu"], ["Cebu City", "Mactan (Lapu-Lapu)"]]) {
      expect(same(a, b), `${a}, ${b}`).toBe(false);
    }
    // 64 hotels, but no tags.
    expect(same("Tagbilaran", "Panglao")).toBe(true);
    const at = (name: string, hotelCount: number) => ({ place: entry(name).place, hotelCount });
    expect(isSameStay(at("Seminyak", 50), at("Jimbaran", 50))).toBe(false);
    expect(isSameStay(at("Seminyak", 50), at("Jimbaran", 49))).toBe(true);
    // Part of the other, however many hotels it has.
    expect(isSameStay(at("Siargao Island", 633), at("Pacifico", 90))).toBe(true);
  });

  it("is never across the water: the Gilis, Nusa Penida and Nusa Lembongan, Rayong and Koh Samet", () => {
    expect(same("Gili Trawangan", "Gili Air")).toBe(false);
    expect(same("Nusa Penida", "Nusa Lembongan")).toBe(false);
    expect(same("Rayong", "Koh Samet")).toBe(false);
  });
});

describe("joining near stops", () => {
  it("keeps the one with more hotels, with the nights of both", () => {
    expect(tidy([["El Nido", 9], ["Nacpan Beach", 5], ["Coron", 7]])).toEqual([["El Nido", 14], ["Coron", 7]]);
    expect(tidy([["Pacifico", 4], ["Siargao Island", 12]])).toEqual([["Siargao Island", 16]]);
  });

  it("puts a beach place before a city with more hotels, unless the city meets more of the interests", () => {
    expect(entry("Cebu City").hotelCount).toBeGreaterThan(entry("Mactan (Lapu-Lapu)").hotelCount);
    // With under 50 hotels, Mactan would be a small place beside the city.
    const small = LIST.map((e) => (e.place.name === "Mactan (Lapu-Lapu)" ? { ...e, hotelCount: 49 } : e));
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]], ["diving"], small)).toEqual([["Mactan (Lapu-Lapu)", 15]]);
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]], ["food", "culture"], small)).toEqual([["Cebu City", 15]]);
    expect(tidy([["Tagbilaran", 4], ["Panglao", 3]])).toEqual([["Panglao", 7]]);
  });

  it("never keeps all of Bali beside one of its towns", () => {
    expect(tidy([["Bali", 4], ["Ubud", 3]])).toEqual([["Ubud", 7]]);
  });

  it("leaves the full areas of South Bali apart", () => {
    const south: [string, number][] = [["Seminyak", 5], ["Jimbaran", 4], ["Uluwatu", 5]];
    expect(tidy(south, ["beaches"])).toEqual(south);
  });

  it("goes on until no two are the same stay", () => {
    expect(tidy([["Pacifico", 3], ["Siargao Island", 4], ["El Nido", 5], ["Nacpan Beach", 2]])).toEqual([["Siargao Island", 7], ["El Nido", 7]]);
  });
});

describe("a long stay in a city", () => {
  it("moves to the beach place near it, from 4 nights", () => {
    expect(LONG_STAY_NIGHTS).toBe(4);
    expect(tidy([["Tagbilaran", 4], ["Moalboal", 5]])).toEqual([["Panglao", 4], ["Moalboal", 5]]);
    expect(tidy([["Tagbilaran", 3], ["Moalboal", 5]])).toEqual([["Tagbilaran", 3], ["Moalboal", 5]]);
  });

  it("is swapped with the shorter stay at a beach place that is a stop already, not joined to it", () => {
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]])).toEqual([["Cebu City", 6], ["Mactan (Lapu-Lapu)", 9]]);
    expect(tidy([["Cebu City", 5], ["Mactan (Lapu-Lapu)", 6]])).toEqual([["Cebu City", 5], ["Mactan (Lapu-Lapu)", 6]]);
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]], ["food", "culture"])).toEqual([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]]);
  });

  it("only where the list has one, and not when the city is what was asked for", () => {
    expect(tidy([["Tagbilaran", 6]], ["diving"], LIST.filter((e) => e.place.name !== "Panglao"))).toEqual([["Tagbilaran", 6]]);
    expect(tidy([["Cebu City", 6]], ["nightlife"])).toEqual([["Cebu City", 6]]);
    expect(tidy([["Bangkok", 6], ["Chiang Mai", 6]], ["beaches"])).toEqual([["Bangkok", 6], ["Chiang Mai", 6]]);
  });

  it("leaves places in nature alone: Ubud isn't a city here", () => {
    expect(resortFor(entry("Ubud").place, LIST, ["beaches"])).toBeUndefined();
    expect(resortFor(entry("Munduk").place, LIST, ["beaches"])).toBeUndefined();
  });
});
