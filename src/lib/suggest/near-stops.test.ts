import { describe, expect, it } from "vitest";
import { placeEntries } from "../place-index";
import type { Interest } from "./options";
import { isSameStay, LONG_STAY_NIGHTS, NEAR_KM, resortFor, tidyStops } from "./near-stops";

const entry = (name: string) => placeEntries.filter((e) => e.place.name === name).toSorted((a, b) => b.hotelCount - a.hotelCount)[0];
const LIST = placeEntries.filter((e) => ["PH", "ID", "TH"].includes(e.place.countryCode));
const tidy = (stops: [string, number][], interests: Interest[] = ["diving"], list = LIST) =>
  tidyStops(stops.map(([name, nights]) => ({ place: entry(name).place, nights })), list, interests).map((s) => [s.place.name, s.nights]);
const same = (a: string, b: string) => isSameStay(entry(a).place, entry(b).place);

describe("the same stay", () => {
  it("is within 20 km on the same land, or a city and an area in it", () => {
    expect(NEAR_KM).toBe(20);
    expect(same("El Nido", "Nacpan Beach")).toBe(true); // 14.8 km
    expect(same("Port Barton", "Long Beach (San Vicente)")).toBe(false); // 21.1 km
    expect(same("Siargao Island", "Pacifico")).toBe(true);
    expect(same("Krabi (Ao Nang)", "Railay")).toBe(true);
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
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]])).toEqual([["Mactan (Lapu-Lapu)", 15]]);
    expect(tidy([["Cebu City", 9], ["Mactan (Lapu-Lapu)", 6]], ["food", "culture"])).toEqual([["Cebu City", 15]]);
    expect(tidy([["Tagbilaran", 4], ["Panglao", 3]])).toEqual([["Panglao", 7]]);
  });

  it("never keeps all of Bali beside one of its towns", () => {
    expect(tidy([["Bali", 4], ["Ubud", 3]])).toEqual([["Ubud", 7]]);
  });

  it("goes on until no two are near each other", () => {
    expect(tidy([["Seminyak", 5], ["Jimbaran", 4], ["Uluwatu", 5]], ["beaches"])).toEqual([["Seminyak", 14]]);
  });
});

describe("a long stay in a city", () => {
  it("moves to the beach place near it, from 4 nights", () => {
    expect(LONG_STAY_NIGHTS).toBe(4);
    expect(tidy([["Tagbilaran", 4], ["Moalboal", 5]])).toEqual([["Panglao", 4], ["Moalboal", 5]]);
    expect(tidy([["Tagbilaran", 3], ["Moalboal", 5]])).toEqual([["Tagbilaran", 3], ["Moalboal", 5]]);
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
