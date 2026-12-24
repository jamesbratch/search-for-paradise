import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aviasalesSearchCode, aviasalesSearchUrl, flightPreviewText, formatFlightTime } from "./preview";
import {
  createFlightService,
  DEFAULT_BACKOFF_MS,
  type FlightQuery,
  LINK_CACHE_MS,
  PRICES_CACHE_MS,
  summarise,
} from "./service";

// The Travelpayouts APIs are always mocked: no test sends a real request.
const TOKEN = "test-token-not-real";
const ENV = { TRAVELPAYOUTS_TOKEN: TOKEN, TRAVELPAYOUTS_MARKER: "11111", TRAVELPAYOUTS_TRS: "22222" };
const QUERY: FlightQuery = { origin: "MNL", destination: "CEB", date: "2027-02-04", adults: 2, market: "ph" };
const PARTNER = "https://tp.media/r?campaign_id=100&marker=11111&p=4114&sub_id=sfp-flight&trs=22222&u=x";

const ticket = (price: number, transfers: number, duration_to: number | null = 90, extra = {}) => ({
  origin: "MNL",
  destination: "CEB",
  origin_airport: "MNL",
  destination_airport: "CEB",
  price,
  airline: "5J",
  flight_number: "583",
  departure_at: "2027-02-04T23:15:00+08:00",
  transfers,
  return_transfers: 0,
  duration: duration_to ?? 0,
  duration_to,
  duration_back: 0,
  link: "/search/MNL0402CEB1?t=abc",
  ...extra,
});

const prices = (rows: unknown[]) => Response.json({ success: true, data: rows, currency: "usd" });
const links = (partner_url = PARTNER, code = "success") =>
  Response.json({
    result: {
      trs: 22222,
      marker: 11111,
      shorten: false,
      links: [{ url: "https://www.aviasales.com/search/MNL0402CEB2", code, partner_url }],
    },
    code: "success",
    status: 200,
  });

/** Answers by endpoint and the "direct" parameter. */
function api({
  direct = [] as unknown[],
  any = [] as unknown[],
  link = (): Response => links(),
  byMarket,
}: {
  direct?: unknown[];
  any?: unknown[];
  link?: () => Response;
  byMarket?: Record<string, { direct: unknown[]; any: unknown[] }>;
} = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/links/v1/create") return link();
    const market = url.searchParams.get("market")!;
    const rows = byMarket?.[market] ?? { direct, any };
    return prices(url.searchParams.get("direct") === "true" ? rows.direct : rows.any);
  });
}

const urlOf = (call: Parameters<typeof fetch>) => new URL(String(call[0]));
const priceCalls = (fetchFn: ReturnType<typeof api>) =>
  fetchFn.mock.calls.filter((c) => urlOf(c).pathname.endsWith("prices_for_dates"));
const linkCalls = (fetchFn: ReturnType<typeof api>) =>
  fetchFn.mock.calls.filter((c) => urlOf(c).pathname === "/links/v1/create");

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("flight preview wording", () => {
  it("formats flight times", () => {
    expect(formatFlightTime(50)).toBe("50 min");
    expect(formatFlightTime(60)).toBe("1 h");
    expect(formatFlightTime(75)).toBe("1 h 15 min");
  });

  it("writes only what the data says", () => {
    const base = { status: "ok" as const, liveUrl: null, direct: null, withStops: null };
    expect(flightPreviewText({ ...base, direct: { priceUsd: 31, durationMinutes: 75 } })).toBe(
      "Direct flights found · about 1 h 15 min · from US$31",
    );
    expect(flightPreviewText({ ...base, withStops: { priceUsd: 58, transfers: 1 } })).toBe(
      "No direct flights found in recent searches · usually 1 stop · from US$58",
    );
    expect(flightPreviewText({ ...base, status: "none" })).toBeNull();
    expect(flightPreviewText({ ...base, status: "unavailable" })).toBeNull();
  });

  it("builds Aviasales' search code: origin, DDMM, destination, adults", () => {
    expect(aviasalesSearchCode("MNL", "CEB", "2027-02-04", 2)).toBe("MNL0402CEB2");
    expect(aviasalesSearchUrl("CEB", "IAO", "2027-12-31", 1)).toBe("https://www.aviasales.com/search/CEB3112IAO1");
  });
});

describe("summarise", () => {
  it("finds direct flights from either answer: cheapest price, median time to 5 min", () => {
    expect(summarise([ticket(40, 0, 95), ticket(31, 0, 90), ticket(25, 1, 300), ticket(35, 0, 100)] as never)).toEqual({
      status: "ok",
      direct: { priceUsd: 31, durationMinutes: 95 },
      withStops: null,
    });
  });

  it("gives the usual number of stops and the cheapest price when nothing is non-stop", () => {
    expect(summarise([ticket(80, 2), ticket(60, 1), ticket(70, 1)] as never)).toEqual({
      status: "ok",
      direct: null,
      withStops: { priceUsd: 60, transfers: 1 },
    });
  });

  it("has no time when the API gives none", () => {
    expect(summarise([ticket(31, 0, null)] as never).direct).toEqual({ priceUsd: 31, durationMinutes: null });
  });

  it("is 'none' with no tickets", () => {
    expect(summarise([])).toEqual({ status: "none", direct: null, withStops: null });
  });
});

