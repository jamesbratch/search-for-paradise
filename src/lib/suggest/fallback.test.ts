import { describe, expect, it } from "vitest";
import { isHeldBack } from "../held-back";
import { placeEntries } from "../place-index";
import { searchPlaces } from "../place-search";
import { transportFor } from "../transport";
import { BEST_KNOWN, fallbackRoute } from "./fallback";
import { meets } from "./interest-tags";
import { type Interest, INTERESTS, maxNightsAStop, PACES, type Pace, type SuggestRequest } from "./options";
import { isSameStay } from "./near-stops";
import { tagsOf } from "./place-tags";
import { hasPriceOrDuration } from "./validate";
import type { Place } from "../types";

const PHILIPPINES: SuggestRequest = {
  countryCode: "PH",
  startDate: "2027-01-02",
  endDate: "2027-01-30",
  interests: ["diving", "island-hopping", "nature", "surf"],
  pace: "balanced",
};
const route = (change: Partial<SuggestRequest> = {}) => fallbackRoute({ ...PHILIPPINES, ...change }, placeEntries);
const stopsOf = (change?: Partial<SuggestRequest>) => route(change)!.stops.map((s) => [s.place.name, s.nights]);
const hotels = new Map(placeEntries.map((e) => [e.place.id, e.hotelCount]));
const option = (place: Place) => ({ place, hotelCount: hotels.get(place.id)! });

describe("the Philippines, 2 to 30 January, for diving, island hopping, nature and surf", () => {
  it("relaxed: 3 longer stops", () => {
    expect(stopsOf({ pace: "relaxed" })).toEqual([["Moalboal", 10], ["Panglao", 9], ["Siargao Island", 9]]);
  });

  it("balanced: 4 stops on 4 islands, each next to the one before", () => {
    expect(stopsOf()).toEqual([["Moalboal", 7], ["Siquijor Island", 7], ["Panglao", 7], ["Siargao Island", 7]]);
    expect(route()).toMatchObject({
      title: "Moalboal to Siargao Island",
      chips: ["Diving & snorkelling", "Island hopping", "Nature & hiking", "Surf"],
      summary:
        "Diving & snorkelling: Moalboal, Siquijor Island and Panglao. Island hopping: stops on 4 islands. Nature & hiking: every stop. Surf: Siargao Island.",
    });
  });

  it("packed: 6 stops", () => {
    expect(stopsOf({ pace: "packed" })).toEqual([
      ["Malapascua", 4], ["Moalboal", 5], ["Panglao", 5], ["Siquijor Island", 5], ["Camiguin", 5], ["Siargao Island", 4],
    ]);
  });

  it("gives the leg cards' own guide between stops, not a time", () => {
    expect(route()!.stops.map((s) => s.travel)).toEqual([undefined, "Usually ferry, boat, bus or van", "Usually ferry, boat, bus or van", "Usually by flight"]);
  });
});

