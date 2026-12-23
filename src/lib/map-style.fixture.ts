import type { StyleSpecification } from "maplibre-gl";

// A few of liberty's real layers, enough to see each rule work.
export const liberty = {
  version: 8,
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    ne2_shaded: { type: "raster", tiles: ["https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png"], tileSize: 256 },
  },
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
    { id: "natural_earth", type: "raster", source: "ne2_shaded" },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "#9ebdff" } },
    { id: "road_motorway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 5 },
    { id: "road_minor", type: "line", source: "openmaptiles", "source-layer": "transportation" },
    { id: "road_path_pedestrian", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 14 },
    { id: "highway-name-major", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 12.2 },
    { id: "poi_r1", type: "symbol", source: "openmaptiles", "source-layer": "poi" },
    { id: "highway-shield-non-us", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", layout: { "text-field": ["to-string", ["get", "ref"]] } },
    { id: "label_village", type: "symbol", source: "openmaptiles", "source-layer": "place" },
    { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", layout: { "text-field": ["case", ["has", "name:nonlatin"], ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]], ["coalesce", ["get", "name_en"], ["get", "name"]]] } },
    { id: "water_name_point_label", type: "symbol", source: "openmaptiles", "source-layer": "water_name", layout: { "text-field": ["case", ["has", "name:nonlatin"], ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]], ["coalesce", ["get", "name_en"], ["get", "name"]]] } },
  ],
} as unknown as StyleSpecification;

export const layer = (style: StyleSpecification, id: string) => style.layers.find((l) => l.id === id) as
  | (StyleSpecification["layers"][number] & { paint?: Record<string, unknown> })
  | undefined;
