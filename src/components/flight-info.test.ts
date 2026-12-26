import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFlights, resetFlightInfo } from "./flight-info";

const api = vi.fn<typeof fetch>();

beforeEach(() => {
  resetFlightInfo();
  api.mockReset();
  vi.stubGlobal("fetch", api);
});
afterEach(() => vi.unstubAllGlobals());

describe("loadFlights", () => {
  it("asks once per leg, date and party, and keeps only what the card uses", async () => {
    api.mockResolvedValue(
      Response.json({
        status: "ok",
        month: "2027-03",
        airports: { from: { iata: "MNL", name: "Manila", x: 1 }, to: { iata: "CEB", name: "Cebu" }, several: true },
        direct: { priceUsd: 31, durationMinutes: 90, extra: "x" },
        withStops: null,
        liveUrl: "https://tp.media/r?x",
        other: true,
      }),
    );
    const a = await loadFlights("agoda-1622", "agoda-4001", "2027-02-04", 2);
    await loadFlights("agoda-1622", "agoda-4001", "2027-02-04", 2);
    expect(api).toHaveBeenCalledTimes(1);
    expect(String(api.mock.calls[0][0])).toBe("/api/flights?from=agoda-1622&to=agoda-4001&date=2027-02-04&adults=2");
    expect(a).toEqual({
      status: "ok",
      month: "2027-03",
      airports: { from: { iata: "MNL", name: "Manila" }, to: { iata: "CEB", name: "Cebu" }, fromReplaced: false, toReplaced: false, several: true },
      direct: { priceUsd: 31, durationMinutes: 90 },
      withStops: null,
      liveUrl: "https://tp.media/r?x",
    });
    api.mockResolvedValue(Response.json({ status: "none", direct: null, withStops: null, liveUrl: null }));
    await loadFlights("agoda-1622", "agoda-4001", "2027-02-04", 3);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("keeps the change and total time of connecting flights, only in the expected shape", async () => {
    const stops = { priceUsd: 108, tickets: 2, transfers: 1, otherTransfers: 2, via: ["Ho Chi Minh City"], totalMinutes: { shortest: 190, longest: 790, cheapest: 790 } };
    api.mockResolvedValueOnce(Response.json({ status: "ok", withStops: { ...stops, extra: 1 }, liveUrl: null }));
    expect((await loadFlights("a", "b", "2027-02-04", 2)).withStops).toEqual(stops);
    api.mockResolvedValueOnce(
      Response.json({ status: "ok", withStops: { ...stops, via: [3], totalMinutes: { shortest: 190 } }, liveUrl: null }),
    );
    expect((await loadFlights("a", "b", "2027-02-04", 3)).withStops).toEqual({ ...stops, via: null, totalMinutes: null });
  });

  it("drops a link that isn't https", async () => {
    api.mockResolvedValue(Response.json({ status: "none", month: "March", airports: { from: { iata: "x" } }, liveUrl: "javascript:alert(1)" }));
    expect(await loadFlights("a", "b", "2027-02-04", 2)).toMatchObject({ liveUrl: null, month: null, airports: null });
  });

  it("is unavailable on errors, and asks again next time", async () => {
    api.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect((await loadFlights("a", "b", "2027-02-04", 2)).status).toBe("unavailable");
    api.mockRejectedValueOnce(new Error("offline"));
    expect((await loadFlights("a", "b", "2027-02-04", 2)).status).toBe("unavailable");
    expect(api).toHaveBeenCalledTimes(2);
  });
});