describe("the strongest place for the interests", () => {
  const PACE_IDS = Object.keys(PACES) as Pace[];
  const names = (change: Partial<SuggestRequest>) => route(change)!.stops.map((s) => s.place.name);

  it("is on the route: Siargao for surf in the Philippines", () => {
    for (const pace of PACE_IDS) expect(names({ interests: ["surf"], pace }), pace).toContain("Siargao Island");
    expect(stopsOf({ interests: ["surf"] })).toEqual([["La Union", 7], ["Baler", 7], ["Catanduanes", 7], ["Siargao Island", 7]]);
  });

  it("is on the route: Canggu and Uluwatu for surf in Indonesia", () => {
    for (const pace of PACE_IDS) expect(names({ countryCode: "ID", interests: ["surf"], pace }), pace).toEqual(expect.arrayContaining(["Canggu", "Uluwatu"]));
  });

  it("has Koh Tao or Khao Lak with it for diving in Thailand, on short trips and with other interests too", () => {
    for (const pace of PACE_IDS) {
      for (const endDate of ["2027-01-04", "2027-01-12", "2027-01-30"]) {
        for (const interests of [["diving"], ["diving", "beaches"], ["diving", "island-hopping"], ["diving", "food"], ["diving", "culture"]] as Interest[][]) {
          const stops = route({ countryCode: "TH", interests, pace, endDate })!.stops.map((s) => s.place.id);
          expect(stops.some((id) => BEST_KNOWN.TH!.diving!.includes(id)), `${pace} ${endDate} ${interests}: ${stops}`).toBe(true);
        }
      }
    }
    expect(names({ countryCode: "TH", interests: ["diving"] })).toContain("Phuket");
  });

  it("is the one meeting most interests, and only then the one with most hotels", () => {
    // Phuket has the most hotels, but meets only one.
    expect(meets("phuket", ["nature", "beaches"])).toEqual(["beaches"]);
    const stops = route({ countryCode: "TH", interests: ["nature", "beaches"], pace: "relaxed" })!.stops;
    const met = (id: string) => ["beaches", "nature"].filter((i) => meets(id, [i as Interest]).length).length;
    expect(Math.max(...stops.map((s) => met(s.place.id)))).toBe(2);
  });

  it("has Panglao, not Loboc, for nature on Bohol; Loboc can still be searched for", () => {
    expect(BEST_KNOWN.PH!.nature).toEqual(["agoda-19476", "area-panglao"]);
    expect(tagsOf("area-panglao")).toContain("nature-waterfalls");
    for (const pace of PACE_IDS) {
      expect(names({ pace }), pace).toContain("Panglao");
      expect(names({ pace }), pace).not.toContain("Loboc");
    }
    expect(searchPlaces("Loboc", placeEntries).map((p) => p.id)).toContain("area-loboc");
  });

  it("has Boracay or El Nido with it for beaches in the Philippines", () => {
    expect(stopsOf({ interests: ["beaches"], pace: "relaxed" })).toEqual([["Boracay Island", 10], ["Mactan (Lapu-Lapu)", 9], ["Camotes Islands", 9]]);
    expect(stopsOf({ interests: ["beaches"] })).toEqual([["Boracay Island", 7], ["Camotes Islands", 7], ["Mactan (Lapu-Lapu)", 7], ["Panglao", 7]]);
    expect(stopsOf({ interests: ["beaches"], pace: "packed" })).toEqual([
      ["Boracay Island", 5], ["Bantayan Island", 5], ["Camotes Islands", 5], ["Mactan (Lapu-Lapu)", 5], ["Panglao", 4], ["Siquijor Island", 4],
    ]);
  });

  it("has a best-known place for each interest, alone or with another, at every pace and length", () => {
    const interests = Object.keys(INTERESTS) as Interest[];
    const pairs = interests.flatMap((a, n) => interests.slice(n).map((b) => [...new Set([a, b])]));
    const without: string[] = [];
    for (const countryCode of Object.keys(BEST_KNOWN) as (keyof typeof BEST_KNOWN)[]) {
      for (const pace of PACE_IDS) {
        for (const endDate of ["2027-01-04", "2027-01-12", "2027-01-30"]) {
          for (const chosen of pairs) {
            const ids = route({ countryCode, interests: chosen, pace, endDate })!.stops.map((s) => s.place.id);
            for (const i of chosen) {
              const best = BEST_KNOWN[countryCode]![i];
              if (best && !best.some((id) => ids.includes(id))) without.push(`${countryCode} ${pace} ${endDate} ${chosen}: ${i}`);
            }
          }
        }
      }
    }
    expect(without).toEqual([]);
  }, 20_000);

  it("best-known places are real, not held back, in their country, and tagged for the interest", () => {
    for (const [country, byInterest] of Object.entries(BEST_KNOWN)) {
      for (const [interest, ids] of Object.entries(byInterest)) {
        for (const id of ids) {
          expect(placeEntries.find((e) => e.place.id === id)?.place.countryCode).toBe(country);
          expect(isHeldBack(id), id).toBe(false);
          expect(meets(id, [interest as Interest]), id).toEqual([interest]);
        }
      }
    }
  });
});

