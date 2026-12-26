import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FLIGHT_CHECKING,
  FLIGHT_NO_DATA,
  FLIGHT_NO_DATA_SEARCH,
  FLIGHT_UNAVAILABLE,
  FLIGHT_UNAVAILABLE_SEARCH,
  type FlightPreview,
} from "@/lib/flights/preview";
import { buildLeg, NO_TRANSPORT } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { parseTimetable } from "@/lib/timetable/parse";
import { transportFor } from "@/lib/transport";
import { LegCardView, notMatchedText, SEASONAL_BOATS_NOTE, TIMETABLE_NONE, TIMETABLE_NOTE, TIMETABLE_UNAVAILABLE, TYPICAL_LABEL } from "./LegCardView";

const SAMPLE = readFileSync(
  new URL("../lib/timetable/fixtures/timetable-sample.html", import.meta.url),
  "utf8",
);
const timetable = parseTimetable(SAMPLE, { fromSlugs: ["sunny-bay"], toSlugs: ["palm-island"] })!;

const leg = (fromId: string, toId: string, withTransport = true) =>
  buildLeg({
    from: getPlace(fromId)!,
    to: getPlace(toId)!,
    fromTransport: withTransport ? transportFor(fromId) : NO_TRANSPORT,
    toTransport: withTransport ? transportFor(toId) : NO_TRANSPORT,
    date: "2027-01-05",
    today: "2026-12-21",
  });

const render = (...args: Parameters<typeof leg>) => renderToStaticMarkup(<LegCardView leg={leg(...args)} />);

