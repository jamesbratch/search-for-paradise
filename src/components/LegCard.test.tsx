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
import { BOAT_TIER_TEXT, legTransport, PH_LOCAL_ROAD_TEXT } from "@/lib/leg-transport";
import { LegCardView, SEASONAL_BOATS_NOTE, TIMETABLE_NOTE, TIMETABLE_UNAVAILABLE, TYPICAL_LABEL } from "./LegCardView";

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
  });

const ROUGH_GUIDE = '<span class="text-slate-600"> (rough guide)</span>';

type CardProps = Omit<Parameters<typeof LegCardView>[0], "transport"> & { today?: string | null };
/** The view with the transport object LegCard makes for it. */
const Card = ({ today = null, ...props }: CardProps) => (
  <LegCardView
    {...props}
    transport={legTransport({ leg: props.leg, timetable: props.timetable, checking: props.checking, today, liveFlightsUrl: props.flights?.liveUrl })}
  />
);
/** Every way to 12Go on a card. */
const twelveGoLinks = (html: string) =>
  (html.match(/href="https:\/\/12go/g) ?? []).length;

const render = (...args: Parameters<typeof leg>) => renderToStaticMarkup(<Card leg={leg(...args)} />);

describe("LegCardView", () => {
  it("offers a search on 12Go only when there is no typical timetable", () => {
    const button = "Search this leg on 12Go";
    const view = (props: Partial<CardProps>) => renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} {...props} />);
    expect(view({ unavailable: true })).toContain(button);
    expect(view({})).toContain(button);
    expect(view({ checking: true })).not.toContain(button);
    expect(view({ timetable: parseTimetable(SAMPLE) })).not.toContain(button);
    expect(view({})).not.toMatch(/trainbusferry|<iframe|<button/);
  });

  it("links the search to the route and date where both slugs are known, else to 12Go's front page", () => {
    const known = leg("area-loboc", "area-panglao");
    const link = (l: typeof known) => /<a href="(https:\/\/12go[^"]*)" target="_blank" rel="sponsored noopener noreferrer" data-link-source="12go"/.exec(renderToStaticMarkup(<Card leg={l} />))?.[1].replaceAll("&amp;", "&");
    expect(link(known)).toBe("https://12go.asia/en/travel/loboc/panglao?date=2027-01-05&z=17995494&sub_id=sfp-deeplink");
    expect(link({ ...known, slugs: { from: "loboc", to: null } })).toBe("https://12go.asia/?z=17995494&sub_id=sfp-deeplink");
    expect(link(leg("agoda-1622", "area-el-nido"))).toBe("https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494&sub_id=sfp-deeplink");
  });

  it("has a button for 12Go's form in the link's place with TWELVE_GO_FORM on", () => {
    for (const [from, to, words] of [["area-loboc", "area-panglao", "Search this leg on 12Go"], ["agoda-1622", "area-el-nido", "Search on 12Go"]]) {
      const html = renderToStaticMarkup(<Card leg={leg(from, to)} twelveGoForm />);
      expect(html).toMatch(new RegExp(`<button[^>]*>.*${words}`));
      expect(html).not.toContain('href="https://12go');
    }
  });

  it("never has two ways to 12Go on one card", () => {
    const noLink = { routes: timetable.routes.map((r) => ({ ...r })) };
    for (const [from, to] of [["phuket", "koh-phi-phi"], ["area-loboc", "area-panglao"], ["area-canggu", "area-uluwatu"], ["agoda-1622", "area-el-nido"]]) {
      for (const props of [{}, { unavailable: true }, { timetable: noLink }, { timetable: noLink, expanded: true }]) {
        expect(twelveGoLinks(renderToStaticMarkup(<Card leg={leg(from, to)} {...props} />)), `${from} ${Object.keys(props)}`).toBe(1);
      }
      expect(twelveGoLinks(renderToStaticMarkup(<Card leg={leg(from, to)} checking />))).toBeLessThanOrEqual(1);
    }
  });

  it("shows a road leg without a timetable as a local trip, with no distance or time", () => {
    const html = render("area-loboc", "area-panglao");
    expect(html).toContain(`<p>${PH_LOCAL_ROAD_TEXT}${ROUGH_GUIDE}</p>`);
    expect(html).not.toMatch(/\d+ (km|min|h)\b/);
    expect(html).toContain("Private transfers on Klook");
    expect(render("area-sidemen", "area-lovina")).not.toMatch(/klook/i);
    expect(renderToStaticMarkup(<Card leg={leg("area-loboc", "area-panglao")} checking />)).not.toMatch(/klook/i);
  });

  it("shows a road distance and drive time once a routing provider gives them", () => {
    const road = leg("area-loboc", "area-panglao");
    const transport = legTransport({ leg: road, road: { distanceKm: 41, driveTimeMin: 65 } });
    expect(renderToStaticMarkup(<LegCardView leg={road} transport={transport} />)).toContain(`<p>Usually bus or van</p><p>41 km by road · about 1 h 5 min without traffic${ROUGH_GUIDE}</p>`);
    const noTime = legTransport({ leg: road, road: { distanceKm: 83 } });
    expect(renderToStaticMarkup(<LegCardView leg={road} transport={noTime} />)).toContain(`<p>83 km by road${ROUGH_GUIDE}</p>`);
  });

  it("says 'rough guide' once a card, after the last rough line", () => {
    const road = leg("area-loboc", "area-panglao");
    const cards = [
      render("area-loboc", "area-panglao"),
      render("area-gili-trawangan", "area-gili-air"),
      render("agoda-1622", "area-el-nido"),
      renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} timetable={timetable} expanded />),
      renderToStaticMarkup(<LegCardView leg={road} transport={legTransport({ leg: road, road: { distanceKm: 25, driveTimeMin: 40 } })} />),
    ];
    for (const html of cards) expect(html.split("(rough guide)")).toHaveLength(2);
  });

  it("tags every partner link and 12Go search 'Affiliate', with no sentence on the card", () => {
    const flights: FlightPreview = { status: "none", month: null, airports: null, direct: null, withStops: null, liveUrl: "https://tp.media/r?x=1" };
    const cards: [string, number][] = [
      [render("area-loboc", "area-panglao"), 2], // 12Go and Klook
      [renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />), 1],
      [renderToStaticMarkup(<Card leg={leg("agoda-1622", "area-el-nido")} flights={flights} />), 2],
    ];
    for (const [html, links] of cards) {
      expect(html.split(">Affiliate</span>")).toHaveLength(links + 1);
      expect((html.match(/<a /g) ?? [])).toHaveLength(links);
      expect(html).not.toContain("commission");
    }
  });

  it("shows 12Go as a quiet text link on a local trip under 30 km, else as the main one", () => {
    const road = leg("area-loboc", "area-panglao");
    const at = (distanceKm: number) => renderToStaticMarkup(<LegCardView leg={road} transport={legTransport({ leg: road, road: { distanceKm } })} />);
    const search = (html: string) => /<span class="([^"]*)">Search this leg on 12Go/.exec(html)![1];
    expect(search(at(29))).toContain("underline-offset-2");
    expect(search(at(29))).not.toContain("font-semibold");
    expect(search(at(30))).toContain("font-semibold");
    expect(search(render("area-gili-trawangan", "area-gili-air"))).toContain("font-semibold"); // by boat
    // With 12Go's own times, its route page.
    const local = { ...road, km: 20, slugs: { from: "loboc", to: "panglao" } };
    const route = (html: string) => /data-link-source="12go"[^>]*><span class="([^"]*)"/.exec(html)![1];
    expect(route(renderToStaticMarkup(<Card leg={local} timetable={timetable} />))).not.toContain("font-semibold");
    expect(route(renderToStaticMarkup(<Card leg={{ ...local, km: 40 }} timetable={timetable} />))).toContain("font-semibold");
  });

  it("shows an island leg without a timetable as a boat trip, with no distance or time", () => {
    const html = render("area-gili-trawangan", "area-gili-air");
    expect(html).toContain(`<p>${BOAT_TIER_TEXT}${ROUGH_GUIDE}</p>`);
    expect(html).not.toMatch(/\d+ (km|min|h)\b|drive/);
    expect(html).toContain("Search this leg on 12Go");
  });

  it("says so when 12Go's timetable can't be had (blocked, timeout, error), never silently", () => {
    const html = renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} unavailable />);
    expect(TIMETABLE_UNAVAILABLE).toBe("Typical times unavailable right now: check 12Go for live times.");
    expect(html).toContain(TIMETABLE_UNAVAILABLE);
    expect(html).toContain('role="status"');
    expect(html).toContain("Search this leg on 12Go");
    expect(html).not.toContain(TYPICAL_LABEL);
  });

  it("says 'checking', not 'unavailable', while still asking", () => {
    const html = renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} unavailable checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
  });

  describe("a long leg from a place without an airport", () => {
    const SAGADA = "agoda-688616";
    const view = (props: Partial<CardProps>) =>
      renderToStaticMarkup(<Card leg={leg(SAGADA, "agoda-18041")} {...props} />);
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

  describe("a leg from an island", () => {
    const land = (className: string) => ({
      routes: [{
        name: "Koh Rong - Kep",
        link: null,
        rows: [{ type: "van" as const, priceUsd: { min: 26, max: 27 }, durationMinutes: { min: 270, max: 310 }, classes: [{ name: className, departures: [] }] }],
      }],
    });
    const html = (className: string, fromId = "agoda-711920", expanded = false) =>
      renderToStaticMarkup(<Card leg={leg(fromId, "agoda-18910")} timetable={land(className)} expanded={expanded} />);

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

  it("is never a dead end without a timetable", () => {
    for (const [from, to] of [["koh-lanta", "krabi-ao-nang"], ["agoda-17198", "agoda-17402"], ["area-canggu", "area-lovina"]]) {
      const html = render(from, to);
      expect(html).not.toMatch(/No typical times|matched|unavailable/);
      expect(html).toContain("Search this leg on 12Go");
    }
  });

  it("says it is checking 12Go while the timetable loads", () => {
    const html = renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} checking />);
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
    expect(html).toMatch(/<a [^>]*><span class="text-slate-600">Ferry or bus instead\?<\/span>/);
    expect(html).toContain("Search on 12Go");
    // Flights lead: no 12Go route button without a typical timetable.
    expect(html).not.toContain("See times &amp; book on 12Go");
  });

  it("keeps 12Go's typical timetable and route link on a flight leg when 12Go has one", () => {
    const html = renderToStaticMarkup(
      <Card leg={leg("agoda-1622", "area-el-nido")} timetable={parseTimetable(SAMPLE)} />,
    );
    expect(html).toContain(TYPICAL_LABEL);
    expect(html).toContain(
      'href="https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&amp;z=17995494&amp;sub_id=sfp-deeplink"',
    );
    expect(html).not.toContain("Ferry or bus instead?");
  });

  it("hides 12Go's status lines and big search button on flight legs, never on ground legs", () => {
    const flightLeg = (props: Partial<CardProps>) =>
      renderToStaticMarkup(<Card leg={leg("agoda-1622", "area-el-nido")} {...props} />);
    for (const html of [
      flightLeg({ unavailable: true }),
      flightLeg({}),
      flightLeg({ checking: true }),
    ]) {
      expect(html).not.toContain(TIMETABLE_UNAVAILABLE);
      expect(html).not.toContain("Checking 12Go…");
      expect(html).not.toContain("Search this leg on 12Go");
    }
    // Ground legs are unchanged.
    const ground = renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} unavailable />);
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

  it("states no times or prices of its own without a timetable", () => {
    const html = render("phuket", "koh-phi-phi");
    expect(html).toContain(BOAT_TIER_TEXT);
    expect(html).not.toMatch(/\d+\s*(h|hr|hours?|min)\b|[$฿£€]/);
    expect(html).not.toContain("Typical timetable");
  });

  it("searches from 12Go's front page when a slug is not known, never guessing one", () => {
    const html = renderToStaticMarkup(
      <Card leg={{ ...leg("phuket", "koh-phi-phi"), slugs: { from: "phuket", to: null } }} timetable={timetable} />,
    );
    expect(html).toContain("Search this leg on 12Go");
    expect(html).not.toContain("/travel/");
  });

  it("lists boats before road transport, in the summary and in the open timetable", () => {
    const row = (type: "taxi" | "ferry") => ({ type, priceUsd: { min: 10, max: 10 }, durationMinutes: null, classes: [] });
    const both = { routes: [{ name: "A - B", link: null, rows: [row("taxi"), row("ferry")] }] };
    const html = renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} timetable={both} expanded />);
    const order = [...html.matchAll(/(Ferry|Taxi) · US\$10/g)].map((m) => m[1]);
    expect(order).toEqual(["Ferry", "Taxi", "Ferry", "Taxi"]);
  });

  it("says once, under a typical timetable where a boat may go, that seasonal boats may be missing", () => {
    expect(SEASONAL_BOATS_NOTE).toBe("Seasonal boats may not appear here: check your date on 12Go.");
    const view = (from: string, to: string, props: Partial<CardProps>) =>
      renderToStaticMarkup(<Card leg={leg(from, to)} {...props} />);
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
    // By road all the way, unless 12Go lists a boat beside it.
    expect(view("area-ubud", "area-sanur", { timetable: roadOnly })).not.toContain(SEASONAL_BOATS_NOTE);
    expect(view("phuket", "krabi-ao-nang", { timetable: roadOnly })).not.toContain(SEASONAL_BOATS_NOTE);
    expect(view("phuket", "krabi-ao-nang", { timetable })).toContain(SEASONAL_BOATS_NOTE);
    // Without a timetable there is nothing for it to qualify.
    for (const props of [{}, { checking: true }, { unavailable: true }] as const) {
      expect(view("krabi-ao-nang", "koh-lanta", props)).not.toContain(SEASONAL_BOATS_NOTE);
    }
  });

  it("adds a summary and a collapsed 'Typical timetable' expander", () => {
    const html = renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain("⛴ Ferry · from US$12 · 45 min–1 day 2 h 5 min");
    expect(html).toContain("🚕 Taxi · US$300–450 · 3 h");
    expect(html).not.toContain("Checking 12Go");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Typical timetable");
    expect(html).not.toContain(TIMETABLE_NOTE);
    // "live" only ever appears as "not live" and "check live times on 12Go".
    expect(html).not.toMatch(/(?<!not )\blive\b(?! times)/i);
  });

  it("labels the transport lines as typical prices from 12Go, not live", () => {
    const html = renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} timetable={timetable} />);
    expect(html).toContain(TYPICAL_LABEL);
    expect(TYPICAL_LABEL).toBe("Typical prices from 12Go · not live");
    // Above the lines it describes.
    expect(html.indexOf(TYPICAL_LABEL)).toBeLessThan(html.indexOf("⛴ Ferry"));
    // Not shown without a timetable.
    expect(render("phuket", "koh-phi-phi")).not.toContain(TYPICAL_LABEL);
  });

  it("lists the rows when expanded, labelled as typical, never as live", () => {
    const html = renderToStaticMarkup(
      <Card leg={leg("phuket", "koh-phi-phi")} timetable={timetable} expanded today="2026-12-21" />,
    );
    expect(html).toContain(TIMETABLE_NOTE);
    expect(html).toContain("Speedboat &amp; Van");
    expect(html).toContain("06:30, 07:05, 14:00");
    expect(html).toContain("US$12–1,051");
    expect(html).toContain("45 min–1 day 2 h 5 min");
    expect(html).not.toMatch(/[^S]\$\d/); // every price says US$
    // The card's one route link, not one per route.
    expect(html).not.toContain("harbour-town");
    expect(html).not.toContain("More info");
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
    });

  it("has no 12Go slug for Kuta (Lombok), so offers nothing until 12Go answers, then the search", () => {
    expect(transportFor("area-kuta-lombok").twelveGoSlug).toBeNull();
    const html = renderToStaticMarkup(<Card leg={kutaGili("gili-trawangan")} checking />);
    expect(html).toContain("(rough guide)");
    expect(html).toContain("Checking 12Go…");
    expect(html).not.toMatch(/<a |<button/);
    expect(renderToStaticMarkup(<Card leg={kutaGili("gili-trawangan")} />)).toContain("Search this leg on 12Go");
  });

  it("offers the route's page while still checking when both slugs are known", () => {
    const html = renderToStaticMarkup(<Card leg={leg("phuket", "koh-phi-phi")} checking />);
    expect(html).toContain("Checking 12Go…");
    expect(html).toContain('href="https://12go.asia/en/travel/phuket/koh-phi-phi?');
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
  const view = (props: Partial<CardProps>) =>
    renderToStaticMarkup(<Card leg={leg("agoda-1622", "area-el-nido")} {...props} />);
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
    const html = view({ flights: preview({ withStops: { priceUsd: 58.4, tickets: 3, transfers: 1, via: null, totalMinutes: null } }) });
    expect(html).toContain("No direct flights found in recent searches · usually 1 stop · from US$58");
    expect(html).toContain(SOURCE_NOTE);
    expect(view({ flights: preview({ withStops: { priceUsd: 90, tickets: 9, transfers: 2, via: null, totalMinutes: null } }) })).toContain(
      "usually 2 stops · from US$90",
    );
    expect(html).not.toMatch(/no direct flights exist|not exist/i);
  });

  it("says where connecting flights change and how long the whole trip takes", () => {
    const withStops = { priceUsd: 108, tickets: 4, transfers: 1, via: ["Ho Chi Minh City"], totalMinutes: { shortest: 250, longest: 250 } };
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
    const withStops = { priceUsd: 110, tickets: 3, transfers: 1, via: ["Ho Chi Minh City"], totalMinutes: { shortest: 350, longest: 350 } };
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

  it("links to the live search through the partner link, in a new tab, tagged as an affiliate link", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 } }) });
    expect(html).toContain(`href="${LIVE.replaceAll("&", "&amp;")}"`);
    expect(html).toContain("See live flights");
    expect(html).toMatch(/data-link-source="aviasales"[^>]*><span[^>]*>See live flights/);
    expect(html).toMatch(/href="https:\/\/tp\.media[^"]*" target="_blank" rel="sponsored noopener noreferrer"/);
    expect(html).toMatch(/See live flights.*?>Affiliate<\/span><\/a>/);
  });

  it("hides the button when there is no partner link, never showing a plain Aviasales link", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 }, liveUrl: null }) });
    expect(html).not.toContain("See live flights");
    expect(html).not.toContain("aviasales.com");
    expect(html.split(">Affiliate<")).toHaveLength(2); // 12Go's only
  });

  it("leaves ground legs as they were", () => {
    const html = renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} flights={preview({ direct: { priceUsd: 31, durationMinutes: 90 } })} />);
    expect(html).not.toContain("Direct flights");
    expect(html).not.toContain("See live flights");
  });
});
