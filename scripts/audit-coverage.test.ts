import { describe, expect, it, vi } from "vitest";
import { nearbyMonths } from "../src/lib/flights/service";
import { distanceKm } from "../src/lib/geo";
import { legTransport } from "../src/lib/leg-transport";
import { buildLeg } from "../src/lib/legs";
import type { Place } from "../src/lib/types";
import { airportPairs, askAll, audit, changesOf, csvRows, flightStatus, keep, legsOf, MAX_REQUESTS_A_DAY, overall, quietEnds, readCache, searchOf, summary } from "./audit-coverage.mjs";

// No test sends a real request.
const TODAY = "2026-12-25";
const spot = (id: string, countryCode: string, lng: number, hotels = 10) => ({
  place: { id, name: id.toUpperCase(), countryCode, country: countryCode, lat: 0, lng, kind: "agoda" } as Place,
  hotels,
  traveller: true,
});
// 1° of longitude here is 111 km. "iata/slug", either may be empty.
const TRANSPORT: Record<string, string> = { a: "AAA/a", b: "BBB/b", c: "CCC/", d: "/d", e: "AAA/", v: "VVV/v", far: "FFF/far" };
const transportFor = (id: string) => {
  const [iata, slug] = TRANSPORT[id].split("/");
  return { airport: iata ? { iata, name: iata, distanceKm: 1 } : null, twelveGoSlug: slug || null };
};
const flightEndsFor = (id: string) => {
  const { airport } = transportFor(id);
  const end = (...airports: { iata: string; name: string }[]) => ({ code: airports[0].iata, airports });
  // V is a city with two airports; C has another airport further away.
  if (id === "v") return [{ code: "VCT", airports: [airport!, { iata: "VV2", name: "VV2" }] }];
  return airport ? [end(airport), ...(id === "c" ? [end({ iata: "CC2", name: "CC2" })] : [])] : [];
};
const PLACES = [spot("a", "TH", 0), spot("b", "TH", 5, 30), spot("c", "TH", 2.5, 20), spot("d", "TH", 1), spot("e", "TH", 2.1), spot("v", "VN", 6), spot("far", "VN", 14)];
const legs = legsOf(PLACES, { buildLeg, legTransport, transportFor, flightEndsFor, distanceKm } as never);
type Leg = (typeof legs)[number];
const label = (l: Leg) => `${l.a.place.id}-${l.b.place.id}`;
const leg = (name: string) => legs.find((l: Leg) => label(l) === name)!;

const LINK = "/search/PQC0202VCS1?t=VJ18015957001801634700000650PQCSGNVCS_248d92787c4e7666b9511f3268f74586_9000&search_date=21122026";
const row = (extra = {}) => ({ origin_airport: "PQC", destination_airport: "VCS", departure_at: "2027-02-02T19:15:00+07:00", price: 108, transfers: 1, link: LINK, ...extra });
const PAIR = { key: "PQC-VCS", origin: "PQC", destination: "VCS", airports: [["PQC"], ["VCS"]], market: "vn" };

