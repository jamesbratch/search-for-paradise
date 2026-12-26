// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace } from "@/lib/place-index";
import { transportFor } from "@/lib/transport";
import { resetLegInfo } from "./leg-info";
import { LegCard } from "./LegCard";
import { resetRoadInfo } from "./road-info";
import { RoadCredit } from "./RoadCredit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CREDIT = "Road distances and times: © openrouteservice by HeiGIT | Data from OpenStreetMap";
const FERRY = { routes: [{ name: "A - B", link: null, rows: [{ type: "van", priceUsd: null, durationMinutes: { min: 60, max: 60 }, classes: [] }] }] };

describe("a route's drive times and their credit", () => {
  let container: HTMLDivElement;
  let root: Root;
  const answers: { road: unknown; timetable: unknown } = { road: null, timetable: null };
  const asked: string[] = [];

  beforeEach(() => {
    resetLegInfo();
    resetRoadInfo();
    asked.length = 0;
    Object.assign(answers, { road: { distanceKm: 41, driveTimeMin: 65 }, timetable: null });
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      asked.push(url.split("?")[0]);
      if (url.startsWith("/api/road")) return answers.road === "fail" ? new Response("", { status: 500 }) : Response.json({ road: answers.road });
      return Response.json({ status: answers.timetable ? "ok" : "none", timetable: answers.timetable, slugs: {} });
    }));
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function show(fromId: string, toId: string) {
    const [from, to] = [getPlace(fromId)!, getPlace(toId)!];
    await act(async () => {
      root.render(
        <>
          <LegCard from={from} to={to} fromTransport={transportFor(fromId)} toTransport={transportFor(toId)} date="2027-02-06" today={null} adults={2} />
          <RoadCredit places={[from, to]} />
        </>,
      );
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    return container.textContent!;
  }

  it("show together on a road leg without a 12Go timetable", async () => {
    const text = await show("area-loboc", "area-panglao");
    expect(asked).toEqual(["/api/timetable", "/api/road"]);
    expect(text).toContain("Usually bus or van (rough guide)41 km by road · about 1 h 5 min without traffic (rough guide)");
    expect(text.split(CREDIT)).toHaveLength(2);
    expect(text.endsWith(CREDIT)).toBe(true);
  });

  it("show the distance and the credit when the time is left out", async () => {
    answers.road = { distanceKm: 83 };
    const text = await show("area-loboc", "area-panglao");
    expect(text).toContain("Usually bus or van (rough guide)83 km by road (rough guide)");
    expect(text).not.toMatch(/without traffic|about \d/);
    expect(text.endsWith(CREDIT)).toBe(true);
  });

  it("leave the card whole, without a drive time or a credit, when the lookup is off or fails", async () => {
    for (const road of [null, "fail", { distanceKm: "41" }]) {
      resetRoadInfo();
      answers.road = road;
      const text = await show("area-loboc", "area-panglao");
      expect(text).toContain("Local trip · usually tricycle, taxi or van (rough guide)");
      expect(text).toContain("Search this leg on 12Go");
      expect(text).not.toMatch(/by road|openrouteservice/);
    }
  });

  it("are never asked for with a timetable, over water, or on a flight leg", async () => {
    answers.timetable = FERRY;
    expect(await show("area-loboc", "area-panglao")).not.toMatch(/by road|openrouteservice/);
    answers.timetable = null;
    for (const [from, to] of [["area-gili-trawangan", "area-gili-air"], ["area-cebu-city", "agoda-18041"]]) {
      expect(await show(from, to)).not.toMatch(/by road|openrouteservice/);
    }
    expect(asked).not.toContain("/api/road");
  });
});
