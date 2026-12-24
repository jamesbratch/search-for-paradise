import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let GET: typeof import("./route").GET;
let platform: typeof import("@/lib/platform").platform;
const get = (place: string, ip = "1.1.1.1") =>
  GET(new NextRequest(`http://localhost/api/hotels?place=${place}`, { headers: { "cf-connecting-ip": ip } }));

beforeEach(async () => {
  vi.resetModules();
  ({ GET } = await import("./route"));
  ({ platform } = await import("@/lib/platform"));
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/hotels", () => {
  it("returns a place's hotels, never for shared caches", async () => {
    const response = await get("agoda-725478");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private");
    expect((await response.json()).hotels.length).toBeGreaterThan(0);
  });

  it("refuses an unknown place", async () => {
    expect((await get("nowhere")).status).toBe(404);
  });

  it("says hotels are unavailable when their data is missing, never an empty list", async () => {
    vi.spyOn(platform, "hotels").mockResolvedValue(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await get("agoda-725478");
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("hotels");
  });

  it("limits each address to 60 requests a minute", async () => {
    for (let i = 0; i < 60; i++) await get("agoda-725478", "9.9.9.9");
    expect((await get("agoda-725478", "9.9.9.9")).status).toBe(429);
    expect((await get("agoda-725478", "8.8.8.8")).status).toBe(200);
  });
});
