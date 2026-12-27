import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flightCity } from "./cities";
import { aviasalesSearchCode, aviasalesSearchUrl, farAirportLines, flightPreviewText, flightSourceNote, formatFlightTime, replacedAirportLines, ticketAirportsText } from "./preview";
import {
  createFlightService,
  DEFAULT_BACKOFF_MS,
  type FlightQuery,
  LINK_CACHE_MS,
  nearbyMonths,
  PRICES_CACHE_MS,
  SILENT_CACHE_MS,
  summarise,
  VIA_RETRY_MS,
} from "./service";

// The Travelpayouts APIs are always mocked: no test sends a real request.
const TOKEN = "test-token-not-real";
const ENV = { TRAVELPAYOUTS_TOKEN: TOKEN, TRAVELPAYOUTS_MARKER: "11111", TRAVELPAYOUTS_TRS: "22222" };
const only = (iata: string) => [{ code: iata, airports: [{ iata, name: `${iata} Airport` }] }];
const QUERY: FlightQuery = { from: only("MNL"), to: only("CEB"), date: "2027-02-04", adults: 2, market: "ph" };
const AIRPORTS = {
  from: { iata: "MNL", name: "MNL Airport" },
  to: { iata: "CEB", name: "CEB Airport" },
  fromReplaced: false,
  toReplaced: false,
  several: false,
};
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
  anyMonth = {},
}: {
  direct?: unknown[];
  any?: unknown[];
  link?: () => Response;
  routes?: () => Response;
  /** What a search without a date finds, by market. */
  anyMonth?: Record<string, unknown[]>;
  byMarket?: Record<string, { direct: unknown[]; any: unknown[] }>;
} = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/links/v1/create") return link();
    if (url.pathname === "/graphql/v1/query") return routes();
    const market = url.searchParams.get("market")!;
    if (!url.searchParams.has("departure_at")) return prices(anyMonth[market] ?? []);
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
  const DAY = "2027-02-06";

  it("formats flight times", () => {
    expect(formatFlightTime(50)).toBe("50 min");
    expect(formatFlightTime(60)).toBe("1 h");
    expect(formatFlightTime(75)).toBe("1 h 15 min");
  });

  it("writes only what the data says", () => {
    const base = { status: "ok" as const, month: "2027-02", airports: null, liveUrl: null, direct: null, withStops: null };
    expect(flightPreviewText({ ...base, direct: { priceUsd: 31, durationMinutes: 75 } }, DAY)).toBe(
      "Direct flights found · about 1 h 15 min · from US$31",
    );
    expect(flightPreviewText({ ...base, withStops: { priceUsd: 58, tickets: 3, transfers: 1, via: null, totalMinutes: null } }, DAY)).toBe(
      "No direct flights found in recent searches · usually 1 stop · from US$58",
    );
    expect(flightPreviewText({ ...base, status: "none" }, DAY)).toBeNull();
    expect(flightPreviewText({ ...base, status: "unavailable" }, DAY)).toBeNull();
  });

  it("adds the change and the whole trip's time to connecting flights when known", () => {
    const text = (stops: object) =>
      flightPreviewText({
        status: "ok",
        month: "2027-02",
        airports: null,
        liveUrl: null,
        direct: null,
        withStops: { priceUsd: 108, tickets: 3, transfers: 1, via: null, totalMinutes: null, ...stops },
      }, DAY);
    const start = "No direct flights found in recent searches · usually";
    const via = ["Ho Chi Minh City"];
    expect(text({ via, totalMinutes: { shortest: 250, longest: 250 } })).toBe(
      `${start} 1 stop via Ho Chi Minh City · about 4 h 10 min · from US$108`,
    );
    expect(text({ via })).toBe(`${start} 1 stop via Ho Chi Minh City · from US$108`);
    expect(text({ totalMinutes: { shortest: 240, longest: 260 } })).toBe(`${start} 1 stop · about 4 h 10 min · from US$108`);
    // Far apart: the fastest, and the cheapest one's own time, which may have an overnight wait.
    const wide = { shortest: 190, longest: 790 };
    const fastest = `${start} 1 stop via Ho Chi Minh City · fastest 3 h 10 min · from US$108`;
    expect(text({ via, totalMinutes: { ...wide, cheapest: 790 } })).toBe(`${fastest}, taking 13 h 10 min`);
    expect(text({ via, totalMinutes: { ...wide, cheapest: 191 } })).toBe(fastest);
    expect(text({ via, totalMinutes: wide })).toBe(fastest);
    expect(text({ transfers: 2, via: ["Iloilo", "Singapore"] })).toBe(`${start} 2 stops via Iloilo and Singapore · from US$108`);
  });

  it("says 'usually' only from three tickets on, else how many searches it is from", () => {
    const text = (stops: object, month = "2027-02") =>
      flightPreviewText({
        status: "ok", month, airports: null, liveUrl: null, direct: null,
        withStops: { priceUsd: 108, tickets: 3, transfers: 1, via: null, totalMinutes: null, ...stops },
      }, DAY)!.replace("No direct flights found in recent searches · ", "");
    expect(text({})).toBe("usually 1 stop · from US$108");
    expect(text({ tickets: 2 })).toBe("1 stop · from US$108 · from 2 recent searches");
    expect(text({ tickets: 1, via: ["Hanoi"] })).toBe("1 stop via Hanoi · from US$108 · from 1 recent search");
    expect(text({ tickets: 2, otherTransfers: 2, via: ["Hanoi"] })).toBe("1 or 2 stops · from US$108 · from 2 recent searches");
    expect(text({ tickets: 1 }, "2027-03")).toBe("1 stop · from US$108 · from 1 recent search in March 2027");
  });

  it("names the month the prices are for", () => {
    const ok = { status: "ok" as const, airports: null, liveUrl: null, direct: { priceUsd: 31, durationMinutes: 75 }, withStops: null };
    expect(flightSourceNote({ ...ok, month: "2027-02" }, DAY)).toBe("From recent searches in February 2027 on Aviasales, not live.");
    const near = { ...ok, month: "2027-03" };
    expect(flightPreviewText(near, DAY)).toBe(
      "Direct flights found · about 1 h 15 min · from US$31 · from recent searches in March 2027",
    );
    expect(flightSourceNote(near, DAY)).toBe("No recent data for February 2027. Prices are from Aviasales, not live.");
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
      withStops: { priceUsd: 60, tickets: 3, transfers: 1, via: null, totalMinutes: null },
    });
  });

  it("says when the only two tickets have different numbers of stops", () => {
    expect(summarise([ticket(80, 2), ticket(60, 1)] as never).withStops).toMatchObject({ tickets: 2, transfers: 1, otherTransfers: 2 });
    expect(summarise([ticket(80, 1), ticket(60, 1)] as never).withStops).not.toHaveProperty("otherTransfers");
  });

  it("gives the whole trip's time, of every ticket and of the cheapest", () => {
    const tickets = [ticket(80, 2, 300, { duration: 2000 }), ticket(60, 1, 125, { duration: 650 }), ticket(70, 1, 130, { duration: 190 })];
    expect(summarise(tickets as never).withStops?.totalMinutes).toEqual({ shortest: 190, longest: 2000, cheapest: 650 });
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
      month: "2027-02",
      airports: AIRPORTS,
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

  it("lists the airports direct flights were found to, once a day, and null when it can't be asked", async () => {
    let ok = true;
    const fetchFn = vi.fn(async (url: URL | RequestInfo) => {
      if (!ok) return new Response("", { status: 500 });
      const q = new URL(String(url)).searchParams;
      expect([q.get("origin"), q.get("destination"), q.get("direct"), q.get("unique")]).toEqual([q.get("origin"), null, "true", "true"]);
      const to = q.get("market") === "ph" ? ["CEB", "MNL"] : ["CEB", "CRK"];
      return Response.json({ success: true, data: [...to.map((d) => ({ origin_airport: "IAO", destination_airport: d, price: 40, transfers: 0 })), { origin_airport: "IAO", destination_airport: "SIN", price: 90, transfers: 1 }] });
    });
    const { getDirectAirports } = createFlightService({ env: ENV, fetchFn: fetchFn as typeof fetch });
    const end = (iata: string) => ({ code: iata, airports: [{ iata, name: iata }] });
    expect(await getDirectAirports(end("IAO"), "ph")).toEqual(["CEB", "MNL", "CRK"]);
    await getDirectAirports(end("IAO"), "ph");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    ok = false;
    expect(await getDirectAirports(end("DGT"), "ph")).toBeNull();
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
    expect(await getFlightPreview(QUERY)).toEqual({
      status: "none",
      month: null,
      airports: AIRPORTS,
      direct: null,
      withStops: null,
      liveUrl: PARTNER,
    });
  });

  describe("when the leg's month has no tickets", () => {
    const NOW = Date.parse("2026-12-25T00:00:00Z");
    const on = (day: string, price: number, transfers = 1) =>
      ticket(price, transfers, 130, { duration: 350, departure_at: `${day}T10:25:00+07:00` });
    const undated = (fetchFn: ReturnType<typeof api>) =>
      priceCalls(fetchFn).filter((c) => !urlOf(c).searchParams.has("departure_at"));
    const lookUp = async (rows: unknown[], more: Parameters<typeof api>[0] = {}, now = NOW) => {
      const fetchFn = api({ anyMonth: { ph: rows }, ...more });
      const service = createFlightService({ env: ENV, fetchFn, now: () => now });
      return { fetchFn, service, preview: await service.getFlightPreview(QUERY) };
    };

    it("goes up to 2 months either side, nearest first, the later one of a pair first", () => {
      expect(nearbyMonths("2027-02")).toEqual(["2027-03", "2027-01", "2027-04", "2026-12"]);
      expect(nearbyMonths("2026-12")).toEqual(["2027-01", "2026-11", "2027-02", "2026-10"]);
    });

    it("takes the first month with tickets and never mixes months", async () => {
      const rows = [on("2026-12-29", 60), on("2027-01-06", 70), on("2027-03-04", 110), on("2027-04-02", 50)];
      const cheapest = async (tickets: unknown[]) => {
        const { month, withStops } = (await lookUp(tickets)).preview;
        return [month, withStops?.priceUsd];
      };
      expect(await cheapest(rows)).toEqual(["2027-03", 110]); // March wins the tie with January
      expect(await cheapest([rows[0], rows[1], rows[3]])).toEqual(["2027-01", 70]);
      expect(await cheapest([rows[0], rows[3]])).toEqual(["2027-04", 50]);
      expect(await cheapest([rows[0]])).toEqual(["2026-12", 60]);
    });

    it("is 'none' when only months further away, or already past, have tickets", async () => {
      expect((await lookUp([on("2027-05-01", 50), on("2026-11-30", 50)])).preview).toMatchObject({ status: "none", month: null });
      const later = Date.parse("2027-02-01T00:00:00Z");
      expect((await lookUp([on("2027-01-20", 50)], {}, later)).preview.status).toBe("none");
    });

    it("finds a direct flight there, however many cheaper tickets have stops", async () => {
      const rows = [...Array.from({ length: 40 }, (_, i) => on("2027-03-04", 20 + i)), on("2027-03-09", 200, 0)];
      const { preview } = await lookUp(rows.map((r, i) => ({ ...r, flight_number: String(i) })));
      expect(preview).toMatchObject({ month: "2027-03", direct: { priceUsd: 200 }, withStops: null });
    });

    it("asks where the flights change for that same month", async () => {
      const { fetchFn, preview } = await lookUp([on("2027-03-04", 110)], { routes: () => graphql([changing("SGN")]) });
      expect(preview.withStops).toEqual({
        priceUsd: 110,
        tickets: 1,
        transfers: 1,
        via: ["Ho Chi Minh City"],
        totalMinutes: { shortest: 350, longest: 350, cheapest: 350 },
      });
      expect(String(routeCalls(fetchFn)[0][1]?.body)).toContain('depart_months:\\"2027-03-01\\"');
    });

    it("prefers a nearer month from the US market to a further one from the origin's", async () => {
      const anyMonth = { ph: [on("2027-04-02", 50)], us: [on("2027-03-04", 110)] };
      expect((await lookUp([], { anyMonth })).preview).toMatchObject({ month: "2027-03", withStops: { priceUsd: 110 } });
    });

    it("isn't asked when the leg's month has tickets, and is remembered for 12 hours", async () => {
      expect(undated((await lookUp([on("2027-03-04", 110)], { any: [ticket(108, 1)] })).fetchFn)).toHaveLength(0);
      const { fetchFn, service, preview } = await lookUp([on("2027-03-04", 110)]);
      expect(await service.getFlightPreview({ ...QUERY, date: "2027-02-20" })).toMatchObject({ month: preview.month });
      expect(undated(fetchFn)).toHaveLength(2); // non-stop and any stops, once
      const nothing = await lookUp([]);
      await nothing.service.getFlightPreview(QUERY);
      expect(undated(nothing.fetchFn)).toHaveLength(4); // both markets, once
    });

    it("shows no data, and asks again next time, when only that search fails", async () => {
      let fail = true;
      const answer = api({ anyMonth: { ph: [on("2027-03-04", 110)] } });
      const fetchFn = vi.fn<typeof fetch>(async (input, init) =>
        fail && String(input).includes("prices_for_dates") && !String(input).includes("departure_at")
          ? new Response("x", { status: 500 })
          : answer(input, init),
      );
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => NOW });
      expect((await getFlightPreview(QUERY)).status).toBe("none");
      fail = false;
      expect(await getFlightPreview(QUERY)).toMatchObject({ status: "ok", month: "2027-03" });
    });
  });

  describe("cities with several airports, and airports without flights", () => {
    const at = (iata: string) => ({ iata, name: `${iata} Airport` });
    const BANGKOK = [{ code: "BKK", airports: [at("DMK"), at("BKK")] }];
    const PORT_BARTON = [...only("SWL"), ...only("PPS")];
    const row = (from: string, to: string, price: number, transfers = 0, minutes = 90) =>
      ticket(price, transfers, minutes, { origin_airport: from, destination_airport: to, flight_number: `${from}${to}${price}`, duration: minutes + 100 });
    /** Answers from a table of tickets, as Travelpayouts does for a code, a pair or one end. */
    const world = (rows: ReturnType<typeof row>[], { unknown = [] as string[], cities = { BKK: ["BKK", "DMK"] } as Record<string, string[]> } = {}) =>
      vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input));
        if (url.pathname === "/links/v1/create") return new Response("{}", { status: 500 });
        if (url.pathname === "/graphql/v1/query") return graphql([]);
        const get = (key: string) => url.searchParams.get(key);
        const bad = [get("origin"), get("destination")].find((code) => code && unknown.includes(code));
        if (bad) return Response.json({ error: `bad request: unknown location code \`${bad}\``, status: 400, success: false }, { status: 400 });
        const fits = (code: string | null, iata: string) => !code || (cities[code] ?? [code]).includes(iata);
        return prices(
          rows.filter(
            (t) => fits(get("origin"), t.origin_airport) && fits(get("destination"), t.destination_airport) && (get("direct") !== "true" || t.transfers === 0),
          ),
        );
      });
    const sentTo = (fetchFn: ReturnType<typeof world>) =>
      priceCalls(fetchFn as never).map((c) => `${urlOf(c).searchParams.get("origin") ?? "*"}>${urlOf(c).searchParams.get("destination") ?? "*"}`);

    it("searches by the city's code and names the cheapest ticket's airports, with that pair's figures only", async () => {
      const fetchFn = world([row("HKT", "BKK", 25, 0, 90), row("HKT", "DMK", 30, 0, 200), row("HKT", "BKK", 20, 1)]);
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
      const preview = await getFlightPreview({ ...QUERY, from: only("HKT"), to: BANGKOK });
      expect(new Set(sentTo(fetchFn))).toEqual(new Set(["HKT>BKK"]));
      expect(preview.direct).toEqual({ priceUsd: 25, durationMinutes: 90 });
      expect(preview.airports).toMatchObject({ to: { iata: "BKK" }, several: true, toReplaced: false });
      expect(ticketAirportsText(preview)).toBe("Cheapest ticket: HKT (HKT) to BKK (BKK)");
    });

    it("never takes a neighbouring city's tickets: Manila's are never Clark's", async () => {
      // Even if Travelpayouts ever answered a search for Manila with them.
      const fetchFn = world([row("CRK", "CEB", 10), row("MNL", "CEB", 40)], { cities: { MNL: ["MNL", "CRK"] } });
      const preview = await createFlightService({ env: ENV, fetchFn }).getFlightPreview(QUERY);
      expect(preview).toMatchObject({ direct: { priceUsd: 40 }, airports: { from: { iata: "MNL" } } });
    });

    it("uses the next nearest airport when the nearest has no flight data at all, and says so", async () => {
      let time = 0;
      const fetchFn = world([row("PPS", "CEB", 45), row("MNL", "CEB", 40)]);
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn, now: () => time });
      const leg = { ...QUERY, from: PORT_BARTON };
      const preview = await getFlightPreview(leg);
      expect(preview).toMatchObject({ status: "ok", direct: { priceUsd: 45 }, airports: { from: { iata: "PPS" }, fromReplaced: true, toReplaced: false } });
      expect(replacedAirportLines(preview)).toEqual(["Flights from PPS (PPS), the nearest airport with flight data"]);
      expect(sentTo(fetchFn)).toEqual(expect.arrayContaining(["SWL>*", "*>SWL"]));
      // San Vicente isn't asked about again for a week, on any route.
      const before = fetchFn.mock.calls.length;
      time += PRICES_CACHE_MS + 1;
      await getFlightPreview({ ...leg, to: only("MNL") });
      expect(fetchFn.mock.calls.slice(before).some((c) => String(c[0]).includes("SWL"))).toBe(false);
      time += SILENT_CACHE_MS;
      await getFlightPreview(leg);
      expect(sentTo(fetchFn).filter((r) => r === "SWL>*")).toHaveLength(2);
    });

    it("keeps the nearest airport when only this route has no tickets", async () => {
      const fetchFn = world([row("KBV", "DMK", 20), row("HKT", "CEB", 90)]);
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
      const preview = await getFlightPreview({ ...QUERY, from: [...only("KBV"), ...only("HKT")] });
      expect(preview).toMatchObject({ status: "none", airports: { from: { iata: "KBV" }, fromReplaced: false } });
      expect(replacedAirportLines(preview)).toEqual([]);
    });

    it("does the same for an airport Travelpayouts doesn't know, at either end", async () => {
      const fetchFn = world([row("MNL", "KOS", 120, 1)], { unknown: ["DSY"] });
      const { getFlightPreview } = createFlightService({ env: ENV, fetchFn });
      const preview = await getFlightPreview({ ...QUERY, to: [...only("DSY"), ...only("KOS")] });
      expect(preview).toMatchObject({ withStops: { priceUsd: 120 }, airports: { to: { iata: "KOS" }, toReplaced: true } });
      expect(replacedAirportLines(preview)).toEqual(["Flights to KOS (KOS), the nearest airport with flight data"]);
      // With no other airport: no data, rather than "unavailable".
      expect((await getFlightPreview({ ...QUERY, to: only("DSY") })).status).toBe("none");
    });

    it("searches nothing when both ends would use one airport", async () => {
      const fetchFn = world([row("PPS", "CEB", 45)], { unknown: ["SWL"] });
      const preview = await createFlightService({ env: ENV, fetchFn }).getFlightPreview({ ...QUERY, from: PORT_BARTON, to: only("PPS") });
      expect(preview).toMatchObject({ status: "none", airports: { from: { iata: "SWL" }, fromReplaced: false } });
      expect(sentTo(fetchFn)).not.toContain("PPS>PPS");
    });

    it("doesn't replace an airport when that couldn't be checked", async () => {
      const answer = world([row("PPS", "CEB", 45)]);
      const fetchFn = vi.fn<typeof fetch>(async (input, init) =>
        String(input).includes("destination=") || !String(input).includes("origin=SWL") ? answer(input, init) : new Response("", { status: 500 }),
      );
      const preview = await createFlightService({ env: ENV, fetchFn }).getFlightPreview({ ...QUERY, from: PORT_BARTON });
      expect(preview).toMatchObject({ status: "none", airports: { fromReplaced: false } });
    });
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
        tickets: 1,
        transfers: 1,
        via: ["Ho Chi Minh City"],
        totalMinutes: { shortest: 250, longest: 250, cheapest: 250 },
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
          withStops: { priceUsd: 108, via: null, totalMinutes: { shortest: 250, longest: 250, cheapest: 250 } },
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
    expect((await getFlightPreview({ ...QUERY, to: only("IAO") })).status).toBe("unavailable");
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
    expect(await getFlightPreview(QUERY)).toEqual({
      status: "unavailable",
      month: null,
      airports: null,
      direct: null,
      withStops: null,
      liveUrl: null,
    });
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

