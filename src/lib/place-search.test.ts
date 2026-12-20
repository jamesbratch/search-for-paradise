import { describe, expect, it } from "vitest";
import { placeEntries } from "./place-index";
import { normalizeWords, type SearchEntry, searchPlaces } from "./place-search";

const entry = (
  name: string,
  hotelCount = 10,
  coverage: "full-guide" | "map-hotels" = "map-hotels",
): SearchEntry => ({
  hotelCount,
  place: {
    id: name,
    name,
    countryCode: "TH",
    country: "Thailand",
    lat: 0,
    lng: 100,
    agodaCityId: 1,
    ...(coverage === "full-guide"
      ? { kind: "curated", coverage }
      : { kind: "agoda", coverage }),
  },
});

const names = (query: string, entries = placeEntries) =>
  searchPlaces(query, entries).map((p) => p.name);

describe("normalizeWords", () => {
  it.each([
    ["Hội An", ["hoi", "an"]],
    ["Đà Nẵng", ["da", "nang"]],
    ["Ko Pha-ngan", ["koh", "phangan"]],
    ["Koh Samui", ["koh", "samui"]],
    ["Krabi (Ao Nang)", ["krabi", "ao", "nang"]],
    ["Hua Hin / Cha-am", ["hua", "hin", "chaam"]],
    ["Kota Bharu", ["kota", "bharu"]],
    ["  ", []],
  ])("%s", (text, words) => {
    expect(normalizeWords(text)).toEqual(words);
  });
});

describe("searchPlaces ranking", () => {
  it("puts name prefix before word prefix before contains", () => {
    const entries = [
      entry("Grandbali", 900),
      entry("South Bali", 500),
      entry("Balikpapan", 1),
    ];
    expect(names("bali", entries)).toEqual([
      "Balikpapan",
      "South Bali",
      "Grandbali",
    ]);
  });

  it("then puts full guides first, then the most hotels", () => {
    const entries = [
      entry("Koh A", 50),
      entry("Koh B", 900),
      entry("Koh C", 1, "full-guide"),
    ];
    expect(names("koh", entries)).toEqual(["Koh C", "Koh B", "Koh A"]);
  });

  it("returns at most 8", () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(`Place ${i}`));
    expect(names("place", entries)).toHaveLength(8);
  });

  it.each(["", " ", "b", "-b-", "()"])("needs two characters: %j", (query) => {
    expect(names(query)).toEqual([]);
  });
});

describe("searching the real places", () => {
  it.each([
    ["bali", "Bali"],
    ["ubud", "Ubud"],
    ["koh tao", "Ko Tao"],
    ["ko tao", "Ko Tao"],
    ["hoi an", "Hoi An"],
    ["Hội An", "Hoi An"],
    ["el nido", "El Nido"],
    ["phangan", "Ko Pha-ngan"],
    ["pha-ngan", "Ko Pha-ngan"],
    ["Koh Pha Ngan", "Ko Pha-ngan"],
    ["danang", "Da Nang"],
    ["PHUKET", "Phuket"],
    ["ao nang", "Krabi (Ao Nang)"],
    ["ko lipe", "Koh Lipe"],
  ])("%s finds %s first", (query, name) => {
    expect(names(query)[0]).toBe(name);
  });

  it("never lists a curated place twice", () => {
    for (const query of ["phuket", "krabi", "phi phi", "lanta", "lipe"]) {
      const results = searchPlaces(query, placeEntries);
      expect(results.filter((p) => p.kind === "curated")).toHaveLength(1);
      expect(new Set(results.map((p) => p.name)).size).toBe(results.length);
    }
  });

  it("returns nothing for an unknown place", () => {
    expect(names("zzzzzz")).toEqual([]);
  });
});
