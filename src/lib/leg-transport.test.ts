import { describe, expect, it } from "vitest";
import { AIRPORT_TOWN_KM, buildLeg, NO_TRANSPORT, type PlaceTransport } from "./legs";
import { BOAT_TIER_TEXT, type LegTransport, legTransport, roadTierText } from "./leg-transport";
import { getPlace } from "./place-index";
import { MAJOR_HUBS } from "./timetable/coverage";
import type { Timetable, TransportType } from "./timetable/types";
import { transportFor } from "./transport";

const leg = (from: string, to: string, change: { from?: Partial<PlaceTransport>; to?: Partial<PlaceTransport> } = {}) =>
  buildLeg({
    from: getPlace(from)!,
    to: getPlace(to)!,
    fromTransport: { ...transportFor(from), ...change.from },
    toTransport: { ...transportFor(to), ...change.to },
    date: "2027-02-06",
  });
const row = (type: TransportType, price: [number, number] | null, minutes: [number, number] | null) => ({
  type,
  priceUsd: price && { min: price[0], max: price[1] },
  durationMinutes: minutes && { min: minutes[0], max: minutes[1] },
  classes: [],
});
const timetable = (...rows: ReturnType<typeof row>[]): Timetable => ({ routes: [{ name: "A - B", link: null, rows }] });
const FERRY = timetable(row("ferry", [8, 12], [10, 20]));
const LIVE = "https://tp.media/r?sub_id=sfp-flight";

const [LOBOC, PANGLAO] = ["area-loboc", "area-panglao"];
const [GILI_T, GILI_AIR] = ["area-gili-trawangan", "area-gili-air"];
const [KOH_RONG, KEP] = ["agoda-711920", "agoda-18910"];
const [CEBU, SIARGAO] = ["agoda-4001", "agoda-18041"];
const [SIDEMEN, LOVINA] = ["area-sidemen", "area-lovina"];

describe("tier 1: 12Go has a timetable", () => {
  it("wins at any distance, short boat hops and local roads too", () => {
    for (const [from, to] of [[GILI_T, GILI_AIR], [LOBOC, PANGLAO], ["area-canggu", "area-uluwatu"], [KOH_RONG, KEP]]) {
      expect(legTransport({ leg: leg(from, to), timetable: FERRY })).toMatchObject({ tier: "timetable", source: "12go" });
    }
  });

  it("has each mode's own figures, and the shortest to longest time over all", () => {
    const both = timetable(row("van", [20, 47], [165, 270]), row("ferry", [13, 57], [50, 255]), row("van", null, null));
    expect(legTransport({ leg: leg("phuket", "koh-phi-phi"), timetable: both })).toMatchObject({
      modes: [
        { label: "Ferry", priceUsd: { min: 13, max: 57 }, durationMinutes: { min: 50, max: 255 } },
        { label: "Van", priceUsd: { min: 20, max: 47 }, durationMinutes: { min: 165, max: 270 } },
      ],
      duration: { min: 50, max: 270 },
    });
    expect(legTransport({ leg: leg("phuket", "koh-phi-phi"), timetable: timetable(row("ferry", null, null)) })).not.toHaveProperty("duration");
  });

  it("links to the route when both slugs are known, else searches from 12Go's front page", () => {
    expect(legTransport({ leg: leg(GILI_T, GILI_AIR), timetable: FERRY }).primaryCta).toEqual({
      provider: "12go",
      kind: "route",
      href: "https://12go.asia/en/travel/gili-trawangan/gili-air?date=2027-02-06&z=17995494&sub_id=sfp-deeplink",
      label: "See times & book on 12Go",
    });
    const oneSlug = leg(GILI_T, GILI_AIR, { to: { twelveGoSlug: null } });
    expect(legTransport({ leg: oneSlug, timetable: FERRY }).primaryCta).toEqual({
      provider: "12go", kind: "search", href: "https://12go.asia/?z=17995494&sub_id=sfp-deeplink", from: "Gili Trawangan", to: "Gili Air",
    });
  });

  it("never offers Klook, even from a hub", () => {
    expect(leg("phuket", "krabi-ao-nang").hubs.from).toBe(true);
    expect(legTransport({ leg: leg("phuket", "krabi-ao-nang"), timetable: FERRY })).not.toHaveProperty("secondaryCta");
  });

  it("isn't reached by a timetable with nothing in it", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO), timetable: timetable() }).tier).toBe("road");
  });
});

