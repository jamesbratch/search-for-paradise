import { describe, expect, it } from "vitest";
import { nameCandidates, toSegment } from "./names";

describe("toSegment", () => {
  it("makes the URL form the service takes", () => {
    expect(toSegment("Koh Phi Phi")).toBe("Koh-Phi-Phi");
    expect(toSegment("Hội An")).toBe("Hoi-An");
    expect(toSegment("Đà Nẵng")).toBe("Da-Nang");
  });
});

describe("nameCandidates", () => {
  it("tries Koh and Ko spellings", () => {
    expect(nameCandidates({ name: "Koh Lanta" })).toEqual(["Koh-Lanta", "Ko-Lanta"]);
    expect(nameCandidates({ name: "Ko Tao" })).toEqual(["Ko-Tao", "Koh-Tao"]);
  });

  it("applies known corrections", () => {
    expect(nameCandidates({ name: "Denpasar" })).toEqual(["Denpasar", "Bali"]);
  });

  it("falls back to the parent city for areas", () => {
    expect(nameCandidates({ name: "Ubud" }, { name: "Bali" })).toEqual(["Ubud", "Bali"]);
    expect(nameCandidates({ name: "Gili Islands" }, { name: "Lombok" })).toEqual([
      "Gili-Islands",
      "Gili-Trawangan",
      "Lombok",
    ]);
  });

  it("splits names with a part in brackets and stops at four", () => {
    expect(nameCandidates({ name: "Krabi (Ao Nang)" })).toEqual(["Krabi-Ao-Nang", "Ao-Nang", "Krabi"]);
    expect(nameCandidates({ name: "Koh A (Koh B)" }, { name: "Koh C" })).toHaveLength(4);
  });
});