describe("a route of our own", () => {
  it("has fewer stops on a short trip, within the pace", () => {
    expect(stopsOf({ endDate: "2027-01-09" })).toHaveLength(3);
    expect(stopsOf({ endDate: "2027-01-04", pace: "packed" })).toHaveLength(2);
  });

  it("says which interests it couldn't match, and claims nothing for them", () => {
    const thai = route({ countryCode: "TH", interests: ["beaches", "surf", "luxury"] })!;
    expect(thai.chips).toEqual(["Beaches"]);
    expect(thai.summary).toContain("Not matched: Surf and Luxury.");
    expect(route({ countryCode: "LA", interests: ["budget"] })!.summary).toBe("Places on our list that are near each other. Not matched: Budget.");
  });

  it("is none where our list has under two places: Singapore, and Myanmar, which is held back", () => {
    for (const countryCode of ["SG", "MM", "BN", "TL"] as const) expect(route({ countryCode })).toBeNull();
  });

  it("always: no held-back place, hotels at every stop, no place with its own area, and every night used", () => {
    const interests = Object.keys(INTERESTS) as Interest[];
    const choices = [...interests.map((i) => [i]), ...interests.flatMap((a, n) => interests.slice(n + 1).map((b) => [a, b])), PHILIPPINES.interests];
    let routes = 0;
    const sameStays: string[] = [];
    for (const countryCode of ["TH", "VN", "KH", "LA", "MY", "ID", "PH"] as const) {
      for (const pace of Object.keys(PACES) as Pace[]) {
        for (const [endDate, nights] of [["2027-01-04", 2], ["2027-01-12", 10], ["2027-01-30", 28]] as const) {
          for (const chosen of choices) {
            const found = route({ countryCode, pace, endDate, interests: chosen })!;
            const what = `${countryCode} ${pace} ${nights} ${chosen}`;
            const places = found.stops.map((s) => s.place);
            routes++;
            places.forEach((a, i) => places.slice(i + 1).forEach((b) => isSameStay(option(a), option(b)) && sameStays.push(`${what}: ${a.name}, ${b.name}`)));
            expect(places.length, what).toBeGreaterThanOrEqual(2);
            expect(places.length, what).toBeLessThanOrEqual(PACES[pace].maxStops);
            expect(new Set(places.map((p) => p.id)).size, what).toBe(places.length);
            expect(found.stops.reduce((sum, s) => sum + s.nights, 0), what).toBe(nights);
            expect(found.stops.every((s) => s.nights >= 1 && s.nights <= maxNightsAStop(nights)), what).toBe(true);
            expect(places.every((p) => p.countryCode === countryCode && tagsOf(p.id).length > 0 && hotels.get(p.id)! > 0), what).toBe(true);
            // The Philippines rule: in Mindanao only Siargao, Camiguin and Dinagat, islands of their own in our data.
            expect(places.some((p) => transportFor(p.id).landmass === "mindanao"), what).toBe(false);
            const cities = new Set(places.flatMap((p) => (p.kind === "area" ? [p.parentAgodaCityId] : [])));
            expect(places.some((p) => p.kind !== "area" && cities.has(p.agodaCityId)), what).toBe(false);
            expect(hasPriceOrDuration([found.title, found.summary, ...found.stops.map((s) => s.travel ?? "")].join(" ")), what).toBe(false);
          }
        }
      }
    }
    expect(sameStays).toEqual([]);
    expect(routes).toBe(7 * 3 * 3 * choices.length);
  }, 20_000);

  it("uses no place without hotels, or without tags", () => {
    const changed = placeEntries.map((e) => (e.place.id === "agoda-105961" ? { ...e, hotelCount: 0 } : e));
    expect(fallbackRoute(PHILIPPINES, changed)!.stops.map((s) => s.place.name)).not.toContain("Camiguin");
    expect(stopsOf({ interests: ["food"], pace: "packed" }).flat()).not.toContain("Davao City");
  });

  it("finishes an island before leaving it", () => {
    for (const interests of [["beaches", "surf"], ["nature", "diving"], ["island-hopping", "beaches"]] as Interest[][]) {
      const lands = route({ countryCode: "ID", interests, pace: "packed" })!.stops.map((s) => transportFor(s.place.id).landmass);
      const visits = lands.filter((land, i) => land !== lands[i - 1]);
      expect(new Set(visits).size, `${interests}: ${lands}`).toBe(visits.length);
    }
  });
});