describe("flight legs", () => {
  const aviasales = { provider: "aviasales", href: LIVE, label: "See live flights" };

  it("keep Aviasales beside one 12Go link, with or without a timetable", () => {
    const flight = leg(CEBU, SIARGAO);
    expect(legTransport({ leg: flight, timetable: FERRY, liveFlightsUrl: LIVE })).toMatchObject({
      tier: "timetable", primaryCta: { kind: "route" }, secondaryCta: aviasales,
    });
    expect(legTransport({ leg: flight, liveFlightsUrl: LIVE })).toMatchObject({
      tier: "flight", source: "rough-guide", primaryCta: { kind: "search" }, secondaryCta: aviasales,
    });
  });

  it("have no Klook link while Aviasales' is missing", () => {
    expect(leg(CEBU, SIARGAO).hubs).not.toEqual({ from: false, to: false });
    expect(legTransport({ leg: leg("area-cebu-city", SIARGAO) })).not.toHaveProperty("secondaryCta");
  });

  it("alone get Aviasales' link", () => {
    expect(legTransport({ leg: leg(SIDEMEN, LOVINA), liveFlightsUrl: LIVE })).not.toHaveProperty("secondaryCta");
  });
});

describe("tier 2a: a road goes all the way", () => {
  it("is a local trip with a search on 12Go, on the route's page when both slugs are known", () => {
    const transport = legTransport({ leg: leg(LOBOC, PANGLAO) });
    expect(leg(LOBOC, PANGLAO).slugs).toEqual({ from: "loboc", to: "panglao" });
    expect(transport).toMatchObject({
      tier: "road",
      source: "rough-guide",
      primaryCta: { provider: "12go", kind: "search", href: "https://12go.asia/en/travel/loboc/panglao?date=2027-02-06&z=17995494&sub_id=sfp-deeplink", from: "Loboc", to: "Panglao" },
    });
  });

  it("is worded by the road's length: a local trip under 30 km, else a bus or van", () => {
    const at = (distanceKm: number) => legTransport({ leg: leg(LOBOC, PANGLAO), road: { distanceKm, driveTimeMin: 60 } });
    expect(roadTierText(at(29))).toBe("Local trip · usually tricycle, taxi or van");
    expect(at(29).modes.map((m) => m.label)).toEqual(["Tricycle", "Taxi", "Van"]);
    expect(roadTierText(at(30))).toBe("Usually bus or van");
    expect(at(30).modes.map((m) => m.label)).toEqual(["Bus", "Van"]);
  });

  it("has tricycles only in the Philippines, while 12Go is asked and after", () => {
    for (const checking of [true, false]) {
      const local = legTransport({ leg: leg("area-ubud", "area-sanur"), checking });
      expect(roadTierText(local)).toBe("Local trip · usually taxi or van");
      expect(local.modes.map((m) => m.label)).toEqual(["Taxi", "Van"]);
      expect(roadTierText(legTransport({ leg: leg(LOBOC, PANGLAO), checking }))).toContain("tricycle");
    }
  });

  it("without a road length, is a bus or van only where even the straight line is 30 km", () => {
    const long = leg("agoda-13170", "agoda-4816"); // Ho Chi Minh City to Phnom Penh
    expect(long.km).toBeGreaterThan(30);
    expect(roadTierText(legTransport({ leg: long }))).toMatch(/^Usually bus or van/);
    expect(leg(LOBOC, PANGLAO).km).toBe(29);
    expect(roadTierText(legTransport({ leg: leg(LOBOC, PANGLAO) }))).toMatch(/^Local trip/);
  });

  it("has a road distance and drive time only from a routing provider", () => {
    const none = legTransport({ leg: leg(LOBOC, PANGLAO) });
    expect(none).not.toHaveProperty("roadDistanceKm");
    expect(none).not.toHaveProperty("driveTimeMin");
    expect(none).not.toHaveProperty("duration");
    expect(legTransport({ leg: leg(LOBOC, PANGLAO), road: { distanceKm: 41, driveTimeMin: 65 } })).toMatchObject({ roadDistanceKm: 41, driveTimeMin: 65 });
  });
});