describe("createFlightService", () => {
  it("asks prices_for_dates twice (direct and any stops) for the month, with the token in a header only", async () => {
    const fetchFn = api({ direct: [ticket(31, 0, 90)], any: [ticket(31, 0, 90), ticket(25, 1, 240)] });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    const preview = await getFlightPreview(QUERY);
    expect(preview).toEqual({
      status: "ok",
      direct: { priceUsd: 31, durationMinutes: 90 },
      withStops: null,
      liveUrl: PARTNER,
    });
    const calls = priceCalls(fetchFn);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const url = urlOf(call);
      expect(url.origin + url.pathname).toBe("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        origin: "MNL",
        destination: "CEB",
        departure_at: "2027-02",
        one_way: "true",
        currency: "usd",
        market: "ph",
        sorting: "price",
      });
      expect(url.toString()).not.toContain(TOKEN);
      expect(new Headers(call[1]?.headers).get("X-Access-Token")).toBe(TOKEN);
      expect(new Headers(call[1]?.headers).get("Accept-Encoding")).toBe("gzip");
    }
    expect(calls.map((c) => urlOf(c).searchParams.get("direct")).sort()).toEqual(["false", "true"]);
  });

  it("counts a flight found by both answers once", async () => {
    const same = ticket(31, 0, 60);
    const fetchFn = api({
      direct: [same, ticket(35, 0, 60, { flight_number: "1" })],
      any: [same, ticket(40, 0, 70, { flight_number: "2" }), ticket(41, 0, 70, { flight_number: "3" })],
    });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    // 60, 60, 70, 70 → 65; with the shared flight counted twice it would be 60.
    expect((await getFlightPreview(QUERY)).direct).toEqual({ priceUsd: 31, durationMinutes: 65 });
  });

  it("only counts tickets between the two airports asked for", async () => {
    const fetchFn = api({ any: [ticket(20, 0, 90, { origin_airport: "CRK" }), ticket(60, 1, 200)] });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    expect((await getFlightPreview(QUERY)).withStops).toEqual({ priceUsd: 60, transfers: 1 });
  });

  it("caches prices per route and month for 12 hours", async () => {
    let time = 1_000_000;
    const fetchFn = api({ direct: [ticket(31, 0)] });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
    await getFlightPreview(QUERY);
    await getFlightPreview({ ...QUERY, date: "2027-02-20" }); // same month
    expect(priceCalls(fetchFn)).toHaveLength(2);
    await getFlightPreview({ ...QUERY, date: "2027-03-01" }); // another month
    expect(priceCalls(fetchFn)).toHaveLength(4);
    time += PRICES_CACHE_MS + 1;
    await getFlightPreview(QUERY);
    expect(priceCalls(fetchFn)).toHaveLength(6);
  });

  it("shares one lookup between requests at the same time", async () => {
    const fetchFn = api({ direct: [ticket(31, 0)] });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    await Promise.all([getFlightPreview(QUERY), getFlightPreview(QUERY)]);
    expect(priceCalls(fetchFn)).toHaveLength(2);
  });

  it("tries the US market when the origin's market has nothing", async () => {
    const fetchFn = api({ byMarket: { ph: { direct: [], any: [] }, us: { direct: [], any: [ticket(70, 1)] } } });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    expect((await getFlightPreview(QUERY)).withStops).toEqual({ priceUsd: 70, transfers: 1 });
    expect(priceCalls(fetchFn).map((c) => urlOf(c).searchParams.get("market"))).toEqual(["ph", "ph", "us", "us"]);
  });

  it("is 'none' when neither market has tickets, and keeps the live search link", async () => {
    const fetchFn = api();
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    expect(await getFlightPreview(QUERY)).toEqual({ status: "none", direct: null, withStops: null, liveUrl: PARTNER });
  });

  it("stops at its own daily cap", async () => {
    const fetchFn = api({ direct: [ticket(31, 0)] });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, dailyCalls: 3 });
    expect((await getFlightPreview(QUERY)).status).toBe("ok");
    // The next route needs 2 calls; only 1 is left.
    expect((await getFlightPreview({ ...QUERY, destination: "IAO" })).status).toBe("unavailable");
    expect(priceCalls(fetchFn)).toHaveLength(3);
    // Cached routes still answer.
    expect((await getFlightPreview(QUERY)).status).toBe("ok");
  });

  it("backs off after a 429 for X-Rate-Limit-Reset seconds, then asks again", async () => {
    let time = 0;
    let limited = true;
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (new URL(String(input)).pathname === "/links/v1/create") return links();
      return limited
        ? new Response("{}", { status: 429, headers: { "X-Rate-Limit-Reset": "30" } })
        : prices([ticket(31, 0)]);
    });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
    expect((await getFlightPreview(QUERY)).status).toBe("unavailable");
    const asked = priceCalls(fetchFn as never).length;
    limited = false;
    time += 29_000;
    expect((await getFlightPreview(QUERY)).status).toBe("unavailable");
    expect(priceCalls(fetchFn as never)).toHaveLength(asked); // nothing sent while paused
    time += 2_000;
    expect((await getFlightPreview(QUERY)).status).toBe("ok");
    expect(warn).toHaveBeenCalledWith("[flights] prices_for_dates HTTP 429");
  });

  it("backs off for a minute after a 429 without a reset time", async () => {
    let time = 0;
    const fetchFn = vi.fn<typeof fetch>(async (input) =>
      new URL(String(input)).pathname === "/links/v1/create" ? links() : new Response("{}", { status: 429 }),
    );
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
    await getFlightPreview(QUERY);
    const asked = priceCalls(fetchFn as never).length;
    time += DEFAULT_BACKOFF_MS - 1;
    await getFlightPreview(QUERY);
    expect(priceCalls(fetchFn as never)).toHaveLength(asked);
  });

  it("doesn't remember errors, and logs only status codes, never the token", async () => {
    let fail = true;
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (new URL(String(input)).pathname === "/links/v1/create") return links();
      return fail ? new Response("oops", { status: 500 }) : prices([ticket(31, 0)]);
    });
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    expect((await getFlightPreview(QUERY)).status).toBe("unavailable");
    fail = false;
    expect((await getFlightPreview(QUERY)).status).toBe("ok");
    expect(warn).toHaveBeenCalledWith("[flights] prices_for_dates HTTP 500");
    for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toContain(TOKEN);
  });

  it("is unavailable, asking nothing, without a token", async () => {
    const fetchFn = api();
    const { getFlightPreview } = createFlightService({ env: {}, fetchFn });
    expect(await getFlightPreview(QUERY)).toEqual({ status: "unavailable", direct: null, withStops: null, liveUrl: null });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  describe("partner link", () => {
    it("converts Aviasales' search URL with the marker, project and sub_id sfp-flight", async () => {
      const fetchFn = api({ direct: [ticket(31, 0)] });
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
      await getFlightPreview(QUERY);
      const [call] = linkCalls(fetchFn);
      expect(String(call[0])).toBe("https://api.travelpayouts.com/links/v1/create");
      expect(call[1]?.method).toBe("POST");
      expect(new Headers(call[1]?.headers).get("X-Access-Token")).toBe(TOKEN);
      expect(JSON.parse(String(call[1]?.body))).toEqual({
        trs: 22222,
        marker: 11111,
        shorten: false,
        links: [{ url: "https://www.aviasales.com/search/MNL0402CEB2", sub_id: "sfp-flight" }],
      });
    });

    it("caches the partner link per route, date and adults for 24 hours", async () => {
      let time = 0;
      const fetchFn = api({ direct: [ticket(31, 0)] });
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
      await getFlightPreview(QUERY);
      await getFlightPreview(QUERY);
      expect(linkCalls(fetchFn)).toHaveLength(1);
      await getFlightPreview({ ...QUERY, adults: 3 });
      await getFlightPreview({ ...QUERY, date: "2027-02-05" });
      expect(linkCalls(fetchFn)).toHaveLength(3);
      time += LINK_CACHE_MS + 1;
      await getFlightPreview(QUERY);
      expect(linkCalls(fetchFn)).toHaveLength(4);
    });

    it("has no link when the conversion fails, never a plain Aviasales link", async () => {
      for (const link of [
        () => new Response("{}", { status: 500 }),
        () => links(PARTNER, "error"),
        () => links("http://tp.media/r?x"),
        () => links("not a url"),
        () => Response.json({ code: "error" }),
      ]) {
        const fetchFn = api({ direct: [ticket(31, 0)], link });
        const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
        const preview = await getFlightPreview(QUERY);
        expect(preview.status).toBe("ok");
        expect(preview.liveUrl).toBeNull();
      }
    });

    it("has no link without the marker or project id, and doesn't ask", async () => {
      const fetchFn = api({ direct: [ticket(31, 0)] });
      const { getFlightPreview } = createFlightService({ env: { TRAVELPAYOUTS_TOKEN: TOKEN }, fetchFn });
      expect((await getFlightPreview(QUERY)).liveUrl).toBeNull();
      expect(linkCalls(fetchFn)).toHaveLength(0);
    });
  });
});
