import { describe, expect, it } from "vitest";
import { getPlace } from "./place-index";
import {
  buildLeg,
  legGuide,
  NO_TRANSPORT,
  type PlaceTransport,
  twelveGoLink,
  withTravelDate,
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

describe("twelveGoLink", () => {
  const verified = { fromSlug: "manila", toSlug: "el-nido" };

  it("links to the route with the travel date and affiliate id when both slugs are verified", () => {
    expect(twelveGoLink({ ...verified, date: "2027-01-05", today: "2026-12-21" })).toEqual({
      href: "https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494",
      label: "See times & book on 12Go",
      source: "verified-slugs",
    });
  });

  it("keeps today's date but leaves out a past one", () => {
    expect(twelveGoLink({ ...verified, date: "2026-12-21", today: "2026-12-21" }).href).toContain(
      "date=2026-12-21",
    );
    expect(twelveGoLink({ ...verified, date: "2026-12-20", today: "2026-12-21" }).href).toBe(
      "https://12go.asia/en/travel/manila/el-nido?z=17995494",
    );
  });

  it("keeps the date while today is unknown (server render)", () => {
    expect(twelveGoLink({ ...verified, date: "2026-12-20", today: null }).href).toContain(
      "date=2026-12-20",
    );
  });

  it("falls back to 12Go's search page when either slug is unverified", () => {
    const search = {
      href: "https://12go.asia/en/?z=17995494",
      label: "Search on 12Go",
      source: "search",
    };
    const date = "2027-01-05";
    expect(twelveGoLink({ fromSlug: "manila", toSlug: null, date, today: null })).toEqual(search);
    expect(twelveGoLink({ fromSlug: null, toSlug: "el-nido", date, today: null })).toEqual(search);
  });
});

describe("twelveGoLink with a timetable link", () => {
  const timetableLink = "https://12go.asia/en/travel/phi-phi/koh-lanta?z=17995494&curr=USD";

  it("uses the timetable's route link when the slugs are not verified", () => {
    expect(
      twelveGoLink({ fromSlug: "koh-phi-phi", toSlug: null, timetableLink, date: "2027-01-09", today: "2026-12-21" }),
    ).toEqual({
      href: "https://12go.asia/en/travel/phi-phi/koh-lanta?z=17995494&curr=USD&date=2027-01-09",
      label: "See times & book on 12Go",
      source: "timetable",
    });
  });

  it("leaves a past date out of the timetable link", () => {
    expect(
      twelveGoLink({ fromSlug: null, toSlug: null, timetableLink, date: "2026-12-01", today: "2026-12-21" }).href,
    ).toBe(timetableLink);
  });

  it("prefers verified slugs over the timetable link", () => {
    expect(
      twelveGoLink({ fromSlug: "phuket", toSlug: "koh-phi-phi", timetableLink, date: "2027-01-09", today: null }).source,
    ).toBe("verified-slugs");
  });
});

describe("withTravelDate", () => {
  it("replaces any date and affiliate id already in the link", () => {
    expect(
      withTravelDate("https://12go.asia/en/travel/a/b?date=2020-01-01&z=1", "2027-01-09", "2026-12-21"),
    ).toBe("https://12go.asia/en/travel/a/b?z=17995494&date=2027-01-09");
  });
});

describe("transportFor", () => {
  it("gives verified slugs and airports", () => {
    expect(transportFor("area-el-nido")).toEqual({
      airport: { iata: "ENI", name: expect.any(String), distanceKm: expect.any(Number) },
      twelveGoSlug: "el-nido",
    });
    expect(transportFor("agoda-17193").twelveGoSlug).toBe("bali");
  });

  it("gives no slug for unverified places", () => {
    expect(transportFor("koh-lipe")).toEqual(NO_TRANSPORT);
    expect(transportFor("area-ubud")).toEqual({
      airport: expect.objectContaining({ iata: "DPS" }),
      twelveGoSlug: null,
    });
  });

  it("leaves out places with neither", () => {
    expect(Object.keys(transportForPlaces(["koh-lipe", "phuket", "phuket"]))).toEqual(["phuket"]);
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
    expect(manilaToElNido.link.href).toBe(
      "https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494",
    );
  });

  it("shows no flight for a short leg, even between airports", () => {
    const phuketToPhiPhi = leg("phuket", "koh-phi-phi");
    expect(phuketToPhiPhi.km).toBeLessThan(250);
    expect(phuketToPhiPhi.guide).toBe("short");
    expect(phuketToPhiPhi.flight).toBeNull();
    expect(phuketToPhiPhi.link.label).toBe("See times & book on 12Go");
  });

  it("calls a long leg without airports a long journey and searches 12Go", () => {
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
    expect(result.link.label).toBe("Search on 12Go");
  });
});
