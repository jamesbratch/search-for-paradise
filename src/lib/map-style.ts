// The app's map look ("Tropical"), made by adjusting OpenFreeMap's "liberty" style:
// its tiles, glyphs, sprite and attribution are kept; only colours, label choices and
// road zooms change. Plain functions, no DOM, so tests run without a browser.

import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { BRAND } from "./brand";

/** Roads (and their names) appear only from this zoom. */
export const ROADS_FROM_ZOOM = 9;

export type Palette = {
  land: string;
  water: string;
  waterLine: string;
  park: string;
  wood: string;
  sand: string;
  built: string;
  boundary: string;
  /** Roads: null keeps liberty's own colours. */
  road: { fill: string; casing: string } | null;
  labelText: string;
  labelHalo: string;
  waterLabel: string;
  /** Opacity of the shaded relief under the land at low zooms. */
  relief: number;
  route: string;
  routeCasing: string;
  /** A stop, or a place the traveller added; and the one tapped last. */
  pin: string;
  pinSelected: string;
  pinText: string;
  /** A place on offer, with pinText on it. */
  placePin: string;
  /** Round every pin. */
  pinRing: string;
  pinLabelBg: string;
  pinLabelText: string;
  iconBg: string;
  iconBorder: string;
};

/**
 * Warm sand, a light blue sea and the brand's light blue route in a navy casing, which is what
 * stands out from the map. Places the traveller added are pink, places on offer light blue.
 * Nothing on it is green: parks and woods are deeper sand.
 */
export const TROPICAL: Palette = {
  land: "#f5e9c9",
  water: "#b9ddf5",
  waterLine: "#93c8ec",
  park: "#eedfb3",
  wood: "#e8d7a6",
  sand: "#f7e2b0",
  built: "#efdcb9",
  boundary: "#b79a6a",
  road: null,
  labelText: "#4a3b22",
  labelHalo: "#fbf4e2",
  waterLabel: BRAND.navy,
  relief: 0.15,
  route: BRAND.accent,
  routeCasing: BRAND.navy,
  pin: BRAND.pink,
  pinSelected: BRAND.pinkDark,
  pinText: BRAND.heading,
  placePin: BRAND.accent,
  pinRing: BRAND.navy,
  pinLabelBg: "#fffaf0",
  pinLabelText: BRAND.heading,
  iconBg: "#fffaf0",
  iconBorder: BRAND.navy,
};

/** Labels and POIs travellers don't need on a route map. */
const HIDDEN = [
  /^poi_/,
  /^highway-shield/,
  /^road_shield/,
  /^highway-name-(path|minor)$/,
  /^road_one_way_arrow/,
  /^label_(other|village)$/,
  /^waterway_line_label$/,
  /^building-3d$/,
];

/**
 * One label per place, in English: OpenMapTiles' English name, then the Latin
 * transliteration. Its name_en and plain name are used only when the place has no
 * name in another script, because name_en falls back to the local name (a Khmer
 * village would show in Khmer). A place known only in local script gets no label.
 * Never a second line in local script (liberty shows "Bangkok" over "กรุงเทพมหานคร").
 */
export const ENGLISH_NAME: ExpressionSpecification = [
  "coalesce",
  ["get", "name:en"],
  ["get", "name:latin"],
  // OpenMapTiles sets name:nonlatin when the name is in another script.
  ["case", ["has", "name:nonlatin"], "", ["coalesce", ["get", "name_en"], ["get", "name"]]],
];

/** True for a label built from a place's name (not a road shield's number). */
const labelsName = (textField: unknown) => /"name[:_"]/.test(JSON.stringify(textField ?? null));

const isRoad = (layer: LayerSpecification) =>
  "source-layer" in layer &&
  (layer["source-layer"] === "transportation" || layer["source-layer"] === "transportation_name");

/**
 * A copy of liberty with the palette's colours, fewer labels, English names only and
 * roads only from zoom 9. Layers it doesn't know keep their own look, so another style still works.
 */
