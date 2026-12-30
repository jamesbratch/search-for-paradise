import { describe, expect, it } from "vitest";
import { crossesWater } from "./islands";
import { getPlace } from "./place-index";

const crosses = (from: string, to: string) => crossesWater(getPlace(from)!, getPlace(to)!);

describe("crossesWater", () => {
  it("is true to, from and between islands without a road", () => {
    expect(crosses("agoda-711920", "agoda-18910")).toBe(true); // Koh Rong to Kep
    expect(crosses("agoda-18910", "agoda-711920")).toBe(true);
    expect(crosses("koh-lanta", "agoda-17198")).toBe(true); // Koh Lanta to Koh Samui
    expect(crosses("agoda-17198", "agoda-9395")).toBe(true); // Koh Samui to Bangkok
  });

  it("is true for Railay, on the mainland but reached only by boat", () => {
    expect(crosses("area-railay", "agoda-9395")).toBe(true);
  });

  it("is false between mainland places, or where a road also goes", () => {
    expect(crosses("agoda-18910", "agoda-4816")).toBe(false); // Kep to Phnom Penh
    expect(crosses("agoda-88775", "agoda-13170")).toBe(false); // Can Gio to Ho Chi Minh City
  });
});
