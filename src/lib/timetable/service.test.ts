import { describe, expect, it, vi } from "vitest";
import type { Place } from "../types";
import {
  CACHE_MS,
  createTimetableService,
  FAILURE_CACHE_MS,
  TIMETABLE_TIMEOUT_MS,
  timetableUrl,
} from "./service";

import { timetablePage } from "./fixtures/page";
import { createNameStore } from "./name-store";

const place = (id: string, name: string, countryCode = "TH"): Place =>
  ({ id, name, countryCode, country: "", lat: 0, lng: 0, kind: "agoda", coverage: "map-hotels", agodaCityId: 1 }) as Place;

const SUNNY = place("sunny", "Sunny Bay");
const PALM = place("palm", "Koh Palm Island");
const AREA = { ...place("area-cove", "Hidden Cove"), kind: "area" } as unknown as Place;

/**
 * A fake Timetable Service: maps "From/To" to a response. Any other pair gets a 404
 * naming the first name not in `routes`, as the real service does. Records every URL.
 */
function fakeService(routes: Record<string, { status: number; body: string } | "hang" | "throw">) {
  const urls: string[] = [];
  const known = new Set(Object.keys(routes).flatMap((k) => k.split("/")));
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    const path = /\/timetable\/[A-Z]{2}\/([^?]+)/.exec(url)![1];
    const unknown = path.split("/").find((name) => !known.has(name)) ?? path.split("/")[0];
    const reply = routes[path] ?? { status: 404, body: `Province '${unknown.toLowerCase()}' not found` };
    if (reply === "throw") throw new TypeError("fetch failed");
    if (reply === "hang") {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
      );
    }
    return new Response(reply.body, { status: reply.status });
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, urls };
}

const silent = () => {};

describe("timetableUrl", () => {
  it("uses the documented Timetable Service form with our affiliate id", () => {
    expect(timetableUrl("TH", "Phuket", "Koh-Phi-Phi")).toBe(
      "https://12go.asia/en/timetable/TH/Phuket/Koh-Phi-Phi?embedded&css=yes&z=17995494&lang=en&currency=USD",
    );
  });
});

