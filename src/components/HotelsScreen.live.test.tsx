// @vitest-environment happy-dom
// The hotels page as someone uses it, with our own API mocked: no request leaves the test.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace } from "@/lib/place-index";
import type { Hotel, PlannedTrip } from "@/lib/types";
import { HotelsScreen } from "./HotelsScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/trip/hotels", useRouter: () => ({}) }));

const place = getPlace("agoda-17198")!;
const hotels = (count: number) =>
  Array.from({ length: count }, (_, i): Hotel => ({
    agodaHotelId: i + 1, name: `Hotel ${i + 1}`, lat: 9, lng: 100, starRating: 3, reviewScore: 7 + (i % 3), reviewCount: 1000 - i, accommodationType: "Hotel", photoUrl: null,
  }));
const trip = (startDate: string, endDate: string, nights: number[]) =>
  ({ adults: 2, currency: "USD", startDate, endDate, stops: nights.map((n, order) => ({ destinationId: place.id, order, nights: n })) }) as unknown as PlannedTrip;

type Asked = { hotelIds: number[]; checkIn: string; checkOut: string };
/** Hotel 1 is the dearest, then ever cheaper. */
const livePrices = ({ hotelIds, checkIn, checkOut }: Asked) =>
  hotelIds.map((hotelId) => ({
    hotelId, dailyRate: 263.33 - hotelId * 2, crossedOutRate: null, currency: "USD", fetchedAt: "2027-01-01T10:00:00Z",
    landingURL: `https://www.agoda.com/partners/partnersearch.aspx?cid=9&hid=${hotelId}&checkin=${checkIn}&checkout=${checkOut}`,
  }));

