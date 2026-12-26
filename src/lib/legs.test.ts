import { describe, expect, it } from "vitest";
import { boatOnlyIds } from "./islands";
import { getPlace } from "./place-index";
import {
  buildLeg,
  flightAirportsText,
  isLocalTrip,
  legGuide,
  LOCAL_TRIP_KM,
  NO_TRANSPORT,
  type PlaceTransport,
  shortAirportName,
  twelveGoLink,
  withTravelDate,
} from "./legs";
import { fileNames } from "./timetable/name-store";
import { transportFor, transportForPlaces } from "./transport";
import type { Place } from "./types";

const place = (id: string): Place => getPlace(id)!;

describe("legGuide", () => {
  it("calls legs under 250 km short, whatever the airports", () => {
    expect(legGuide(0, false)).toBe("short");
    expect(legGuide(249, true)).toBe("short");
  });

  it("calls legs of 250 km or more flights when both stops have an airport", () => {
    expect(legGuide(250, true)).toBe("flight");
    expect(legGuide(1200, true)).toBe("flight");
  });

  it("calls other legs of 250 km or more long journeys", () => {
    expect(legGuide(250, false)).toBe("long");
  });
});

describe("twelveGoLink", () => {
  const verified = { fromSlug: "manila", toSlug: "el-nido", fromName: "Manila", toName: "El Nido" };

  it("links to the route with the travel date and affiliate id when both slugs are verified", () => {
    expect(twelveGoLink({ ...verified, date: "2027-01-05", today: "2026-12-21" })).toEqual({
      href: "https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494&sub_id=sfp-deeplink",
      label: "See times & book on 12Go",
      source: "known-slugs",
    });
  });

  it("keeps today's date but leaves out a past one", () => {
    expect(twelveGoLink({ ...verified, date: "2026-12-21", today: "2026-12-21" })?.href).toContain(
      "date=2026-12-21",
    );
    expect(twelveGoLink({ ...verified, date: "2026-12-20", today: "2026-12-21" })?.href).toBe(
      "https://12go.asia/en/travel/manila/el-nido?z=17995494&sub_id=sfp-deeplink",
    );
  });

  it("keeps the date while today is unknown (server render)", () => {
    expect(twelveGoLink({ ...verified, date: "2026-12-20", today: null })?.href).toContain(
      "date=2026-12-20",
    );
  });

  it("searches 12Go for trips to or from the one end it knows", () => {
    const names = { fromName: "Manila", toName: "El Nido" };
    const date = "2027-01-05";
    expect(twelveGoLink({ ...names, fromSlug: null, toSlug: "el-nido", date, today: null })).toEqual({
      href: "https://12go.asia/en/?z=17995494&sub_id=sfp-deeplink",
      label: "Search 12Go for trips to El Nido",
      source: "search",
    });
    expect(twelveGoLink({ ...names, fromSlug: "manila", toSlug: null, date, today: null })).toEqual({
      href: "https://12go.asia/en/?z=17995494&sub_id=sfp-deeplink",
      label: "Search 12Go for trips from Manila",
      source: "search",
    });
  });

  it("gives no link at all when neither place has a slug", () => {
    expect(
      twelveGoLink({ fromSlug: null, toSlug: null, fromName: "Canggu", toName: "Uluwatu", date: "2027-01-05", today: null }),
    ).toBeNull();
  });
});

describe("withTravelDate", () => {
  it("replaces any date and affiliate id already in the link", () => {
    expect(
      withTravelDate("https://12go.asia/en/travel/a/b?date=2020-01-01&z=1", "2027-01-09", "2026-12-21"),
    ).toBe("https://12go.asia/en/travel/a/b?z=17995494&date=2027-01-09");
  });

  it("keeps the sub_id, after z", () => {
    expect(
      withTravelDate("https://12go.asia/en/travel/a/b?sub_id=sfp-deeplink", "2027-01-09", "2026-12-21"),
    ).toBe("https://12go.asia/en/travel/a/b?date=2027-01-09&z=17995494&sub_id=sfp-deeplink");
  });
});

describe("transportFor", () => {
  it("gives resolved slugs and airports", () => {
    expect(transportFor("area-el-nido")).toEqual({
      airport: { iata: "ENI", name: expect.any(String), distanceKm: expect.any(Number) },
      twelveGoSlug: "el-nido",
      landmass: "palawan",
      hasFarAirport: false,
    });
    expect(transportFor("agoda-17193").twelveGoSlug).toBe("bali");
    expect(transportFor("krabi-ao-nang").twelveGoSlug).toBe("ao-nang");
  });

  it("gives a slug only when the names file has one, never a guess", () => {
    for (const id of ["koh-lipe", "area-ubud", "agoda-16552", "area-gili-islands"]) {
      const entry = fileNames.get(id);
      expect(transportFor(id).twelveGoSlug).toBe(entry?.status === "ok" ? entry.slug : null);
    }
  });

  it("has Koh Pha-ngan's slug from the harvest, as a spelling of its own name", () => {
    expect(transportFor("agoda-17402").twelveGoSlug).toBe("koh-phangan");
  });

  it("has Hua Hin's slug from the traveller run, but none for Haiphong until a lookup works", () => {
    expect(transportFor("agoda-17019").twelveGoSlug).toBe("hua-hin");
    expect(fileNames.has("agoda-17161")).toBe(false);
    expect(transportFor("agoda-17161").twelveGoSlug).toBeNull();
  });

  it("leaves out places with neither an airport nor a slug", () => {
    expect(transportForPlaces(["not-a-place", "phuket", "phuket"])).toEqual({
      phuket: transportFor("phuket"),
    });
  });
});