describe("legs", () => {
  it("takes near pairs of one country, and pairs up to 1,500 km with two airports in any", () => {
    expect(legs.map(label)).toEqual(["a-b", "a-c", "a-d", "a-e", "a-v", "b-c", "b-e", "b-v", "b-far", "c-d", "c-e", "c-v", "c-far", "d-e", "e-v", "e-far", "v-far"]);
    expect(leg("a-d")).toBeDefined(); // near, one airport only
    expect(leg("b-d")).toBeUndefined(); // 444 km, one airport only
    expect(leg("a-v")).toBeDefined(); // 667 km, two countries
    expect(leg("a-far")).toBeUndefined(); // 1,557 km
    expect(leg("a-b").twelveGo).toBe("timetable possible");
    expect(leg("a-c").twelveGo).toBe("one end");
    expect(leg("c-e").twelveGo).toBe("neither");
  });

  it("searches flights only for legs the card shows as flights, once per airport pair", () => {
    expect(leg("a-d").ends).toBeNull();
    expect(leg("a-e").ends).toBeNull(); // the same airport
    const keys = airportPairs(legs).map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((k) => k === "AAA-BBB")).toHaveLength(1); // a-b and b-e
    expect(airportPairs([leg("a-v")])).toEqual([
      { key: "AAA-VVV+VV2", origin: "AAA", destination: "VCT", airports: [["AAA"], ["VVV", "VV2"]], market: "th", replaced: [] },
    ]);
  });

  it("uses the next airport for one with no data at all, and none when none is left", () => {
    expect(searchOf(leg("b-c"), new Set())).toMatchObject({ key: "BBB-CCC", replaced: [] });
    expect(searchOf(leg("b-c"), new Set(["CCC"]))).toMatchObject({ key: "BBB-CC2", replaced: ["CC2"] });
    expect(searchOf(leg("b-c"), new Set(["CCC", "CC2"]))).toBeNull();
  });

  it("asks about an airport alone only when no pair has tickets and it has another to turn to", () => {
    const ticket = [{ day: "2027-02-01", price: 1, stops: 0, via: [] }];
    const some = [leg("b-c"), leg("c-v")];
    const quiet = quietEnds(some, new Set(), new Map([["BBB-CCC", []], ["CCC-VVV+VV2", []]]));
    expect(quiet.map((q: { key: string }) => q.key)).toEqual(["CCC"]);
    expect(quiet[0].searches).toEqual([
      { key: "CCC>*", origin: "CCC", market: "th" },
      { key: "*>CCC", destination: "CCC", market: "th" },
    ]);
    expect(quietEnds(some, new Set(), new Map([["BBB-CCC", []], ["CCC-VVV+VV2", ticket]]))).toEqual([]);
  });

  it("marks a leg under 25 km as a local trip, good without flights or names", () => {
    const near = [spot("a", "TH", 0), spot("d", "TH", 0.1)];
    const [local] = legsOf(near, { buildLeg, legTransport, transportFor, flightEndsFor, distanceKm } as never);
    expect(local).toMatchObject({ twelveGo: "local trip", ends: null });
  });

  it("gives the card's tier without a timetable, and whether 12Go could have one", () => {
    expect(leg("a-b")).toMatchObject({ tier: "flight", timetable: "names known", klook: false });
    expect(leg("a-c")).toMatchObject({ timetable: "name missing" });
    expect(leg("a-v")).toMatchObject({ tier: "flight", timetable: "never" }); // two countries
    expect(leg("a-d")).toMatchObject({ tier: "boat" }); // no land known
  });
});

