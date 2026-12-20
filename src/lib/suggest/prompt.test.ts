import { describe, expect, it } from "vitest";
import type { SuggestRequest } from "./options";
import { buildPrompt, responseSchema } from "./prompt";

const request: SuggestRequest = {
  countryCode: "TH", startDate: "2027-11-03", endDate: "2027-11-24", interests: ["beaches"], pace: "relaxed",
};
const candidates = [{ id: "area-ubud", name: "Ubud", region: "area within Bali", hotelCount: 5, parentId: "agoda-17193" }];

describe("buildPrompt", () => {
  const { instructions, prompt } = buildPrompt(request, 21, candidates, { min: 2, max: 3 });

  it("asks for names, and limits regions to where the stops are", () => {
    expect(instructions).toContain("also give placeName");
    expect(instructions).toContain("may only name regions, coasts, seas or islands that the option's stops are actually in");
    expect(instructions).toContain('never say "Gulf" for a route that only visits the Andaman coast');
  });

  it("never sends the parent id", () => {
    expect(JSON.parse(prompt).candidates).toEqual([
      { placeId: "area-ubud", name: "Ubud", region: "area within Bali", hotels: 5 },
    ]);
  });

  it("requires placeName in every stop", () => {
    const stop = responseSchema({ min: 2, max: 3 }).properties.options.items.properties.stops.items;
    expect(stop.required).toEqual(["placeId", "placeName", "nights", "reason"]);
  });
});
