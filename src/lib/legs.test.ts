import { describe, expect, it } from "vitest";
import { getPlace } from "./place-index";
import {
  buildLeg,
  legGuide,
  NO_TRANSPORT,
  type PlaceTransport,
  slugPlaceIfDifferent,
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
      href: "https://12go.asia/en/travel/manila/el-nido?date=2027-01-05&z=17995494",
      label: "See times & book on 12Go",
      source: "known-slugs",
      note: null,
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
      note: null,
    };
    const date = "2027-01-05";
    const names = { fromName: "Manila", toName: "El Nido" };
    expect(twelveGoLink({ fromSlug: "manila", toSlug: null, ...names, date, today: null })).toEqual(search);
    expect(twelveGoLink({ fromSlug: null, toSlug: "el-nido", ...names, date, today: null })).toEqual(search);
  });

  describe("names the place 12Go's ticket really goes to", () => {
    const date = "2027-01-05";
    it("says 'via' when the destination is another place on 12Go", () => {
      const link = twelveGoLink({ fromSlug: "lombok", toSlug: "gili-trawangan", fromName: "Lombok", toName: "Gili Islands", date, today: null });
      expect(link.href).toContain("/travel/lombok/gili-trawangan");
      expect(link.label).toBe("See times & book on 12Go");
      expect(link.note).toBe("via Gili Trawangan");
    });

    it("says 'from' when the start is another place on 12Go", () => {
      const link = twelveGoLink({ fromSlug: "puerto-princesa", toSlug: "el-nido", fromName: "Palawan", toName: "El Nido", date, today: null });
      expect(link.note).toBe("from Puerto Princesa");
    });

    it("names the search destination when only that slug is known", () => {
      const link = twelveGoLink({ fromSlug: null, toSlug: "bali", fromName: "Jakarta", toName: "Canggu", date, today: null });
      expect(link).toMatchObject({ source: "search", label: "Search 12Go to Bali", note: null });
    });

    it("says when both stops are one place on 12Go", () => {
      const link = twelveGoLink({ fromSlug: "bali", toSlug: "bali", fromName: "Canggu", toName: "Uluwatu", date, today: null });
      expect(link).toMatchObject({ source: "search", label: "Search on 12Go", note: "12Go lists both as Bali" });
    });

    it("stays quiet when the slug is only a spelling of the stop's name", () => {
      for (const [name, slug] of [
        ["Phu Quoc Island", "phu-quoc"],
        ["Dalat", "da-lat"],
        ["Davao City", "davao"],
        ["Krabi (Ao Nang)", "ao-nang"],
        ["Koh Samui", "koh-samui"],
        ["Hạ Long", "ha-long"],
      ]) {
        expect(slugPlaceIfDifferent(name, slug)).toBeNull();
      }
      expect(slugPlaceIfDifferent("Cameron Highlands", "tanah-rata")).toBe("Tanah Rata");
      expect(slugPlaceIfDifferent("Bohol", "tagbilaran")).toBe("Tagbilaran");
    });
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
  it("gives resolved slugs and airports", () => {
    expect(transportFor("area-el-nido")).toEqual({
      airport: { iata: "ENI", name: expect.any(String), distanceKm: expect.any(Number) },
      twelveGoSlug: "el-nido",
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

  it("has no slug for Koh Pha-ngan, Hua Hin or Haiphong until a lookup works", () => {
    for (const id of ["agoda-17402", "agoda-17019", "agoda-17161"]) {
      expect(fileNames.has(id)).toBe(false);
      expect(transportFor(id).twelveGoSlug).toBeNull();
    }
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

  it("names Gili Trawangan on a real leg to the Gili Islands", () => {
    const result = leg("agoda-16842", "area-gili-islands");
    expect(result.link.href).toContain("/travel/lombok/gili-trawangan");
    expect(result.link.note).toBe("via Gili Trawangan");
  });

  it("searches 12Go for Jakarta and Ha Long, whose slugs were taken away", () => {
    // Bandung (agoda-18943) and Hanoi (agoda-2758) have slugs; Jakarta and Ha Long do not.
    for (const [from, to] of [["agoda-8691", "agoda-18943"], ["agoda-2758", "agoda-17182"]]) {
      const result = leg(from, to);
      expect(result.link.label).toBe("Search on 12Go");
      expect(result.link.href).not.toMatch(/tangerang|quang-ninh/);
    }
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
