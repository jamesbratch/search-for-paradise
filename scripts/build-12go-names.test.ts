import { describe, expect, it, vi } from "vitest";
import {
  describeError,
  distanceKm,
  harvestAll,
  harvestSources,
  HEAVY_PAUSE_MS,
  isHeavyPage,
  MAX_HEAVY_IN_A_ROW,
  nearestNeighbours,
  isFresh,
  PAUSE_MS,
  placesToResolve,
  resolveAll,
  travellerPlacesToResolve,
  withSeeds,
} from "./build-12go-names.mjs";

const TODAY = Date.parse("2026-12-21T12:00:00Z");

const data = {
  destinations: [{ id: "koh-lanta", name: "Koh Lanta", countryCode: "TH", agodaCityId: 1 }],
  areas: [{ id: "area-ubud", name: "Ubud", countryCode: "ID", parentAgodaCityId: 3 }],
  agodaPlaces: [
    { id: "agoda-1", name: "Ko Lanta", countryCode: "TH", agodaCityId: 1, hotelCount: 999 },
    { id: "agoda-2", name: "Ko Tao", countryCode: "TH", agodaCityId: 2, hotelCount: 50 },
    { id: "agoda-3", name: "Bali", countryCode: "ID", agodaCityId: 3, hotelCount: 900 },
  ],
};

const page = (slug: string) => `<a href="https://12go.asia/en/travel/${slug}/x?z=17995494">x</a>`;

/** name → response; anything else is "not found". */
function fakeService(pages: Record<string, () => Response>) {
  const urls: string[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    const name = /\/timetable\/[A-Z]{2}\/([^?]+)/.exec(url)![1];
    return pages[name]?.() ?? new Response(`Province '${name.toLowerCase()}' not found`, { status: 404 });
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, urls };
}

const quiet = () => {};

describe("travellerPlacesToResolve (--traveller)", () => {
  const traveller = { about: "text", fullGuides: ["koh-lanta"], areas: ["area-ubud"], popular: ["agoda-2", "agoda-3", "agoda-gone"], featured: ["agoda-2"] };
  const withAreaHotels = { ...data, areas: [{ ...data.areas[0], hotelCount: 400 }] };

  it("lists guides, areas and the file's places once each, never-tried first, biggest first", () => {
    const { places, unknown } = travellerPlacesToResolve({ ...withAreaHotels, traveller }, new Set(["agoda-3", "koh-lanta"]));
    // Never tried: Ubud (400 hotels), Ko Tao (50). Tried: Koh Lanta (999, its city's count), Bali (900).
    expect(places.map((p) => p.id)).toEqual(["area-ubud", "agoda-2", "koh-lanta", "agoda-3"]);
    expect(places.find((p) => p.id === "agoda-2")).toEqual({ id: "agoda-2", name: "Koh Tao", countryCode: "TH" });
    expect(unknown).toEqual(["agoda-gone"]);
  });

  it("is asked with the same gentle rules: 30 s pauses, stops on a block, saves after every place", async () => {
    // Ubud, then Koh Tao (blocked), then Koh Lanta and Bali, which must never be asked.
    const { places } = travellerPlacesToResolve({ ...withAreaHotels, traveller }, new Set(["agoda-3", "koh-lanta"]));
    const { fetchFn, urls } = fakeService({
      Ubud: () => new Response(page("ubud")),
      "Koh-Tao": () => new Response("blocked", { status: 403 }),
    });
    const pause = vi.fn<(ms: number) => Promise<void>>(async () => {});
    const onSave = vi.fn(async () => {});
    const result = await resolveAll({ places, byId: new Map(), now: () => TODAY, fetchFn, pause, onSave, log: quiet });
    expect(result.blocked).not.toBeNull();
    expect(onSave).toHaveBeenCalledTimes(1); // after Ubud, before the block
    expect(pause.mock.calls.every(([ms]) => ms === PAUSE_MS)).toBe(true);
    expect(urls.some((u) => u.includes("Koh-Lanta"))).toBe(false); // nothing after the block
  });
});

