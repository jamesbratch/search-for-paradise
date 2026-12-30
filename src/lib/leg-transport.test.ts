import { describe, expect, it } from "vitest";
import { AIRPORT_TOWN_KM, buildLeg, NO_TRANSPORT, type PlaceTransport } from "./legs";
import { BOAT_TIER_TEXT, type LegTransport, legTransport, roadTierText } from "./leg-transport";
import { getPlace } from "./place-index";
import { transportFor } from "./transport";
import { MAJOR_HUBS } from "./traveller-places";

const leg = (from: string, to: string, change: { from?: Partial<PlaceTransport>; to?: Partial<PlaceTransport> } = {}) =>
  buildLeg({
    from: getPlace(from)!,
    to: getPlace(to)!,
    fromTransport: { ...transportFor(from), ...change.from },
    toTransport: { ...transportFor(to), ...change.to },
    date: "2027-02-06",
  });
const LIVE = "https://tp.media/r?sub_id=sfp-flight";

const [LOBOC, PANGLAO] = ["area-loboc", "area-panglao"];
const [GILI_T, GILI_AIR] = ["area-gili-trawangan", "area-gili-air"];
const [KOH_RONG, KEP] = ["agoda-711920", "agoda-18910"];
const [CEBU, SIARGAO] = ["agoda-4001", "agoda-18041"];
const [SIDEMEN, LOVINA] = ["area-sidemen", "area-lovina"];

const TWELVE_GO = { provider: "12go", href: "https://12go.asia/?z=17995494&sub_id=sfp-deeplink&date=2027-02-06" };

describe("flight legs", () => {
  const aviasales = { provider: "aviasales", href: LIVE, label: "See live flights" };

  it("keep Aviasales beside the one 12Go link", () => {
    expect(legTransport({ leg: leg(CEBU, SIARGAO), liveFlightsUrl: LIVE })).toMatchObject({ tier: "flight", primaryCta: TWELVE_GO, secondaryCta: aviasales });
  });

  it("have no Klook link while Aviasales' is missing", () => {
    expect(leg(CEBU, SIARGAO).hubs).not.toEqual({ from: false, to: false });
    expect(legTransport({ leg: leg("area-cebu-city", SIARGAO) })).not.toHaveProperty("secondaryCta");
  });

  it("alone get Aviasales' link", () => {
    expect(legTransport({ leg: leg(SIDEMEN, LOVINA), liveFlightsUrl: LIVE })).not.toHaveProperty("secondaryCta");
  });
});

describe("a road goes all the way", () => {
  it("is a local trip with a link to 12Go", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO) })).toMatchObject({ tier: "road", local: true, primaryCta: TWELVE_GO });
  });

  it("is worded by the road's length: a local trip under 30 km, else a bus or van", () => {
    const at = (distanceKm: number) => legTransport({ leg: leg(LOBOC, PANGLAO), road: { distanceKm, driveTimeMin: 60 } });
    expect(roadTierText(at(29))).toBe("Local trip · usually tricycle, taxi or van");
    expect(at(29).modes.map((m) => m.label)).toEqual(["Tricycle", "Taxi", "Van"]);
    expect(roadTierText(at(30))).toBe("Usually bus or van");
    expect(at(30).modes.map((m) => m.label)).toEqual(["Bus", "Van"]);
  });

  it("has tricycles only in the Philippines", () => {
    const local = legTransport({ leg: leg("area-ubud", "area-sanur") });
    expect(roadTierText(local)).toBe("Local trip · usually taxi or van");
    expect(local.modes.map((m) => m.label)).toEqual(["Taxi", "Van"]);
    expect(roadTierText(legTransport({ leg: leg(LOBOC, PANGLAO) }))).toContain("tricycle");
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
    expect(legTransport({ leg: leg(LOBOC, PANGLAO), road: { distanceKm: 41, driveTimeMin: 65 } })).toMatchObject({ roadDistanceKm: 41, driveTimeMin: 65 });
  });
});

describe("no road goes there", () => {
  it("is a boat trip with a link to 12Go, never with a drive time", () => {
    for (const [from, to, label] of [[GILI_T, GILI_AIR, "Boat"], [KOH_RONG, KEP, "Boat + van"]]) {
      const transport: LegTransport = legTransport({ leg: leg(from, to), road: { distanceKm: 5, driveTimeMin: 10 } });
      expect(transport).toMatchObject({ tier: "boat", modes: [{ label }], primaryCta: TWELVE_GO });
      expect(transport).not.toHaveProperty("driveTimeMin");
      expect(transport).not.toHaveProperty("roadDistanceKm");
    }
    expect(BOAT_TIER_TEXT).toBe("Usually by boat · check locally or search 12Go");
  });

  it("never claims a road it doesn't know of", () => {
    expect(legTransport({ leg: leg(LOBOC, PANGLAO, { from: { landmass: undefined } }) }).tier).toBe("boat");
  });
});

describe("Klook's private transfers", () => {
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

