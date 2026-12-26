import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../store";
import { BACKOFF_MS, CALLS_PER_DAY, CALLS_PER_MINUTE, createRoadService, RECHECK_MS, RETRY_MS, WARM_PER_RUN, WARM_RETRY_MS } from "./service";

// No test sends a real request.
const KEY = "test-ors-key-not-real";
const place = (id: string, lat = 9.6, lng = 123.8) => ({ id, lat, lng, countryCode: "PH" as const });
const A = place("a", 9.63, 124.03);
const B = place("b", 9.58, 123.75);
const route = (distance = 41_300, duration = 3_950) => Response.json({ routes: [{ summary: { distance, duration } }] });
const problem = (status: number, code?: number) => new Response(JSON.stringify({ error: { code, message: "x" } }), { status });

function setUp(answer: () => Response | Promise<Response> = () => route(), env: { ORS_API_KEY?: string } = { ORS_API_KEY: KEY }) {
  const clock = { now: 1_000_000 };
  const lines: string[] = [];
  const fetchFn = vi.fn<typeof fetch>(async () => answer());
  const store = createMemoryStore();
  const make = () => createRoadService({ env, fetchFn, store, now: () => clock.now, log: (line) => lines.push(line), info: (line) => lines.push(line) });
  return { clock, lines, fetchFn, store, make, ...make() };
}

