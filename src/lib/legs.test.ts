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
} from "./legs";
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

it("links to 12Go with our affiliate id, sub_id and the day, and no place names", () => {
  expect(twelveGoLink("2027-02-14")).toBe("https://12go.asia/?z=17995494&sub_id=sfp-deeplink&date=2027-02-14");
});

describe("transportFor", () => {
  it("gives the airport and the land", () => {
    expect(transportFor("area-el-nido")).toEqual({
      airport: { iata: "ENI", name: expect.any(String), distanceKm: expect.any(Number) },
      landmass: "palawan",
      hasFarAirport: false,
      transferHub: true,
    });
  });

  it("leaves out places we know nothing about", () => {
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
    });

  it("shows the flight for a long leg between two airports", () => {
    const manilaToElNido = leg("agoda-1622", "area-el-nido");
    expect(manilaToElNido.km).toBeGreaterThan(250);
    expect(manilaToElNido.guide).toBe("flight");
    expect(manilaToElNido.flight?.from.iata).toBe("MNL");
    expect(manilaToElNido.flight?.to.iata).toBe("ENI");
  });

  it("shows no flight for a short leg, even between airports", () => {
    const phuketToPhiPhi = leg("phuket", "koh-phi-phi");
    expect(phuketToPhiPhi.km).toBeLessThan(250);
    expect(phuketToPhiPhi.guide).toBe("short");
    expect(phuketToPhiPhi.flight).toBeNull();
  });

  it("calls a leg under 25 km a local trip", () => {
    const local = leg("area-ubud", "area-canggu");
    expect(local.km).toBeLessThan(LOCAL_TRIP_KM);
    expect(local).toMatchObject({ guide: "local", flight: null });
    expect(leg("area-canggu", "area-sidemen").guide).toBe("short"); // 38 km
  });

  it("is never local over water or a border, or from 25 km", () => {
    // Two Gilis, and Samui to Koh Pha-ngan: only boats go.
    expect(leg("area-gili-trawangan", "area-gili-air")).toMatchObject({ guide: "short" });
    expect(leg("agoda-17198", "agoda-17402").guide).toBe("short");
    const a = { id: "a", countryCode: "TH" } as const;
    expect(isLocalTrip(a, { id: "b", countryCode: "TH" }, 24)).toBe(true);
    expect(isLocalTrip(a, { id: "b", countryCode: "TH" }, 25)).toBe(false);
    expect(isLocalTrip(a, { id: "b", countryCode: "MY" }, 5)).toBe(false);
  });

  it("knows every place on the boats-only list", () => {
    expect(boatOnlyIds.filter((id) => !getPlace(id))).toEqual([]);
  });

  it("calls a long leg without airports a long journey", () => {
    const noAirport = { ...NO_TRANSPORT };
    const result = buildLeg({
      from: place("agoda-1622"),
      to: place("area-el-nido"),
      fromTransport: noAirport,
      toTransport: noAirport,
      date: "2027-01-05",
    });
    expect(result.guide).toBe("long");
    expect(result.flight).toBeNull();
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
