import { describe, expect, it } from "vitest";
import type { CountryCode } from "../types";
import { isPlausibleDrive } from "./speed";

const at = (kmh: number, from: CountryCode, to = from) =>
  isPlausibleDrive({ from: { countryCode: from }, to: { countryCode: to } }, { metres: kmh * 1000, seconds: 3600 });

describe("a plausible drive time", () => {
  it("is within the country's cap", () => {
    const caps = { TH: 85, MY: 85, SG: 85, VN: 65, KH: 65, ID: 55, PH: 55, LA: 55, MM: 55, TL: 55, BN: 55 };
    for (const [country, cap] of Object.entries(caps) as [CountryCode, number][]) {
      expect([at(cap, country), at(cap + 0.1, country)], country).toEqual([true, false]);
    }
  });

  it("is within the lower cap across a border, whichever way", () => {
    expect([at(55, "TH", "LA"), at(56, "TH", "LA"), at(56, "LA", "TH")]).toEqual([true, false, false]);
    expect([at(65, "TH", "KH"), at(66, "TH", "KH")]).toEqual([true, false]);
    expect(at(85, "MY", "SG")).toBe(true);
  });
});
