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
import { transportFor } from "@/lib/transport";
import { BOAT_ROUGH_GUIDE_TEXT, BOAT_TIER_TEXT, legTransport, PH_LOCAL_ROAD_TEXT, ROUGH_GUIDE_TEXT } from "@/lib/leg-transport";
import { AFFILIATE_CARD_NOTE } from "./Affiliate";
import { LegCardView } from "./LegCardView";

const leg = (fromId: string, toId: string, withTransport = true) =>
  buildLeg({
    from: getPlace(fromId)!,
    to: getPlace(toId)!,
    fromTransport: withTransport ? transportFor(fromId) : NO_TRANSPORT,
    toTransport: withTransport ? transportFor(toId) : NO_TRANSPORT,
    date: "2027-01-05",
  });

/** What the card shows before "Transport options" is opened. */
const keyLine = (html: string) => html.slice(0, html.indexOf("<details")).replace(/<[^>]+>/g, "");

type CardProps = Omit<Parameters<typeof LegCardView>[0], "transport">;
/** The view with the transport object LegCard makes for it. */
const Card = (props: CardProps) => (
  <LegCardView
    {...props}
    transport={legTransport({ leg: props.leg, liveFlightsUrl: props.flights?.liveUrl })}
  />
);
const render = (...args: Parameters<typeof leg>) => renderToStaticMarkup(<Card leg={leg(...args)} />);

