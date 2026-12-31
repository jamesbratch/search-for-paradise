import { describe, expect, it } from "vitest";
import { getPlace, placeEntries } from "../place-index";
import type { SearchEntry } from "../place-search";
import type { Place } from "../types";
import { buildCandidates, MAX_CANDIDATES, routeIdeaCountries } from "./candidates";

const agoda = (n: number, hotelCount: number, lat = 13 + n / 10): SearchEntry => ({
  place: {
    id: `agoda-${n}`, name: `Town ${n}`, countryCode: "TH", country: "Thailand",
    lat, lng: 100, kind: "agoda", coverage: "map-hotels", agodaCityId: n,
  },
  searchName: `Town ${n}`,
  hotelCount,
});

describe("buildCandidates", () => {
  it("keeps full guides and areas, and Agoda places with 50 hotels or more", () => {
    const area: SearchEntry = {
      place: { ...getPlace("area-ubud")!, countryCode: "TH" } as Place,
      searchName: "Ubud",
      hotelCount: 5,
    };
    const guide: SearchEntry = { place: getPlace("koh-lipe")!, searchName: "Koh Lipe", hotelCount: 10 };
    const entries = [agoda(1, 49), agoda(2, 50), agoda(3, 900), area, guide];
    expect(buildCandidates("TH", entries).map((c) => c.id)).toEqual([
      "koh-lipe", "area-ubud", "agoda-3", "agoda-2",
    ]);
  });

  it("never offers a region that is not a stop, only its towns", () => {
    const ids = buildCandidates("PH", placeEntries).map((c) => c.id);
    for (const id of ["agoda-16185", "agoda-4001", "agoda-16429", "agoda-720988", "agoda-390245"]) {
      expect(ids).not.toContain(id);
    }
    expect(ids).toEqual(expect.arrayContaining(["area-el-nido", "area-panglao", "area-vigan"]));
    const id = buildCandidates("ID", placeEntries).map((c) => c.id);
    expect(id).not.toContain("area-gili-islands");
    expect(id).toEqual(expect.arrayContaining(["agoda-17193", "area-gili-air"])); // Bali may be a stop
  });

  it("stays in the country and stops at 80", () => {
    const entries = [
      ...Array.from({ length: 100 }, (_, i) => agoda(i + 1, 100 + i)),
      { ...agoda(500, 9999), place: { ...agoda(500, 9999).place, countryCode: "VN" } } as SearchEntry,
    ];
    const list = buildCandidates("TH", entries);
    expect(list).toHaveLength(MAX_CANDIDATES);
    expect(list[0]).toMatchObject({ id: "agoda-100", hotelCount: 199 });
    expect(list.some((c) => c.id === "agoda-500")).toBe(false);
  });

  it("describes where each place is", () => {
    const far = agoda(9, 60, 20);
    const list = buildCandidates("TH", [agoda(1, 900), agoda(2, 80), far]);
    expect(list.find((c) => c.id === "agoda-2")?.region).toBe("near Town 1");
    expect(list.find((c) => c.id === "agoda-9")?.region).toBe("20.0, 100.0");
  });

  it("uses the real data: Thailand starts with its full guides", () => {
    const list = buildCandidates("TH", placeEntries);
    expect(list.length).toBe(MAX_CANDIDATES);
    expect(list.slice(0, 5).map((c) => c.id).sort()).toEqual(
      ["koh-lanta", "koh-lipe", "koh-phi-phi", "krabi-ao-nang", "phuket"].sort(),
    );
    expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
  });

  it("says an area is within its city", () => {
    const ubud = buildCandidates("ID", placeEntries).find((c) => c.id === "area-ubud");
    expect(ubud?.region).toBe("area within Bali");
  });

  it("has too few places for Singapore, Brunei and Timor-Leste", () => {
    for (const code of ["SG", "BN", "TL"] as const) {
      expect(buildCandidates(code, placeEntries).length).toBeLessThan(2);
    }
  });
});

describe("routeIdeaCountries", () => {
  it("lists only the countries we can suggest routes in, the usual ones first", () => {
    expect(routeIdeaCountries(placeEntries).map((c) => c.name)).toEqual([
      "Philippines", "Thailand", "Indonesia", "Vietnam", "Malaysia", "Cambodia", "Laos",
    ]);
    expect(routeIdeaCountries([agoda(1, 60), agoda(2, 60)])).toEqual([{ code: "TH", name: "Thailand" }]);
    expect(routeIdeaCountries([agoda(1, 60)])).toEqual([]);
  });
});
