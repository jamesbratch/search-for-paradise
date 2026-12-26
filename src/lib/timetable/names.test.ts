import { describe, expect, it, vi } from "vitest";
import {
  placeKey,
  sameName,
  isOwnSlug,
  lookUpPlace,
  nameCandidates,
  placeTimetableUrl,
  slugFromPlacePage,
  toSegment,
} from "./names.mjs";

/** A made-up all-routes-from-a-place page, with links in 12Go's form. */
const placePage = (from: string, tos: string[]) =>
  tos
    .map(
      (to) => `<div class="one2go-route-container"><div class="one2go-route-header">
  <a href="https://12go.asia/en/travel/${from}/${to}?z=17995494&curr=USD">From - To</a>
  <a class="one2go-buy-button" href="https://12go.asia/en/travel/${from}/${to}?z=17995494&curr=USD">More info / Tickets</a>
</div><a href="https://12go.asia/en/ferry/${from}/${to}?z=17995494">Ferry</a></div>`,
    )
    .join("\n");

/** A fake Timetable Service for one-place pages: name → response. Records the URLs. */
function fakeService(pages: Record<string, Response | "hang">) {
  const urls: string[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    const name = /\/timetable\/[A-Z]{2}\/([^?/]+)\?/.exec(url)![1];
    const page = pages[name];
    if (page === "hang") {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
      );
    }
    return page?.clone() ?? new Response(`Province '${name.toLowerCase()}' not found`, { status: 404 });
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, urls };
}

describe("toSegment", () => {
  it("makes the URL form the service takes", () => {
    expect(toSegment("Koh Phi Phi")).toBe("Koh-Phi-Phi");
    expect(toSegment("Hội An")).toBe("Hoi-An");
    expect(toSegment("Đà Nẵng")).toBe("Da-Nang");
  });
});

