import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDuration, parsePrice, parseTimetable, plainText, safeTwelveGoLink } from "./parse";
import { boatsFirst, formatDurationRange, formatMinutes, formatPriceRange, formatPriceSummary, modeLine, timetableModes, type TransportType } from "./types";

const timetableSummary = (...args: Parameters<typeof timetableModes>) => timetableModes(...args).map(modeLine);

const SAMPLE = readFileSync(new URL("./fixtures/timetable-sample.html", import.meta.url), "utf8");

describe("parseTimetable", () => {
  const wanted = { fromSlugs: ["sunny-bay"], toSlugs: ["palm-island"] };
  const timetable = parseTimetable(SAMPLE, wanted)!;

  it("reads every route, with the one asked for first", () => {
    expect(timetable.routes.map((r) => r.name)).toEqual([
      "Sunny Bay - Palm Island",
      "Harbour Town - Palm Island",
      "Bad Link Port - Palm Island",
    ]);
  });

  it("keeps 12Go's order when no route is asked for", () => {
    expect(parseTimetable(SAMPLE)!.routes[0].name).toBe("Harbour Town - Palm Island");
  });

  it("gives null when no route matches the one asked for", () => {
    expect(parseTimetable(SAMPLE, { fromSlugs: ["sunny-bay"], toSlugs: ["other-town"] })).toBeNull();
    // A route with an unsafe link can never match.
    expect(parseTimetable(SAMPLE, { fromSlugs: ["bad-link-port"], toSlugs: ["palm-island"] })).toBeNull();
  });

  it("finds the wanted route anywhere on the page, by slug or by a spelling test", async () => {
    const { timetablePage } = await import("./fixtures/page");
    const many = ["a", "b", "c", "d", "e", "f", "g"].map((to) => timetablePage("koh-samui", `koh-${to}`)).join("");
    const page = many + timetablePage("koh-samui", "koh-phangan");
    const found = parseTimetable(page, {
      fromSlugs: ["koh-samui"],
      toSlugs: ["koh-pha-ngan"],
      toMatches: (slug) => slug === "koh-phangan",
    })!;
    expect(found.routes[0].link).toContain("/travel/koh-samui/koh-phangan");
    expect(found.routes).toHaveLength(5);
    expect(parseTimetable(page, { fromSlugs: ["koh-samui"], toSlugs: ["koh-pha-ngan"] })).toBeNull();
  });

  it("reads types, prices, durations and departures by class", () => {
    const [ferry, flight, taxi] = timetable.routes[0].rows;
    expect(ferry).toEqual({
      type: "ferry",
      priceUsd: { min: 12.4, max: 1050.75 },
      durationMinutes: { min: 45, max: 1565 },
      classes: [
        // Impossible times are dropped; the return trip (one2go-left) is left out, and so
        // is a class whose name hides escaped markup.
        { name: "Speedboat & Van", departures: ["06:30", "07:05", "14:00"] },
      ],
    });
    expect(flight.type).toBe("flight");
    expect(flight.priceUsd).toBeNull(); // not in US dollars
    expect(taxi).toMatchObject({ type: "taxi", durationMinutes: { min: 180, max: 180 } });
  });

  it("only keeps https links on 12Go, with our affiliate id", () => {
    const [sunny, harbour, bad] = timetable.routes;
    expect(sunny.link).toBe(
      "https://12go.asia/en/travel/sunny-bay/palm-island?z=17995494&curr=USD",
    );
    expect(harbour.link).toBe(
      "https://12go.asia/en/travel/harbour-town/palm-island?z=17995494&curr=USD",
    );
    expect(bad.link).toBeNull();
  });

  it("never passes markup through", () => {
    expect(JSON.stringify(timetable)).not.toMatch(/[<>]|script|onerror|javascript/i);
  });

  it("returns null for anything it cannot read", () => {
    expect(parseTimetable("")).toBeNull();
    expect(parseTimetable("<html><body>Something else entirely</body></html>")).toBeNull();
    expect(parseTimetable("Province 'x' not found")).toBeNull();
    expect(
      parseTimetable('<div class="one2go-route-container"><div class="one2go-route-header"></div></div>'),
    ).toBeNull();
  });
});

describe("safeTwelveGoLink", () => {
  it("accepts https links on 12go.asia and 12go.com and sets our affiliate id", () => {
    expect(safeTwelveGoLink("https://12go.com/en/travel/a/b?z=999")).toBe(
      "https://12go.com/en/travel/a/b?z=17995494",
    );
    expect(safeTwelveGoLink("https://12go.asia/en/travel/a/b")).toBe(
      "https://12go.asia/en/travel/a/b?z=17995494",
    );
  });

  it("refuses other schemes, hosts and tricks", () => {
    for (const href of [
      "http://12go.asia/en/travel/a/b",
      "javascript:alert(1)",
      "https://12go.asia.evil.example/en/travel/a/b",
      "https://evil.example/?u=https://12go.asia",
      "https://user:pass@12go.asia/en/travel/a/b",
      "https://12go.asia:8443/en/travel/a/b",
      "//12go.asia/en/travel/a/b",
      "",
      null,
    ]) {
      expect(safeTwelveGoLink(href)).toBeNull();
    }
  });
});