describe("road lookups", () => {
  it("ask nothing without a key", async () => {
    const { getRoad, fetchFn } = setUp(undefined, {});
    expect(await getRoad(A, B)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("ask for a drive between the two places, without ferries, with the key in the header only", async () => {
    const { getRoad, fetchFn, lines } = setUp();
    expect(await getRoad(A, B)).toEqual({ distanceKm: 41, driveTimeMin: 65 });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.heigit.org/openrouteservice/v2/directions/driving-car/json");
    expect(new Headers(init!.headers).get("authorization")).toBe(KEY);
    expect(JSON.parse(init!.body as string)).toEqual({
      coordinates: [[124.03, 9.63], [123.75, 9.58]],
      radiuses: [5000, 5000],
      options: { avoid_features: ["ferries"] },
      instructions: false,
      geometry: false,
    });
    expect(`${url}${init!.body}${lines}`).not.toContain(KEY);
  });

  it("ask again where a pin has moved since the answer was stored", async () => {
    const { getRoad, fetchFn, store, clock } = setUp();
    const bromo = place("agoda-716194");
    for (const id of ["a>agoda-716194", "a>b"]) store.set(`road:${id}`, { road: { metres: 9_000, seconds: 900 }, checkedAt: clock.now }, Infinity);
    expect((await getRoad(A, bromo))?.distanceKm).toBe(41);
    await getRoad(bromo, A);
    expect((await getRoad(A, B))?.distanceKm).toBe(9);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("leave out a time too fast for the country, but keep it stored as it came", async () => {
    const { getRoad, store } = setUp(() => route(83_000, 3_900)); // 77 km/h
    expect(await getRoad(A, B)).toEqual({ distanceKm: 83 });
    expect(store.get("road:a>b", 1_000_000)).toMatchObject({ road: { metres: 83_000, seconds: 3_900 } });
    const thai = { countryCode: "TH" as const };
    expect(await getRoad({ ...A, ...thai }, { ...B, ...thai })).toEqual({ distanceKm: 83, driveTimeMin: 65 });
    expect(await getRoad({ ...A, ...thai }, B)).toEqual({ distanceKm: 83 });
  });

  it("happen once for a leg, both ways, at once and after a restart", async () => {
    const { getRoad, fetchFn, make, clock } = setUp();
    const answers = await Promise.all([getRoad(A, B), getRoad(A, B), getRoad(B, A)]);
    expect(new Set(answers.map((a) => a?.distanceKm))).toEqual(new Set([41]));
    clock.now += RECHECK_MS - 1;
    expect(await make().getRoad(B, A)).toEqual({ distanceKm: 41, driveTimeMin: 65 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("check again after 90 days, showing the old answer meanwhile, and keeping it if that fails", async () => {
    let answer = () => route();
    const { getRoad, fetchFn, clock } = setUp(() => answer());
    await getRoad(A, B);
    clock.now += RECHECK_MS;
    answer = () => problem(500);
    expect(await getRoad(A, B)).toMatchObject({ distanceKm: 41 });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r));
    clock.now += RETRY_MS;
    answer = () => route(45_000, 4_200);
    expect(await getRoad(A, B)).toMatchObject({ distanceKm: 41 });
    await vi.waitFor(async () => expect(await getRoad(A, B)).toEqual({ distanceKm: 45, driveTimeMin: 70 }));
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("remember that there is no road, as an answer", async () => {
    const { getRoad, fetchFn, clock } = setUp(() => problem(404, 2009));
    expect(await getRoad(A, B)).toBeNull();
    clock.now += BACKOFF_MS * 2;
    expect(await getRoad(A, B)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("give nothing after an error, and leave the leg for ten minutes", async () => {
    const answers = [() => problem(500), () => problem(404), () => Response.json({ routes: [] }), () => Promise.reject(new TypeError("x"))];
    for (const answer of answers) {
      const { getRoad, fetchFn, clock, lines } = setUp(answer);
      expect(await getRoad(A, B)).toBeNull();
      expect(await getRoad(A, B)).toBeNull();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(lines).toHaveLength(1);
      clock.now += RETRY_MS;
      await getRoad(A, B);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    }
  });

  it("stop for an hour, for every leg, when refused", async () => {
    for (const status of [401, 403, 429]) {
      const { getRoad, fetchFn, clock } = setUp(() => problem(status));
      await getRoad(A, B);
      await getRoad(A, place("c"));
      expect(fetchFn).toHaveBeenCalledTimes(1);
      clock.now += BACKOFF_MS;
      await getRoad(A, place("c"));
      expect(fetchFn).toHaveBeenCalledTimes(2);
    }
  });

  it("stay under the free plan (40 a minute, 2,000 a day), however the windows fall", async () => {
    expect(2 * CALLS_PER_MINUTE).toBeLessThanOrEqual(40);
    expect(2 * CALLS_PER_DAY).toBeLessThanOrEqual(2000);
    const { getRoad, fetchFn, clock } = setUp();
    for (let i = 0; i < CALLS_PER_MINUTE + 5; i++) await getRoad(A, place(`m${i}`));
    expect(fetchFn).toHaveBeenCalledTimes(CALLS_PER_MINUTE);
    for (let i = 0; i < CALLS_PER_DAY + 50; i++) {
      clock.now += 3_001;
      await getRoad(A, place(`d${i}`));
    }
    expect(fetchFn).toHaveBeenCalledTimes(CALLS_PER_DAY);
  });
});

describe("the cron run", () => {
  const legsTo = (count: number) => Array.from({ length: count }, (_, i) => ({ from: A, to: place(`t${String(i).padStart(4, "0")}`) }));
  const RUN_MS = 15 * 60_000;
  const askedFor = (fetchFn: ReturnType<typeof setUp>["fetchFn"]) => fetchFn.mock.calls.length;

  it("asks nothing without a key", async () => {
    const { warm, fetchFn, lines } = setUp(undefined, {});
    await warm(legsTo(3));
    expect(fetchFn).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
  });

  it("looks up five legs at most, one at a time, in order, and logs what it stored", async () => {
    let open = 0;
    const { warm, getRoad, fetchFn, lines } = setUp(async () => {
      expect(++open).toBe(1);
      await new Promise((r) => setTimeout(r));
      open--;
      return route();
    });
    const legs = legsTo(12);
    await warm(legs);
    expect(WARM_PER_RUN).toBe(5);
    expect(askedFor(fetchFn)).toBe(5);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe("[roads] warm-up: a>t0000 stored, 41 km, 65 min");
    expect(lines[5]).toBe("[roads] warm-up: 5 stored, 0 failed; at leg 5 of 12, 0 to retry");
    // Where visits find them, in both directions.
    expect(await getRoad(legs[4].to, A)).toEqual({ distanceKm: 41, driveTimeMin: 65 });
    expect(askedFor(fetchFn)).toBe(5);
  });

  it("carries on after a restart, past legs already stored, and stops when all are", async () => {
    const { getRoad, make, clock, fetchFn, lines } = setUp();
    const legs = legsTo(12);
    await getRoad(legs[1].to, A);
    for (let run = 0; run < 3; run++) {
      await make().warm(legs);
      clock.now += RUN_MS;
    }
    expect(askedFor(fetchFn)).toBe(12);
    lines.length = 0;
    clock.now += RECHECK_MS;
    await make().warm(legs);
    expect(askedFor(fetchFn)).toBe(12);
    expect(lines).toEqual([]);
  });

  it("looks up only what is new when the list changes", async () => {
    const { warm, fetchFn } = setUp();
    await warm(legsTo(3));
    await warm([{ from: B, to: place("new") }, ...legsTo(3)]);
    expect(askedFor(fetchFn)).toBe(4);
  });

  it("keeps \"no road\" as an answer", async () => {
    const { warm, fetchFn, lines } = setUp(() => problem(404, 2010));
    await warm(legsTo(1));
    await warm(legsTo(1));
    expect(askedFor(fetchFn)).toBe(1);
    expect(lines[0]).toBe("[roads] warm-up: a>t0000 stored, no road found");
  });

  it("says when it stored a time that won't be shown", async () => {
    const { warm, lines } = setUp(() => route(83_000, 3_900));
    await warm(legsTo(1));
    expect(lines[0]).toBe("[roads] warm-up: a>t0000 stored, 83 km, time hidden: too fast");
  });

  it("goes past a leg that fails, and asks again a day later", async () => {
    let answer = () => problem(500);
    const { warm, fetchFn, clock } = setUp(() => answer());
    await warm(legsTo(1));
    clock.now += RUN_MS;
    await warm(legsTo(1));
    expect(askedFor(fetchFn)).toBe(1);
    clock.now += WARM_RETRY_MS;
    answer = () => route();
    await warm(legsTo(1));
    await warm(legsTo(1));
    expect(askedFor(fetchFn)).toBe(2);
  });

  it("stops at a refusal, and takes the same leg up again after the pause", async () => {
    let answer = () => problem(429);
    const { warm, getRoad, fetchFn, clock } = setUp(() => answer());
    await warm(legsTo(8));
    await warm(legsTo(8));
    expect(askedFor(fetchFn)).toBe(1);
    clock.now += BACKOFF_MS;
    answer = () => route();
    await warm(legsTo(8));
    expect(askedFor(fetchFn)).toBe(6);
    await getRoad(A, legsTo(1)[0].to);
    expect(askedFor(fetchFn)).toBe(6);
  });

  it("shares the caps with visits", async () => {
    const { warm, getRoad, fetchFn, clock } = setUp();
    for (let i = 0; i < CALLS_PER_MINUTE - 2; i++) await getRoad(B, place(`v${i}`));
    await warm(legsTo(8));
    expect(askedFor(fetchFn)).toBe(CALLS_PER_MINUTE);
    clock.now += 60_000;
    await warm(legsTo(8));
    expect(askedFor(fetchFn)).toBe(CALLS_PER_MINUTE + 5);
    expect(2 * WARM_PER_RUN * 96).toBeLessThan(CALLS_PER_DAY);
  });
});
