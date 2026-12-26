import { describe, expect, it, vi } from "vitest";
import type { Place } from "../types";
import { getPlace } from "../place-index";
import { createNameStore, fileNames, type NameEntry } from "./name-store";
import { isOwnSlug } from "./names.mjs";

const DAY = 24 * 60 * 60 * 1000;
const TODAY = Date.parse("2026-12-21T12:00:00Z");

const place = (id: string, name: string): Place =>
  ({ id, name, countryCode: "TH", country: "", lat: 0, lng: 0, kind: "agoda", coverage: "map-hotels", agodaCityId: 1 }) as Place;

const entry = (placeId: string, slug: string | null, verifiedAt = "2026-12-20"): NameEntry => ({
  placeId,
  timetableName: slug ? "Name" : null,
  slug,
  verifiedAt,
  status: slug ? "ok" : "not_found",
});

const placePage = (from: string) =>
  `<a href="https://12go.asia/en/travel/${from}/somewhere?z=17995494">x</a>`;

/** Answers every one-place request with a page of routes from `slug`. */
const answering = (slug: string) => {
  const fetchFn = vi.fn(async () => new Response(placePage(slug)));
  return fetchFn as unknown as typeof fetch & typeof fetchFn;
};

const silent = () => {};

describe("data/12go-names.json", () => {
  it("never gives two different places the same slug", () => {
    const bySlug = new Map<string, string[]>();
    for (const entry of fileNames.values()) {
      // A reviewed entry may share one: Cebu and Cebu City are both 12Go's "cebu".
      if (!entry.slug || entry.source === "reviewed") continue;
      bySlug.set(entry.slug, [...(bySlug.get(entry.slug) ?? []), entry.placeId]);
    }
    const shared = [...bySlug].filter(([, ids]) => ids.length > 1);
    expect(shared).toEqual([]);
  });

  it("gives each place only its own slug, never a parent region's or another place's", () => {
    const wrong = [...fileNames.values()]
      .filter((e) => e.slug)
      .map((e) => ({ id: e.placeId, name: getPlace(e.placeId)?.name ?? "?", slug: e.slug! }))
      .filter(({ name, slug }) => !isOwnSlug(name, slug));
    expect(wrong).toEqual([]);
  });

  it("has no slug for places whose 12Go page was a parent region", () => {
    // Canggu, Uluwatu → bali; Palawan → puerto-princesa; Bohol → tagbilaran;
    // Gili Islands → gili-trawangan.
    for (const id of ["area-canggu", "area-uluwatu", "agoda-16185", "agoda-16429", "area-gili-islands"]) {
      expect(fileNames.get(id)).toMatchObject({ slug: null, source: "reviewed" });
    }
  });

  it("has the seeds", () => {
    expect(fileNames.get("krabi-ao-nang")).toMatchObject({ status: "ok", slug: "ao-nang" });
    expect(fileNames.get("agoda-17193")).toMatchObject({ status: "ok", slug: "bali", timetableName: "Bali" });
  });

  it("has no slug for places whose 12Go page pointed at a nearby place", () => {
    // Jakarta → Tangerang, Tagaytay → Manila, Shah Alam → Selangor.
    for (const id of ["agoda-8691", "agoda-18218", "agoda-5435"]) {
      expect(fileNames.get(id)).toMatchObject({ status: "ok", slug: null, source: "reviewed" });
    }
    // Their timetable names still work for the per-leg timetable.
    expect(fileNames.get("agoda-8691")?.timetableName).toBe("Jakarta");
  });

  it("has the slugs chosen by hand for places that share a name", () => {
    const slugs = Object.fromEntries(
      ["agoda-390132", "agoda-719582", "agoda-512930", "agoda-512911", "agoda-212144", "agoda-716262", "agoda-215124", "agoda-669666", "agoda-17182"].map((id) => [id, fileNames.get(id)?.slug]),
    );
    expect(slugs).toEqual({
      "agoda-390132": "gorontalo",
      "agoda-719582": null, // Goron Talo, on Flores: another place, though spelt alike
      "agoda-512930": "pagadian", "agoda-512911": "pagadian",
      "agoda-212144": "tanjong-malim", "agoda-716262": "tanjong-malim",
      "agoda-215124": undefined, "agoda-669666": undefined, // Phu Tho, two places: left unmatched
      "agoda-17182": "halong-bay",
    });
  });
});

