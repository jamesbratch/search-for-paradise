import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timetablePage } from "@/lib/timetable/fixtures/page";

// The Timetable Service is always mocked here: no test sends a real request.
// Nor does any test write data/12go-names-learned.json: saving is a spy.
const saved = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/timetable/learned-names", async (original) => ({
  ...(await original<typeof import("@/lib/timetable/learned-names")>()),
  saveLearnedName: (entry: unknown) => saved.push(entry),
}));
const SAMPLE = timetablePage("phuket", "koh-phi-phi");
const twelveGo = vi.fn<typeof fetch>();
let GET: typeof import("./route").GET;

async function get(query: string, ip = "1.1.1.1") {
  const response = await GET(
    new NextRequest(`http://localhost/api/timetable?${query}`, {
      headers: { "x-forwarded-for": ip },
    }),
  );
  return { response, json: await response.json() };
}

beforeEach(async () => {
  twelveGo.mockReset();
  vi.stubGlobal("fetch", twelveGo);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.resetModules();
  ({ GET } = await import("./route"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GET /api/timetable", () => {
  it("returns the parsed timetable for a leg", async () => {
    twelveGo.mockResolvedValue(new Response(SAMPLE));
    const { response, json } = await get("from=phuket&to=koh-phi-phi");
    expect(response.status).toBe(200);
    expect(json.timetable.routes.length).toBeGreaterThan(0);
    expect(String(twelveGo.mock.calls[0][0])).toBe(
      "https://12go.asia/en/timetable/TH/Phuket/Koh-Phi-Phi?embedded&css=yes&z=17995494&lang=en&currency=USD",
    );
  });

  it("returns null when the service fails", async () => {
    twelveGo.mockResolvedValue(new Response("oops", { status: 500 }));
    const { response, json } = await get("from=phuket&to=koh-phi-phi");
    expect(response.status).toBe(200);
    expect(json).toEqual({ timetable: null, slugs: { from: "phuket", to: "koh-phi-phi" } });
  });

  it("refuses unknown places and same-place legs without asking 12Go", async () => {
    expect((await get("from=nowhere&to=phuket")).response.status).toBe(404);
    expect((await get("from=phuket&to=phuket")).response.status).toBe(404);
    expect(twelveGo).not.toHaveBeenCalled();
  });

  it("limits each address to 60 requests a minute", async () => {
    twelveGo.mockResolvedValue(new Response(SAMPLE));
    for (let i = 0; i < 60; i++) await get("from=phuket&to=koh-phi-phi", "9.9.9.9");
    expect((await get("from=phuket&to=koh-phi-phi", "9.9.9.9")).response.status).toBe(429);
    expect((await get("from=phuket&to=koh-phi-phi", "8.8.8.8")).response.status).toBe(200);
    expect(twelveGo).toHaveBeenCalledTimes(1); // the rest came from the cache
  });
});
