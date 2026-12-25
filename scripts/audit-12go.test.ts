import { describe, expect, it } from "vitest";
import { distanceKm } from "../src/lib/geo";
import * as coverage from "../src/lib/timetable/coverage";
import type { NameEntry } from "../src/lib/timetable/name-store";
import type { Place } from "../src/lib/types";
import { audit, csv, summary } from "./audit-12go.mjs";

type Row = { place: Place; status: string; source: string | null; date: string | null };

const spot = (id: string, countryCode: string, lng: number, hotels: number, traveller = true) => ({
  place: { id, name: id.toUpperCase(), countryCode, country: countryCode, lat: 0, lng, kind: "agoda" } as Place,
  hotels,
  traveller,
});
const entry = (placeId: string, slug: string | null, extra: Partial<NameEntry> = {}): [string, NameEntry] => [
  placeId,
  { placeId, timetableName: placeId, slug, verifiedAt: "2026-12-20", status: slug ? "ok" : "not_found", ...extra },
];

describe("audit:12go", () => {
  const result = audit({
    ...coverage,
    distanceKm,
    places: [
      spot("a", "TH", 0, 1), spot("b", "TH", 1, 2), spot("c", "TH", 2, 30), spot("d", "TH", 2.5, 4),
      spot("far", "TH", 9, 5), spot("vn", "VN", 0, 6), spot("inland", "TH", 1, 70, false),
    ],
    entries: new Map([entry("a", "a"), entry("b", "b"), entry("d", null, { status: "ok", source: "reviewed" })]),
    lookups: new Map([["c", { placeId: "c", outcome: "no_route" as const, date: "2026-12-24" }]]),
  });

  it("gives every place a status, source and date", () => {
    expect(result.rows.map((r: Row) => [r.place.id, r.status, r.source, r.date])).toEqual([
      ["a", "confirmed", "lookup", "2026-12-20"],
      ["b", "confirmed", "lookup", "2026-12-20"],
      ["c", "no_route_from_neighbours", "lookup", "2026-12-24"],
      ["d", "reviewed_no_slug", "reviewed", "2026-12-20"],
      ["far", "never_tried", null, null],
      ["vn", "never_tried", null, null],
      ["inland", "never_tried", null, null],
    ]);
  });

  it("pairs traveller places of one country within 300 km", () => {
    expect(result.pairs.map((p) => `${p.a.place.id}-${p.b.place.id} ${p.timetable}`)).toEqual([
      "a-b both", "a-c one end", "a-d one end", "b-c one end", "b-d one end", "c-d neither",
    ]);
  });

  it("lists the biggest missing places first, and sums up", () => {
    expect(result.missing.map((r: Row) => r.place.id)).toEqual(["inland", "c", "vn", "far", "d"]);
    expect(summary(result, "2026-12-25")).toContain("| yes: both slugs | 1 | 17% |");
  });

  it("writes safe CSV", () => {
    expect(csv([["a,b", 'say "x"', null, "=SUM(A1)", -5]])).toBe('"a,b","say ""x""",,\'=SUM(A1),-5\n');
  });
});
