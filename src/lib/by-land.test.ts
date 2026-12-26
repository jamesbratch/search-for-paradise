import { describe, expect, it } from "vitest";
import landmasses from "../data/landmasses.json";
import { buildLeg, BY_LAND_TEXT, guideText, LEG_GUIDE_TEXT, NO_TRANSPORT } from "./legs";
import { getPlace } from "./place-index";
import { coveragePlaces } from "./timetable/coverage";
import { flightEndsFor, transportFor } from "./transport";

const id = (name: string) => coveragePlaces.find((p) => p.place.name === name)!.place.id;
const leg = (from: string, to: string) =>
  buildLeg({ from: getPlace(from)!, to: getPlace(to)!, fromTransport: transportFor(from), toTransport: transportFor(to), date: "2027-02-06", today: null });
const guide = (from: string, to: string) => guideText(leg(from, to));

describe("a rough guide by land", () => {
  it("leaves out boats where a road goes all the way", () => {
    expect(BY_LAND_TEXT).toBe("Usually bus or van");
    expect(guide(id("La Union"), id("Sagada"))).toBe(BY_LAND_TEXT);
    expect(guide(id("Subic (Zambales)"), id("Bataan"))).toBe(BY_LAND_TEXT);
    // Over a bridge
    expect(guide("phuket", "krabi-ao-nang")).toBe(BY_LAND_TEXT);
    expect(guide("area-mactan-lapu-lapu", "area-moalboal")).toBe(BY_LAND_TEXT);
    expect(guide("area-panglao", "area-anda")).toBe(BY_LAND_TEXT);
  });

  it("keeps ferries and boats where there is water between", () => {
    for (const [from, to] of [
      ["agoda-711920", "agoda-18910"], // Koh Rong to Kep
      ["krabi-ao-nang", "area-railay"], // one piece of land, but only boats go
      ["area-cebu-city", "area-tagbilaran"],
      ["agoda-17193", "agoda-16842"], // Bali to Lombok
      ["area-gili-trawangan", "area-gili-air"],
      ["agoda-17190", "agoda-88775"], // Vung Tau to Can Gio, across the bay
    ]) expect(guide(from, to), `${from} ${to}`).toBe(LEG_GUIDE_TEXT.short);
  });

  it("says nothing about land it doesn't know", () => {
    const [a, b] = [id("La Union"), id("Sagada")];
    const unknown = buildLeg({ from: getPlace(a)!, to: getPlace(b)!, fromTransport: NO_TRANSPORT, toTransport: NO_TRANSPORT, date: "2027-02-06", today: null });
    expect(guideText(unknown)).toBe(LEG_GUIDE_TEXT.short);
  });

  it("knows the land of every place", () => {
    const known: Record<string, string> = landmasses.places;
    // Retired, in regions.ts only; only boats go there anyway.
    expect(coveragePlaces.filter((p) => !known[p.place.id]).map((p) => p.place.id)).toEqual(["area-gili-islands"]);
  });
});

describe("a long leg from a place without an airport", () => {
  const [sagada, siargao] = [id("Sagada"), "agoda-18041"];

  it("may use an airport within 300 km, nearest first, and says how it is reached", () => {
    expect(leg(sagada, siargao)).toMatchObject({ guide: "long", flight: null, farFlight: true });
    const ends = flightEndsFor(sagada);
    expect(ends[0].code).toBe("CYZ");
    expect(ends.at(-1)!.code).toBe("MNL");
    expect(ends.every((e) => e.far === "road")).toBe(true);
    expect(flightEndsFor("koh-lipe").every((e) => e.far === "sea")).toBe(true);
    expect(flightEndsFor(siargao)[0].far).toBeUndefined();
  });

  it("doesn't up to 500 km, or when both ends have airports", () => {
    expect(leg(sagada, "agoda-1622").farFlight).toBe(false); // Manila, under 300 km
    expect(leg("agoda-1622", siargao)).toMatchObject({ farFlight: false, guide: "flight" });
  });
});