export function adjustStyle(liberty: StyleSpecification, p: Palette = TROPICAL): StyleSpecification {
  const layers = liberty.layers.flatMap((original): LayerSpecification[] => {
    const layer = structuredClone(original) as LayerSpecification & {
      paint?: Record<string, unknown>;
      layout?: Record<string, unknown>;
    };
    const id = layer.id;
    if (HIDDEN.some((pattern) => pattern.test(id))) return [];
    if (isRoad(layer)) layer.minzoom = Math.max(layer.minzoom ?? 0, ROADS_FROM_ZOOM);
    const paint = (layer.paint ??= {});
    const sourceLayer = "source-layer" in layer ? layer["source-layer"] : undefined;

    if (layer.type === "background") paint["background-color"] = p.land;
    else if (layer.type === "raster") {
      paint["raster-opacity"] = p.relief;
      // Its shading only: the picture itself is green.
      paint["raster-saturation"] = -1;
    } else if (id === "water") paint["fill-color"] = p.water;
    else if (id.startsWith("waterway")) paint["line-color"] = p.waterLine;
    else if (id === "park") {
      paint["fill-color"] = p.park;
      // Liberty's is bright green.
      paint["fill-outline-color"] = p.wood;
    } else if (id === "park_outline") paint["line-color"] = p.park;
    else if (id === "landcover_wood" || id === "landcover_grass" || id === "landcover_wetland") {
      paint["fill-color"] = p.wood;
      delete paint["fill-pattern"];
    } else if (id === "landcover_sand") paint["fill-color"] = p.sand;
    else if (id === "landcover_ice") paint["fill-color"] = p.land;
    else if (id.startsWith("landuse") || id.startsWith("aeroway") || id === "building") {
      if (layer.type === "fill") paint["fill-color"] = p.built;
      if (layer.type === "line") paint["line-color"] = p.built;
    } else if (id.startsWith("boundary")) paint["line-color"] = p.boundary;
    else if (p.road && sourceLayer === "transportation" && layer.type === "line") {
      paint["line-color"] = id.includes("casing") ? p.road.casing : p.road.fill;
    } else if (p.road && id === "road_area_pattern") return [];

    if (layer.type === "symbol") {
      const layout = (layer.layout ??= {});
      if (labelsName(layout["text-field"])) layout["text-field"] = structuredClone(ENGLISH_NAME);
      paint["text-color"] = sourceLayer === "water_name" ? p.waterLabel : p.labelText;
      paint["text-halo-color"] = p.labelHalo;
    }
    return [layer];
  });
  // Sources, glyphs and sprite stay OpenFreeMap's, so does the attribution.
  return { ...liberty, layers };
}

/** WCAG relative luminance of "#rrggbb". */
export function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Everything that must stay readable at 4.5:1: the route, or the casing round it,
 * against every map colour it crosses, the one on the other, map labels on the land and sea (before their halo helps), pin labels
 * and numbers on their own backgrounds, and the mode icons' ring.
 */
export function contrastChecks(p: Palette = TROPICAL) {
  const mapColours = { land: p.land, water: p.water, park: p.park, sand: p.sand, built: p.built };
  return [
    ...Object.entries(mapColours).map(([name, colour]) => ({
      what: `route on ${name}`,
      ratio: Math.max(contrast(p.route, colour), contrast(p.routeCasing, colour)),
    })),
    { what: "route on its casing", ratio: contrast(p.route, p.routeCasing) },
    { what: "place label on land", ratio: contrast(p.labelText, p.land) },
    { what: "place label on halo", ratio: contrast(p.labelText, p.labelHalo) },
    { what: "sea label on water", ratio: contrast(p.waterLabel, p.water) },
    { what: "pin label", ratio: contrast(p.pinLabelText, p.pinLabelBg) },
    { what: "pin number", ratio: contrast(p.pinText, p.pin) },
    { what: "tapped pin number", ratio: contrast(p.pinText, p.pinSelected) },
    { what: "plus on a place on offer", ratio: contrast(p.pinText, p.placePin) },
    { what: "pin ring on land", ratio: contrast(p.pinRing, p.land) },
    { what: "pin ring on water", ratio: contrast(p.pinRing, p.water) },
    { what: "mode icon on its disc", ratio: contrast(p.iconBorder, p.iconBg) },
    { what: "mode icon ring on land", ratio: contrast(p.iconBorder, p.land) },
    { what: "mode icon ring on water", ratio: contrast(p.iconBorder, p.water) },
  ];
}
