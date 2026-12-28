import { describe, expect, it } from "vitest";
import { buildLeg, isRoadLeg } from "../legs";
import { coveragePlaces, LATEST_PLACES, NEW_PLACES } from "../timetable/coverage";
import { transportFor } from "../transport";
import { roadLegs } from "./legs";

const legs = roadLegs();
const id = (from: string, to: string) => [from, to].sort().join(">");
const ids = legs.map(({ from, to }) => id(from.id, to.id));

describe("the legs looked up in the background", () => {
  it("are each pair once, only where a road goes all the way and people don't fly", () => {
    expect(new Set(ids).size).toBe(ids.length);
    const refused = legs.filter(
      ({ from, to }) => !isRoadLeg(buildLeg({ from, to, fromTransport: transportFor(from.id), toTransport: transportFor(to.id), date: "" })),
    );
    expect(refused).toEqual([]);
  });

  it("include road legs, and no island or flight legs", () => {
    expect(ids).toContain(id("area-loboc", "area-panglao"));
    expect(ids).toContain(id("agoda-175256", "agoda-688616")); // La Union to Sagada
    for (const [from, to] of [
      ["area-gili-trawangan", "area-gili-air"],
      ["agoda-711920", "agoda-18910"], // Koh Rong to Kep
      ["area-cebu-city", "agoda-18041"], // Cebu City to Siargao
      ["area-pacifico", "agoda-702026"], // Pacifico to Surigao
      ["agoda-9395", "agoda-7401"], // Bangkok to Chiang Mai: a road, but flown
    ]) expect(ids, `${from} ${to}`).not.toContain(id(from, to));
  });

  it("start with those between traveller places, then from one", () => {
    const traveller = new Set(coveragePlaces.filter((p) => p.traveller).map((p) => p.place.id));
    const counts = legs.map(({ from, to }) => Number(traveller.has(from.id)) + Number(traveller.has(to.id)));
    expect(counts).toEqual(counts.toSorted((a, b) => b - a));
    // Of the first kind, those of the places added by hand lead.
    const isNew = legs.map(({ from, to }) => NEW_PLACES.includes(from.id) || NEW_PLACES.includes(to.id));
    const between = isNew.slice(0, counts.filter((n) => n === 2).length);
    const lead = between.indexOf(false);
    expect(lead).toBeGreaterThan(15);
    expect(between.slice(lead)).not.toContain(true);
    // And before those, the latest: Lombok's, and Pacifico to the rest of Siargao.
    const isLatest = legs.map(({ from, to }) => LATEST_PLACES.includes(from.id) || LATEST_PLACES.includes(to.id)).slice(0, between.length);
    expect(isLatest.indexOf(false)).toBe(isLatest.filter(Boolean).length);
    expect(ids.slice(0, isLatest.indexOf(false))).toEqual(expect.arrayContaining([id("area-kuta-lombok", "area-gerupuk"), id("agoda-18041", "area-pacifico")]));
    expect(counts.filter((n) => n === 2).length).toBeGreaterThan(150);
  });
});