describe("LegCardView", () => {
  it("offers 12Go's search form only when there is no typical timetable", () => {
    const button = "Search this leg on 12Go";
    const view = (props: Partial<Parameters<typeof LegCardView>[0]>) =>
      renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} {...props} />);
    expect(view({ gap: "unavailable" })).toContain(button);
    expect(view({ gap: "none" })).toContain(button);
    // No slug at one end: the server says "none", and the card still offers the form.
    expect(renderToStaticMarkup(<LegCardView leg={leg("area-kuta-lombok", "area-gili-trawangan")} gap="none" />)).toContain(button);
    expect(view({ gap: "unavailable", checking: true })).not.toContain(button);
    expect(view({})).not.toContain(button);
    expect(view({ timetable: parseTimetable(SAMPLE), gap: null })).not.toContain(button);
    // Nothing from 12Go's form is on the page before the tap.
    expect(view({ gap: "none" })).not.toContain("trainbusferry");
    expect(view({ gap: "none" })).not.toContain("<iframe");
    // The deep link stays where both slugs are known.
    expect(view({ gap: "unavailable" })).toContain('href="https://12go.asia/en/travel/koh-lipe/koh-lanta');
  });

  it("says so when 12Go's timetable can't be had (blocked, timeout, error), never silently", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} gap="unavailable" />);
    expect(TIMETABLE_UNAVAILABLE).toBe("Typical times unavailable right now: check 12Go for live times.");
    expect(html).toContain(TIMETABLE_UNAVAILABLE);
    expect(html).toContain('role="status"');
    // The route link stays, so the traveller can check live times.
    expect(html).toContain('href="https://12go.asia/en/travel/koh-lipe/koh-lanta');
    expect(html).not.toContain(TYPICAL_LABEL);
  });

  it("says 'checking', not 'unavailable', while still asking", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} gap="unavailable" checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
  });

  describe("a long leg from a place without an airport", () => {
    const SAGADA = "agoda-688616";
    const view = (props: Partial<Parameters<typeof LegCardView>[0]>) =>
      renderToStaticMarkup(<LegCardView leg={leg(SAGADA, "agoda-18041")} {...props} />);
    const flights: FlightPreview = {
      status: "ok",
      month: "2027-01",
      airports: {
        from: { iata: "MNL", name: "Ninoy Aquino International Airport" },
        to: { iata: "IAO", name: "Siargao Airport" },
        fromReplaced: false, toReplaced: false, several: false, fromFar: "road",
      },
      direct: { priceUsd: 60, durationMinutes: 100 },
      withStops: null,
      liveUrl: null,
    };

    it("names the nearest airport with flights and the road trip to it, without a time", () => {
      const html = view({ flights });
      expect(html).toContain("Nearest airport with flights: Ninoy Aquino (MNL), a long road trip from Sagada");
      expect(html).toContain("Cheapest ticket: Ninoy Aquino (MNL) to Siargao (IAO)");
      expect(html).toContain("Direct flights found");
    });

    it("names no airport before the prices are in, or without any", () => {
      expect(view({ flightsChecking: true })).toContain(FLIGHT_CHECKING);
      const none = view({ flights: { ...flights, status: "none", month: null, airports: null, direct: null } });
      expect(none).toContain(FLIGHT_NO_DATA);
      for (const html of [view({ flightsChecking: true }), view({}), none]) expect(html).not.toMatch(/airport/i);
    });
  });

  it("says bus or van where a road goes all the way", () => {
    expect(render("agoda-175256", "agoda-688616")).toContain("Usually bus or van"); // La Union to Sagada
    expect(render("phuket", "koh-phi-phi")).toContain("Usually ferry, boat, bus or van");
  });

  describe("a leg from an island", () => {
    const land = (className: string) => ({
      routes: [{
        name: "Koh Rong - Kep",
        link: null,
        rows: [{ type: "van" as const, priceUsd: { min: 26, max: 27 }, durationMinutes: { min: 270, max: 310 }, classes: [{ name: className, departures: [] }] }],
      }],
    });
    const html = (className: string, fromId = "agoda-711920", expanded = false) =>
      renderToStaticMarkup(<LegCardView leg={leg(fromId, "agoda-18910")} timetable={land(className)} expanded={expanded} />);

    it("shows the boat 12Go's data names, in the summary and the timetable", () => {
      const card = html("Van + Ferry", undefined, true);
      expect(card.match(/Boat \+ van · US\$26–27/g)).toHaveLength(2);
      expect(card).not.toContain("is an island");
    });

    it("says the trip starts with a boat when the data names none", () => {
      expect(html("Minivan")).toContain("Koh Rong is an island: this trip starts with a boat to the mainland.");
      expect(html("Minivan")).toContain("Van · US$26–27");
      expect(html("Minivan", "agoda-4816")).not.toContain("is an island"); // Phnom Penh
    });
  });

  it("says when 12Go has no typical times for a linked leg", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lanta", "krabi-ao-nang")} gap="none" />);
    expect(TIMETABLE_NONE).toBe("No typical times for this leg on 12Go.");
    expect(html).toContain(TIMETABLE_NONE);
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
  });

  it("says 'no typical times' only when 12Go knows both ends", () => {
    const both = buildLeg({
      from: getPlace("koh-lanta")!,
      to: getPlace("krabi-ao-nang")!,
      fromTransport: { airport: null, twelveGoSlug: "koh-lanta" },
      toTransport: { airport: null, twelveGoSlug: "ao-nang" },
      date: "2027-01-05",
      today: null,
    });
    expect(both.unmatched).toEqual([]);
    const html = renderToStaticMarkup(<LegCardView leg={both} gap="none" />);
    expect(html).toContain(TIMETABLE_NONE);
    expect(html).not.toContain("haven&#x27;t matched");
  });

  it("says which place isn't matched to 12Go yet, never 'no typical times'", () => {
    const samui = getPlace("agoda-17198")!;
    const phangan = getPlace("agoda-17402")!;
    const oneEnd = buildLeg({
      from: samui,
      to: phangan,
      fromTransport: { airport: null, twelveGoSlug: "koh-samui" },
      toTransport: NO_TRANSPORT,
      date: "2027-01-05",
      today: null,
    });
    expect(notMatchedText(oneEnd.unmatched)).toBe(`We haven't matched ${phangan.name} to 12Go yet: search this leg below.`);
    const html = renderToStaticMarkup(<LegCardView leg={oneEnd} gap="none" />);
    expect(html).toContain(`We haven&#x27;t matched ${phangan.name} to 12Go yet: search this leg below.`);
    expect(html).not.toContain(TIMETABLE_NONE);
    expect(html).toContain("Search this leg on 12Go");

    const neither = buildLeg({ from: samui, to: phangan, fromTransport: NO_TRANSPORT, toTransport: NO_TRANSPORT, date: "2027-01-05", today: null });
    expect(renderToStaticMarkup(<LegCardView leg={neither} gap="none" />)).toContain(
      `We haven&#x27;t matched ${samui.name} and ${phangan.name} to 12Go yet: search this leg below.`,
    );
  });

  it("shows neither message once the timetable is there", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={parseTimetable(SAMPLE)} />);
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
    expect(html).not.toContain(TIMETABLE_NONE);
  });

  it("says it is checking 12Go while the timetable loads", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} checking />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Checking 12Go…");
  });

  it("shows the flight and airports on a flight leg, with 12Go as one quieter line", () => {
    const html = render("agoda-1622", "area-el-nido");
    expect(html).toContain("Usually by flight");
    expect(html).toContain("(rough guide)");
    expect(html).toContain("Nearest airports: Ninoy Aquino (MNL) and El Nido (ENI)");
    // Nothing about whether flights exist until recent prices are in.
    expect(html).not.toContain("Direct flights");
    expect(html).not.toContain("See live flights");
    expect(html).toContain("Ferry or bus instead?\u00a0<span");
    expect(html).toContain("Search on 12Go");
    // Flights lead: no 12Go route button without a typical timetable.
    expect(html).not.toContain("See times &amp; book on 12Go");
  });

  it("keeps 12Go's typical timetable and route link on a flight leg when 12Go has one", () => {
    const html = renderToStaticMarkup(
      <LegCardView leg={leg("agoda-1622", "area-el-nido")} timetable={parseTimetable(SAMPLE)} />,
    );
    expect(html).toContain(TYPICAL_LABEL);
    expect(html).toContain(
      'href="https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&amp;z=17995494&amp;sub_id=sfp-deeplink"',
    );
    expect(html).not.toContain("Ferry or bus instead?");
  });

  it("hides 12Go's status lines and big search button on flight legs, never on ground legs", () => {
    const flightLeg = (props: Partial<Parameters<typeof LegCardView>[0]>) =>
      renderToStaticMarkup(<LegCardView leg={leg("agoda-1622", "area-el-nido")} {...props} />);
    for (const html of [
      flightLeg({ gap: "unavailable" }),
      flightLeg({ gap: "none" }),
      flightLeg({ checking: true }),
    ]) {
      expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
      expect(html).not.toContain(TIMETABLE_NONE);
      expect(html).not.toContain("We haven&#x27;t matched");
      expect(html).not.toContain("Checking 12Go…");
      expect(html).not.toContain("Search this leg on 12Go");
    }
    // Ground legs are unchanged.
    const ground = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} gap="unavailable" />);
    expect(ground).toContain(TIMETABLE_UNAVAILABLE);
    expect(ground).toContain("Search this leg on 12Go");
    expect(ground).not.toContain("Ferry or bus instead?");
  });

  it("names the nearest airports without implying a route between them", () => {
    const html = render("area-el-nido", "area-panglao");
    expect(html).toContain("✈ </span>Nearest airports: El Nido (ENI) and Bohol-Panglao (TAG)");
    expect(html).not.toContain("→");
    expect(html).not.toContain("ENI to TAG");
    expect(html).not.toContain("Airport to");
  });

  it("shows distance and rough guide only when 12Go knows neither place", () => {
    const html = render("agoda-1622", "area-el-nido", false);
    expect(html).toContain("Long journey: check options");
    expect(html).not.toContain("✈");
    expect(html).not.toContain("12Go");
    expect(html).not.toContain("<a ");

  });

  it("shows a leg under 25 km as a local trip: no 12Go, no flight, no airports", () => {
    const html = render("area-canggu", "area-uluwatu");
    expect(html).toContain("Short local trip · taxi or ride-hailing");
    expect(html).toContain("(rough guide)");
    expect(html).not.toMatch(/12go|✈|Checking|matched|<a /i);
  });

  it("never names a parent island or another place as the destination", () => {
    // Canggu was "bali" on 12Go; it has no slug now.
    const html = render("area-nusa-lembongan", "area-canggu");
    expect(html).toContain("Search 12Go for trips from Nusa Lembongan");
    expect(html).not.toMatch(/via |from Bali|\/bali/);
  });

  it("states no times or prices of its own without a timetable", () => {
    const html = render("phuket", "koh-phi-phi");
    expect(html).toContain("Usually ferry, boat, bus or van");
    expect(html).not.toMatch(/\d+\s*(h|hr|hours?|min)\b|[$฿£€]/);
    expect(html).not.toContain("Typical timetable");
  });

  it("searches 12Go when a slug is not known, never guessing one", () => {
    const html = renderToStaticMarkup(
      <LegCardView
        leg={buildLeg({
          from: getPlace("phuket")!,
          to: getPlace("koh-phi-phi")!,
          fromTransport: transportFor("phuket"),
          toTransport: NO_TRANSPORT,
          date: "2027-01-05",
          today: "2026-12-21",
        })}
      />,
    )
    expect(html).toContain('data-link-source="search"');
    expect(html).toContain('href="https://12go.asia/en/?z=17995494&amp;sub_id=sfp-deeplink"');
    expect(html).not.toContain("/travel/");
  });

  it("lists boats before road transport, in the summary and in the open timetable", () => {
    const row = (type: "taxi" | "ferry") => ({ type, priceUsd: { min: 10, max: 10 }, durationMinutes: null, classes: [] });
    const both = { routes: [{ name: "A - B", link: null, rows: [row("taxi"), row("ferry")] }] };
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={both} expanded />);
    const order = [...html.matchAll(/(Ferry|Taxi) · US\$10/g)].map((m) => m[1]);
    expect(order).toEqual(["Ferry", "Taxi", "Ferry", "Taxi"]);
  });

  it("says once, under every typical timetable, that seasonal boats may be missing", () => {
    expect(SEASONAL_BOATS_NOTE).toBe("Seasonal boats may not appear here: check your date on 12Go.");
    const view = (from: string, to: string, props: Partial<Parameters<typeof LegCardView>[0]>) =>
      renderToStaticMarkup(<LegCardView leg={leg(from, to)} {...props} />);
    const roadOnly = parseTimetable(SAMPLE)!; // a van only
    for (const html of [
      view("phuket", "koh-phi-phi", { timetable }),
      view("phuket", "koh-phi-phi", { timetable, expanded: true }),
      view("krabi-ao-nang", "koh-lanta", { timetable: roadOnly }),
      view("agoda-1622", "area-el-nido", { timetable }), // a flight leg
    ]) {
      expect(html.split(SEASONAL_BOATS_NOTE)).toHaveLength(2);
      expect(html.indexOf(SEASONAL_BOATS_NOTE)).toBeGreaterThan(html.indexOf("Typical on 12Go"));
    }
    // Without a timetable there is nothing for it to qualify.
    for (const props of [{}, { checking: true }, { gap: "none" }, { gap: "unavailable" }] as const) {
      expect(view("krabi-ao-nang", "koh-lanta", props)).not.toContain(SEASONAL_BOATS_NOTE);
    }
  });

  it("adds a summary and a collapsed 'Typical timetable' expander", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain("⛴ Ferry · US$12–1051 · 45 min–1 day 2 h 5 min");
    expect(html).toContain("🚕 Taxi · US$300–450 · 3 h");
    expect(html).not.toContain("Checking 12Go");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Typical timetable");
    expect(html).not.toContain(TIMETABLE_NOTE);
    // "live" only ever appears as "not live" and "check live times on 12Go".
    expect(html).not.toMatch(/(?<!not )\blive\b(?! times)/i);
  });

  it("labels the transport lines as typical prices from 12Go, not live", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain(TYPICAL_LABEL);
    expect(TYPICAL_LABEL).toBe("Typical prices from 12Go · not live");
    // Above the lines it describes.
    expect(html.indexOf(TYPICAL_LABEL)).toBeLessThan(html.indexOf("⛴ Ferry"));
    // Not shown without a timetable.
    expect(render("phuket", "koh-phi-phi")).not.toContain(TYPICAL_LABEL);
  });

  it("lists the rows when expanded, labelled as typical, never as live", () => {
    const html = renderToStaticMarkup(
      <LegCardView leg={leg("phuket", "koh-phi-phi")} timetable={timetable} expanded today="2026-12-21" />,
    );
    expect(html).toContain(TIMETABLE_NOTE);
    expect(html).toContain("Speedboat &amp; Van");
    expect(html).toContain("06:30, 07:05, 14:00");
    expect(html).toContain("US$12–1051");
    expect(html).toContain("45 min–1 day 2 h 5 min");
    expect(html).not.toMatch(/[^S]\$\d/); // every price says US$
    expect(html).toContain(
      'href="https://12go.asia/en/travel/harbour-town/palm-island?z=17995494&amp;curr=USD&amp;date=2027-01-05"',
    );
    // "live" only ever appears in "not live" and "check live times on 12Go".
    expect(html.match(/live/gi)).toHaveLength(2);
  });
});

