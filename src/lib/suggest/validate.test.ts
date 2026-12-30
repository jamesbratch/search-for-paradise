import { describe, expect, it } from "vitest";
import { hasPriceOrDuration, validateSuggestions } from "./validate";

const candidates = [
  { id: "a", name: "A" },
  { id: "b", name: "B" },
  { id: "c", name: "C" },
  { id: "d", name: "D" },
];
const check = (raw: unknown, nights = 10, list = candidates) =>
  validateSuggestions(raw, { candidates: list, nights });

const option = (stops: [string, number][], extra = {}) => ({
  title: "Beaches & diving",
  chips: ["Snorkelling", "Quiet beaches"],
  summary: "Sand and reefs for a diver who likes a slow pace.",
  stops: stops.map(([placeId, nights]) => ({ placeId, placeName: placeId.toUpperCase(), nights })),
  ...extra,
});

describe("validateSuggestions", () => {
  describe("regions that are never a stop", () => {
    const pickers = [{ id: "palawan", name: "Palawan", optionIds: ["a", "b"] }];
    const withPickers = (raw: unknown) => validateSuggestions(raw, { candidates, nights: 10, pickers });

    it("keeps a region named by id or name, marked to be shown as its picker", () => {
      const byId = withPickers({ options: [option([["c", 5], ["palawan", 5]])] });
      expect(byId.options[0].stops[1]).toMatchObject({ placeId: "palawan", picker: true });
      const byName = withPickers({
        options: [{ ...option([["c", 5]]), stops: [...option([["c", 5]]).stops, { placeId: "x", placeName: "Palawan", nights: 5 }] }],
      });
      expect(byName.options[0].stops[1]).toMatchObject({ placeId: "palawan", picker: true });
      expect(byName.corrections.map((c) => c.change)).toContain("stop palawan is a region: shown as a picker");
    });

    it("drops the region when the route already has one of its towns", () => {
      const { options, corrections } = withPickers({ options: [option([["a", 4], ["palawan", 2], ["c", 4]])] });
      expect(options[0].stops.map((s) => s.placeId)).toEqual(["a", "c"]);
      expect(corrections.map((c) => c.change)).toContain("dropped stop: palawan is the region of another stop");
    });

    it("marks ordinary stops as nothing special", () => {
      const { options } = withPickers({ options: [option([["a", 5], ["b", 5]])] });
      expect(options[0].stops.every((s) => !("picker" in s))).toBe(true);
    });
  });

  it("keeps a good option as it is", () => {
    const { options, corrections } = check({ options: [option([["a", 4], ["b", 5], ["c", 1]])] });
    const { stops, ...rest } = option([["a", 4], ["b", 5], ["c", 1]]);
    // The name is only for recovery; routes carry the id.
    expect(options).toEqual([{ ...rest, stops: stops.map(({ placeId, nights }) => ({ placeId, nights })) }]);
    expect(corrections).toEqual([]);
  });

  it("drops unknown and repeated places, then rescales the nights", () => {
    const { options, corrections } = check({
      options: [option([["a", 3], ["atlantis", 4], ["b", 3], ["a", 2]])],
    });
    expect(options[0].stops.map((s) => [s.placeId, s.nights])).toEqual([["a", 5], ["b", 5]]);
    expect(corrections.map((c) => c.change)).toEqual([
      'dropped stop: unknown placeId "atlantis"',
      "dropped stop: a repeated",
      "nights rescaled from [3,3] to [5,5]",
    ]);
  });

  it("recovers an unknown id when its name matches exactly one candidate", () => {
    const list = [
      { id: "agoda-17191", name: "Khao Lak" },
      { id: "koh-lanta", name: "Koh Lanta" },
      { id: "agoda-1", name: "San Jose" },
      { id: "agoda-2", name: "San José" },
    ];
    const stop = (placeId: string, placeName: string, nights: number) => ({ placeId, placeName, nights });
    const raw = {
      options: [{
        title: "T", summary: "",
        stops: [
          stop("khao-lak", "KHAO  lak", 4),
          stop("lanta", "Ko Lanta", 4),
          stop("san-jose", "San Jose", 2),
          stop("krabi", "Krabi", 1),
        ],
      }],
    };
    const { options, corrections } = check(raw, 10, list);
    expect(options[0].stops.map((s) => [s.placeId, s.nights])).toEqual([["agoda-17191", 5], ["koh-lanta", 5]]);
    expect(corrections.map((c) => c.change)).toEqual([
      'recovered stop: unknown placeId "khao-lak" matched by name to agoda-17191',
      'recovered stop: unknown placeId "lanta" matched by name to koh-lanta',
      'dropped stop: unknown placeId "san-jose", name matches 2 places',
      'dropped stop: unknown placeId "krabi"',
      "nights rescaled from [4,4] to [5,5]",
    ]);
  });

  it("never recovers by a name that only partly matches", () => {
    const raw = { options: [option([["a", 5], ["b", 5]])] };
    raw.options[0].stops[1] = { placeId: "x", placeName: "B Island", nights: 5 };
    expect(check(raw).options).toEqual([]);
  });

  it("keeps relative weights when rescaling, with at least one night each", () => {
    const stops = (raw: [string, number][], nights: number) =>
      check({ options: [option(raw)] }, nights).options[0].stops.map((s) => s.nights);
    expect(stops([["a", 2], ["b", 4], ["c", 6]], 6)).toEqual([1, 2, 3]);
    expect(stops([["a", 1], ["b", 20], ["c", 20]], 5)).toEqual([1, 2, 2]);
    expect(stops([["a", 0], ["b", 2.5], ["c", -1]], 9)).toEqual([2, 5, 2]);
  });

  it("drops options with fewer than 2 valid stops, and repeats", () => {
    const { options } = check({
      options: [
        option([["a", 5], ["nowhere", 5]]),
        option([["c", 5], ["d", 5]]),
        option([["c", 3], ["d", 7]], { title: "Same route" }),
      ],
    });
    expect(options.map((o) => o.stops.map((s) => s.placeId))).toEqual([["c", "d"]]);
  });

  it("drops options with fewer stops than the pace needs, counted after joining", () => {
    const { options, corrections } = validateSuggestions(
      { options: [option([["a", 4], ["b", 3], ["c", 3]]), option([["b", 4], ["c", 3], ["d", 3]])] },
      // "a" and "b" are one stay.
      { candidates, nights: 10, minStops: 3, tidy: (stops) => (stops.some((s) => s.placeId === "a") ? stops.filter((s) => s.placeId !== "b") : stops) },
    );
    expect(options.map((o) => o.stops.map((s) => s.placeId))).toEqual([["b", "c", "d"]]);
    expect(corrections).toContainEqual({ option: 1, change: "dropped option: 2 valid stops" });
  });

  it("drops options with over half the nights in one stop; half itself, or an odd night over, is fine", () => {
    const { options, corrections } = check({ options: [option([["a", 6], ["b", 2], ["c", 2]]), option([["b", 5], ["c", 3], ["d", 2]])] });
    expect(options.map((o) => o.stops.map((s) => s.nights))).toEqual([[5, 3, 2]]);
    expect(corrections).toEqual([{ option: 1, change: "dropped option: 6 of 10 nights in one stop" }]);
    expect(check({ options: [option([["a", 6], ["b", 5]])] }, 11).options).toHaveLength(1);
    expect(check({ options: [option([["a", 7], ["b", 4]])] }, 11).options).toEqual([]);
  });

  it("drops stops beyond the number of nights or six", () => {
    const { options } = check({ options: [option([["a", 1], ["b", 1], ["c", 1], ["d", 1]])] }, 3);
    expect(options[0].stops.map((s) => s.placeId)).toEqual(["a", "b", "c"]);
  });

  it("removes text that mentions prices or travel times", () => {
    const raw = option([["a", 5], ["b", 5]], {
      title: "Islands from $30 a night",
      summary: "Rooms around 1,500 THB.",
      chips: ["Under $50", "Diving"],
    });
    const { options, corrections } = check({ options: [raw] });
    expect(options[0]).toMatchObject({
      title: "A to B",
      chips: ["Diving"],
      summary: "",
    });
    expect(corrections.map((c) => c.change)).toContain("chip 1 removed: price or travel time");
  });

  it.each(["Dry, sunny days in January.", "Calm seas all month.", "Cool highlands.", "Great in the rainy season."])("removes what is said of the weather: %s", (summary) => {
    const { options, corrections } = check({ options: [{ ...option([["a", 5], ["b", 5]], { summary }), seasonNote: "January is dry." }] });
    expect(options[0].summary).toBe("");
    expect(JSON.stringify(options)).not.toMatch(/January|season/i);
    expect(corrections.map((c) => c.change)).toEqual(["summary removed: weather"]);
  });

  it("shortens text that is too long", () => {
    const { options } = check({ options: [option([["a", 5], ["b", 5]], { title: "word ".repeat(30) })] });
    expect(options[0].title.length).toBeLessThanOrEqual(30);
    expect(options[0].title.endsWith("…")).toBe(true);
  });

  it.each([
    ["nothing", null],
    ["no options", {}],
    ["options that are not routes", { options: ["x", 3, { stops: "a" }] }],
    ["only unknown places", { options: [option([["x", 5], ["y", 5]])] }],
  ])("returns no options for %s", (_, raw) => {
    expect(check(raw).options).toEqual([]);
  });

  it("keeps up to four options, and no more", () => {
    const routes: [string, number][][] = [
      [["a", 5], ["b", 5]], [["b", 5], ["c", 5]], [["c", 5], ["d", 5]], [["d", 5], ["a", 5]], [["a", 5], ["c", 5]],
    ];
    const { options, corrections } = check({ options: routes.map((r) => option(r)) });
    expect(options).toHaveLength(4);
    expect(corrections.map((c) => c.change)).toContain("kept the first 4 of 5 options");
  });

  it("keeps a theme name and 2–3 chips, clipped, without repeats", () => {
    const { options } = check({
      options: [
        option([["a", 5], ["b", 5]], { title: "Island hopper", chips: ["Snorkelling", "snorkelling", "Sunsets", "Food", "Night markets"] }),
      ],
    });
    expect(options[0].title).toBe("Island hopper");
    expect(options[0].chips).toEqual(["Snorkelling", "Sunsets", "Food"]);
    const long = check({ options: [option([["a", 5], ["b", 5]], { chips: ["A very long theme tag indeed", "Reefs"] })] });
    expect(long.options[0].chips[0].length).toBeLessThanOrEqual(20);
    const none = check({ options: [option([["a", 5], ["b", 5]], { chips: "nope" })] });
    expect(none.options[0].chips).toEqual([]);
  });

  it("drops an option with the same places as another, in any order", () => {
    const { options, corrections } = check({ options: [option([["a", 5], ["b", 5]]), option([["b", 5], ["a", 5]])] });
    expect(options).toHaveLength(1);
    expect(corrections.map((c) => c.change)).toContain("dropped option: same places as another");
  });

  describe("the order of the stops", () => {
    const backwards = (raw: unknown, nights = 10) =>
      validateSuggestions(raw, { candidates, nights, arrange: (ids) => (ids.includes("d") ? null : ids.toReversed()) });

    it("is changed with each stop's own nights, and text that told the old order goes", () => {
      const { options, corrections } = backwards({ options: [option([["a", 5], ["b", 4]], { title: "From A to B", summary: "Start in A, then rest in B." })] }, 9);
      expect(options[0]).toMatchObject({ title: "B to A", summary: "", stops: [{ placeId: "b", nights: 4 }, { placeId: "a", nights: 5 }] });
      expect(corrections.map((c) => c.change)).toContain("stops put in the shortest order");
    });

    it("drops only the option with a stop too far from the rest", () => {
      const { options, corrections } = backwards({ options: [option([["a", 5], ["d", 5]]), option([["b", 5], ["c", 5]])] });
      expect(options.map((o) => o.stops.map((s) => s.placeId))).toEqual([["c", "b"]]);
      expect(corrections).toContainEqual({ option: 1, change: "dropped option: a stop is too far from the rest" });
    });
  });

  it("drops an option the traveller has already seen (Show different ideas)", () => {
    const { options, corrections } = validateSuggestions(
      { options: [option([["b", 5], ["a", 5]]), option([["c", 5], ["d", 5]])] },
      { candidates, nights: 10, avoid: [["a", "b"]] },
    );
    expect(options.map((o) => o.stops.map((s) => s.placeId))).toEqual([["c", "d"]]);
    expect(corrections.map((c) => c.change)).toContain("dropped option: same places as one already shown");
  });
});

describe("hasPriceOrDuration", () => {
  it.each([
    "From $40", "£25 a night", "Rooms from €30", "฿900", "₱1500 tours", "Rp 200.000",
    "500,000 VND", "1200 THB", "PHP 2000", "IDR 1m", "USD 30", "3h ferry", "2 hrs away",
    "a 90-minute ride", "45 min", "two hours by speedboat", "half an hour away",
    "1 day by bus", "two days by ferry",
  ])("rejects %s", (text) => {
    expect(hasPriceOrDuration(text)).toBe(true);
  });

  it.each([
    "Spend 3 nights diving", "Great for 5 days of beaches", "Phi Phi has two viewpoints",
    "Hike Mount Batur at dawn", "Philippine food", "Thai cooking classes", "Ho Chi Minh City",
    "Top 10 reefs", "Dry season with calm seas",
  ])("accepts %s", (text) => {
    expect(hasPriceOrDuration(text)).toBe(false);
  });
});