describe("reviewed entries", () => {
  const reviewed: NameEntry = {
    placeId: "jkt",
    timetableName: "Jakarta",
    slug: null,
    verifiedAt: "2026-01-01",
    status: "ok",
    source: "reviewed",
  };

  it("give no slug, are never looked up again, and learn nothing", () => {
    const fetchFn = answering("tangerang");
    const store = createNameStore({ entries: new Map([["jkt", reviewed]]), fetchFn, now: () => TODAY, log: silent });
    expect(store.slugOf("jkt")).toBeNull();
    expect(store.ensure(place("jkt", "Jakarta"))).toBeNull(); // nearly a year old, still not re-checked
    store.learn({ id: "jkt", name: "Jakarta" }, "Jakarta", "jakarta");
    expect(store.slugOf("jkt")).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("createNameStore", () => {
  it("gives slugs only for places 12Go knows", () => {
    const store = createNameStore({
      entries: new Map([["a", entry("a", "alpha")], ["b", entry("b", null)]]),
      fetchFn: answering("x"),
      now: () => TODAY,
      log: silent,
    });
    expect(store.slugOf("a")).toBe("alpha");
    expect(store.slugOf("b")).toBeNull();
    expect(store.slugOf("c")).toBeNull();
  });

  it("looks up a missing place in the background and keeps the result", async () => {
    const fetchFn = answering("hidden-cove");
    const store = createNameStore({ entries: new Map(), fetchFn, now: () => TODAY, log: silent });
    const pending = store.ensure(place("cove", "Hidden Cove"));
    expect(store.slugOf("cove")).toBeNull(); // not waited for
    await pending;
    expect(store.get("cove")).toMatchObject({ status: "ok", timetableName: "Hidden-Cove", slug: "hidden-cove", verifiedAt: "2026-12-21" });
    expect(store.ensure(place("cove", "Hidden Cove"))).toBeNull(); // cached
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("checks entries over 30 days old again, using the old one meanwhile", async () => {
    const fetchFn = answering("new-slug");
    const store = createNameStore({
      entries: new Map([["a", entry("a", "old-slug", "2026-11-01")], ["b", entry("b", "fresh", "2026-12-01")]]),
      fetchFn,
      now: () => TODAY,
      log: silent,
    });
    expect(store.ensure(place("b", "B"))).toBeNull();
    // 12Go's page for "New Slug" gives the slug new-slug: the place's own.
    const pending = store.ensure(place("a", "New Slug"));
    expect(store.slugOf("a")).toBe("old-slug");
    await pending;
    expect(store.slugOf("a")).toBe("new-slug");
  });

  it("does at most 30 lookups a minute and 2 at once", async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const fetchFn = vi.fn(async () => {
      await gate;
      return new Response(placePage("x"));
    });
    const store = createNameStore({
      entries: new Map(),
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => TODAY,
      log: silent,
    });
    const started = ["a", "b", "c"].map((id) => store.ensure(place(id, id)));
    expect(started.filter(Boolean)).toHaveLength(2);
    release();
    await Promise.all(started);

    const limited = createNameStore({ entries: new Map(), fetchFn: answering("x"), now: () => TODAY, log: silent, lookupsPerMinute: 1 });
    await limited.ensure(place("a", "A"));
    expect(limited.ensure(place("b", "B"))).toBeNull();
  });

  it("waits 10 minutes before retrying after an error", async () => {
    let now = TODAY;
    const fetchFn = vi.fn(async () => new Response("oops", { status: 500 }));
    const store = createNameStore({
      entries: new Map(),
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => now,
      log: silent,
    });
    await store.ensure(place("a", "A"));
    expect(store.get("a")).toBeUndefined();
    expect(store.ensure(place("a", "A"))).toBeNull();
    now += 11 * 60 * 1000;
    await store.ensure(place("a", "A"));
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("waits 24 hours after a timeout, and gives no slug meanwhile", async () => {
    let now = TODAY;
    const fetchFn = vi.fn(async () => {
      throw new DOMException("too slow", "TimeoutError");
    });
    const store = createNameStore({
      entries: new Map(),
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => now,
      log: silent,
    });
    const koh = place("agoda-17402", "Koh Pha-ngan");
    await store.ensure(koh);
    // Not stored as "not found" (that would wait 30 days), and no slug from the untried spelling.
    expect(store.get(koh.id)).toBeUndefined();
    expect(store.slugOf(koh.id)).toBeNull();
    now += 11 * 60 * 1000;
    expect(store.ensure(koh)).toBeNull(); // an error would be retried by now; a timeout is not
    now = TODAY + 23 * 60 * 60 * 1000;
    expect(store.ensure(koh)).toBeNull();
    now = TODAY + 24 * 60 * 60 * 1000 + 1;
    expect(store.ensure(koh)).not.toBeNull();
  });

  it("gives a slug for a corrected spelling only once its lookup worked", async () => {
    let answer: () => Response = () => new Response("Province 'x' not found", { status: 404 });
    const fetchFn = vi.fn(async () => answer());
    const store = createNameStore({ entries: new Map(), fetchFn: fetchFn as unknown as typeof fetch, now: () => TODAY, log: silent });
    const koh = place("koh", "Koh Pha-ngan");
    expect(store.slugOf("koh")).toBeNull(); // before any lookup
    answer = () => new Response(placePage("koh-phangan"));
    await store.ensure(koh);
    expect(store.slugOf("koh")).toBe("koh-phangan");
  });

  it("learns slugs from 12Go's route links without replacing fresh entries", () => {
    const store = createNameStore({
      entries: new Map([["a", entry("a", "alpha")]]),
      fetchFn: answering("x"),
      now: () => TODAY,
      log: silent,
    });
    store.learn({ id: "a", name: "Other" }, "Other", "other");
    store.learn({ id: "b", name: "Beta" }, "Beta", "beta");
    expect(store.slugOf("a")).toBe("alpha");
    expect(store.get("b")).toMatchObject({ slug: "beta", timetableName: "Beta", source: "runtime" });
    expect(TODAY - Date.parse(store.get("b")!.verifiedAt)).toBeLessThan(DAY);
  });

  it("never learns a parent region's or another place's slug", () => {
    const store = createNameStore({ entries: new Map(), fetchFn: answering("x"), now: () => TODAY, log: silent });
    store.learn({ id: "area-kuta", name: "Kuta" }, "Kuta", "bali");
    store.learn({ id: "agoda-16185", name: "Palawan" }, "Palawan", "puerto-princesa");
    expect(store.slugOf("area-kuta")).toBeNull();
    expect(store.slugOf("agoda-16185")).toBeNull();
    store.learn({ id: "area-kuta", name: "Kuta" }, "Kuta", "kuta");
    expect(store.slugOf("area-kuta")).toBe("kuta");
  });

  it("does not take a looked-up slug that belongs to somewhere else", async () => {
    // 12Go's page for Jakarta lists routes from Tangerang (the airport city).
    const store = createNameStore({ entries: new Map(), fetchFn: answering("tangerang"), now: () => TODAY, log: silent });
    await store.ensure(place("jkt", "Jakarta"));
    expect(store.slugOf("jkt")).toBeNull();
    expect(store.get("jkt")).toMatchObject({ status: "not_found" });
  });
});
