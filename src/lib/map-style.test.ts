import { describe, expect, it } from "vitest";
import { adjustStyle, contrast, contrastChecks, luminance, ROADS_FROM_ZOOM, TROPICAL } from "./map-style";
import { layer, liberty } from "./map-style.fixture";

describe("the app's map style (Tropical)", () => {
  const style = adjustStyle(liberty);

  it("keeps OpenFreeMap's tiles, glyphs and sprite, so its attribution too", () => {
    expect(style.sources).toEqual(liberty.sources);
    expect(style.glyphs).toBe(liberty.glyphs);
    expect(style.sprite).toBe(liberty.sprite);
  });

  it("hides POIs, road shields and minor place labels; keeps towns and cities", () => {
    const ids = style.layers.map((l) => l.id);
    for (const hidden of ["poi_r1", "highway-shield-non-us", "label_village"]) expect(ids).not.toContain(hidden);
    expect(ids).toContain("label_city");
  });

  it("shows roads and road names only from zoom 9", () => {
    expect(ROADS_FROM_ZOOM).toBe(9);
    expect(layer(style, "road_motorway")?.minzoom).toBe(9);
    expect(layer(style, "road_minor")?.minzoom).toBe(9);
    expect(layer(style, "road_path_pedestrian")?.minzoom).toBe(14);
    expect(layer(style, "highway-name-major")?.minzoom).toBe(12.2);
  });

  it("uses its own land, sea and label colours", () => {
    expect(layer(style, "background")?.paint?.["background-color"]).toBe(TROPICAL.land);
    expect(layer(style, "water")?.paint?.["fill-color"]).toBe(TROPICAL.water);
    expect(layer(style, "label_city")?.paint?.["text-color"]).toBe(TROPICAL.labelText);
    expect(layer(style, "water_name_point_label")?.paint?.["text-color"]).toBe(TROPICAL.waterLabel);
  });

  it("has a softer sea than the preview's turquoise, short of its soft blue", () => {
    const turquoise = "#7fd8d4";
    const softBlue = "#cfe1f2";
    expect(luminance(TROPICAL.water)).toBeGreaterThan(luminance(turquoise));
    expect(luminance(TROPICAL.water)).toBeLessThan(luminance(softBlue));
  });

  it("keeps the route, pins, icons and labels at 4.5:1 or more against what's behind them", () => {
    const checks = contrastChecks();
    expect(checks.map((c) => c.what)).toEqual(
      expect.arrayContaining(["route on water", "place label on land", "sea label on water", "pin label", "pin number"]),
    );
    for (const check of checks) expect(check.ratio, check.what).toBeGreaterThanOrEqual(4.5);
  });

  it("never changes the style it was given", () => {
    const before = JSON.stringify(liberty);
    adjustStyle(liberty);
    expect(JSON.stringify(liberty)).toBe(before);
  });

  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });
});
