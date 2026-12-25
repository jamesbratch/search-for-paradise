import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flightCity } from "./cities";
import { aviasalesSearchCode, aviasalesSearchUrl, flightPreviewText, flightSourceNote, formatFlightTime } from "./preview";
import {
  createFlightService,
  DEFAULT_BACKOFF_MS,
  type FlightQuery,
  LINK_CACHE_MS,
  PRICES_CACHE_MS,
  summarise,
  VIA_RETRY_MS,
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

/** A GraphQL ticket that changes at these airports ("SGN", or "BKK>DMK" for a change of airport). */
const changing = (...at: string[]) => ({
  origin_airport_iata: "MNL",
  destination_airport_iata: "CEB",
  number_of_changes: at.length,
  segments: [{ transfers: at.map((a) => ({ at: a.split(">")[0], to: a.split(">").at(-1) })) }],
});
const graphql = (rows: unknown[]) => Response.json({ data: { prices_one_way: rows } });

/** Answers by endpoint and the "direct" parameter. */
function api({
  direct = [] as unknown[],
  any = [] as unknown[],
  link = (): Response => links(),
  routes = () => graphql([]),
  byMarket,
}: {
  direct?: unknown[];
  any?: unknown[];
  link?: () => Response;
  routes?: () => Response;
  byMarket?: Record<string, { direct: unknown[]; any: unknown[] }>;
} = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/links/v1/create") return link();
    if (url.pathname === "/graphql/v1/query") return routes();
    const market = url.searchParams.get("market")!;
    const rows = byMarket?.[market] ?? { direct, any };
    return prices(url.searchParams.get("direct") === "true" ? rows.direct : rows.any);
  });
}

const urlOf = (call: Parameters<typeof fetch>) => new URL(String(call[0]));
const priceCalls = (fetchFn: ReturnType<typeof api>) =>
  fetchFn.mock.calls.filter((c) => urlOf(c).pathname.endsWith("prices_for_dates"));
