import { describe, expect, it } from "vitest";
import { buildSlugs, selectPlaces, slugify } from "./build-12go-slugs.mjs";

describe("slugify", () => {
  it("makes 12Go-style slugs", () => {
    expect(slugify("Ko Phi Phi", "TH")).toBe("koh-phi-phi");
    expect(slugify("Ko Tan", "VN")).toBe("ko-tan");
    expect(slugify("Hội An", "VN")).toBe("hoi-an");
    expect(slugify("Đà Nẵng", "VN")).toBe("da-nang");
    expect(slugify("Krabi (Ao Nang)", "TH")).toBe("krabi-ao-nang");
  });
});

describe("buildSlugs", () => {
  it("marks only confirmed slugs verified and records the corrected slug", () => {
    const places = [
      { id: "agoda-17193", name: "Denpasar", countryCode: "ID" },
      { id: "phuket", name: "Phuket", countryCode: "TH" },
      { id: "koh-lipe", name: "Koh Lipe", countryCode: "TH" },
    ];
    const confirmed = { "agoda-17193": "bali", phuket: "phuket" };
    expect(buildSlugs(places, confirmed)).toEqual({
      "agoda-17193": { slug: "bali", verified: true, guessed: "denpasar" },
      phuket: { slug: "phuket", verified: true },
      "koh-lipe": { slug: "koh-lipe", verified: false },
    });
  });
});

describe("selectPlaces", () => {
  it("takes guides, areas and the biggest Agoda places that are not guides", () => {
    const destinations = [{ id: "phuket", agodaCityId: 1 }];
    const areas = [{ id: "area-x" }];
    const agodaPlaces = [
      { id: "agoda-1", agodaCityId: 1, hotelCount: 900 },
      { id: "agoda-2", agodaCityId: 2, hotelCount: 10 },
      { id: "agoda-3", agodaCityId: 3, hotelCount: 50 },
    ];
    const ids = selectPlaces({ destinations, areas, agodaPlaces }).map((p: { id: string }) => p.id);
    expect(ids).toEqual(["phuket", "area-x", "agoda-3", "agoda-2"]);
  });
});