describe("placesToResolve", () => {
  it("lists guides, areas, then Agoda places by size, without guide cities", () => {
    const places = placesToResolve(data);
    expect(places.map((p) => p.id)).toEqual(["koh-lanta", "area-ubud", "agoda-3", "agoda-2"]);
    expect(places[1]).not.toHaveProperty("parent");
    expect(places[3].name).toBe("Koh Tao"); // shown as Koh, as in the app
  });

  it("limits the Agoda places with `first`", () => {
    expect(placesToResolve(data, 1).map((p) => p.id)).toEqual(["koh-lanta", "area-ubud", "agoda-3"]);
  });
});

describe("withSeeds", () => {
  it("adds the twelve seeds without replacing what the file has", () => {
    const byId = withSeeds([{ placeId: "phuket", timetableName: "X", slug: "x", verifiedAt: "2026-12-01", status: "ok" }], "2026-12-21");
    expect(byId.size).toBe(12);
    expect(byId.get("phuket")?.slug).toBe("x");
    expect(byId.get("krabi-ao-nang")).toMatchObject({ slug: "ao-nang", source: "seed", verifiedAt: "2026-12-21" });
  });
});

describe("resolveAll", () => {
  const places = placesToResolve(data);

  it("resolves each place, pausing 30 s between requests, and saves after each", async () => {
    const { fetchFn, urls } = fakeService({
      "Ko-Lanta": () => new Response(page("koh-lanta")),
      Bali: () => new Response(page("bali")),
    });
    const pause = vi.fn(async () => {});
    const onSave = vi.fn(async () => {});
    const byId = new Map();
    const { counts, blocked } = await resolveAll({ places, byId, fetchFn, pause, onSave, now: () => TODAY, log: quiet });

    expect(blocked).toBeNull();
    expect(byId.get("koh-lanta")).toMatchObject({ status: "ok", timetableName: "Ko-Lanta", slug: "koh-lanta" });
    // Ubud is never given Bali's slug: a slug is never a parent island's.
    expect(byId.get("area-ubud")).toMatchObject({ status: "not_found", slug: null });
    expect(urls.some((u) => u.endsWith("/ID/Bali") || u.includes("/ID/Bali?"))).toBe(true); // Bali itself
    expect(byId.get("agoda-3")).toMatchObject({ status: "ok", slug: "bali" });
    expect(byId.get("agoda-2")).toMatchObject({ status: "not_found", slug: null });
    expect(counts).toMatchObject({ ok: 2, not_found: 2, error: 0 });
    // Every request but the first waits 30 seconds.
    expect(pause).toHaveBeenCalledTimes(urls.length - 1);
    expect(pause).toHaveBeenCalledWith(30_000);
    expect(PAUSE_MS).toBe(30_000);
    expect(onSave).toHaveBeenCalledTimes(4);
    // At most three names per place: Koh Tao tried Koh-Tao, Ko-Tao, and nothing more.
    expect(urls.filter((u) => u.includes("Tao"))).toHaveLength(2);
  });

  it("carries on where it left off: fresh entries are skipped, old ones checked again", async () => {
    const { fetchFn, urls } = fakeService({ Bali: () => new Response(page("bali")) });
    const byId = new Map([
      ["koh-lanta", { placeId: "koh-lanta", verifiedAt: "2026-12-20", status: "ok" }],
      ["area-ubud", { placeId: "area-ubud", verifiedAt: "2026-10-01", status: "ok" }],
    ]);
    const { counts } = await resolveAll({ places, byId, fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    expect(counts.skipped).toBe(1);
    expect(urls.some((u) => u.includes("Lanta"))).toBe(false);
    expect(urls[0]).toContain("/ID/Ubud");
    expect(isFresh(byId.get("area-ubud"), TODAY)).toBe(true);
  });

  it("stops at the first block and keeps what it had", async () => {
    const { fetchFn, urls } = fakeService({
      "Koh-Lanta": () => new Response("", { status: 429 }),
    });
    const onSave = vi.fn(async () => {});
    const result = await resolveAll({ places, byId: new Map(), fetchFn, pause: async () => {}, onSave, now: () => TODAY, log: quiet });
    expect(result.blocked).toBe("HTTP 429");
    expect(urls).toHaveLength(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("counts errors and leaves those places for the next run", async () => {
    const { fetchFn } = fakeService({ "Koh-Lanta": () => new Response("oops", { status: 500 }) });
    const byId = new Map();
    const { counts } = await resolveAll({ places: places.slice(0, 1), byId, fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    expect(counts.error).toBe(1);
    expect(byId.has("koh-lanta")).toBe(false);
  });

  it("logs the HTTP status of every error", async () => {
    const { fetchFn } = fakeService({ "Koh-Lanta": () => new Response("busy", { status: 503 }) });
    const lines: string[] = [];
    await resolveAll({ places: places.slice(0, 1), byId: new Map(), fetchFn, pause: async () => {}, now: () => TODAY, log: (l: string) => lines.push(l) });
    expect(lines[0]).toContain("error (http, HTTP 503)");
    expect(describeError({ reason: "timeout", httpStatus: null })).toBe("timeout, no HTTP status");
    expect(describeError({ reason: "network", httpStatus: null, detail: "ECONNRESET" })).toBe(
      "network ECONNRESET, no HTTP status",
    );
  });

  it("stops after three errors in a row", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: `Place ${i}`, countryCode: "TH" }));
    const { fetchFn, urls } = fakeService({
      "Place-0": () => new Response("busy", { status: 502 }),
      "Place-1": () => new Response("busy", { status: 502 }),
      "Place-2": () => new Response("busy", { status: 502 }),
      "Place-3": () => new Response(page("place-3")),
    });
    const result = await resolveAll({ places: many, byId: new Map(), fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    expect(result.tooManyErrors).toBe(true);
    expect(result.counts.error).toBe(3);
    expect(urls).toHaveLength(3);
  });

  it("starts the count again after a success", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: `Place ${i}`, countryCode: "TH" }));
    const bad = () => new Response("busy", { status: 502 });
    const { fetchFn } = fakeService({
      "Place-0": bad,
      "Place-1": bad,
      "Place-2": () => new Response(page("place-2")),
      "Place-3": bad,
      "Place-4": bad,
    });
    const result = await resolveAll({ places: many, byId: new Map(), fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    expect(result.tooManyErrors).toBe(false);
    expect(result.counts).toMatchObject({ ok: 1, error: 4 });
  });

  it("never looks up a reviewed entry again", () => {
    expect(isFresh({ verifiedAt: "2025-01-01", source: "reviewed" }, TODAY)).toBe(true);
    expect(isFresh({ verifiedAt: "2025-01-01", source: "seed" }, TODAY)).toBe(false);
  });
});

/** A page of all routes from `from`, with 12Go's names in each header link. */
const routesPage = (from: [string, string], tos: [string, string][]) =>
  tos
    .map(
      ([slug, name]) => `<div class="one2go-route-container"><div class="one2go-route-header">
  <a target="_blank" href="https://12go.asia/en/travel/${from[0]}/${slug}?z=17995494&curr=USD">${from[1]} - ${name}</a>
  <a class="one2go-buy-button" target="_blank" href="https://12go.asia/en/travel/${from[0]}/${slug}?z=17995494&curr=USD">More info / Tickets</a>
</div></div>`,
    )
    .join("\n");

describe("--harvest", () => {
  const places = [
    { id: "samui", name: "Koh Samui", countryCode: "TH" },
    { id: "phangan", name: "Koh Pha-ngan", countryCode: "TH" },
    { id: "tao", name: "Ko Tao", countryCode: "TH" },
    { id: "jum", name: "Koh Jum / Koh Pu (Krabi)", countryCode: "TH" },
    { id: "lanta", name: "Koh Lanta", countryCode: "TH" },
    { id: "bangkok", name: "Bangkok", countryCode: "TH" },
    { id: "reviewed", name: "Surat Thani", countryCode: "TH" },
  ];
  type Entry = {
    placeId: string;
    timetableName: string | null;
    slug: string | null;
    verifiedAt: string;
    status: "ok" | "not_found";
    source?: string;
  };
  const entry = (placeId: string, timetableName: string | null, slug: string | null, extra: Partial<Entry> = {}): Entry => ({
    placeId,
    timetableName,
    slug,
    verifiedAt: "2026-12-21",
    status: "ok",
    ...extra,
  });
  const SIZES = new Map([
    ["lanta", { countryCode: "TH", lat: 0, lng: 0, hotels: 700 }],
    ["samui", { countryCode: "TH", lat: 0, lng: 0, hotels: 1500 }],
    ["bangkok", { countryCode: "TH", lat: 0, lng: 0, hotels: 9000 }],
  ]);
  const SAMUI_PAGE = routesPage(["koh-samui", "Koh Samui"], [
    ["koh-phangan", "Koh Phangan"],
    ["koh-tao", "Koh Tao"],
    ["krabi", "Krabi"],
    ["bangkok", "Bangkok"],
    ["surat-thani", "Surat Thani"],
    ["nowhere", "Nowhere"],
  ]);

  it("orders smaller places first and the hubs last, each page once", () => {
    const byId = new Map([
      ["lanta", entry("lanta", "Koh-Lanta", "koh-lanta")],
      ["samui", entry("samui", "Koh-Samui", "koh-samui")],
      ["bangkok", entry("bangkok", "Bangkok", "bangkok")],
      ["tao", entry("tao", null, null, { status: "not_found" })],
    ]);
    expect(harvestSources(byId, places, SIZES).map((s) => [s.id, s.hub])).toEqual([
      ["lanta", false],
      ["samui", true],
      ["bangkok", true],
    ]);
  });

  it("learns destinations the route link confirms, never a bracket's province, a reviewed entry or a fresh slug", async () => {
    const byId = new Map<string, Entry>([
      ["samui", entry("samui", "Koh-Samui", "koh-samui")],
      ["bangkok", entry("bangkok", "Bangkok", "bangkok", { verifiedAt: "2026-12-20" })],
      ["tao", entry("tao", null, null, { status: "not_found" })],
      ["reviewed", entry("reviewed", "Surat-Thani", null, { source: "reviewed" })],
    ]);
    const { fetchFn, urls } = fakeService({ "Koh-Samui": () => new Response(SAMUI_PAGE) });
    const pause = vi.fn(async () => {});
    const onSave = vi.fn(async () => {});
    const result = await harvestAll({
      sources: harvestSources(new Map([["samui", byId.get("samui")!]]), places),
      byId,
      places,
      fetchFn,
      pause,
      onSave,
      now: () => TODAY,
      log: quiet,
    });
    expect(urls).toEqual(["https://12go.asia/en/timetable/TH/Koh-Samui?embedded&css=yes&z=17995494&lang=en&currency=USD"]);
    expect(result.perHub[0]).toMatchObject({ routes: 6, known: 1 });
    expect(result.perHub[0].learned.map((m: { placeId: string }) => m.placeId).sort()).toEqual(["phangan", "tao"]);
    expect(byId.get("phangan")).toEqual({
      placeId: "phangan",
      timetableName: "Koh-Phangan",
      slug: "koh-phangan",
      verifiedAt: "2026-12-21",
      status: "ok",
      source: "timetable",
    });
    // "not found" is replaced: the route link shows 12Go has it.
    expect(byId.get("tao")).toMatchObject({ slug: "koh-tao", timetableName: "Koh-Tao", status: "ok" });
    expect(byId.has("jum")).toBe(false);
    expect(byId.get("reviewed")).toMatchObject({ slug: null, source: "reviewed" });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
  });

  it("pauses 30 s between pages, stops at a block and asks nothing more", async () => {
    const byId = new Map<string, Entry>([
      ["samui", entry("samui", "Koh-Samui", "koh-samui")],
      ["bangkok", entry("bangkok", "Bangkok", "bangkok")],
      ["lanta", entry("lanta", "Koh-Lanta", "koh-lanta")],
    ]);
    const { fetchFn, urls } = fakeService({
      "Koh-Lanta": () => new Response(routesPage(["koh-lanta", "Koh Lanta"], [["koh-samui", "Koh Samui"]])),
      "Koh-Samui": () => new Response("Forbidden", { status: 403 }),
    });
    const pause = vi.fn(async () => {});
    const result = await harvestAll({ sources: harvestSources(byId, places, SIZES), byId, places, fetchFn, pause, now: () => TODAY, log: quiet });
    expect(result.blocked).toBe("HTTP 403");
    expect(urls.map((u) => /TH\/([^?]+)/.exec(u)![1])).toEqual(["Koh-Lanta", "Koh-Samui"]); // never Bangkok
    expect(pause).toHaveBeenCalledWith(PAUSE_MS);
    expect(PAUSE_MS).toBe(30_000);
  });

  it("skips a page too big for 12Go (504 or timeout) for 7 days, waits 60 s and carries on", async () => {
    const byId = new Map<string, Entry>([
      ["lanta", entry("lanta", "Koh-Lanta", "koh-lanta")],
      ["samui", entry("samui", "Koh-Samui", "koh-samui")],
      ["bangkok", entry("bangkok", "Bangkok", "bangkok")],
    ]);
    const { fetchFn, urls } = fakeService({
      "Koh-Lanta": () => new Response("Gateway Timeout", { status: 504 }),
      "Koh-Samui": () => new Response(SAMUI_PAGE),
      Bangkok: () => new Response("Gateway Timeout", { status: 504 }),
    });
    const pause = vi.fn(async (ms: number) => void ms);
    const skips = new Map<string, string>([["TH/Old", "2026-12-01"]]);
    const onSkips = vi.fn(async () => {});
    const onSave = vi.fn(async () => {});
    const result = await harvestAll({
      sources: harvestSources(byId, places, SIZES),
      byId,
      places,
      skips,
      fetchFn,
      pause,
      onSkips,
      onSave,
      now: () => TODAY,
      log: quiet,
    });
    expect(urls).toHaveLength(3);
    expect(result.heavy.map((s: { id: string }) => s.id)).toEqual(["lanta", "bangkok"]); // Lanta, Samui, then Bangkok
    expect(skips.get("TH/Koh-Lanta")).toBe("2026-12-28");
    expect(skips.get("TH/Bangkok")).toBe("2026-12-28");
    expect(onSkips).toHaveBeenCalledTimes(2);
    // 60 s after the heavy page, 30 s after the good one.
    expect(pause.mock.calls.map(([ms]) => ms)).toEqual([HEAVY_PAUSE_MS, PAUSE_MS]);
    expect(HEAVY_PAUSE_MS).toBe(60_000);
    expect(result).toMatchObject({ blocked: null, tooManyErrors: false, tooManyHeavy: false });
    expect(onSave).toHaveBeenCalledTimes(1); // after Koh Samui's page

    // The next run does not ask for the skipped pages again.
    const again = fakeService({ "Koh-Samui": () => new Response(SAMUI_PAGE) });
    await harvestAll({ sources: harvestSources(byId, places, SIZES), byId, places, skips, fetchFn: again.fetchFn, pause, now: () => TODAY, log: quiet });
    const asked = again.urls.map((u) => /TH\/([^?]+)/.exec(u)![1]);
    expect(asked).toContain("Koh-Samui");
    expect(asked).not.toContain("Koh-Lanta");
    expect(asked).not.toContain("Bangkok");
  });

  it("does not count heavy pages toward the 3-errors stop, but stops after 5 in a row", async () => {
    const names = ["A", "B", "C", "D", "E", "F", "G"];
    const many = names.map((n) => ({ id: n, name: n, countryCode: "TH" }));
    const byId = new Map<string, Entry>(names.map((n) => [n, entry(n, n, n.toLowerCase())]));
    const { fetchFn, urls } = fakeService(Object.fromEntries(names.map((n) => [n, () => new Response("", { status: 504 })])));
    const result = await harvestAll({
      sources: harvestSources(byId, many),
      byId,
      places: many,
      fetchFn,
      pause: async () => {},
      now: () => TODAY,
      log: quiet,
    });
    expect(urls).toHaveLength(MAX_HEAVY_IN_A_ROW);
    expect(MAX_HEAVY_IN_A_ROW).toBe(5);
    expect(result).toMatchObject({ tooManyHeavy: true, tooManyErrors: false });
  });

  it("treats a timeout as a page too big", () => {
    expect(isHeavyPage({ status: "error", reason: "timeout", httpStatus: null })).toBe(true);
    expect(isHeavyPage({ status: "error", reason: "http", httpStatus: 504 })).toBe(true);
    expect(isHeavyPage({ status: "error", reason: "http", httpStatus: 500 })).toBe(false);
  });

  it("dry run: reads saved pages only, no requests", async () => {
    const byId = new Map<string, Entry>([["samui", entry("samui", "Koh-Samui", "koh-samui")]]);
    const fetchFn = vi.fn();
    const result = await harvestAll({
      sources: harvestSources(byId, places),
      byId,
      places,
      fetchFn: fetchFn as unknown as typeof fetch,
      readCached: async () => SAMUI_PAGE,
      now: () => TODAY,
      log: quiet,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result.requests).toBe(0);
    expect(result.perHub[0].learned.map((m: { placeId: string }) => m.placeId).sort()).toEqual(["bangkok", "phangan", "reviewed", "tao"]);
  });

  it("skips a page whose routes start from another place", async () => {
    const byId = new Map<string, Entry>([["samui", entry("samui", "Koh-Samui", "koh-samui")]]);
    const result = await harvestAll({
      sources: harvestSources(byId, places),
      byId,
      places,
      readCached: async () => routesPage(["surat-thani", "Surat Thani"], [["koh-phangan", "Koh Phangan"]]),
      now: () => TODAY,
      log: quiet,
    });
    expect(result.perHub).toEqual([]);
    expect(byId.has("phangan")).toBe(false);
  });
});

describe("pair lookups (--traveller)", () => {
  // In a straight line, Hua Hin is 145 km from Bangkok, 167 km from Kanchanaburi and
  // over 500 km from Phuket.
  const facts = new Map([
    ["huahin", { countryCode: "TH", lat: 12.5684, lng: 99.9577, hotels: 900 }],
    ["bangkok", { countryCode: "TH", lat: 13.7563, lng: 100.5018, hotels: 9000 }],
    ["kanchanaburi", { countryCode: "TH", lat: 14.0228, lng: 99.5328, hotels: 300 }],
    ["phuket", { countryCode: "TH", lat: 7.8881, lng: 98.3975, hotels: 5000 }],
    ["siemreap", { countryCode: "KH", lat: 13.3633, lng: 103.856, hotels: 800 }],
    ["lonely", { countryCode: "TH", lat: 20.4, lng: 104.9, hotels: 10 }],
  ]);
  const ok = (placeId: string, timetableName: string, slug: string) => ({
    placeId,
    timetableName,
    slug,
    verifiedAt: "2026-12-21",
    status: "ok" as const,
  });
  const known = [ok("bangkok", "Bangkok", "bangkok"), ok("phuket", "Phuket", "phuket"), ok("siemreap", "Siem-Reap", "siem-reap")];
  const HUA_HIN = { id: "huahin", name: "Hua Hin / Cha-am", countryCode: "TH" };

  it("finds the nearest places with a confirmed slug, same country, within 300 km", () => {
    expect(Math.round(distanceKm(facts.get("huahin")!, facts.get("bangkok")!))).toBe(145);
    expect(nearestNeighbours("huahin", known, facts).map((n) => n.id)).toEqual(["bangkok"]);
    const withKanchanaburi = [...known, ok("kanchanaburi", "Kanchanaburi", "kanchanaburi")];
    expect(nearestNeighbours("huahin", withKanchanaburi, facts).map((n) => n.id)).toEqual(["bangkok", "kanchanaburi"]);
    expect(nearestNeighbours("lonely", known, facts)).toEqual([]);
  });

  it("asks single routes from a neighbour, moves past an unknown name and stores the slug the route link confirms", async () => {
    const { fetchFn, urls } = fakeService({
      "Bangkok/Hua-Hin-Cha-am": () => new Response("Destination 'hua hin cha am' not found", { status: 404 }),
      "Bangkok/Hua-Hin": () => new Response(routesPage(["bangkok", "Bangkok"], [["hua-hin", "Hua Hin"]])),
    });
    const byId = new Map<string, ReturnType<typeof ok> | { placeId: string; timetableName: null; slug: null; verifiedAt: string; status: "not_found" }>(
      known.map((e) => [e.placeId, e]),
    );
    const pause = vi.fn(async () => {});
    const onSave = vi.fn(async () => {});
    const result = await resolveAll({ places: [HUA_HIN], byId, method: "pair", facts, fetchFn, pause, onSave, now: () => TODAY, log: quiet });
    expect(urls.map((u) => /TH\/([^?]+)/.exec(u)![1])).toEqual(["Bangkok/Hua-Hin-Cha-am", "Bangkok/Hua-Hin"]);
    expect(pause).toHaveBeenCalledWith(PAUSE_MS);
    expect(byId.get("huahin")).toMatchObject({ timetableName: "Hua-Hin", slug: "hua-hin", status: "ok" });
    expect(result.counts).toMatchObject({ ok: 1, requests: 2 });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("never stores a route to another place", async () => {
    const { fetchFn } = fakeService({
      "Bangkok/Hua-Hin-Cha-am": () => new Response(routesPage(["bangkok", "Bangkok"], [["pranburi", "Pranburi"]])),
    });
    const byId = new Map(known.map((e) => [e.placeId, e]));
    const result = await resolveAll({ places: [HUA_HIN], byId, method: "pair", facts, fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    expect(byId.has("huahin")).toBe(false);
    expect(result.counts.no_route).toBe(1);
  });

  it("falls back to the place's page of all routes when no neighbour is within 300 km", async () => {
    const { fetchFn, urls } = fakeService({ Lonely: () => new Response(page("lonely")) });
    const byId = new Map(known.map((e) => [e.placeId, e]));
    await resolveAll({
      places: [{ id: "lonely", name: "Lonely", countryCode: "TH" }],
      byId,
      method: "pair",
      facts,
      fetchFn,
      pause: async () => {},
      now: () => TODAY,
      log: quiet,
    });
    expect(urls.map((u) => /TH\/([^?]+)/.exec(u)![1])).toEqual(["Lonely"]);
    expect(byId.get("lonely")).toMatchObject({ slug: "lonely" });
  });

  it("stops everything at a block", async () => {
    const { fetchFn, urls } = fakeService({ "Bangkok/Hua-Hin-Cha-am": () => new Response("no", { status: 429 }) });
    const byId = new Map(known.map((e) => [e.placeId, e]));
    const result = await resolveAll({
      places: [HUA_HIN, { id: "lonely", name: "Lonely", countryCode: "TH" }],
      byId,
      method: "pair",
      facts,
      fetchFn,
      pause: async () => {},
      now: () => TODAY,
      log: quiet,
    });
    expect(result.blocked).toBe("HTTP 429");
    expect(urls).toHaveLength(1);
  });

  it("says not found only when 12Go knows none of the names", async () => {
    // As 12Go words it: the destination's name in lower case, spaces for hyphens.
    const urls: string[] = [];
    const fetchFn = (async (input: string | URL | Request) => {
      urls.push(String(input));
      const to = decodeURIComponent(/\/TH\/[^/]+\/([^?]+)/.exec(String(input))![1]);
      return new Response(`Destination '${to.toLowerCase().replaceAll("-", " ")}' not found`, { status: 404 });
    }) as typeof fetch;
    const byId = new Map<string, unknown>(known.map((e) => [e.placeId, e]));
    const result = await resolveAll({ places: [HUA_HIN], byId, method: "pair", facts, fetchFn, pause: async () => {}, now: () => TODAY, log: quiet });
    // Each name once, from the one neighbour: Hua-Hin-Cha-am, then Hua-Hin.
    expect(urls).toHaveLength(2);
    expect(result.counts.not_found).toBe(1);
    expect(byId.get("huahin")).toMatchObject({ status: "not_found", slug: null });
  });
});