describe("placeKey and sameName", () => {
  it("ignore hyphens, spaces, Ko/Koh, Island, accents and brackets", () => {
    expect(placeKey("Koh Pha-ngan")).toBe("phangan");
    expect(sameName("Koh Pha-ngan", "koh-phangan")).toBe(true);
    expect(sameName("Ko Pha-ngan", "koh pha ngan")).toBe(true);
    expect(sameName("Siargao Island", "siargao")).toBe(true);
    expect(sameName("Hạ Long", "halong")).toBe(true);
    expect(sameName("Kuta (Lombok)", "kuta-lombok")).toBe(true);
  });

  it("keep different places apart", () => {
    expect(sameName("Gili Trawangan", "gili-islands")).toBe(false);
    expect(sameName("Koh Samui", "koh-phangan")).toBe(false);
    expect(sameName("Kuta (Lombok)", "kuta")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});

describe("isOwnSlug", () => {
  it("accepts the place itself or a spelling of it", () => {
    for (const [name, slug] of [
      ["Phu Quoc Island", "phu-quoc"],
      ["Dalat", "da-lat"],
      ["Davao City", "davao"],
      ["Krabi (Ao Nang)", "ao-nang"],
      ["Koh Samui", "koh-samui"],
      ["Ko Samui", "koh-samui"],
      ["Hạ Long", "ha-long"],
      ["Hạ Long", "halong-bay"],
      ["Koh Pha-ngan", "koh-phangan"],
    ]) {
      expect(isOwnSlug(name, slug), `${name} → ${slug}`).toBe(true);
    }
  });

  it("accepts the two approved bases", () => {
    expect(isOwnSlug("Cameron Highlands", "tanah-rata")).toBe(true);
    expect(isOwnSlug("Phan Thiet", "mui-ne")).toBe(true);
  });

  it("refuses a parent island, region, province or another place", () => {
    for (const [name, slug] of [
      ["Canggu", "bali"],
      ["Uluwatu", "bali"],
      ["Palawan", "puerto-princesa"],
      ["Bohol", "tagbilaran"],
      ["Gili Islands", "gili-trawangan"],
      ["Jakarta", "tangerang"],
      ["Hạ Long", "quang-ninh"],
      ["Tagaytay", "manila"],
      ["Shah Alam", "selangor"],
      ["Denpasar", "bali"],
      // A bracket is usually the province, never the place itself.
      ["Koh Jum / Koh Pu (Krabi)", "krabi"],
      ["Khao Sok (Suratthani)", "suratthani"],
      ["Krabi (Ao Nang)", "krabi"],
    ]) {
      expect(isOwnSlug(name, slug), `${name} → ${slug}`).toBe(false);
    }
  });
});

describe("nameCandidates", () => {
  it("tries Koh and Ko spellings", () => {
    expect(nameCandidates({ name: "Koh Lanta" })).toEqual(["Koh-Lanta", "Ko-Lanta"]);
    expect(nameCandidates({ name: "Ko Tao" })).toEqual(["Ko-Tao", "Koh-Tao"]);
  });

  it("applies known spellings right after the name itself", () => {
    // Krabi town is not Ao Nang: the bare name is never tried.
    expect(nameCandidates({ name: "Krabi (Ao Nang)" })).toEqual(["Krabi-Ao-Nang", "Ao-Nang"]);
    // Never another place: Denpasar is not "Bali", Gili Islands not "Gili Trawangan".
    expect(nameCandidates({ name: "Denpasar" })).toEqual(["Denpasar"]);
    expect(nameCandidates({ name: "Gili Islands" })).toEqual(["Gili-Islands", "Gili"]);
  });

  it("tries 12Go's likely spellings for Koh Pha-ngan, Hua Hin and Haiphong", () => {
    expect(nameCandidates({ name: "Koh Pha-ngan" })).toContain("Koh-Phangan");
    expect(nameCandidates({ name: "Hua Hin / Cha-am" })).toContain("Hua-Hin");
    expect(nameCandidates({ name: "Haiphong" })).toContain("Hai-Phong");
  });

  it("drops Island, City and Province", () => {
    expect(nameCandidates({ name: "Siargao Island" })).toEqual(["Siargao-Island", "Siargao"]);
    expect(nameCandidates({ name: "Ho Chi Minh City" })).toEqual(["Ho-Chi-Minh-City", "Ho-Chi-Minh"]);
    expect(nameCandidates({ name: "Krabi Province" })).toEqual(["Krabi-Province", "Krabi"]);
  });

  it("never tries the city or island an area is in", () => {
    expect(nameCandidates({ name: "Ubud" })).toEqual(["Ubud"]);
  });

  it("never gives more than three names", () => {
    expect(nameCandidates({ name: "Koh Samui Island Province" })).toHaveLength(3);
  });
});

describe("slugFromPlacePage", () => {
  it("takes 12Go's slug for the place from its own route links", () => {
    expect(slugFromPlacePage(placePage("koh-lanta", ["phuket", "krabi", "ao-nang"]))).toBe("koh-lanta");
  });

  it("ignores links that are not on 12Go and pages without links", () => {
    expect(slugFromPlacePage('<a href="https://evil.example/en/travel/x/y">x</a>')).toBeNull();
    expect(slugFromPlacePage("")).toBeNull();
  });
});

describe("lookUpPlace", () => {
  it("asks the one-place form of the Timetable Service", () => {
    expect(placeTimetableUrl("TH", "Koh-Lanta")).toBe(
      "https://12go.asia/en/timetable/TH/Koh-Lanta?embedded&css=yes&z=17995494&lang=en&currency=USD",
    );
  });

  it("moves on from 'not found' to the next name and learns the slug", async () => {
    const { fetchFn, urls } = fakeService({ "Ko-Lanta": new Response(placePage("koh-lanta", ["phuket"])) });
    const result = await lookUpPlace({ countryCode: "TH", placeName: "Koh Lanta", candidates: ["Koh-Lanta", "Ko-Lanta"], fetchFn });
    expect(result).toEqual({ status: "ok", timetableName: "Ko-Lanta", slug: "koh-lanta" });
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => u.startsWith("https://12go.asia/en/timetable/TH/"))).toBe(true);
  });

  it("says not_found after at most three names", async () => {
    const { fetchFn, urls } = fakeService({});
    const result = await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A", "B", "C", "D"], fetchFn });
    expect(result).toEqual({ status: "not_found" });
    expect(urls).toHaveLength(3);
  });

  it("does not accept a known place with no routes", async () => {
    const { fetchFn } = fakeService({ Empty: new Response("<style></style>"), Full: new Response(placePage("full", ["x"])) });
    expect(await lookUpPlace({ countryCode: "TH", placeName: "Full", candidates: ["Empty", "Full"], fetchFn })).toMatchObject({
      timetableName: "Full",
    });
  });

  it("stops at once on a block", async () => {
    for (const blocked of [
      new Response("", { status: 403 }),
      new Response("", { status: 429 }),
      new Response("", { status: 202, headers: { "x-amzn-waf-action": "challenge" } }),
      new Response("<p>Please solve this CAPTCHA</p>"),
    ]) {
      const { fetchFn, urls } = fakeService({ A: blocked });
      const result = await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A", "B"], fetchFn });
      expect(result.status).toBe("blocked");
      expect(urls).toHaveLength(1);
    }
  });

  it("reports timeouts and server errors without trying more names", async () => {
    const hang = fakeService({ A: "hang" });
    expect(
      await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A", "B"], fetchFn: hang.fetchFn, timeoutMs: 20 }),
    ).toEqual({ status: "error", reason: "timeout", httpStatus: null });
    expect(hang.urls).toHaveLength(1);

    const broken = fakeService({ A: new Response("oops", { status: 500 }) });
    expect(await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A"], fetchFn: broken.fetchFn })).toEqual({
      status: "error",
      reason: "http",
      httpStatus: 500,
    });
  });

  it("names the network failure", async () => {
    const reset = vi.fn(async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("socket"), { code: "ECONNRESET" }) });
    }) as unknown as typeof fetch;
    expect(await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A"], fetchFn: reset })).toEqual({
      status: "error",
      reason: "network",
      httpStatus: null,
      detail: "ECONNRESET",
    });
  });

  it("times out even when the page starts but never finishes", async () => {
    const stalled = vi.fn(
      async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("<div")); } })),
    ) as unknown as typeof fetch;
    const started = Date.now();
    expect(await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A"], fetchFn: stalled, timeoutMs: 30 })).toEqual({
      status: "error",
      reason: "timeout",
      httpStatus: null,
    });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("waits before each request when asked to", async () => {
    const { fetchFn } = fakeService({});
    const beforeRequest = vi.fn(async () => {});
    await lookUpPlace({ countryCode: "TH", placeName: "A", candidates: ["A", "B"], fetchFn, beforeRequest });
    expect(beforeRequest).toHaveBeenCalledTimes(2);
  });
});

describe("names that only say which one is meant", () => {
  it("never tries or accepts Bali's Kuta for Kuta (Lombok)", () => {
    expect(nameCandidates({ name: "Kuta (Lombok)" })).toEqual(["Kuta-Lombok"]);
    expect(isOwnSlug("Kuta (Lombok)", "kuta")).toBe(false);
    expect(isOwnSlug("Kuta (Lombok)", "lombok")).toBe(false);
    expect(isOwnSlug("Kuta (Lombok)", "kuta-lombok")).toBe(true);
    // Bali's Kuta keeps its own name.
    expect(isOwnSlug("Kuta", "kuta")).toBe(true);
  });

  it("never takes San Vicente, the municipality, for Long Beach", () => {
    expect(nameCandidates({ name: "Long Beach (San Vicente)" })).toEqual(["Long-Beach-San-Vicente"]);
    expect(isOwnSlug("Long Beach (San Vicente)", "san-vicente")).toBe(false);
    expect(isOwnSlug("Long Beach (San Vicente)", "long-beach")).toBe(false);
  });

  it("still reads a bracket that is the town itself", () => {
    expect(isOwnSlug("Krabi (Ao Nang)", "ao-nang")).toBe(true);
  });
});
