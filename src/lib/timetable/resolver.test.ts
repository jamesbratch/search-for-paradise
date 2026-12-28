import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../store";
import type { Place } from "../types";
import { createBlockGate } from "./block-gate";
import { type CoveragePlace, coveragePlaces, LATEST_PLACES, type Lookup, MAJOR_HUBS, neighboursOf, NEW_PLACES, PRIORITY, type Priority, RECHECK, sameNamePlaces } from "./coverage";
import { timetablePage } from "./fixtures/page";
import { createNameStore, fileNames, type NameEntry } from "./name-store";
import { toSlug } from "./names.mjs";
import { createResolver, failedWaitMs, restMs } from "./resolver";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-25T12:00:00Z");

/** `at`: degrees east of Bangkok, about 110 km each. */
const spot = (id: string, name: string, at: number, extra: Partial<CoveragePlace> = {}): CoveragePlace => ({
  place: { id, name, countryCode: "TH", lat: 13.7, lng: 100.5 + at, kind: "agoda" } as Place,
  hotels: 10,
  traveller: false,
  ...extra,
});
const known = (placeId: string, name: string, extra: Partial<NameEntry> = {}): NameEntry => ({
  placeId, timetableName: name, slug: toSlug(name), verifiedAt: "2026-12-20", status: "ok", ...extra,
});
const BANGKOK = spot("agoda-9395", "Bangkok", 0);
const HUB = known("agoda-9395", "Bangkok");

type Answer = "route" | "none" | "unknown" | "timeout" | "block" | "other-slug";

function setUp(places: CoveragePlace[], entries: NameEntry[], answer: (from: string, to: string) => Answer, lookups: Lookup[] = [], recheck?: ReadonlySet<string>, priority?: ReadonlyMap<string, Priority>) {
  let time = START;
  const asked: string[] = [];
  const lines: string[] = [];
  const pauses: number[] = [];
  const fetchFn = vi.fn(async (url: string) => {
    const [from, to] = new URL(url).pathname.split("/").slice(-2);
    asked.push(`${from}>${to}`);
    const kind = answer(from, to);
    if (kind === "timeout") throw Object.assign(new Error("slow"), { name: "TimeoutError" });
    if (kind === "block") return new Response("no", { status: 403 });
    if (kind === "unknown") return new Response(`Destination '${to.toLowerCase()}' not found`, { status: 404 });
    if (kind === "none") return new Response("<p>No routes</p>");
    return new Response(timetablePage(from.toLowerCase(), kind === "other-slug" ? "elsewhere" : to.toLowerCase()));
  }) as unknown as typeof fetch;
  const now = () => time;
  const log = (line: string) => void lines.push(line);
  const store = createMemoryStore();
  const gate = createBlockGate({ now, log: () => {}, store });
  const byId = new Map(entries.map((e) => [e.placeId, e]));
  const names = createNameStore({ entries: byId, gate, now, store, log, recheck });
  const build = () =>
    createResolver({
      places, entries: byId, lookups: new Map(lookups.map((l) => [l.placeId, l])), names, gate, store, now, fetchFn, log, recheck, priority,
      pause: async (ms) => { pauses.push(ms); time += ms; },
    });
  return { resolver: build(), build, names, gate, asked, lines, pauses, wait: (ms: number) => (time += ms) };
}

describe("neighbours", () => {
  it("are the 5 nearest confirmed places and the nearest major hub, in the same country", () => {
    const near = [1, 2, 3, 4, 5, 6].map((n) => spot(`p${n}`, `Town ${n}`, 20 + n));
    const abroad = spot("v", "Viet", 20.1);
    abroad.place = { ...abroad.place, countryCode: "VN" };
    const chiangMai = spot("agoda-7401", "Chiang Mai", 9);
    const target = spot("t", "Target", 20);
    const places = [target, BANGKOK, chiangMai, abroad, ...near];
    const entries = new Map([HUB, known("agoda-7401", "Chiang Mai"), known("v", "Viet"), ...near.map((n) => known(n.place.id, n.place.name))].map((e) => [e.placeId, e]));
    expect(neighboursOf(target.place, places, (id) => entries.get(id)).map((n) => n.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "agoda-7401"]);
  });

  it("knows every hub as a place, and all but Jakarta can be asked from", () => {
    const ids = new Set(coveragePlaces.map((p) => p.place.id));
    expect(MAJOR_HUBS.filter((id) => !ids.has(id))).toEqual([]);
    expect(MAJOR_HUBS.filter((id) => !fileNames.get(id)?.slug)).toEqual(["agoda-8691"]);
    expect(fileNames.get("area-cebu-city")).toMatchObject({ slug: "cebu", source: "reviewed" });
  });
});

