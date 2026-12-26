import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../store";
import { BACKOFF_MS, CALLS_PER_DAY, CALLS_PER_MINUTE, createRoadService, RECHECK_MS, RETRY_MS } from "./service";

// No test sends a real request.
const KEY = "test-ors-key-not-real";
const place = (id: string, lat = 9.6, lng = 123.8) => ({ id, lat, lng });
const A = place("a", 9.63, 124.03);
const B = place("b", 9.58, 123.75);
const route = (distance = 41_300, duration = 3_950) => Response.json({ routes: [{ summary: { distance, duration } }] });
const problem = (status: number, code?: number) => new Response(JSON.stringify({ error: { code, message: "x" } }), { status });

function setUp(answer: () => Response | Promise<Response> = () => route(), env: { ORS_API_KEY?: string } = { ORS_API_KEY: KEY }) {
  const clock = { now: 1_000_000 };
  const lines: string[] = [];
  const fetchFn = vi.fn<typeof fetch>(async () => answer());
  const store = createMemoryStore();
  const make = () => createRoadService({ env, fetchFn, store, now: () => clock.now, log: (line) => lines.push(line) });
  return { clock, lines, fetchFn, make, ...make() };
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