describe("tickets", () => {
  it("reads the change airports from the link, only when they fit the ticket", () => {
    expect(changesOf(row())).toEqual(["SGN"]);
    expect(changesOf(row({ transfers: 2 }))).toBeNull();
    // Kuala Lumpur, from one airport to the other: still one stop.
    const across = { link: "/search/x?t=AK18045801001804617000000555HKTKULSZBXSP_x", origin_airport: "HKT", destination_airport: "XSP" };
    expect(changesOf({ ...across, transfers: 1 })).toEqual(["KUL", "SZB"]);
    expect(changesOf({ ...across, transfers: 0 })).toBeNull();
    expect(changesOf(row({ destination_airport: "HAN" }))).toBeNull();
    expect(changesOf(row({ link: undefined }))).toBeNull();
    const two = "/search/x?t=TR18037320001803841200001820PPSILOSINDPS_x";
    expect(changesOf({ link: two, origin_airport: "PPS", destination_airport: "DPS", transfers: 2 })).toEqual(["ILO", "SIN"]);
  });

  it("keeps that pair's tickets without their links", () => {
    expect(keep([row(), row({ origin_airport: "SGN" }), row({ transfers: 0 })], PAIR)).toEqual([
      { day: "2027-02-02", price: 108, stops: 1, via: ["SGN"] },
      { day: "2027-02-02", price: 108, stops: 0, via: [] },
    ]);
  });

  it("gives the status the card would: the month, else the nearest within 2", () => {
    const t = (day: string, price: number, stops = 1, via: string[] | null = ["SGN"]) => ({ day, price, stops, via });
    const status = (tickets: unknown) => flightStatus(tickets as never, "2027-02", nearbyMonths, TODAY);
    expect(status([t("2027-02-01", 90), t("2027-02-03", 120, 0, []), t("2027-03-01", 10)])).toEqual({ status: "direct", month: "2027-02", via: null, price: 120 });
    expect(status([t("2027-02-01", 90), t("2027-02-02", 80, 1, null)])).toEqual({ status: "connecting", month: "2027-02", via: ["SGN"], price: 80 });
    expect(status([t("2027-01-01", 90), t("2027-03-02", 95)])).toMatchObject({ month: "2027-03", price: 95 });
    expect(status([t("2027-05-01", 90)])).toMatchObject({ status: "none", month: null });
    expect(status([])).toMatchObject({ status: "none" });
    expect(status(undefined)).toMatchObject({ status: "not asked yet" });
  });
});

describe("results", () => {
  const flight = (status: string, month: string | null = null) => ({ status, month, via: null, price: null });
  const judge = (twelveGo: string, isFlight: boolean, f: ReturnType<typeof flight>, hotels = [5, 5]) =>
    overall({ twelveGo, isFlight, flight: f as never, month: "2027-02", hotels });

  it("calls a leg good, partial or empty", () => {
    const ground = flight("not a flight leg");
    expect(judge("timetable possible", false, ground)).toBe("good");
    expect(judge("timetable possible", false, ground, [5, 0])).toBe("partial");
    expect(judge("one end", false, ground)).toBe("empty");
    expect(judge("local trip", false, ground)).toBe("good");
    expect(judge("local trip", false, ground, [5, 0])).toBe("partial");
    expect(judge("neither", true, flight("direct", "2027-02"))).toBe("good");
    expect(judge("neither", true, flight("connecting", "2027-03"))).toBe("partial");
    expect(judge("timetable possible", true, flight("none"))).toBe("partial");
    expect(judge("one end", true, flight("none"))).toBe("empty");
    expect(judge("neither", true, flight("not asked yet"))).toBe("unknown");
  });

  it("sums up by country, ranks empty legs by both ends, and lists what has nothing", () => {
    const pairs = airportPairs(legs);
    const answers = new Map(pairs.map((p) => [p.key, p.key === "AAA-BBB" ? [{ day: "2027-03-02", price: 50, stops: 0, via: [] }] : []]));
    const rows = audit({ legs, answers, month: "2027-02", today: TODAY, nearbyMonths, hotelsOf: (id: string) => (id === "d" ? 0 : 3) });
    const text = summary({ rows, month: "2027-02", today: TODAY, pairs, answers, places: PLACES, noHotels: [PLACES[3]], allNoHotels: [PLACES[3]], allPlaces: 7 });
    expect(text).toContain("| Between two countries |");
    expect(text).toContain("| 1 | B (TH) – C (TH) | 278 | one end | BBB-CCC | 30 / 20 |"); // the most popular at both ends
    expect(text).toMatch(/\d+ of \d+ pairs asked/);
    expect(text).toContain("Traveller places: D (TH).");
    const [head, first] = csvRows(rows, "2027-02", (iata: string) => iata);
    expect(first).toHaveLength(head.length);
    expect(first.slice(12, 17)).toEqual(["nearby month", "direct", "2027-03", undefined, 50]);
  });
});