describe("places of the same name", () => {
  it("are left for a person, unless the other one was reviewed", () => {
    const places = [spot("a", "San Jose (Nueva Ecija)", 1), spot("b", "San Jose (Mindoro)", 2), spot("c", "Baler", 3)];
    expect([...sameNamePlaces(places, new Map())].sort()).toEqual(["a", "b"]);
    expect(sameNamePlaces(places, new Map([["b", known("b", "San Jose", { source: "reviewed" })]])).size).toBe(0);
  });
});

describe("resolver", () => {
  it("looks up one place a run, in order: traveller, no route, timed out, others by hotels, old", async () => {
    const places = [
      BANGKOK,
      spot("old", "Oldtown", 1),
      spot("small", "Smallville", 2, { hotels: 5 }),
      spot("big", "Bigville", 3, { hotels: 500 }),
      spot("slow", "Slowtown", 4),
      spot("alone", "Alonetown", 5),
      spot("beach", "Beachtown", 6, { traveller: true, hotels: 1 }),
      spot("hand", "Handtown", 7, { traveller: true }),
    ];
    const { resolver, names, asked, lines } = setUp(
      places,
      [HUB, known("old", "Oldtown", { verifiedAt: "2026-11-01" }), known("hand", "x", { slug: null, source: "reviewed" })],
      () => "route",
      [
        { placeId: "slow", outcome: "failed", date: "2026-12-24" },
        { placeId: "alone", outcome: "no_route", date: "2026-12-24" },
      ],
    );
    for (let i = 0; i < 8; i++) await resolver.runOnce();
    expect(asked.map((a) => a.split(">")[1])).toEqual(["Beachtown", "Alonetown", "Slowtown", "Bigville", "Smallville", "Oldtown"]);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe("[12go-resolver] beach (Beachtown): ok, Beachtown → beachtown, from old; 1 requests, 0 s");
    expect(names.slugOf("beach")).toBe("beachtown");
    expect(names.get("hand")).toMatchObject({ slug: null, source: "reviewed" });
    expect(resolver.learnedNames().map((e) => e.placeId)).toEqual(["alone", "beach", "big", "old", "slow", "small"]);
    expect(resolver.lookups()).toEqual([]);
  });

  describe("reviewed places to check again", () => {
    const places = [BANGKOK, spot("beach", "Beachtown", 1, { traveller: true }), spot("again", "Againtown", 2), spot("hand", "Handtown", 3)];
    const reviewed = (id: string, name: string) => known(id, name, { slug: null, source: "reviewed" });
    const entries = [HUB, reviewed("again", "Againtown"), reviewed("hand", "Handtown")];
    const recheck = new Set(["again"]);

    it("go first, and a slug of their own is used; other reviewed places are never asked about", async () => {
      const { resolver, names, asked } = setUp(places, entries, () => "route", [], recheck);
      expect(resolver.progress().waitingInLine).toMatchObject({ "asked for by hand": 1, "traveller places never tried": 1 });
      for (let i = 0; i < 4; i++) await resolver.runOnce();
      expect(asked.map((a) => a.split(">")[1])).toEqual(["Againtown", "Beachtown"]);
      expect(names.slugOf("again")).toBe("againtown");
      expect(names.get("hand")).toEqual(reviewed("hand", "Handtown"));
    });

    it("keep their review when 12Go points elsewhere or doesn't know them, and wait 30 days", async () => {
      for (const answer of ["other-slug", "unknown"] as const) {
        const { resolver, names, asked } = setUp([BANGKOK, places[2]], entries, () => answer, [], recheck);
        await resolver.runOnce();
        const requests = asked.length;
        expect(requests).toBeGreaterThan(0);
        await resolver.runOnce();
        expect(asked).toHaveLength(requests);
        expect(names.get("again")).toEqual(reviewed("again", "Againtown"));
      }
    });

    it("are three real places, each reviewed without a slug", () => {
      expect([...RECHECK].map((id) => coveragePlaces.find((p) => p.place.id === id)?.place.name)).toEqual(["Canggu", "Uluwatu", "Jakarta"]);
      for (const id of RECHECK) expect(fileNames.get(id)).toMatchObject({ slug: null, source: "reviewed" });
    });
  });

  describe("places asked for by hand", () => {
    const names = ["Atown", "Btown", "Ctown", "Dtown", "Etown", "Ftown"];
    const near = names.map((n, i) => spot(n, n, 1 + i / 10));
    const far = spot("far", "Fartown", 9);
    const wanted = spot("wanted", "Wantedtown", 1, { hotels: 1 });
    const places = [BANGKOK, ...near, far, wanted, spot("beach", "Beachtown", 2, { traveller: true })];
    const entries = [HUB, ...names.map((n) => known(n, n)), known("far", "Fartown")];

    it("go first, from the place named, by the own-name rule", async () => {
      const priority = new Map([["wanted", { since: START, askFrom: "far" }]]);
      const { resolver, names: store, asked } = setUp(places, entries, () => "route", [], undefined, priority);
      await resolver.runOnce();
      expect(asked).toEqual(["Fartown>Wantedtown"]);
      expect(store.slugOf("wanted")).toBe("wantedtown");
      const other = setUp(places, entries, () => "other-slug", [], undefined, priority);
      await other.resolver.runOnce();
      expect(other.names.slugOf("wanted")).toBeNull();
    });

    it("don't wait for a lookup from before they were asked for, but do after the next", async () => {
      const since = START + DAY;
      const { resolver, asked, wait } = setUp([BANGKOK, wanted], [HUB], () => "other-slug", [], undefined, new Map([["wanted", { since }]]));
      await resolver.runOnce();
      const first = asked.length;
      wait(2 * DAY);
      await resolver.runOnce();
      // The first was before `since`, so it is asked again at once; then it waits.
      expect(asked).toHaveLength(first * 2);
      await resolver.runOnce();
      expect(asked).toHaveLength(first * 2);
    });

    it("start with the latest, however few hotels they have", async () => {
      const latest = spot("latest", "Latesttown", 1, { hotels: 1 });
      const older = spot("wanted", "Wantedtown", 1, { hotels: 900 });
      const priority = new Map<string, Priority>([["wanted", { since: START }], ["latest", { since: START, first: true }]]);
      const { resolver, asked } = setUp([BANGKOK, older, latest], [HUB], () => "route", [], undefined, priority);
      await resolver.runOnce();
      expect(asked[0]).toContain(">Latesttown");
      expect([...PRIORITY].filter(([, p]) => p.first).map(([id]) => id)).toEqual(LATEST_PLACES);
    });

    it("are the places added by hand, Sagada from Quezon City, and Bataan", () => {
      const name = (id?: string) => coveragePlaces.find((p) => p.place.id === id)?.place.name;
      expect([...PRIORITY.keys()]).toEqual([...NEW_PLACES, "agoda-18868"]);
      expect(name("agoda-18868")).toBe("Bataan");
      expect([...PRIORITY].filter(([, p]) => p.askFrom).map(([id, p]) => [name(id), name(p.askFrom)])).toEqual([["Sagada", "Quezon City"]]);
    });

    it("can each be asked about: a neighbour to ask from, and a name of their own", () => {
      const sameName = sameNamePlaces(coveragePlaces, fileNames);
      for (const id of NEW_PLACES) {
        const item = coveragePlaces.find((p) => p.place.id === id)!;
        expect(item.traveller, id).toBe(true);
        if (fileNames.get(id)?.slug) continue;
        expect(sameName.has(id), id).toBe(false);
        expect(neighboursOf(item.place, coveragePlaces, (other) => fileNames.get(other)).length, id).toBeGreaterThan(0);
      }
    });
  });

  it("stores nothing without a route link to the place itself, and waits 30 days", async () => {
    const { resolver, names, asked, wait } = setUp([BANGKOK, spot("a", "Atown", 1)], [HUB], () => "other-slug");
    await resolver.runOnce();
    expect(names.slugOf("a")).toBeNull();
    expect(resolver.lookups()).toEqual([{ placeId: "a", outcome: "no_route", date: "2026-12-25" }]);
    wait(29 * DAY);
    await resolver.runOnce();
    expect(asked).toHaveLength(1);
    wait(DAY);
    await resolver.runOnce();
    expect(asked).toHaveLength(2);
  });

  it("asks all its neighbours, 30 seconds apart, at most 8 requests", async () => {
    const near = [1, 2, 3, 4, 5].map((n) => spot(`p${n}`, `Town ${n}`, 20 + n));
    const target = spot("t", "Koh Target Island", 20, { traveller: true });
    const { resolver, asked, pauses } = setUp(
      [BANGKOK, target, ...near],
      [HUB, ...near.map((n) => known(n.place.id, `Town-${n.place.id.slice(1)}`))],
      (_, to) => (to === "Koh-Target" ? "none" : "unknown"),
    );
    await resolver.runOnce();
    expect(asked).toEqual([
      "Town-1>Koh-Target-Island", "Town-1>Ko-Target-Island",
      ...[1, 2, 3, 4, 5].map((n) => `Town-${n}>Koh-Target`), "Bangkok>Koh-Target",
    ]);
    expect(pauses).toEqual(Array(7).fill(30_000));
  });

  it("obeys the shared block, before and during a lookup, and reports its own", async () => {
    const places = [BANGKOK, spot("a", "Atown City", 1)];
    const during = setUp(places, [HUB], () => { during.gate.block("a visitor's"); return "unknown"; });
    await during.resolver.runOnce();
    expect(during.asked).toHaveLength(1);
    await during.resolver.runOnce();
    expect(during.asked).toHaveLength(1);
    expect(during.resolver.lookups()).toEqual([]);

    const own = setUp(places, [HUB], () => "block");
    await own.resolver.runOnce();
    expect(own.gate.isOpen()).toBe(false);
    own.wait(6 * HOUR);
    await own.resolver.runOnce();
    expect(own.asked).toHaveLength(2);
  });

  it("backs off: longer for a place that keeps failing, and rests after 3 failures in a row", async () => {
    expect([1, 2, 3, 9].map((n) => failedWaitMs(n) / DAY)).toEqual([1, 2, 4, 30]);
    expect([3, 4, 5, 20].map((n) => restMs(n) / HOUR)).toEqual([1, 2, 4, 24]);
    const places = [BANGKOK, ...["A", "B", "C", "D"].map((n, i) => spot(n, `${n}town`, i + 1))];
    const { resolver, asked, wait, build } = setUp(places, [HUB], () => "timeout");
    for (let i = 0; i < 5; i++) await resolver.runOnce();
    expect(asked).toHaveLength(3);
    expect(resolver.progress()).toMatchObject({ allPlaces: { total: 5, confirmed: 1, timed_out: 3, never_tried: 1 }, restingAfterFailuresUntil: "2026-12-25T13:00:00.000Z" });
    wait(HOUR);
    await build().runOnce(); // after a restart too
    expect(asked).toHaveLength(4);
  });

  it("skips a place with no confirmed place in its country, and says so", async () => {
    const yangon = spot("y", "Yangon", 1, { traveller: true });
    yangon.place = { ...yangon.place, countryCode: "MM" };
    const { resolver, asked } = setUp([BANGKOK, yangon, spot("a", "Atown", 1)], [HUB], () => "route");
    expect(resolver.progress()).toMatchObject({ noConfirmedPlaceInCountry: 1, next: ["a (Atown)"] });
    await resolver.runOnce();
    expect(asked).toEqual(["Bangkok>Atown"]);
  });

  it("never runs twice at once", async () => {
    const { resolver, asked } = setUp([BANGKOK, spot("a", "Atown", 1), spot("b", "Btown", 2)], [HUB], () => "route");
    await Promise.all([resolver.runOnce(), resolver.runOnce()]);
    expect(asked).toHaveLength(1);
  });
});
