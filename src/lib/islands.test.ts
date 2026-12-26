import { describe, expect, it } from "vitest";
import { boatNote, crossesWater } from "./islands";
import { getPlace } from "./place-index";

const place = (id: string) => getPlace(id)!;
const [KOH_RONG, KEP, SAMUI, LANTA, BANGKOK] = ["agoda-711920", "agoda-18910", "agoda-17198", "koh-lanta", "agoda-9395"].map(place);

describe("boatNote", () => {
  it("says which end is the island", () => {
    expect(boatNote(KOH_RONG, KEP)).toBe("Koh Rong is an island: this trip starts with a boat to the mainland.");
    expect(boatNote(KEP, KOH_RONG)).toBe("Koh Rong is an island: this trip ends with a boat from the mainland.");
    expect(boatNote(LANTA, SAMUI)).toBe("Koh Lanta is an island and Koh Samui is an island: this trip starts and ends with a boat.");
  });

  it("never calls Railay an island", () => {
    expect(boatNote(place("area-railay"), BANGKOK)).toBe("Railay is reached only by boat: this trip starts with a boat to the mainland.");
  });

  it("says nothing between mainland places, or where a road also goes", () => {
    expect(boatNote(KEP, place("agoda-4816"))).toBeNull();
    expect(boatNote(place("agoda-88775"), place("agoda-13170"))).toBeNull(); // Can Gio to Ho Chi Minh City
    expect(crossesWater(place("agoda-88775"), place("agoda-13170"))).toBe(false);
  });

  it("says nothing about an island with its own airport when the trip may be a flight", () => {
    expect(boatNote(SAMUI, BANGKOK, true)).toBeNull();
    expect(boatNote(SAMUI, BANGKOK)).toContain("Koh Samui is an island");
    expect(boatNote(LANTA, BANGKOK, true)).toContain("Koh Lanta is an island");
  });

  it("gives no time or price", () => {
    for (const note of [boatNote(KOH_RONG, KEP), boatNote(LANTA, SAMUI)]) expect(note).not.toMatch(/\d|\$/);
  });
});
