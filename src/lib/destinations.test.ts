import { describe, expect, it } from "vitest";
import rawDestinations from "../data/destinations.json";
import { destinations } from "./destinations";
import { destinationsSchema } from "./schemas";

describe("destination catalogue", () => {
  it("passes the zod schema", () => {
    const result = destinationsSchema.safeParse(rawDestinations);
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it("has exactly 5 destinations", () => {
    expect(destinations).toHaveLength(5);
  });

  it("uses the agreed ids and names", () => {
    expect(destinations.map((d) => [d.id, d.name])).toEqual([
      ["phuket", "Phuket"],
      ["krabi-ao-nang", "Krabi (Ao Nang)"],
      ["koh-phi-phi", "Koh Phi Phi"],
      ["koh-lanta", "Koh Lanta"],
      ["koh-lipe", "Koh Lipe"],
    ]);
  });

  it("has unique ids", () => {
    expect(new Set(destinations.map((d) => d.id)).size).toBe(
      destinations.length,
    );
  });

  it("has unique agodaCityIds", () => {
    expect(new Set(destinations.map((d) => d.agodaCityId)).size).toBe(
      destinations.length,
    );
  });

  it.each(destinations)("$name is inside Thailand", ({ lat, lng }) => {
    expect(lat).toBeGreaterThanOrEqual(5);
    expect(lat).toBeLessThanOrEqual(21);
    expect(lng).toBeGreaterThanOrEqual(97);
    expect(lng).toBeLessThanOrEqual(106);
  });
});