let host: HTMLDivElement;
let root: Root;
let list: () => Response | Promise<Response>;
let prices: (asked: Asked) => Response | Promise<Response>;
let asked: Asked[];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-01T10:00:00Z") });
  asked = [];
  list = () => Response.json({ hotels: hotels(3) });
  prices = (body) => Response.json({ prices: livePrices(body) });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("/api/hotels")) return list();
    const body = JSON.parse(init.body as string) as Asked;
    asked.push(body);
    return prices(body);
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => vi.advanceTimersByTimeAsync(250));
};
const show = async (t: PlannedTrip, stopNumber = 1) => {
  await act(async () => root.render(<HotelsScreen trip={t} stopNumber={stopNumber} place={place} cid="9" />));
  await settle();
};
const cards = () => [...host.querySelectorAll<HTMLElement>("[data-hotel-id]")];
const names = () => cards().map((c) => c.querySelector("h2")!.textContent);
const links = () => cards().map((c) => new URL(c.querySelector("a")!.href).searchParams);
const press = async (label: string) => {
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
  await settle();
};
const sortBy = async (value: string) => {
  const select = host.querySelector("select")!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

describe("the stay's total", () => {
  it("is about the nightly price times the nights, before taxes and fees", async () => {
    await show(trip("2027-02-01", "2027-02-04", [3]));
    expect(cards()[0].textContent).toContain("US$261.33per night, about US$784 for 3 nights, before taxes and fees");
    expect(host.textContent).not.toMatch(/final|total price/i);
  });
  it("is left out for one night, where it is the same", async () => {
    await show(trip("2027-02-01", "2027-02-02", [1]));
    expect(cards()[0].textContent).toContain("US$261.33per night, before taxes and fees");
  });
});

describe("other dates", () => {
  it("change every price asked for, every Agoda link and every total, for each stop", async () => {
    await show(trip("2027-02-01", "2027-02-08", [3, 4]));
    expect(links().map((p) => [p.get("checkin"), p.get("checkout")])).toEqual(Array(3).fill(["2027-02-01", "2027-02-04"]));

    await show(trip("2027-03-10", "2027-03-17", [3, 4]));
    expect(asked.at(-1)).toMatchObject({ checkIn: "2027-03-10", checkOut: "2027-03-13" });
    expect(links().map((p) => [p.get("checkin"), p.get("checkout")])).toEqual(Array(3).fill(["2027-03-10", "2027-03-13"]));

    await show(trip("2027-03-10", "2027-03-17", [3, 4]), 2);
    expect(asked.at(-1)).toMatchObject({ checkIn: "2027-03-13", checkOut: "2027-03-17" });
    expect(links().map((p) => [p.get("checkin"), p.get("checkout")])).toEqual(Array(3).fill(["2027-03-13", "2027-03-17"]));
    expect(cards()[0].textContent).toContain("for 4 nights");
  });

  it("change the links of hotels without a price too, and never show the old dates' prices", async () => {
    await show(trip("2027-02-01", "2027-02-04", [3]));
    prices = ({ hotelIds }) => Response.json({ prices: hotelIds.map((hotelId) => ({ hotelId, unavailable: true })) });
    await show(trip("2027-03-10", "2027-03-13", [3]));
    expect(host.textContent).not.toContain("US$");
    expect(cards()[0].textContent).toContain("No live price for these dates");
    expect(links().map((p) => [p.get("cid"), p.get("checkin"), p.get("checkout")])).toEqual(Array(3).fill(["9", "2027-03-10", "2027-03-13"]));
  });

  it("change Agoda's city search where we list no hotels", async () => {
    list = () => Response.json({ hotels: [] });
    for (const [start, end] of [["2027-02-01", "2027-02-04"], ["2027-03-10", "2027-03-13"]]) {
      await show(trip(start, end, [3]));
      const link = new URL(host.querySelector<HTMLAnchorElement>('a[href*="agoda.com"]')!.href).searchParams;
      expect([link.get("checkin"), link.get("checkout")]).toEqual([start, end]);
    }
  });
});

describe("sorting", () => {
  it("compares the 100 most-reviewed hotels' prices before it moves anything", async () => {
    list = () => Response.json({ hotels: hotels(150) });
    await show(trip("2027-02-01", "2027-02-04", [3]));
    expect(names()[0]).toBe("Hotel 1");
    expect(asked.flatMap((a) => a.hotelIds)).toHaveLength(20);

    await sortBy("cheapest");
    expect(host.textContent).toContain("Checking Agoda’s prices: 20 of 100…");
    expect(names()[0]).toBe("Hotel 1");
    await settle();
    expect(asked.flatMap((a) => a.hotelIds)).toHaveLength(100);
    expect(names().slice(0, 3)).toEqual(["Hotel 100", "Hotel 99", "Hotel 98"]);
    expect(names()).toHaveLength(20);
    expect(host.textContent).toContain("Compares the 100 most-reviewed hotels.");

    await sortBy("rated");
    await settle();
    expect(names().slice(0, 2)).toEqual(["Hotel 3", "Hotel 6"]);
  });

  it.each(["rated", "value"])("%s: puts the hotels with a live price first, wherever they were in the list", async (sort) => {
    // Scores go 7, 8, 9, 7…: the 9s are 3, 6, 9… Only 60, 90 and 1 have a price, none of them on the first page by score.
    list = () => Response.json({ hotels: hotels(150) });
    prices = (body) => Response.json({ prices: livePrices(body).map((p) => ([1, 60, 90].includes(p.hotelId) ? p : { hotelId: p.hotelId, unavailable: true })) });
    await show(trip("2027-02-01", "2027-02-04", [3]));
    await sortBy(sort);
    await settle();
    // 100 at most are compared: the highest rated, which leaves out Hotel 1, or the most reviewed.
    const first = sort === "rated" ? ["Hotel 60", "Hotel 90"] : ["Hotel 90", "Hotel 60", "Hotel 1"];
    expect(names().slice(0, first.length)).toEqual(first);
    expect(cards().map((c) => c.textContent!.includes("US$"))).toEqual(Array.from({ length: 20 }, (_, i) => i < first.length));
    if (sort === "rated") {
      expect(names().slice(2, 4)).toEqual(["Hotel 3", "Hotel 6"]);
      expect(host.textContent).toContain("Compares the 100 highest-rated hotels.");
    }
  });

  it("offers no price sorting for dates that have passed", async () => {
    await show(trip("2026-12-01", "2026-12-04", [3]));
    expect([...host.querySelectorAll("option")].filter((o) => o.disabled).map((o) => o.value)).toEqual(["cheapest", "value"]);
    await sortBy("rated");
    await settle();
    expect(names()[0]).toBe("Hotel 3");
    expect(asked).toEqual([]);
    expect(host.textContent).not.toMatch(/Checking Agoda|come first/);
  });
});

describe("when Agoda or our server fails", () => {
  const FAILED = "Agoda’s live prices aren’t loading right now.";
  it.each<[string, typeof prices]>([
    ["Agoda gives no answer", ({ hotelIds }) => Response.json({ prices: hotelIds.map((hotelId) => ({ hotelId, unavailable: true, failed: true })) })],
    ["an error", () => new Response("oops", { status: 500 })],
    ["too many requests", () => Response.json({ error: "Too many requests" }, { status: 429 })],
    ["no connection", () => Promise.reject(new TypeError("offline"))],
    ["an answer that isn't JSON", () => new Response("<html>")],
    ["an answer without prices", () => Response.json({})],
    ["an answer for no hotel", () => Response.json({ prices: [] })],
  ])("prices, %s: says so on a whole card that still links to Agoda, and can try again", async (_, answer) => {
    prices = answer;
    await show(trip("2027-02-01", "2027-02-04", [3]));
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(FAILED);
    expect(names()).toEqual(["Hotel 1", "Hotel 2", "Hotel 3"]);
    for (const card of cards()) {
      expect(card.textContent).toContain("Couldn’t get Agoda’s price just now");
      expect(card.textContent).not.toMatch(/US\$|No live price|Checking/);
      expect(card.querySelector("a")!.textContent).toContain("Check price on Agoda");
    }
    expect(links()[0].get("checkin")).toBe("2027-02-01");

    prices = (body) => Response.json({ prices: livePrices(body) });
    await press("Try again");
    expect(host.textContent).not.toContain(FAILED);
    expect(cards()[0].textContent).toContain("US$261.33");
  });

  it("gives up on prices that never come", async () => {
    prices = () => new Promise(() => {});
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      url.startsWith("/api/hotels")
        ? Promise.resolve(list())
        : new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("", "AbortError")))),
    );
    await show(trip("2027-02-01", "2027-02-04", [3]));
    expect(cards()[0].textContent).toContain("Checking price…");
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(host.textContent).toContain(FAILED);
  });

  it.each<[string, typeof list]>([
    ["an error", () => new Response("", { status: 503 })],
    ["no connection", () => Promise.reject(new TypeError("offline"))],
    ["an answer without hotels", () => Response.json({})],
  ])("the hotel list, %s: says so, links to Agoda for the dates, and can try again", async (_, answer) => {
    list = answer;
    await show(trip("2027-02-01", "2027-02-04", [3]));
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Hotels aren’t loading right now");
    expect(new URL(alert.querySelector("a")!.href).searchParams.get("checkin")).toBe("2027-02-01");
    list = () => Response.json({ hotels: hotels(3) });
    await press("Try again");
    expect(names()).toHaveLength(3);
  });
});