describe("LegCardView", () => {
  it("shows only how people go and how far it is, until Transport options is opened", () => {
    expect(keyLine(render("phuket", "koh-phi-phi"))).toBe("Usually by boat · 44 km in a straight line");
    expect(keyLine(render("agoda-1622", "area-el-nido"))).toMatch(/^Usually by flight · \d+ km in a straight line$/);
    for (const [from, to] of [["phuket", "koh-phi-phi"], ["agoda-1622", "area-el-nido"], ["area-loboc", "area-panglao"]]) {
      const html = render(from, to);
      expect(html).toMatch(/<details class="[^"]*"><summary/); // closed
      expect(html.match(/Transport options/g)).toHaveLength(1);
      expect(html.slice(html.indexOf("</details>"))).toBe("</details>");
    }
  });

  it("has one way to 12Go: a button for their search form, just under the leg's day, with nothing of 12Go's on the card yet", () => {
    for (const [from, to, words] of [
      ["phuket", "koh-phi-phi", "Search this leg on 12Go"],
      ["area-loboc", "area-panglao", "Search this leg on 12Go"],
      ["agoda-1622", "area-el-nido", "Search on 12Go"],
    ]) {
      const html = render(from, to);
      expect(html).toContain(`<p>Travelling Tue 5 Jan 2027 from ${getPlace(from)!.name} to ${getPlace(to)!.name}.</p><button type="button"`);
      expect(html).not.toContain("form below");
      expect(html.match(/<button/g)).toHaveLength(1);
      expect(html).toContain(words);
      expect(html).not.toMatch(/12go\.asia|trainbusferry|<script|<iframe|typical|timetable/i);
    }
  });

  it("has the leg's hand-made link instead, where there is one", () => {
    const boat = leg("phuket", "koh-phi-phi");
    const transport = { ...legTransport({ leg: boat }), primaryCta: { provider: "12go" as const, href: "https://12go.asia/en/travel/a/b?z=17995494&date=2027-01-05" } };
    const html = renderToStaticMarkup(<LegCardView leg={boat} transport={transport} />);
    expect(html).toContain('href="https://12go.asia/en/travel/a/b?z=17995494&amp;date=2027-01-05" target="_blank" rel="sponsored noopener noreferrer" data-link-source="12go"');
    expect(html).toContain('<p>Travelling Tue 5 Jan 2027 from Phuket to Koh Phi Phi.</p><a ');
    expect(html).not.toContain("form below");
    expect(html).toContain("Search this leg on 12Go");
    expect(html).not.toContain("<button");
  });

  it("shows a road leg as a local trip, with no distance or time", () => {
    const html = render("area-loboc", "area-panglao");
    expect(keyLine(html)).toBe(PH_LOCAL_ROAD_TEXT);
    expect(html).not.toMatch(/\d+ (km|min|h)\b/);
    expect(html).toContain("Private transfers on Klook");
    expect(render("area-sidemen", "area-lovina")).not.toMatch(/klook/i);
  });

  it("shows a road distance and drive time once a routing provider gives them", () => {
    const road = leg("area-loboc", "area-panglao");
    const transport = legTransport({ leg: road, road: { distanceKm: 41, driveTimeMin: 65 } });
    const html = renderToStaticMarkup(<LegCardView leg={road} transport={transport} />);
    expect(keyLine(html)).toBe("Usually bus or van · 41 km by road");
    expect(html).toContain(`<p>About 1 h 5 min by road without traffic. ${ROUGH_GUIDE_TEXT}</p>`);
    const noTime = legTransport({ leg: road, road: { distanceKm: 83 } });
    const without = renderToStaticMarkup(<LegCardView leg={road} transport={noTime} />);
    expect(keyLine(without)).toBe("Usually bus or van · 83 km by road");
    expect(without).toContain(`<p>${ROUGH_GUIDE_TEXT}</p>`);
  });

  it("says 'rough guide' once a card", () => {
    const road = leg("area-loboc", "area-panglao");
    const cards = [
      render("area-loboc", "area-panglao"),
      render("area-gili-trawangan", "area-gili-air"),
      render("agoda-1622", "area-el-nido"),
      render("phuket", "koh-phi-phi"),
      renderToStaticMarkup(<LegCardView leg={road} transport={legTransport({ leg: road, road: { distanceKm: 25, driveTimeMin: 40 } })} />),
    ];
    for (const html of cards) expect(html.split("rough guide")).toHaveLength(2);
  });

  it("says once a card, above the links, that they are affiliate links", () => {
    const flights: FlightPreview = { status: "none", month: null, airports: null, direct: null, withStops: null, liveUrl: "https://tp.media/r?x=1" };
    const cards: [string, number][] = [
      [render("area-loboc", "area-panglao"), 2], // 12Go and Klook
      [render("phuket", "koh-phi-phi"), 1],
      [renderToStaticMarkup(<Card leg={leg("agoda-1622", "area-el-nido")} flights={flights} />), 2],
    ];
    for (const [html, links] of cards) {
      expect(html.split("Affiliate")).toHaveLength(2);
      expect(html.slice(html.indexOf(AFFILIATE_CARD_NOTE)).match(/<(a|button) /g)).toHaveLength(links);
      expect(html.match(/<(a|button) /g)).toHaveLength(links);
    }
  });

  it("shows 12Go as a quiet text link on a local trip under 30 km, else as the main one", () => {
    const road = leg("area-loboc", "area-panglao");
    const at = (distanceKm: number) => renderToStaticMarkup(<LegCardView leg={road} transport={legTransport({ leg: road, road: { distanceKm } })} />);
    const search = (html: string) => /<span class="([^"]*)">Search this leg on 12Go/.exec(html)![1];
    expect(search(at(29))).toContain("text-body");
    expect(search(at(29))).not.toContain("brand-link");
    expect(search(at(30))).toBe("brand-link");
    expect(search(render("area-gili-trawangan", "area-gili-air"))).toBe("brand-link"); // by boat
  });

  it("shows an island leg as a boat trip, with no road distance or time", () => {
    const html = render("area-gili-trawangan", "area-gili-air");
    expect(keyLine(html)).toMatch(new RegExp(`^${BOAT_TIER_TEXT} · \\d+ km in a straight line$`));
    expect(html).toContain(`<p>${BOAT_ROUGH_GUIDE_TEXT}</p>`);
    expect(html).not.toMatch(/\d+ (min|h)\b|drive|by road/);
    expect(html).toContain("Search this leg on 12Go");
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

  it("is never a dead end", () => {
    for (const [from, to] of [["koh-lanta", "krabi-ao-nang"], ["agoda-17198", "agoda-17402"], ["area-canggu", "area-lovina"]]) {
      const html = render(from, to);
      expect(html).not.toMatch(/No typical times|matched|unavailable/);
      expect(html).toContain("Search this leg on 12Go");
    }
  });

  it("shows the flight and airports on a flight leg, with 12Go as one quieter line", () => {
    const html = render("agoda-1622", "area-el-nido");
    expect(html).toContain("Usually by flight");
    expect(html).toContain(ROUGH_GUIDE_TEXT);
    expect(html).toContain("Nearest airports: Ninoy Aquino (MNL) and El Nido (ENI)");
    // Nothing about whether flights exist until recent prices are in.
    expect(html).not.toContain("Direct flights");
    expect(html).not.toContain("See live flights");
    expect(html).toMatch(/<button [^>]*><span class="text-body">Ferry or bus instead\?<\/span>/);
    expect(html).toContain("Search on 12Go");
  });

  it("names the nearest airports without implying a route between them", () => {
    const html = render("area-el-nido", "area-panglao");
    expect(html).toContain("✈ </span>Nearest airports: El Nido (ENI) and Bohol-Panglao (TAG)");
    expect(html).not.toContain("→");
    expect(html).not.toContain("ENI to TAG");
    expect(html).not.toContain("Airport to");
  });

  it("states no times or prices of its own", () => {
    const html = render("phuket", "koh-phi-phi");
    expect(html).toContain(BOAT_TIER_TEXT);
    expect(html).not.toMatch(/\d+\s*(h|hr|hours?|min)\b|[$฿£€]/);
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

  it("links to the live search through the partner link, in a new tab, below the affiliate note", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 } }) });
    expect(html).toContain(`href="${LIVE.replaceAll("&", "&amp;")}"`);
    expect(html).toContain("See live flights");
    expect(html).toMatch(/data-link-source="aviasales"[^>]*><span[^>]*>See live flights/);
    expect(html).toMatch(/href="https:\/\/tp\.media[^"]*" target="_blank" rel="sponsored noopener noreferrer"/);
    expect(html.indexOf(AFFILIATE_CARD_NOTE)).toBeLessThan(html.indexOf("See live flights"));
  });

  it("hides the button when there is no partner link, never showing a plain Aviasales link", () => {
    const html = view({ flights: preview({ direct: { priceUsd: 31, durationMinutes: 90 }, liveUrl: null }) });
    expect(html).not.toContain("See live flights");
    expect(html).not.toContain("aviasales.com");
  });

  it("leaves ground legs as they were", () => {
    const html = renderToStaticMarkup(<Card leg={leg("koh-lipe", "koh-lanta")} flights={preview({ direct: { priceUsd: 31, durationMinutes: 90 } })} />);
    expect(html).not.toContain("Direct flights");
    expect(html).not.toContain("See live flights");
  });
});
