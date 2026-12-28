import { describe, expect, it, vi } from "vitest";
import type { Place } from "../types";
import {
  CACHE_MS,
  createTimetableService,
  KEEP_MS,
  notFound,
  isTurnedOn,
  TIMETABLE_TIMEOUT_MS,
  timetableUrl,
  WARM_AFTER_MS,
  WARM_PER_RUN,
  WARM_RETRY_MS,
} from "./service";

import { createBlockGate } from "./block-gate";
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

describe("notFound", () => {
  it("reads which end 12Go did not know, as it words it", () => {
    expect(notFound("Destination 'koh pha ngan' not found")).toEqual({ name: "koh pha ngan", end: "to" });
    expect(notFound("Origin 'cebu city' not found")).toEqual({ name: "cebu city", end: "from" });
    expect(notFound("Province 'x' not found")).toEqual({ name: "x", end: null });
    expect(notFound("Something else")).toEqual({ name: null, end: null });
  });
});

describe("Koh Samui → Koh Pha-ngan (12Go says \"Destination 'koh pha ngan' not found\")", () => {
  const SAMUI = place("agoda-17198", "Koh Samui");
  const PHANGAN = place("agoda-17402", "Koh Pha-ngan");

  it("moves on to the next spelling, finds the route and learns the slug", async () => {
    const urls: string[] = [];
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/Koh-Samui/Koh-Phangan?")) {
        return new Response(timetablePage("koh-samui", "koh-phangan"), { status: 200 });
      }
      return new Response("Destination 'koh pha ngan' not found", { status: 404 });
    }) as typeof fetch;
    const saved: unknown[] = [];
    const names = createNameStore({
      entries: new Map([["agoda-17198", { placeId: "agoda-17198", timetableName: "Koh-Samui", slug: "koh-samui", verifiedAt: "2026-12-21", status: "ok" as const }]]),
      fetchFn: (() => { throw new Error("no lookups here"); }) as unknown as typeof fetch,
      persist: (entry) => saved.push(entry),
      log: silent,
    });
    const { getTimetable } = createTimetableService({ fetchFn, names, log: silent });
    const outcome = await getTimetable(SAMUI, PHANGAN);
    expect(outcome).toMatchObject({ status: "ok", names: ["Koh-Samui", "Koh-Phangan"], slugs: ["koh-samui", "koh-phangan"] });
    expect(urls.map((u) => /TH\/([^?]+)/.exec(u)![1])).toEqual(["Koh-Samui/Koh-Pha-ngan", "Koh-Samui/Koh-Phangan"]);
    expect(names.slugOf("agoda-17402")).toBe("koh-phangan");
    expect(saved).toEqual([expect.objectContaining({ placeId: "agoda-17402", timetableName: "Koh-Phangan", slug: "koh-phangan", source: "runtime" })]);
  });

  it("accepts a route link that is a spelling of the place, whatever name was asked", async () => {
    // Asked as Koh-Pha-ngan, 12Go answers with its koh-phangan route: a spelling of
    // the place's own name (hyphens, spaces and Ko/Koh ignored), so it is the leg's.
    const fetchFn = (async () =>
      new Response(timetablePage("koh-samui", "koh-phangan"), { status: 200 })) as unknown as typeof fetch;
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SAMUI, PHANGAN)).toMatchObject({ status: "ok", slugs: ["koh-samui", "koh-phangan"] });
  });

  it("still refuses a route to another place", async () => {
    const fetchFn = (async () =>
      new Response(timetablePage("koh-samui", "koh-tao"), { status: 200 })) as unknown as typeof fetch;
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SAMUI, PHANGAN)).toMatchObject({ status: "none", reason: "no-routes" });
  });

  it("stops when the 404 names neither place, rather than guess", async () => {
    const urls: string[] = [];
    const fetchFn = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response("Destination 'somewhere else' not found", { status: 404 });
    }) as typeof fetch;
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SAMUI, PHANGAN)).toMatchObject({ status: "none", reason: "not-found" });
    expect(urls).toHaveLength(1);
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

  it("never asks for the city an area is in", async () => {
    const { fetchFn, urls } = fakeService({
      "Hidden-Cove/Sunny-Bay": { status: 200, body: "<p>No routes</p>" },
      "Big-City/Sunny-Bay": { status: 200, body: timetablePage("big-city", "sunny-bay") },
    });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(AREA, SUNNY)).toMatchObject({ status: "none" });
    expect(urls.some((u) => u.includes("Big-City"))).toBe(false);
  });

  it("applies known spellings (Krabi (Ao Nang) is Ao Nang on 12Go)", async () => {
    const { fetchFn } = fakeService({ "Ao-Nang/Sunny-Bay": { status: 200, body: timetablePage("ao-nang", "sunny-bay") } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(place("k", "Krabi (Ao Nang)"), place("s", "Sunny Bay"))).toMatchObject({
      status: "ok",
      names: ["Ao-Nang", "Sunny-Bay"],
    });
  });

  it("gives up after four requests for one leg", async () => {
    const { fetchFn, urls } = fakeService({});
    const many = place("x", "Koh A (Koh B)");
    const { getTimetable } = createTimetableService({
      fetchFn,
      log: silent,
      // Every 404 names the destination, so each from-name is tried with each to-name.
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
      "Sunny-Bay/Ko-Palm-Island": { status: 200, body: timetablePage("sunny-bay", "ko-palm-island") },
    });
    const names = createNameStore({
      entries: new Map([
        ["sunny", { placeId: "sunny", timetableName: "Sunny-Bay", slug: null, verifiedAt: "2026-12-20", status: "ok" }],
        ["palm", { placeId: "palm", timetableName: "Ko-Palm-Island", slug: null, verifiedAt: "2026-12-20", status: "ok" }],
      ]),
      now: () => Date.parse("2026-12-21"),
      log: silent,
    });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent, names });
    expect(await getTimetable(SUNNY, PALM)).toMatchObject({ status: "ok", slugs: ["sunny-bay", "ko-palm-island"] });
    expect(urls).toHaveLength(1);
    expect(names.slugOf("palm")).toBe("ko-palm-island");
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

  it("asks a leg again once both names are learned, not a day later", async () => {
    const { fetchFn, urls } = fakeService({ "Palm/Sunny": { status: 200, body: timetablePage("palm", "sunny") } });
    const names = createNameStore({ entries: new Map(), log: silent });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent, names });
    const from = place("palm", "Palm Shore");
    const to = place("sunny", "Sunny Shore");
    expect(await getTimetable(from, to)).toEqual({ status: "none", reason: "not-found" });
    const before = urls.length;
    expect(await getTimetable(from, to)).toEqual({ status: "none", reason: "not-found" });
    expect(urls).toHaveLength(before);
    names.record("palm", { timetableName: "Palm", slug: "palm" });
    names.record("sunny", { timetableName: "Sunny", slug: "sunny" });
    expect((await getTimetable(from, to)).status).toBe("ok");
    await getTimetable(from, to);
    expect(urls).toHaveLength(before + 1);
  });

  it("does not ask for legs between countries", async () => {
    const { fetchFn, urls } = fakeService({});
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SUNNY, place("m", "Langkawi", "MY"))).toEqual({ status: "none", reason: "cross-border" });
    expect(urls).toHaveLength(0);
  });

  it("shows a result over a day old at once, for up to a week, while it fetches a new one", async () => {
    let now = 0;
    let finish = () => {};
    const page = () => new Response(timetablePage("sunny-bay", "koh-palm-island"));
    const fetchFn = vi.fn().mockImplementationOnce(async () => page());
    const { getTimetable } = createTimetableService({ fetchFn, now: () => now, log: silent });
    const first = await getTimetable(SUNNY, PALM);
    fetchFn.mockImplementation(() => new Promise((resolve) => { finish = () => resolve(page()); }));
    now = CACHE_MS + 1;
    // 12Go hasn't answered yet, and is asked once.
    expect(await getTimetable(SUNNY, PALM)).toEqual(first);
    expect(await getTimetable(SUNNY, PALM)).toEqual(first);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    finish();
    await vi.waitFor(async () => {
      await getTimetable(SUNNY, PALM);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });
    now += CACHE_MS - 1;
    await getTimetable(SUNNY, PALM);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("keeps the old result when the new one fails, but never for over a week", async () => {
    let now = 0;
    const fetchFn = vi.fn().mockResolvedValueOnce(new Response(timetablePage("sunny-bay", "koh-palm-island"))).mockImplementation(async () => new Response("busy", { status: 503 }));
    const { getTimetable } = createTimetableService({ fetchFn, now: () => now, log: silent });
    for (now of [0, CACHE_MS + 1, KEEP_MS - 1]) expect((await getTimetable(SUNNY, PALM)).status).toBe("ok");
    now = KEEP_MS + 1;
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "http" });
  });

  describe("the cron run", () => {
    const legs = ["Alpha", "Beta", "Gamma"].map((name) => ({ from: place(name, name), to: SUNNY }));
    const route = (url: string) => /TH\/([^/]+)/.exec(url)![1];

    it("asks for one timetable a run, then the next, and again only when one is about to go", async () => {
      let now = 0;
      const asked: string[] = [];
      const fetchFn = (async (input: string | URL | Request) => {
        asked.push(route(String(input)));
        return new Response(timetablePage(route(String(input)).toLowerCase(), "sunny-bay"));
      }) as typeof fetch;
      const { getTimetable, warm } = createTimetableService({ fetchFn, now: () => now, log: silent });
      await warm(legs);
      expect(WARM_PER_RUN).toBe(1);
      expect(asked).toEqual(["Alpha"]);
      await warm(legs);
      await warm(legs);
      await warm(legs);
      expect(asked).toEqual(["Alpha", "Beta", "Gamma"]);
      expect((await getTimetable(legs[2].from, SUNNY)).status).toBe("ok");
      expect(asked).toHaveLength(3);
      now = WARM_AFTER_MS;
      await warm(legs);
      expect(asked).toHaveLength(4);
    });

    it("is off unless its setting says on", () => {
      for (const off of [undefined, "", " ", "off", "0", "false", "no", "later"]) expect(isTurnedOn(off), off).toBe(false);
      for (const on of ["on", " ON ", "1", "true", "yes"]) expect(isTurnedOn(on), on).toBe(true);
    });

    it("stops at a failure and leaves that leg for a day, and asks nothing while 12Go blocks us", async () => {
      let now = 0;
      const asked: string[] = [];
      let status = 503;
      const fetchFn = (async (input: string | URL | Request) => {
        asked.push(route(String(input)));
        return new Response("no", { status });
      }) as typeof fetch;
      const { warm } = createTimetableService({ fetchFn, now: () => now, log: silent, gate: createBlockGate({ now: () => now, log: silent }) });
      await warm(legs);
      expect(asked).toEqual(["Alpha"]);
      await warm(legs);
      expect(asked).toEqual(["Alpha", "Beta"]);
      now = WARM_RETRY_MS + 1;
      status = 403;
      await warm(legs);
      await warm(legs);
      expect(asked).toEqual(["Alpha", "Beta", "Alpha"]);
    });
  });

  it("asks at most once in 24 hours", async () => {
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

  it("fails gracefully on errors and never keeps one", async () => {
    const { fetchFn, urls } = fakeService({ "Sunny-Bay/Koh-Palm-Island": { status: 503, body: "busy" } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    expect(await getTimetable(SUNNY, PALM)).toEqual({ status: "error", reason: "http" });
    expect(urls).toHaveLength(1); // only a timeout is tried again at once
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

  it("keeps 12Go's answer that it has no routes for the day", async () => {
    const { fetchFn, urls } = fakeService({ "Alpha/Beta": { status: 200, body: "<style>x</style>" } });
    const { getTimetable } = createTimetableService({ fetchFn, log: silent });
    for (let i = 0; i < 2; i++) {
      expect(await getTimetable(place("a", "Alpha"), place("b", "Beta"))).toEqual({ status: "none", reason: "no-routes" });
    }
    expect(urls).toHaveLength(1);
  });

  describe("after a timeout", () => {
    const [A, B] = [place("a", "Alpha"), place("b", "Beta")];
    /** The first request hangs until it times out; `then` answers the rest. */
    const slowOnce = (then: () => Response) => {
      let calls = 0;
      const fetchFn = vi.fn((_: unknown, init?: RequestInit) =>
        ++calls > 1
          ? Promise.resolve(then())
          : new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))),
      );
      return fetchFn as unknown as typeof fetch & typeof fetchFn;
    };

    it("tries once more, and uses that answer", async () => {
      const fetchFn = slowOnce(() => new Response(timetablePage("alpha", "beta")));
      const { getTimetable } = createTimetableService({ fetchFn, log: silent, timeoutMs: 20 });
      expect(await getTimetable(A, B)).toMatchObject({ status: "ok" });
      await getTimetable(A, B);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it("gives up after the second, keeps nothing, and asks again next time", async () => {
      const { fetchFn, urls } = fakeService({ "Alpha/Beta": "hang" });
      const { getTimetable } = createTimetableService({ fetchFn, log: silent, timeoutMs: 20 });
      expect(await getTimetable(A, B)).toEqual({ status: "error", reason: "timeout" });
      expect(urls).toHaveLength(2);
      await getTimetable(A, B);
      expect(urls).toHaveLength(4);
    });

    it("sends no second request once 12Go has blocked another, or over the limit", async () => {
      const gate = createBlockGate({ log: silent });
      const blocked = fakeService({ "Alpha/Beta": "hang" });
      const service = createTimetableService({ fetchFn: blocked.fetchFn, log: silent, timeoutMs: 20, gate });
      const answer = service.getTimetable(A, B);
      gate.block("HTTP 403");
      expect(await answer).toEqual({ status: "error", reason: "blocked" });
      expect(blocked.urls).toHaveLength(1);

      const limited = fakeService({ "Alpha/Beta": "hang" });
      const busy = createTimetableService({ fetchFn: limited.fetchFn, log: silent, timeoutMs: 20, upstreamPerMinute: 1 });
      expect(await busy.getTimetable(A, B)).toEqual({ status: "error", reason: "busy" });
      expect(limited.urls).toHaveLength(1);
    });

    it("closes the shared gate when the second try is blocked", async () => {
      const gate = createBlockGate({ log: silent });
      const fetchFn = slowOnce(() => new Response("no", { status: 403 }));
      const { getTimetable } = createTimetableService({ fetchFn, log: silent, timeoutMs: 20, gate });
      expect(await getTimetable(A, B)).toEqual({ status: "error", reason: "blocked" });
      expect(gate.isOpen()).toBe(false);
    });
  });

  it("times out (30 seconds by default)", async () => {
    expect(TIMETABLE_TIMEOUT_MS).toBe(30_000);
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