describe("LegCardView: Kuta (Lombok) to Gili Trawangan", () => {
  const kutaGili = (toSlug: string | null) =>
    buildLeg({
      from: getPlace("area-kuta-lombok")!,
      to: getPlace("area-gili-trawangan")!,
      fromTransport: transportFor("area-kuta-lombok"),
      toTransport: { ...transportFor("area-gili-trawangan"), twelveGoSlug: toSlug },
      date: "2027-01-05",
      today: "2026-12-21",
    });

  it("has no 12Go slug for Kuta (Lombok), and with none for either place shows the rough guide only", () => {
    expect(transportFor("area-kuta-lombok").twelveGoSlug).toBeNull();
    const html = renderToStaticMarkup(<LegCardView leg={kutaGili(null)} checking />);
    expect(html).toContain("(rough guide)");
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toContain("<a ");
  });

  it("shows the one-end link while still checking, once Gili Trawangan's slug is known", () => {
    const html = renderToStaticMarkup(<LegCardView leg={kutaGili("gili-trawangan")} checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).toContain("Search 12Go for trips to Gili Trawangan");
    expect(html).toContain('href="https://12go.asia/en/?z=17995494&amp;sub_id=sfp-deeplink"');
  });
});

describe("LegCardView on a flight leg", () => {
  const LIVE = "https://tp.media/r?campaign_id=100&marker=1&p=4114&sub_id=sfp-flight&trs=2&u=https%3A%2F%2Fwww.aviasales.com%2Fsearch%2FMNL0501ENI2";
  const preview = (p: Partial<FlightPreview>): FlightPreview => ({
    status: "ok",
    month: "2027-01",
    airports: null,
    direct: null,
    withStops: null,
    liveUrl: LIVE,
    ...p,
  });
  const view = (props: Partial<Parameters<typeof LegCardView>[0]>) =>
    renderToStaticMarkup(<LegCardView leg={leg("agoda-1622", "area-el-nido")} {...props} />);
  // The prices are for the leg's whole month, and the card says so.
  const SOURCE_NOTE = "From recent searches in January 2027 on Aviasales, not live.";
  const AIRPORTS = "Nearest airports: Ninoy Aquino (MNL) and El Nido (ENI)";

  it("says direct flights were found, with time and price, and that it is not live", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 } }) });
    expect(html).toContain("✈ </span>Direct flights found · about 1 h 30 min · from US$31");
    expect(html).toContain(SOURCE_NOTE);
    expect(html).toContain(AIRPORTS);
  });

  it("leaves the time out when the API gave none", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: null } }) });
    expect(html).toContain("Direct flights found · from US$31");
    expect(html).not.toContain("about");
  });

  it("says no direct flights were found in recent searches, never that none exist", () => {
    const html = view({ flights: preview({ withStops: { priceUsd: 58.4, transfers: 1, via: null, totalMinutes: null } }) });
    expect(html).toContain("No direct flights found in recent searches · usually 1 stop · from US$58");
    expect(html).toContain(SOURCE_NOTE);
    expect(view({ flights: preview({ withStops: { priceUsd: 90, transfers: 2, via: null, totalMinutes: null } }) })).toContain(
      "usually 2 stops · from US$90",
    );
    expect(html).not.toMatch(/no direct flights exist|not exist/i);
  });

  it("says where connecting flights change and how long the whole trip takes", () => {
    const withStops = { priceUsd: 108, transfers: 1, via: ["Ho Chi Minh City"], totalMinutes: { shortest: 250, longest: 250 } };
    const html = view({ flights: preview({ withStops }) });
    expect(html).toContain("usually 1 stop via Ho Chi Minh City · about 4 h 10 min · from US$108");
    expect(html).toContain(SOURCE_NOTE);
  });

  it("names the airports the cheapest ticket uses, and one that stands in for the nearest", () => {
    const direct = { priceUsd: 31, durationMinutes: 90 };
    const airports = {
      from: { iata: "BKK", name: "Suvarnabhumi Airport" },
      to: { iata: "PPS", name: "Puerto Princesa International Airport / PAF Antonio Bautista Air Base" },
      fromReplaced: false,
      toReplaced: true,
      several: true,
    };
    const html = view({ flights: preview({ direct, airports }) });
    expect(html).toContain("Cheapest ticket: Suvarnabhumi (BKK) to Puerto Princesa (PPS)");
    expect(html).toContain("Flights to Puerto Princesa (PPS), the nearest airport with flight data");
    expect(html).not.toContain(AIRPORTS);
    const none = view({ flights: preview({ status: "none", airports }) });
    expect(none).toContain(AIRPORTS);
    expect(none).toContain("Flights to Puerto Princesa (PPS)");
    expect(none).not.toContain("Cheapest ticket");
  });

  it("labels prices from another month than the leg's", () => {
    const withStops = { priceUsd: 110, transfers: 1, via: ["Ho Chi Minh City"], totalMinutes: { shortest: 350, longest: 350 } };
    const html = view({ flights: preview({ month: "2027-03", withStops }) });
    expect(html).toContain(
      "usually 1 stop via Ho Chi Minh City · about 5 h 50 min · from US$110 · from recent searches in March 2027",
    );
    expect(html).toContain("No recent data for January 2027. Prices are from Aviasales, not live.");
    expect(html).not.toContain(SOURCE_NOTE);
  });

  it("says so when there is no recent data, pointing to the live search only when there is one", () => {
    const html = view({ flights: preview({ status: "none" }) });
    expect(html).toContain(FLIGHT_NO_DATA_SEARCH);
    expect(FLIGHT_NO_DATA_SEARCH).toBe("No recent flight data: search live below.");
    expect(html).toContain(AIRPORTS);
    expect(html).not.toContain("From recent searches");
    const noLink = view({ flights: preview({ status: "none", liveUrl: null }) });
    expect(noLink).toContain(FLIGHT_NO_DATA);
    expect(noLink).not.toContain("search live below");
  });

  it("says when recent prices can't be had right now", () => {
    expect(view({ flights: preview({ status: "unavailable" }) })).toContain(FLIGHT_UNAVAILABLE_SEARCH);
    expect(view({ flights: preview({ status: "unavailable", liveUrl: null }) })).toContain(FLIGHT_UNAVAILABLE);
  });

  it("says it is checking while the prices load", () => {
    const html = view({ flightsChecking: true });
    expect(html).toContain(FLIGHT_CHECKING);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("See live flights");
  });

  it("links to the live search through the partner link, in a new tab, with the affiliate line", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 } }) });
    expect(html).toContain(`href="${LIVE.replaceAll("&", "&amp;")}"`);
    expect(html).toContain("See live flights");
    expect(html).toMatch(/data-link-source="aviasales"[^>]*>See live flights/);
    expect(html).toMatch(/href="https:\/\/tp\.media[^"]*" target="_blank" rel="sponsored noopener noreferrer"/);
    expect(html).toContain("Affiliate link: we may earn a commission at no extra cost to you.");
  });

  it("hides the button when there is no partner link, never showing a plain Aviasales link", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 }, liveUrl: null }) });
    expect(html).not.toContain("See live flights");
    expect(html).not.toContain("aviasales.com");
    expect(html).not.toContain("Affiliate link");
  });

  it("leaves ground legs as they were", () => {
    const html = renderToStaticMarkup(<LegCardView leg={leg("koh-lipe", "koh-lanta")} flights={preview({ direct: { priceUsd: 31, durationMinutes: 90 } })} />);
    expect(html).not.toContain("Direct flights");
    expect(html).not.toContain("See live flights");
  });
});