describe("buildLeg", () => {
  const transport = (id: string): PlaceTransport => transportFor(id);
  const leg = (fromId: string, toId: string, date = "2027-01-05") =>
    buildLeg({
      from: place(fromId),
      to: place(toId),
      fromTransport: transport(fromId),
      toTransport: transport(toId),
      date,
      today: "2026-12-21",
    });

  it("shows the flight for a long leg between two airports", () => {
    const manilaToElNido = leg("agoda-1622", "area-el-nido");
    expect(manilaToElNido.km).toBeGreaterThan(250);
    expect(manilaToElNido.guide).toBe("flight");
    expect(manilaToElNido.flight?.from.iata).toBe("MNL");
    expect(manilaToElNido.flight?.to.iata).toBe("ENI");
    expect(manilaToElNido.link?.href).toBe(
      "https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494&sub_id=sfp-deeplink",
    );
  });

  it("shows no flight for a short leg, even between airports", () => {
    const phuketToPhiPhi = leg("phuket", "koh-phi-phi");
    expect(phuketToPhiPhi.km).toBeLessThan(250);
    expect(phuketToPhiPhi.guide).toBe("short");
    expect(phuketToPhiPhi.flight).toBeNull();
    expect(phuketToPhiPhi.link?.label).toBe("See times & book on 12Go");
  });

  it("never links a parent island's slug: Canggu has none", () => {
    // Canggu was "bali" on 12Go; its slug was taken away, and Nusa Lembongan has its own.
    expect(leg("area-nusa-lembongan", "area-canggu").link).toMatchObject({ label: "Search 12Go for trips from Nusa Lembongan" });
    expect(leg("area-canggu", "area-nusa-lembongan").link).toMatchObject({ label: "Search 12Go for trips to Nusa Lembongan" });
    // Neither Canggu nor Lovina has a slug: distance and rough guide only.
    expect(leg("area-canggu", "area-lovina").link).toBeNull();
  });

  it("calls a leg under 25 km a local trip, with nothing to look up", () => {
    const local = leg("area-ubud", "area-canggu");
    expect(local.km).toBeLessThan(LOCAL_TRIP_KM);
    expect(local).toMatchObject({ guide: "local", link: null, flight: null, unmatched: [] });
    expect(leg("area-canggu", "area-sidemen").guide).toBe("short"); // 38 km
  });

  it("is never local over water or a border, or from 25 km", () => {
    // Two Gilis, and Samui to Koh Pha-ngan: only boats go.
    expect(leg("area-gili-trawangan", "area-gili-air")).toMatchObject({ guide: "short", unmatched: [] });
    expect(leg("area-gili-trawangan", "area-gili-air").link).not.toBeNull();
    expect(leg("agoda-17198", "agoda-17402").guide).toBe("short");
    const a = { id: "a", countryCode: "TH" } as const;
    expect(isLocalTrip(a, { id: "b", countryCode: "TH" }, 24)).toBe(true);
    expect(isLocalTrip(a, { id: "b", countryCode: "TH" }, 25)).toBe(false);
    expect(isLocalTrip(a, { id: "b", countryCode: "MY" }, 5)).toBe(false);
  });

  it("knows every place on the boats-only list", () => {
    expect(boatOnlyIds.filter((id) => !getPlace(id))).toEqual([]);
  });

  it("searches 12Go for Jakarta, whose slug was taken away, and links Ha Long by its bay", () => {
    // Bandung (agoda-18943) has a slug; Jakarta does not.
    for (const [from, to, label] of [
      ["agoda-8691", "agoda-18943", "Search 12Go for trips to Bandung"],
    ]) {
      const result = leg(from, to);
      expect(result.link?.label).toBe(label);
      expect(result.link?.href).not.toMatch(/tangerang|quang-ninh/);
    }
    expect(leg("agoda-2758", "agoda-17182").link?.href).toContain("/travel/hanoi/halong-bay?");
  });

  it("calls a long leg without airports a long journey, with no link when 12Go knows neither end", () => {
    const noAirport = { ...NO_TRANSPORT };
    const result = buildLeg({
      from: place("agoda-1622"),
      to: place("area-el-nido"),
      fromTransport: noAirport,
      toTransport: noAirport,
      date: "2027-01-05",
      today: "2026-12-21",
    });
    expect(result.guide).toBe("long");
    expect(result.flight).toBeNull();
    expect(result.link).toBeNull();
  });
});

describe("flight wording", () => {
  it("shortens airport names to the place", () => {
    expect(shortAirportName("Bohol-Panglao International Airport")).toBe("Bohol-Panglao");
    expect(shortAirportName("El Nido Airport")).toBe("El Nido");
    expect(shortAirportName("Clark International Airport / Clark Air Base")).toBe("Clark");
    expect(shortAirportName("Godofredo P. Ramos Airport")).toBe("Godofredo P. Ramos");
  });

  it("names both airports and their codes, never a route", () => {
    const eni = { iata: "ENI", name: "El Nido Airport", distanceKm: 5 };
    const tag = { iata: "TAG", name: "Bohol-Panglao International Airport", distanceKm: 8 };
    expect(flightAirportsText(eni, tag)).toBe("Nearest airports: El Nido (ENI) and Bohol-Panglao (TAG)");
  });
});