describe("tier 2b: no road goes there", () => {
  it("is a boat trip with a search on 12Go, never with a drive time", () => {
    for (const [from, to, label] of [[GILI_T, GILI_AIR, "Boat"], [KOH_RONG, KEP, "Boat + van"]]) {
      const transport: LegTransport = legTransport({ leg: leg(from, to), road: { distanceKm: 5, driveTimeMin: 10 } });
      expect(transport).toMatchObject({ tier: "boat", modes: [{ label }], primaryCta: { kind: "search" } });
      expect(transport).not.toHaveProperty("driveTimeMin");
      expect(transport).not.toHaveProperty("roadDistanceKm");
    }
    expect(BOAT_TIER_TEXT).toBe("Usually by boat · check locally or search 12Go");
  });

  it("never claims a road it doesn't know of", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO, { from: { landmass: undefined } }) }).tier).toBe("boat");
  });
});

describe("tier 2c: Klook's private transfers", () => {
  it("are offered once, at the end that is an airport town or a hub", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO) }).secondaryCta).toEqual({
      provider: "klook",
      href: "https://www.klook.com/search/result/?query=Panglao+private+transfer&aid=111906",
      label: "Private transfers on Klook",
    });
    expect(legTransport({ leg: leg(PANGLAO, LOBOC) }).secondaryCta?.href).toContain("query=Panglao+");
  });

  it("are left out between two other places", () => {
    expect(legTransport({ leg: leg(SIDEMEN, LOVINA) })).not.toHaveProperty("secondaryCta");
    expect(legTransport({ leg: leg(GILI_T, GILI_AIR) })).not.toHaveProperty("secondaryCta");
  });

  it("are for roads only, never a leg with a boat", () => {
    const [sanur, kutaLombok] = ["area-sanur", "area-kuta-lombok"];
    expect(leg(sanur, kutaLombok).hubs).not.toEqual({ from: false, to: false });
    expect(legTransport({ leg: leg(sanur, kutaLombok) })).toMatchObject({ tier: "boat" });
    expect(legTransport({ leg: leg(sanur, kutaLombok) })).not.toHaveProperty("secondaryCta");
    expect(legTransport({ leg: leg(kutaLombok, sanur) })).not.toHaveProperty("secondaryCta");
  });

  it("know an airport town by its distance, and every major hub", () => {
    for (const id of MAJOR_HUBS) expect(transportFor(id).transferHub, id).toBe(true);
    const ubud = transportFor("area-ubud");
    expect(ubud.airport!.distanceKm).toBeGreaterThan(AIRPORT_TOWN_KM);
    expect(ubud.transferHub).toBe(false);
    expect(leg(LOBOC, PANGLAO, { from: NO_TRANSPORT }).hubs).toEqual({ from: false, to: true });
  });
});

describe("while 12Go hasn't answered", () => {
  it("offers the route's page when it is known, on ground legs", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO), checking: true })).toMatchObject({ tier: "road", primaryCta: { kind: "route" } });
    expect(legTransport({ leg: leg(CEBU, SIARGAO), checking: true }).primaryCta.kind).toBe("search");
  });
});
