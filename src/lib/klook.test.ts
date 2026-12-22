import { describe, expect, it } from "vitest";
import {
  KLOOK_AID,
  type KlookDestination,
  klookDestinationUrl,
  klookLink,
  klookSearchUrl,
} from "./klook";
import { klookDestinations, klookDestinationsFor } from "./klook-data";
import { getPlace, isKnownPlace } from "./place-index";
import { isPickerOnly, REGIONS } from "./regions";

const phuket: KlookDestination = {
  placeId: "phuket",
  klookId: 7,
  kind: "city",
  slug: "phuket",
  sourceUrl: "https://www.klook.com/en-US/destination/c7-phuket/1-things-to-do/",
};
const kohLanta: KlookDestination = {
  placeId: "koh-lanta",
  klookId: 60271758,
  kind: "place",
  slug: "koh-lanta",
  sourceUrl: "https://www.klook.com/en-NZ/destination/p60271758-koh-lanta/1-things-to-do/",
};

/** Every link: https on www.klook.com, never s.klook.com, with our aid exactly once. */
function expectAffiliateLink(href: string) {
  const url = new URL(href);
  expect(url.protocol).toBe("https:");
  expect(url.hostname).toBe("www.klook.com");
  expect(url.searchParams.getAll("aid")).toEqual([KLOOK_AID]);
}

describe("klookDestinationUrl", () => {
  it("builds a city's things-to-do page from a c id", () => {
    expect(klookDestinationUrl(phuket)).toBe(
      "https://www.klook.com/destination/c7-phuket/1-things-to-do/?aid=111906",
    );
  });

  it("builds a place's page from a p id", () => {
    expect(klookDestinationUrl(kohLanta)).toBe(
      "https://www.klook.com/destination/p60271758-koh-lanta/1-things-to-do/?aid=111906",
    );
  });

  it("refuses an id or slug that could not make a valid address", () => {
    expect(klookDestinationUrl({ ...phuket, klookId: 0 })).toBeNull();
    expect(klookDestinationUrl({ ...phuket, klookId: 1.5 })).toBeNull();
    expect(klookDestinationUrl({ ...phuket, slug: "phuket/../evil" })).toBeNull();
    expect(klookDestinationUrl({ ...phuket, slug: "Phuket Town" })).toBeNull();
  });
});

describe("klookSearchUrl", () => {
  it("searches Klook for the place name, encoded", () => {
    const url = new URL(klookSearchUrl("Hạ Long"));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.klook.com/search/result/");
    expect(url.searchParams.get("query")).toBe("Hạ Long");
    expect(klookSearchUrl("Hạ Long")).toContain("query=H%E1%BA%A1+Long");
  });

  it("drops brackets and keeps & and other symbols inside the query", () => {
    expect(new URL(klookSearchUrl("Kuta (Lombok)")).searchParams.get("query")).toBe("Kuta Lombok");
    const odd = klookSearchUrl("Sun & Sand?aid=1#x");
    expect(new URL(odd).searchParams.get("query")).toBe("Sun & Sand?aid=1#x");
    expectAffiliateLink(odd);
  });
});

describe("klookLink", () => {
  it("goes to the destination page when there is an id, else to the search", () => {
    expect(klookLink("Phuket", phuket)).toEqual({
      href: "https://www.klook.com/destination/c7-phuket/1-things-to-do/?aid=111906",
      source: "destination",
    });
    expect(klookLink("Gili Air")).toEqual({
      href: "https://www.klook.com/search/result/?query=Gili+Air&aid=111906",
      source: "search",
    });
    expect(klookLink("Phuket", { ...phuket, slug: "" }).source).toBe("search");
  });

  it("always carries the aid on www.klook.com", () => {
    for (const link of [klookLink("Phuket", phuket), klookLink("Koh Lanta", kohLanta), klookLink("Pai")]) {
      expectAffiliateLink(link.href);
    }
  });
});

describe("data/klook-destinations.json", () => {
  it("gives the Gili islands the group's page, and Malapascua none", () => {
    const gilis = klookDestinationsFor(["area-gili-trawangan", "area-gili-meno", "area-gili-air"]);
    expect(Object.values(gilis)).toHaveLength(3);
    for (const destination of Object.values(gilis)) {
      expect(destination).toMatchObject({ klookId: 50292740, kind: "place", linkName: "the Gili Islands" });
    }
    expect(klookDestinationsFor(["area-malapascua"])).toEqual({});
  });

  it("names only known places, each once", () => {
    for (const { placeId } of klookDestinations) expect(isKnownPlace(placeId), placeId).toBe(true);
    expect(new Set(klookDestinations.map((d) => d.placeId)).size).toBe(klookDestinations.length);
  });

  it("takes each id from the klook.com destination address it was found at", () => {
    for (const { kind, klookId, slug, sourceUrl } of klookDestinations) {
      const prefix = kind === "city" ? "c" : "p";
      expect(new URL(sourceUrl).hostname).toBe("www.klook.com");
      expect(new URL(sourceUrl).pathname, sourceUrl).toMatch(
        new RegExp(`^(/[a-z]{2}-[A-Z]{2})?/destination/${prefix}${klookId}-${slug}/`),
      );
    }
  });

  it("makes a valid destination link for every entry", () => {
    for (const destination of klookDestinations) {
      const link = klookLink(getPlace(destination.placeId)!.name, destination);
      expect(link.source, destination.placeId).toBe("destination");
      expectAffiliateLink(link.href);
    }
  });

  it("has the guides' ids, and none for a region that is only a picker", () => {
    expect(klookDestinationsFor(["phuket", "area-el-nido", "nowhere"])).toEqual({
      phuket: expect.objectContaining({ klookId: 7, kind: "city" }),
      "area-el-nido": expect.objectContaining({ klookId: 365356, kind: "city" }),
    });
    const pickerOnly = REGIONS.map((r) => r.id).filter(isPickerOnly);
    expect(klookDestinations.filter((d) => pickerOnly.includes(d.placeId))).toEqual([]);
  });
});
