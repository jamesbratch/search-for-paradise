import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Travelpayouts is always mocked here: no test sends a real request.
const travelpayouts = vi.fn<typeof fetch>();
let GET: typeof import("./route").GET;

const PARTNER = "https://tp.media/r?campaign_id=100&marker=11111&p=4114&sub_id=sfp-flight&trs=22222&u=x";

async function get(query: string, ip = "1.1.1.1") {
  const response = await GET(
    new NextRequest(`http://localhost/api/flights?${query}`, { headers: { "cf-connecting-ip": ip } }),
  );
  return { response, json: await response.json() };
}

const LEG = "from=agoda-1622&to=agoda-4001&date=2099-02-04&adults=2"; // Manila to Cebu

beforeEach(async () => {
  travelpayouts.mockReset();
  travelpayouts.mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/links/v1/create") {
      return Response.json({
        code: "success",
        result: { links: [{ url: "https://www.aviasales.com/search/MNL0402CEB2", code: "success", partner_url: PARTNER }] },
      });
    }
    return Response.json({
      success: true,
      data: [{ origin_airport: "MNL", destination_airport: "CEB", price: 31, transfers: 0, duration_to: 90 }],
    });
  });
  vi.stubGlobal("fetch", travelpayouts);
  vi.stubEnv("TRAVELPAYOUTS_TOKEN", "test-token-not-real");
  vi.stubEnv("TRAVELPAYOUTS_MARKER", "11111");
  vi.stubEnv("TRAVELPAYOUTS_TRS", "22222");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules();
  ({ GET } = await import("./route"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/flights", () => {
  it("returns the preview for a flight leg, by its airports, in the origin's market", async () => {
    const { response, json } = await get(LEG);
    expect(response.status).toBe(200);
    expect(json).toEqual({
      status: "ok",
      month: "2099-02",
      airports: {
        from: { iata: "MNL", name: "Ninoy Aquino International Airport" },
        to: { iata: "CEB", name: "Mactan Cebu International Airport" },
        fromReplaced: false,
        toReplaced: false,
        several: false,
      },
      direct: { priceUsd: 31, durationMinutes: 90 },
      withStops: null,
      liveUrl: PARTNER,
    });
    const asked = new URL(String(travelpayouts.mock.calls[0][0]));
    expect(asked.searchParams.get("origin")).toBe("MNL");
    expect(asked.searchParams.get("destination")).toBe("CEB");
    expect(asked.searchParams.get("departure_at")).toBe("2099-02");
    expect(asked.searchParams.get("market")).toBe("ph");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(JSON.stringify(json)).not.toContain("test-token-not-real");
  });

  it("refuses legs the cards don't treat as flights, asking nothing", async () => {
    // Koh Lipe to Koh Lanta: a ferry leg.
    expect((await get("from=koh-lipe&to=koh-lanta&date=2099-02-04&adults=2")).response.status).toBe(404);
    expect((await get("from=nowhere&to=agoda-4001&date=2099-02-04&adults=2")).response.status).toBe(404);
    expect(travelpayouts).not.toHaveBeenCalled();
  });

  it("checks the date and adults", async () => {
    for (const query of [
      "from=agoda-1622&to=agoda-4001&date=2099-2-4&adults=2",
      "from=agoda-1622&to=agoda-4001&date=2000-02-04&adults=2",
      "from=agoda-1622&to=agoda-4001&date=2099-02-04&adults=0",
      "from=agoda-1622&to=agoda-4001&date=2099-02-04&adults=10",
      "from=agoda-1622&to=agoda-4001&date=2099-02-04",
    ]) {
      expect((await get(query)).response.status).toBe(400);
    }
    expect(travelpayouts).not.toHaveBeenCalled();
  });

  it("is not cached by the browser when unavailable", async () => {
    travelpayouts.mockResolvedValue(new Response("{}", { status: 503 }));
    const { response, json } = await get(LEG);
    expect(json.status).toBe("unavailable");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("limits each address to 60 requests a minute", async () => {
    for (let i = 0; i < 60; i++) await get(LEG, "9.9.9.9");
    expect((await get(LEG, "9.9.9.9")).response.status).toBe(429);
  });
});
