import { describe, expect, it, vi } from "vitest";
import { describeError, isFresh, PAUSE_MS, placesToResolve, resolveAll, travellerPlacesToResolve, withSeeds } from "./build-12go-names.mjs";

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
