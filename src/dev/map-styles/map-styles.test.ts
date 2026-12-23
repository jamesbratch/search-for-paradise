import { describe, expect, it } from "vitest";
import { TROPICAL } from "@/lib/map-style";
import { layer, liberty } from "@/lib/map-style.fixture";
import { getPlace } from "@/lib/place-index";
import { LEG_MODE_ICON } from "@/lib/route-arcs";
import { transportFor } from "@/lib/transport";
import { previewLegs, type PreviewStop } from "./route";
import { adjustStyle, contrastChecks, LIBERTY_STYLE_URL, VARIANTS } from "./style";

describe("map style preview", () => {
  it("is built from OpenFreeMap's liberty style", () => {
    expect(LIBERTY_STYLE_URL).toBe("https://tiles.openfreemap.org/styles/liberty");
  });

  it("shows the app's own style as A", () => {
    expect(VARIANTS[0]).toMatchObject({ letter: "A", name: "Tropical", palette: TROPICAL });
  });

  for (const variant of VARIANTS) {
    it(`${variant.letter} (${variant.name}) uses its colours, readable at 4.5:1`, () => {
      const style = adjustStyle(liberty, variant);
      expect(layer(style, "water")?.paint?.["fill-color"]).toBe(variant.palette.water);
      for (const check of contrastChecks(variant)) expect(check.ratio, check.what).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("draws the trip Boracay → El Nido → Panglao as two flights", () => {
    const stops: PreviewStop[] = ["agoda-15903", "area-el-nido", "area-panglao"].map((id) => {
      const place = getPlace(id)!;
      return { id, name: place.name, lat: place.lat, lng: place.lng, nights: 7, airport: transportFor(id).airport?.iata ?? null };
    });
    const legs = previewLegs(stops);
    expect(legs.map((l) => l.mode)).toEqual(["flight", "flight"]);
    expect(legs.map((l) => LEG_MODE_ICON[l.mode].icon)).toEqual(["✈", "✈"]);
  });

  it("shows the plain dot, not a guess, for a leg that isn't a flight", () => {
    const stop = (id: string, lng: number): PreviewStop => ({ id, name: id, lat: 0, lng, nights: 1, airport: null });
    expect(previewLegs([stop("x", 100), stop("y", 100.5), stop("z", 104)]).map((l) => l.mode)).toEqual(["unknown", "unknown"]);
  });
});
