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
      headers: { "cf-connecting-ip": ip },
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
    expect(json.status).toBe("ok");
    expect(json.timetable.routes.length).toBeGreaterThan(0);
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(String(twelveGo.mock.calls[0][0])).toBe(
      "https://12go.asia/en/timetable/TH/Phuket/Koh-Phi-Phi?embedded&css=yes&z=17995494&lang=en&currency=USD",
    );
  });

  it("leaves out a van time no road allows, and keeps its price", async () => {
    twelveGo.mockResolvedValue(new Response(timetablePage("ubud", "sanur").replaceAll("ferry", "van").replaceAll("Ferry", "Van").replace("1h &ndash; 2h", "15m &ndash; 25m")));
    const { json } = await get("from=area-ubud&to=area-sanur");
    expect(json.timetable.routes[0].rows).toMatchObject([{ type: "van", priceUsd: { min: 10, max: 20 }, durationMinutes: null }]);
  });

  it("says the timetable is unavailable when the service fails, and the browser may not keep it", async () => {
    twelveGo.mockResolvedValue(new Response("oops", { status: 500 }));
    const { response, json } = await get("from=phuket&to=koh-phi-phi");
    expect(response.status).toBe(200);
    expect(json).toEqual({ status: "unavailable", timetable: null, slugs: { from: "phuket", to: "koh-phi-phi" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("says unavailable on a timeout", async () => {
    twelveGo.mockRejectedValue(Object.assign(new Error("slow"), { name: "TimeoutError" }));
    expect((await get("from=phuket&to=koh-phi-phi")).json.status).toBe("unavailable");
  });

  it("says unavailable while 12Go blocks us, and keeps the block: no request until it's over", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    twelveGo.mockResolvedValue(new Response("blocked", { status: 403 }));
    expect((await get("from=phuket&to=koh-phi-phi")).json.status).toBe("unavailable");
    const calls = twelveGo.mock.calls.length;
    twelveGo.mockResolvedValue(new Response(SAMPLE));
    const again = await get("from=phuket&to=koh-phi-phi");
    expect(again.json.status).toBe("unavailable");
    expect(again.response.headers.get("cache-control")).toBe("no-store");
    expect(twelveGo.mock.calls.length).toBe(calls);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("[12go] blocked"));
  });

  it("says none, not unavailable, for a leg 12Go has no timetable for", async () => {
    // Across a border the service is never asked.
    const { json } = await get("from=phuket&to=area-ubud");
    expect(json.status).toBe("none");
    expect(json.timetable).toBeNull();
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

  it("can't be fooled by X-Forwarded-For, which visitors can fake", async () => {
    twelveGo.mockResolvedValue(new Response(SAMPLE));
    const from = (forwarded: string) =>
      GET(
        new NextRequest("http://localhost/api/timetable?from=phuket&to=koh-phi-phi", {
          headers: { "cf-connecting-ip": "7.7.7.7", "x-forwarded-for": forwarded },
        }),
      );
    for (let i = 0; i < 60; i++) expect((await from(`1.0.0.${i}`)).status).toBe(200);
    expect((await from("1.0.0.99")).status).toBe(429);
  });
});
