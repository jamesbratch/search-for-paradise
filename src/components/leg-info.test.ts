import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { legKey, loadedLegInfo, loadLeg, resetLegInfo, subscribeLegInfo } from "./leg-info";

const timetable = { routes: [{ name: "A - B", link: null, rows: [] }] };

afterEach(() => {
  resetLegInfo();
  vi.unstubAllGlobals();
});

describe("leg info shared by the leg cards and the map", () => {
  it("asks once per leg and tells subscribers when the answer arrives", async () => {
    const fetch = vi.fn(async () => Response.json({ timetable, slugs: { from: "a", to: null } }));
    vi.stubGlobal("fetch", fetch);
    const listener = vi.fn();
    const unsubscribe = subscribeLegInfo(listener);
    const before = loadedLegInfo();

    await Promise.all([loadLeg("a", "b"), loadLeg("a", "b")]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(loadedLegInfo()).not.toBe(before);
    expect(loadedLegInfo().get(legKey("a", "b"))).toEqual({ timetable, slugs: { from: "a", to: null } });
    unsubscribe();
  });

  it("records a failed request as nothing known", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    await loadLeg("a", "b");
    expect(loadedLegInfo().get("a>b")?.timetable).toBeNull();
  });

  it("is only read by the map, which never asks for timetables itself", () => {
    const source = readFileSync(new URL("./RouteMap.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/loadLeg|fetch\(|\/api\/timetable/);
    expect(source).toMatch(/useSyncExternalStore\(subscribeLegInfo, loadedLegInfo/);
  });
});
