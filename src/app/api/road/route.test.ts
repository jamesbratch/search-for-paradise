import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// openrouteservice is always mocked here: no test sends a real request.
const ors = vi.fn<typeof fetch>();
let GET: typeof import("./route").GET;

const get = (query: string) => GET(new NextRequest(`http://localhost/api/road?${query}`, { headers: { "cf-connecting-ip": "1.1.1.1" } }));

async function load(key: string) {
  vi.stubEnv("ORS_API_KEY", key);
  vi.resetModules();
  ({ GET } = await import("./route"));
}

beforeEach(async () => {
  ors.mockReset();
  ors.mockImplementation(async () => Response.json({ routes: [{ summary: { distance: 41_300, duration: 3_950 } }] }));
  vi.stubGlobal("fetch", ors);
  await load("test-ors-key-not-real");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/road", () => {
  it("gives a road leg its distance and drive time, never the key", async () => {
    const response = await get("from=area-loboc&to=area-panglao");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ road: { distanceKm: 41, driveTimeMin: 65 } });
    expect(text).not.toContain("test-ors-key");
    expect(response.headers.get("cache-control")).toBe("private, max-age=86400");
  });

  it("never looks up island or flight legs", async () => {
    for (const [from, to] of [
      ["area-gili-trawangan", "area-gili-air"],
      ["agoda-711920", "agoda-18910"], // Koh Rong to Kep
      ["area-cebu-city", "agoda-18041"], // Cebu to Siargao, flown
      ["agoda-9395", "agoda-7401"], // Bangkok to Chiang Mai: a road, but usually flown
    ]) expect((await get(`from=${from}&to=${to}`)).status, `${from} ${to}`).toBe(404);
    for (const query of ["from=x&to=area-panglao", "from=area-panglao&to=area-panglao", ""]) expect((await get(query)).status).toBe(404);
    expect(ors).not.toHaveBeenCalled();
  });

  it("is switched off without a key", async () => {
    await load("");
    const response = await get("from=area-loboc&to=area-panglao");
    expect([response.status, await response.json(), response.headers.get("cache-control")]).toEqual([200, { road: null }, "no-store"]);
    expect(ors).not.toHaveBeenCalled();
  });
});
