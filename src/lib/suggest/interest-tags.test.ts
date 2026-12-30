import { describe, expect, it } from "vitest";
import { isChipTrue, isTextTrue } from "./interest-tags";

const CEBU_BOHOL = ["area-mactan-lapu-lapu", "area-moalboal", "area-panglao"];
const SIARGAO = ["agoda-18041"];

describe("chips", () => {
  it("need a stop tagged for what they name", () => {
    expect(["Surf", "Surf spots", "Temples", "Diving & surf"].filter((c) => isChipTrue(c, CEBU_BOHOL))).toEqual([]);
    expect(["Diving", "Snorkelling", "Beaches", "Nature"].every((c) => isChipTrue(c, CEBU_BOHOL))).toBe(true);
    expect(isChipTrue("Surf", SIARGAO)).toBe(true);
  });

  it("say island hopping only with stops on two islands", () => {
    for (const chip of ["Island hopping", "Island-hopping", "Island Hopper"]) {
      expect(isChipTrue(chip, CEBU_BOHOL)).toBe(true);
      expect(isChipTrue(chip, SIARGAO)).toBe(false);
    }
  });

  it("aren't shown when they name nothing we can check", () => {
    expect(isChipTrue("Scenic vistas", CEBU_BOHOL)).toBe(false);
  });
});

describe("titles and summaries", () => {
  it("may not name an interest no stop is tagged for", () => {
    expect(isTextTrue("Visayas Surf & Reef Trail", CEBU_BOHOL)).toBe(false);
    expect(isTextTrue("Siargao's surf breaks", SIARGAO)).toBe(true);
  });

  it("may speak of the pace, or of nothing we know", () => {
    expect(isTextTrue("Scenic villages at a relaxed pace", ["agoda-13170"])).toBe(true);
  });
});