describe("createTimetableService", () => {
  it("returns the parsed timetable and asks only the Timetable Service", async () => {
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "koh-palm-island") } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    const outcome = await getTimetable(SUNNY, PALM);
    expect(outcome.status).toBe("ok");
    expect(urls).toHaveLength(1);
    expect(urls.every((u) => u.startsWith("https://12go.asia/en/timetable/"))).toBe(true);
  });

  it("tries the Ko spelling when 12Go does not know Koh, and remembers it", async () => {
    let now = 0;
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Ko-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "koh-palm-island") } });
    const { getTimetable } = createTimetableService({ fetchFn, now: () => now, log: silent });
    const outcome = await getTimetable(SUNNY, PALM);
    expect(outcome).toMatchObject({ status: "ok", names: ["Sunny-Bay", "Ko-Palm-Island"] });
    expect(urls.map((u) => /TH\/([^?]+)/.exec(u)![1])).toEqual([
      "Sunny-Bay/Koh-Palm-Island",
      "Sunny-Bay/Ko-Palm-Island",
    ]);

    // After the leg's cache runs out, the other direction starts with the name that worked.
    now = CACHE_MS / 2;
    const before = urls.length;
    await getTimetable(PALM, SUNNY);
    expect(urls[before]).toContain("TH/Ko-Palm-Island/Sunny-Bay");
  });

  it("uses an area's parent city when the area's name gives nothing", async () => {
    const { fetchFn, urls } = fakeService({
      "Hidden-Cove/Sunny-Bay": { status: 200, body: "<p>No routes</p>" },
      "Big-City/Sunny-Bay": { status: 200, body: timetablePage("big-city", "sunny-bay") },
    });
    const { getTimetable } = createTimetableService({
      fetchFn,
      log: silent,
      parentOf: (p) => (p.id === "area-cove" ? place("big", "Big City") : undefined),
    });
    expect(await getTimetable(AREA, SUNNY)).toMatchObject({ status: "ok", names: ["Big-City", "Sunny-Bay"] });
    expect(urls).toHaveLength(2);
  });

  it("applies known corrections (Denpasar is Bali on 12Go)", async () => {
    const { fetchFn } = fakeService({ "Bali/Sunny-Bay": { status: 200, body: timetablePage("bali", "sunny-bay") } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(place("d", "Denpasar", "ID"), place("s", "Sunny Bay", "ID"))).toMatchObject({
      status: "ok",
      names: ["Bali", "Sunny-Bay"],
    });
  });

  it("gives up after four requests for one leg", async () => {
    const { fetchFn, urls } = fakeService({});
    const many = place("x", "Koh A (Koh B)");
    const { getTimetable } = createTimetableService({
      fetchFn,
      log: silent,
      // Every 404 names the destination, so each from-name is tried with each to-name.
      parentOf: () => undefined,
    });
    const outcome = await getTimetable(SUNNY, many);
    expect(outcome).toEqual({ status: "none", reason: "not-found" });
    expect(urls.length).toBeLessThanOrEqual(4);
  });

  it("gives nothing when 12Go answers with a different route", async () => {
    const { fetchFn } = fakeService({
      "Sunny-Bay/Koh-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "other-town") },
      "Sunny-Bay/Ko-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "other-town") },
    });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "none", reason: "no-routes" });
  });

  it("uses the resolved 12Go names and learns slugs from the route link", async () => {
    const { fetchFn, urls } = fakeService({
      "Sunny/Palm-Isle": { status: 200, body: timetablePage("sunny", "palm-isle") },
    });
    const names = createNameStore({
      entries: new Map([
        ["sunny", { placeId: "sunny", timetableName: "Sunny", slug: null, verifiedAt: "2026-12-20", status: "ok" }],
        ["palm", { placeId: "palm", timetableName: "Palm-Isle", slug: null, verifiedAt: "2026-12-20", status: "ok" }],
      ]),
      now: () => Date.parse("2026-12-21"),
      log: silent,
    });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent, names });
    expect(await getTimetable(SUNNY, PALM)).toMatchObject({ status: "ok", slugs: ["sunny", "palm-isle"] });
    expect(urls).toHaveLength(1);
    expect(names.slugOf("palm")).toBe("palm-isle");
  });

  it("asks nothing for a place 12Go does not know", async () => {
    const { fetchFn, urls } = fakeService({});
    const names = createNameStore({
      entries: new Map([["palm", { placeId: "palm", timetableName: null, slug: null, verifiedAt: "2026-12-20", status: "not_found" }]]),
      log: silent,
    });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent, names });
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "none", reason: "not-found" });
    expect(urls).toHaveLength(0);
  });

  it("does not ask for legs between countries", async () => {
    const { fetchFn, urls } = fakeService({});
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SUNNY, place("m", "Langkawi", "MY"))).toEqual({ status: "none", reason: "cross-border" });
    expect(urls).toHaveLength(0);
  });

  it("caches results for 24 hours", async () => {
    let now = 0;
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "koh-palm-island") } });
    const { getTimetable } = createTimetableService({ fetchFn, now: () => now, log: silent });
    await Promise.all([getTimetable(SUNNY, PALM), getTimetable(SUNNY, PALM)]);
    now = CACHE_MS - 1;
    await getTimetable(SUNNY, PALM);
    expect(urls).toHaveLength(1);
    now = CACHE_MS + 1;
    await getTimetable(SUNNY, PALM);
    expect(urls).toHaveLength(2);
  });

  it("fails gracefully on errors and keeps failures for 10 minutes", async () => {
    let now = 0;
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 503, body: "busy" } });
    const { getTimetable } = createTimetableService({ fetchFn, now: () => now, log: silent });
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "http" });
    await getTimetable(SUNNY, PALM);
    expect(urls).toHaveLength(1);
    now = FAILURE_CACHE_MS + 1;
    await getTimetable(SUNNY, PALM);
    expect(urls).toHaveLength(2);
  });

  it("treats network failures and unreadable pages as no timetable", async () => {
    const network = createTimetableService({
      fetchFn: fakeService({ "Sunny-Bay/Koh-Palm-Island": "throw" }).fetchFn,
      log: silent,
    });
    expect(await network.getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "network" });

    const garbage = createTimetableService({
      fetchFn: fakeService({
        "Sunny-Bay/Koh-Palm-Island": { status: 200, body: "<html>changed layout</html>" },
        "Sunny-Bay/Ko-Palm-Island": { status: 200, body: "<html>changed layout</html>" },
      }).fetchFn,
      log: silent,
    });
    expect(await garbage.getTimetable(SUNNY, PALM)).toEqual({ status: "none", reason: "no-routes" });
  });

  it("times out (20 seconds by default)", async () => {
    expect(TIMETABLE_TIMEOUT_MS).toBe(20_000);
    const { getTimetable } = createTimetableService({
      fetchFn: fakeService({ "Sunny-Bay/Koh-Palm-Island": "hang" }).fetchFn,
      log: silent,
      timeoutMs: 20,
    });
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "timeout" });
  });

  it("stops asking 12Go when the server-wide limit is reached", async () => {
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "koh-palm-island") } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent, upstreamPerMinute: 1 });
    await getTimetable(SUNNY, PALM);
    expect(await getTimetable(place("a", "Alpha"), place("b", "Beta"))).toEqual({ status: "error", reason: "busy" });
    expect(urls).toHaveLength(1);
  });

  it("logs place ids and the outcome only", async () => {
    const lines: string[] = [];
    const { fetchFn } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "koh-palm-island") } });
    const { getTimetable } = createTimetableService({ fetchFn, log: (l) => lines.push(l) });
    await getTimetable(SUNNY, PALM);
    expect(lines).toEqual(["[timetable] sunny → palm: ok as Sunny-Bay/Koh-Palm-Island, route link"]);
  });
});