describe("parsing pieces", () => {
  it("reads prices in US dollars only", () => {
    expect(parsePrice("$ 13.14–56.95")).toEqual({ min: 13.14, max: 56.95 });
    expect(parsePrice("$ 1,411.06")).toEqual({ min: 1411.06, max: 1411.06 });
    expect(parsePrice("฿ 500")).toBeNull();
    expect(parsePrice("free")).toBeNull();
  });

  it("reads durations", () => {
    expect(parseDuration("50m – 4h 15m")).toEqual({ min: 50, max: 255 });
    expect(parseDuration("1h 10m – 1days 20m")).toEqual({ min: 70, max: 1460 });
    expect(parseDuration("8h –")).toEqual({ min: 480, max: 480 });
    expect(parseDuration("soon")).toBeNull();
  });

  it("decodes entities to plain text", () => {
    expect(plainText("A&nbsp;&amp;&#32;B &lt;b&gt;x&lt;/b&gt;")).toBe("A & B x");
  });
});

describe("formatting", () => {
  it("formats durations and prices", () => {
    expect(formatMinutes(50)).toBe("50 min");
    expect(formatMinutes(240)).toBe("4 h");
    expect(formatMinutes(255)).toBe("4 h 15");
    expect(formatMinutes(65)).toBe("1 h 05");
    expect(formatMinutes(1440)).toBe("1 day");
    expect(formatMinutes(1460)).toBe("1 day 20 min");
    expect(formatMinutes(2 * 1440 + 185)).toBe("2 days 3 h 5 min");
    expect(formatDurationRange({ min: 50, max: 255 })).toBe("50 min–4 h 15");
    expect(formatPriceRange({ min: 13.14, max: 56.95 })).toBe("US$13–57");
    expect(formatPriceRange({ min: 20, max: 20 })).toBe("US$20");
    expect(formatPriceRange({ min: 12, max: 1050.2 })).toBe("US$12–1,051");
  });

  it("shortens a wide price range on the summary lines to its lowest", () => {
    expect(formatPriceSummary({ min: 12.7, max: 1051 })).toBe("from US$12");
    expect(formatPriceSummary({ min: 20, max: 60 })).toBe("US$20–60");
    expect(formatPriceSummary({ min: 1200, max: 5000 })).toBe("from US$1,200");
  });

  it("summarises one kind of transport with its times", () => {
    const one = parseTimetable(SAMPLE)!; // Harbour Town first: a van only
    expect(timetableSummary(one)).toEqual(["🚐 Van · US$20 · 2 h"]);
  });

  it("gives each kind of transport its own ranges", () => {
    const several = parseTimetable(SAMPLE, { fromSlugs: ["sunny-bay"], toSlugs: ["palm-island"] })!;
    expect(timetableSummary(several)).toEqual([
      "⛴ Ferry · from US$12 · 45 min–1 day 2 h 5 min",
      "✈ Flight · 1 h 05", // its price was not in US dollars
      "🚕 Taxi · US$300–450 · 3 h",
    ]);
  });

  it("does not mix ranges across kinds of transport", () => {
    const row = (type: "ferry" | "bus", min: number, max: number) => ({
      type,
      priceUsd: { min, max },
      durationMinutes: { min: min * 10, max: max * 10 },
      classes: [],
    });
    const timetable = {
      routes: [{ name: "A - B", link: null, rows: [row("ferry", 10, 20), row("bus", 5, 8), row("ferry", 15, 30)] }],
    };
    expect(timetableSummary(timetable)).toEqual([
      "⛴ Ferry · US$10–30 · 1 h 40–5 h",
      "🚌 Bus · US$5–8 · 50 min–1 h 20",
    ]);
  });

  it("lists boats first when a route has boats and road transport", () => {
    const row = (type: TransportType, min = 10) => ({
      type,
      priceUsd: { min, max: min },
      durationMinutes: null,
      classes: [],
    });
    const types = (...order: TransportType[]) => boatsFirst(order.map((t) => row(t))).map((r) => r.type);
    expect(types("taxi", "van", "ferry")).toEqual(["ferry", "taxi", "van"]);
    expect(types("flight", "bus", "ferry", "train")).toEqual(["ferry", "flight", "bus", "train"]);
    // Without both, 12Go's own order stays.
    expect(types("taxi", "van")).toEqual(["taxi", "van"]);
    expect(types("flight", "ferry")).toEqual(["flight", "ferry"]);
    // Several boat rows keep their order, and the timetable itself is not changed.
    const rows = [row("van"), row("ferry", 30), row("ferry", 20)];
    expect(boatsFirst(rows).map((r) => r.priceUsd?.min)).toEqual([30, 20, 10]);
    expect(rows[0].type).toBe("van");
    expect(timetableSummary({ routes: [{ name: "A - B", link: null, rows }] })).toEqual([
      "⛴ Ferry · US$20–30",
      "🚐 Van · US$10",
    ]);
  });
});
