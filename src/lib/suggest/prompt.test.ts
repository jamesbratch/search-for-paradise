import { describe, expect, it } from "vitest";
import type { SuggestRequest } from "./options";
import { buildPrompt, responseSchema } from "./prompt";

const request: SuggestRequest = {
  countryCode: "TH", startDate: "2027-11-03", endDate: "2027-11-24", interests: ["beaches"], pace: "relaxed",
};
const candidates = [{ id: "area-ubud", name: "Ubud", region: "area within Bali", hotelCount: 5 }];

describe("buildPrompt", () => {
  const { instructions, prompt } = buildPrompt(request, 21, candidates, { min: 2, max: 3 });

  it("asks for names, and limits regions to where the stops are", () => {
    expect(instructions).toContain("also give placeName");
    expect(instructions).toContain("may only name regions, coasts, seas or islands that the option's stops are actually in");
    expect(instructions).toContain('never say "Gulf" for a route that only visits the Andaman coast');
  });

  it("sends only each place's id, name, region and hotels", () => {
    expect(JSON.parse(prompt).candidates).toEqual([
      { placeId: "area-ubud", name: "Ubud", region: "area within Bali", hotels: 5 },
    ]);
  });

  it("requires placeName in every stop", () => {
    const stop = responseSchema({ min: 2, max: 3 }).properties.options.items.properties.stops.items;
    expect(stop.required).toEqual(["placeId", "placeName", "nights"]);
  });

  it("asks for 3–4 distinct options, each with a theme, 2–3 chips and a why-this-fits line", () => {
    const schema = responseSchema({ min: 2, max: 3 }).properties.options;
    expect([schema.minItems, schema.maxItems]).toEqual([3, 4]);
    expect(schema.items.required).toEqual(["title", "chips", "summary", "stops"]);
    expect(instructions).toContain("Never mention the weather");
    expect([schema.items.properties.chips.minItems, schema.items.properties.chips.maxItems]).toEqual([2, 3]);
    expect(instructions).toContain("Give 3 or 4 distinct options");
    expect(instructions).toContain('"Island hopper"');
    expect(instructions).toContain("Never mention prices");
    expect(JSON.parse(prompt)).not.toHaveProperty("avoidRoutes");
  });

  it("sends the routes already shown as place ids, and asks for new ideas", () => {
    const again = buildPrompt(request, 21, candidates, { min: 2, max: 3 }, [["area-ubud", "x"]]);
    expect(JSON.parse(again.prompt).avoidRoutes).toEqual([["area-ubud", "x"]]);
    expect(again.instructions).toContain("never repeat one of those routes");
  });
});