describe("asking Travelpayouts", () => {
  const TOKEN = "test-token-not-real";
  const pairs = Array.from({ length: 5 }, (_, i) => ({ ...PAIR, key: `P${i}` }));
  const run = async (answer: () => Response, left = 100) => {
    const fetchFn = vi.fn<typeof fetch>(async () => answer());
    const recorded: { key: string; tickets?: unknown[]; problem?: string }[] = [];
    const waits: number[] = [];
    const result = await askAll(pairs, {
      token: TOKEN, fetchFn, left,
      record: async (entry: (typeof recorded)[number]) => void recorded.push(entry),
      wait: async (ms: number) => void waits.push(ms),
    });
    return { fetchFn, recorded, waits, result };
  };
  const ok = (headers = {}) => Response.json({ success: true, data: [row()] }, { headers });

  it("sends one search without a date per pair, with the token in a header only", async () => {
    const { fetchFn, recorded, waits, result } = await run(() => ok());
    expect(result).toEqual({ sent: 5, stopped: null });
    expect(waits).toHaveLength(4);
    const [url, init] = fetchFn.mock.calls[0];
    expect(new URL(String(url)).searchParams.has("departure_at")).toBe(false);
    expect(String(url)).not.toContain(TOKEN);
    expect(new Headers(init?.headers).get("X-Access-Token")).toBe(TOKEN);
    expect(JSON.stringify(recorded)).not.toContain(TOKEN);
    expect(recorded[0].tickets).toHaveLength(1);
  });

  it("stops at the day's cap, a 429, a refused token or 3 failures in a row", async () => {
    expect((await run(() => ok(), 2)).result).toMatchObject({ sent: 2, stopped: expect.stringContaining(String(MAX_REQUESTS_A_DAY)) });
    expect((await run(() => new Response("", { status: 429 }))).result).toMatchObject({ sent: 1, stopped: expect.stringContaining("429") });
    expect((await run(() => new Response("", { status: 401 }))).result.sent).toBe(1);
    const failing = await run(() => new Response("", { status: 500 }));
    expect(failing.result.sent).toBe(3);
    expect(failing.recorded.every((r) => !r.tickets && r.problem === "HTTP 500")).toBe(true);
  });

  it("asks about an airport Travelpayouts doesn't know once, and carries on", async () => {
    const bad = JSON.stringify({ error: "bad request: unknown location code `VCS`", status: 400 });
    const { recorded, result } = await run(() => new Response(bad, { status: 400 }));
    expect(result).toEqual({ sent: 1, stopped: null });
    expect(recorded).toHaveLength(5);
    expect(recorded.every((r) => r.tickets?.length === 0)).toBe(true);
    const { answers, unknown, sentToday } = readCache(recorded.map((r) => JSON.stringify(r)).join("\n"), Date.now());
    expect([answers.size, [...unknown], sentToday]).toEqual([5, ["VCS"], 1]);
    // Any other 400 is a failure.
    expect((await run(() => new Response("{}", { status: 400 }))).result.sent).toBe(3);
  });

  it("waits for the reset when over half of the minute's limit is used", async () => {
    const { waits } = await run(() => ok({ "X-Rate-Limit": "600", "X-Rate-Limit-Remaining": "200", "X-Rate-Limit-Reset": "30" }));
    expect(waits).toContain(30_000);
  });

  it("carries on from the cache: fresh answers only, counting today's requests", () => {
    const now = Date.parse(`${TODAY}T12:00:00Z`);
    const lines = [
      { key: "NEW", at: `${TODAY}T01:00:00Z`, tickets: [] },
      { key: "BAD", at: `${TODAY}T02:00:00Z`, problem: "HTTP 500" },
      { key: "OLD", at: "2026-12-10T01:00:00Z", tickets: [] },
    ].map((l) => JSON.stringify(l));
    const { answers, sentToday } = readCache(`${lines.join("\n")}\n{"key":"CUT`, now);
    expect([...answers.keys()]).toEqual(["NEW"]);
    expect(sentToday).toBe(2);
  });
});