describe("a place whose airports are all far away", () => {
  const far = (iata: string) => ({ code: iata, airports: [{ iata, name: `${iata} Airport` }], far: "road" as const });
  const q: FlightQuery = { from: [far("CYZ"), far("CRK"), far("MNL")], to: only("IAO"), date: "2027-02-04", adults: 2, market: "ph" };
  const NOW = Date.parse("2026-12-26T10:00:00Z");
  /** Tickets by route, "MNL-IAO": the months that have them. */
  const service = (served: Record<string, string[]>) => {
    const asked: string[] = [];
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const p = new URL(String(input)).searchParams;
      const route = `${p.get("origin")}-${p.get("destination")}`;
      asked.push(route);
      const [origin_airport, destination_airport] = route.split("-");
      const months = (served[route] ?? []).filter((m) => !p.has("departure_at") || p.get("departure_at") === m);
      return prices(months.map((m) => ticket(50, 0, 90, { origin_airport, destination_airport, departure_at: `${m}-04T10:00:00+08:00` })));
    });
    return { asked, fetchFn, ...createFlightService({ env: { TRAVELPAYOUTS_TOKEN: TOKEN }, fetchFn: fetchFn as unknown as typeof fetch, now: () => NOW }) };
  };

  it("uses the nearest with tickets for the leg, and says it is a long road trip", async () => {
    const { getFlightPreview, asked } = service({ "MNL-IAO": ["2027-02"] });
    const p = await getFlightPreview(q);
    expect(p).toMatchObject({ status: "ok", month: "2027-02", airports: { from: { iata: "MNL" }, to: { iata: "IAO" }, fromFar: "road", fromReplaced: false } });
    expect(farAirportLines(p, "Sagada", "Siargao")).toEqual(["Nearest airport with flights: MNL (MNL), a long road trip from Sagada"]);
    expect(ticketAirportsText(p)).toBe("Cheapest ticket: MNL (MNL) to IAO (IAO)");
    expect(asked.slice(0, 3)).toEqual(["CYZ-IAO", "CRK-IAO", "MNL-IAO"]);
    // Remembered: nothing is asked twice.
    const before = asked.length;
    await getFlightPreview(q);
    expect(asked).toHaveLength(before);
  });

  it("passes over one whose tickets are months away, and takes a nearby month", async () => {
    const { getFlightPreview } = service({ "CYZ-IAO": ["2027-08"], "CRK-IAO": ["2027-03"], "MNL-IAO": ["2027-02"] });
    expect(await getFlightPreview(q)).toMatchObject({ month: "2027-03", airports: { from: { iata: "CRK" } } });
  });

  it("names no airport when none has tickets", async () => {
    const { getFlightPreview } = service({});
    const p = await getFlightPreview(q);
    expect(p).toMatchObject({ status: "none", airports: null, liveUrl: null });
    expect(farAirportLines(p, "Sagada", "Siargao")).toEqual([]);
  });

  it("works at the other end, and says when a boat is needed", async () => {
    const { getFlightPreview } = service({ "IAO-HDY": ["2027-02"] });
    const p = await getFlightPreview({ ...q, from: only("IAO"), to: [{ ...far("HDY"), far: "sea" }] });
    expect(farAirportLines(p, "Siargao", "Koh Lipe")).toEqual(["Nearest airport with flights: HDY (HDY), a long trip by boat and road from Koh Lipe"]);
  });
});