const routeCalls = (fetchFn: ReturnType<typeof api>) =>
  fetchFn.mock.calls.filter((c) => urlOf(c).pathname === "/graphql/v1/query");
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
    expect(flightPreviewText({ ...base, withStops: { priceUsd: 58, transfers: 1, via: null, totalMinutes: null } })).toBe(
      "No direct flights found in recent searches · usually 1 stop · from US$58",
    );
    expect(flightPreviewText({ ...base, status: "none" })).toBeNull();
    expect(flightPreviewText({ ...base, status: "unavailable" })).toBeNull();
  });

  it("adds the change and the whole trip's time to connecting flights when known", () => {
    const text = (stops: object) =>
      flightPreviewText({
        status: "ok",
        liveUrl: null,
        direct: null,
        withStops: { priceUsd: 108, transfers: 1, via: null, totalMinutes: null, ...stops },
      });
    const start = "No direct flights found in recent searches · usually";
    const via = ["Ho Chi Minh City"];
    expect(text({ via, totalMinutes: { shortest: 250, longest: 250 } })).toBe(
      `${start} 1 stop via Ho Chi Minh City · about 4 h 10 min · from US$108`,
    );
    expect(text({ via })).toBe(`${start} 1 stop via Ho Chi Minh City · from US$108`);
    expect(text({ totalMinutes: { shortest: 240, longest: 260 } })).toBe(`${start} 1 stop · about 4 h 10 min · from US$108`);
    // Far apart: both ends, never one figure that hides the overnight wait.
    expect(text({ via, totalMinutes: { shortest: 190, longest: 790 } })).toBe(
      `${start} 1 stop via Ho Chi Minh City · 3 h 10 min to 13 h 10 min · from US$108`,
    );
    expect(text({ transfers: 2, via: ["Iloilo", "Singapore"] })).toBe(`${start} 2 stops via Iloilo and Singapore · from US$108`);
  });

  it("names the month the prices are for", () => {
    expect(flightSourceNote("2027-02-06")).toBe("From recent searches in February 2027 on Aviasales, not live.");
    expect(flightSourceNote("2027-12-31")).toContain("in December 2027");
  });

  it("shows an airport it has no city for as its code", () => {
    expect([flightCity("SGN"), flightCity("DMK"), flightCity("XYZ")]).toEqual(["Ho Chi Minh City", "Bangkok (DMK)", "XYZ"]);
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
      withStops: { priceUsd: 60, transfers: 1, via: null, totalMinutes: null },
    });
  });

  it("gives the whole trip's time, of the tickets with the usual number of stops only", () => {
    const tickets = [ticket(80, 2, 300, { duration: 2000 }), ticket(60, 1, 125, { duration: 650 }), ticket(70, 1, 130, { duration: 190 })];
    expect(summarise(tickets as never).withStops?.totalMinutes).toEqual({ shortest: 190, longest: 650 });
    // Not longer than the time in the air: not the whole trip.
    expect(summarise([ticket(60, 1, 125, { duration: 125 })] as never).withStops?.totalMinutes).toBeNull();
    expect(summarise([ticket(60, 1, 125, { duration: undefined })] as never).withStops?.totalMinutes).toBeNull();
  });

  it("names the change only when most of those tickets share it", () => {
    const via = (...changes: (string[] | null)[]) => summarise([ticket(60, 1)] as never, changes).withStops?.via;
    expect(via(["SGN"], ["SGN"], ["HAN"], ["HAN", "DAD"], null)).toEqual(["Ho Chi Minh City"]);
    expect(via(["SGN"], ["HAN"])).toBeNull();
    expect(via(null)).toBeNull();
    expect(via()).toBeNull();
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
    expect((await getFlightPreview(QUERY)).withStops).toMatchObject({ priceUsd: 60, transfers: 1 });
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
    expect((await getFlightPreview(QUERY)).withStops).toMatchObject({ priceUsd: 70, transfers: 1 });
    expect(priceCalls(fetchFn).map((c) => urlOf(c).searchParams.get("market"))).toEqual(["ph", "ph", "us", "us"]);
  });

  it("is 'none' when neither market has tickets, and keeps the live search link", async () => {
    const fetchFn = api();
    const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
    expect(await getFlightPreview(QUERY)).toEqual({ status: "none", direct: null, withStops: null, liveUrl: PARTNER });
  });

  describe("where connecting flights change", () => {
    const stops = [ticket(108, 1, 125, { duration: 250 })];

    it("asks once per route and month, with the token in a header only", async () => {
      let time = 0;
      const fetchFn = api({ any: stops, routes: () => graphql([changing("SGN"), changing("SGN")]) });
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
      const [a, b] = await Promise.all([getFlightPreview(QUERY), getFlightPreview(QUERY)]);
      expect(a.withStops).toEqual({
        priceUsd: 108,
        transfers: 1,
        via: ["Ho Chi Minh City"],
        totalMinutes: { shortest: 250, longest: 250 },
      });
      expect(b).toEqual(a);
      await getFlightPreview({ ...QUERY, date: "2027-02-20" });
      const [call, ...more] = routeCalls(fetchFn);
      expect(more).toHaveLength(0);
      expect(String(call[0])).toBe("https://api.travelpayouts.com/graphql/v1/query");
      expect(new Headers(call[1]?.headers).get("X-Access-Token")).toBe(TOKEN);
      expect(String(call[1]?.body)).not.toContain(TOKEN);
      expect(JSON.parse(String(call[1]?.body)).query).toContain('origin:"MNL",destination:"CEB",depart_months:"2027-02-01"');
      time += PRICES_CACHE_MS + 1;
      await getFlightPreview(QUERY);
      expect(routeCalls(fetchFn)).toHaveLength(2);
    });

    it("doesn't ask when a direct flight or nothing was found", async () => {
      for (const found of [{ direct: [ticket(31, 0)], any: stops }, {}]) {
        const fetchFn = api(found);
        await createFlightService({ env: ENV, fetchFn }).getFlightPreview(QUERY);
        expect(routeCalls(fetchFn)).toHaveLength(0);
      }
    });

    it("names no city for a change of airport, or for other airports' tickets", async () => {
      for (const row of [changing("BKK>DMK"), { ...changing("SGN"), origin_airport_iata: "CRK" }, { ...changing("SGN"), number_of_changes: 2 }]) {
        const fetchFn = api({ any: stops, routes: () => graphql([row]) });
        const { withStops } = await createFlightService({ env: ENV, fetchFn }).getFlightPreview(QUERY);
        expect(withStops).toMatchObject({ priceUsd: 108, via: null });
      }
    });

    it("still shows the price and time when that request fails, and asks again after an hour", async () => {
      for (const bad of [() => new Response("x", { status: 500 }), () => Response.json({ errors: [{}] }), () => new Response("not json")]) {
        let time = 0;
        let fail = true;
        const fetchFn = api({ any: stops, routes: () => (fail ? bad() : graphql([changing("SGN")])) });
        const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
        expect(await getFlightPreview(QUERY)).toMatchObject({
          status: "ok",
          withStops: { priceUsd: 108, via: null, totalMinutes: { shortest: 250, longest: 250 } },
        });
        fail = false;
        await getFlightPreview(QUERY);
        expect(routeCalls(fetchFn)).toHaveLength(1);
        time += VIA_RETRY_MS + 1;
        expect((await getFlightPreview(QUERY)).withStops?.via).toEqual(["Ho Chi Minh City"]);
      }
      for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toContain(TOKEN);
    });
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
