import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Agoda is always mocked here: no test sends a real request.
const KEY = "test-key-not-real";
const START = new Date("2027-01-10T10:42:00Z");
const BODY = {
  hotelIds: [1],
  checkIn: "2027-01-20",
  checkOut: "2027-01-23",
  adults: 2,
  currency: "USD",
};
const LANDING_URL = "https://www.agoda.com/partners/partnersearch.aspx?cid=99&hid=1";

const agoda = vi.fn<typeof fetch>();
let log: ReturnType<typeof vi.spyOn>;
let POST: typeof import("./route").POST;

const rate = (hotelId: number, changes = {}) => ({
  hotelId,
  dailyRate: 100.5,
  crossedOutRate: 150,
  currency: "USD",
  landingURL: LANDING_URL,
  ...changes,
});
const reply = (body: unknown, status = 200) =>
  agoda.mockImplementationOnce(async () => Response.json(body, { status }));

async function post(body: unknown, ip = "1.1.1.1") {
  const response = await POST(
    new NextRequest("http://localhost/api/prices", {
      method: "POST",
      headers: { "cf-connecting-ip": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  return { response, json: await response.json() };
}
const sentIds = (call: number): number[] =>
  JSON.parse(agoda.mock.calls[call][1]!.body as string).criteria.hotelId;

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  vi.stubGlobal("fetch", agoda);
  vi.stubEnv("AGODA_SITE_ID", "99");
  vi.stubEnv("AGODA_API_KEY", KEY);
  log = vi.spyOn(console, "error").mockImplementation(() => {});
  // A fresh copy each time, so the cache and rate limit start empty.
  vi.resetModules();
  ({ POST } = await import("./route"));
});

afterEach(() => {
  expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
  agoda.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("POST /api/prices", () => {
  it("returns live prices", async () => {
    reply({ results: [rate(1)] });
    const { response, json } = await post({ ...BODY, hotelIds: [1, 2] });

    expect(response.status).toBe(200);
    expect(json.prices).toEqual([
      {
        hotelId: 1,
        dailyRate: 100.5,
        crossedOutRate: 150,
        currency: "USD",
        landingURL: LANDING_URL,
        fetchedAt: START.toISOString(),
      },
      { hotelId: 2, unavailable: true },
    ]);
  });

  it("sends Agoda the documented request, over HTTPS", async () => {
    reply({ results: [] });
    await post(BODY);
    const [url, init] = agoda.mock.calls[0];
    expect(url).toBe("https://affiliateapi7643.agoda.com/affiliateservice/lt_v1");
    expect(init?.headers).toMatchObject({ Authorization: `99:${KEY}` });
    expect(JSON.parse(init!.body as string)).toEqual({
      criteria: {
        additional: {
          currency: "USD",
          discountOnly: false,
          language: "en-us",
          occupancy: { numberOfAdult: 2, numberOfChildren: 0 },
        },
        checkInDate: "2027-01-20",
        checkOutDate: "2027-01-23",
        hotelId: [1],
      },
    });
  });

  it.each([
    ["not JSON", "{"],
    ["no hotels", { ...BODY, hotelIds: [] }],
    ["too many hotels", { ...BODY, hotelIds: Array.from({ length: 41 }, (_, i) => i + 1) }],
    ["a text hotel id", { ...BODY, hotelIds: ["1"] }],
    ["an impossible date", { ...BODY, checkIn: "2027-02-30" }],
    ["leaving before arriving", { ...BODY, checkOut: "2027-01-19" }],
    ["no adults", { ...BODY, adults: 0 }],
    ["9 adults", { ...BODY, adults: 9 }],
    ["an unknown currency", { ...BODY, currency: "XXX" }],
    ["an unknown field", { ...BODY, extra: 1 }],
  ])("rejects %s", async (_, body) => {
    expect((await post(body)).response.status).toBe(400);
    expect(agoda).not.toHaveBeenCalled();
  });

  it("asks for 20 hotels at a time, and one failed batch does not affect the rest", async () => {
    const hotelIds = Array.from({ length: 40 }, (_, i) => i + 1);
    reply({ error: { id: 500, message: "x" } }, 500);
    reply({ results: [rate(21)] });
    const { json } = await post({ ...BODY, hotelIds });

    expect(agoda).toHaveBeenCalledTimes(2);
    expect(sentIds(0)).toEqual(hotelIds.slice(0, 20));
    expect(sentIds(1)).toEqual(hotelIds.slice(20));
    expect(json.prices).toHaveLength(40);
    expect(json.prices[0]).toEqual({ hotelId: 1, unavailable: true, failed: true });
    expect(json.prices[20].dailyRate).toBe(100.5);
  });

  it("remembers prices for 15 minutes, per search, with their original time", async () => {
    reply({ results: [rate(1)] });
    await post(BODY);

    vi.setSystemTime(START.getTime() + 14 * 60_000);
    const { json } = await post(BODY);
    expect(agoda).toHaveBeenCalledTimes(1);
    expect(json.prices[0].fetchedAt).toBe(START.toISOString());

    reply({ results: [rate(1)] });
    await post({ ...BODY, adults: 3 });
    expect(agoda).toHaveBeenCalledTimes(2);

    vi.setSystemTime(START.getTime() + 16 * 60_000);
    reply({ results: [rate(1)] });
    await post(BODY);
    expect(agoda).toHaveBeenCalledTimes(3);
  });

  it("gives up after 8 seconds, then tries again next time", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    agoda.mockRejectedValueOnce(new DOMException("slow", "TimeoutError"));
    const { response, json } = await post(BODY);

    expect(timeout).toHaveBeenCalledWith(8_000);
    expect(agoda.mock.calls[0][1]?.signal).toBe(timeout.mock.results[0].value);
    expect(response.status).toBe(200);
    expect(json.prices).toEqual([{ hotelId: 1, unavailable: true, failed: true }]);
    expect(log).toHaveBeenCalledWith(expect.any(String), { reason: "TimeoutError" });

    reply({ results: [rate(1)] });
    expect((await post(BODY)).json.prices[0].dailyRate).toBe(100.5);
  });

  it.each([
    [401, { error: { id: 108, message: "x" } }, 108],
    [403, { error: { id: 105, message: "x" } }, 105],
    [503, "not the expected shape", null],
  ])("reports unavailable and logs the code for a %s", async (status, body, errorId) => {
    reply(body, status);
    const { response, json } = await post(BODY);
    expect(response.status).toBe(200);
    expect(json.prices).toEqual([{ hotelId: 1, unavailable: true, failed: true }]);
    expect(log).toHaveBeenCalledWith(expect.any(String), { status, errorId });
  });

  it("treats error 911 as no rooms, and remembers it", async () => {
    reply({ error: { id: 911, message: "No search result" } });
    expect((await post(BODY)).json.prices).toEqual([{ hotelId: 1, unavailable: true }]);
    await post(BODY);
    expect(agoda).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });

  it("never passes on a price it cannot trust", async () => {
    reply({
      results: [
        rate(1, { dailyRate: 0 }),
        rate(2, { currency: "THB" }),
        rate(3, { dailyRate: "cheap" }),
        rate(4, { crossedOutRate: 0 }),
        rate(5, { crossedOutRate: 90, landingURL: "https://evil.example/agoda.com" }),
      ],
    });
    const { json } = await post({ ...BODY, hotelIds: [1, 2, 3, 4, 5] });
    expect(json.prices.slice(0, 3)).toEqual(
      [1, 2, 3].map((hotelId) => ({ hotelId, unavailable: true })),
    );
    expect(json.prices[3]).toMatchObject({ dailyRate: 100.5, crossedOutRate: null });
    expect(json.prices[4].crossedOutRate).toBeNull();
    expect(json.prices[4].landingURL).toMatch(
      /^https:\/\/www\.agoda\.com\/partners\/partnersearch\.aspx\?cid=99&hid=5&/,
    );
  });

  it("reports unavailable when the account is not set up", async () => {
    vi.stubEnv("AGODA_API_KEY", "");
    expect((await post(BODY)).json.prices).toEqual([{ hotelId: 1, unavailable: true, failed: true }]);
    expect(agoda).not.toHaveBeenCalled();
  });

  it("allows 30 requests a minute from one address", async () => {
    agoda.mockImplementation(async () => Response.json({ results: [rate(1)] }));
    for (let i = 0; i < 30; i++) {
      expect((await post(BODY)).response.status).toBe(200);
    }
    const { response } = await post(BODY);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect((await post(BODY, "2.2.2.2")).response.status).toBe(200);

    vi.setSystemTime(START.getTime() + 60_000);
    expect((await post(BODY)).response.status).toBe(200);
  });
});
