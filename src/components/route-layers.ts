import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { TROPICAL } from "@/lib/map-style";
import { tripArcs } from "@/lib/route-arcs";

type Point = { lat: number; lng: number };

/** The route as gentle dashed arcs on a light casing, in the Tropical colours. */
export function addRouteArcs(map: MapLibreMap, id: string, stops: Point[]) {
  map.addSource(id, { type: "geojson", data: tripArcs(stops) });
  map.addLayer({
    id: `${id}-casing`,
    type: "line",
    source: id,
    layout: { "line-cap": "round" },
    paint: { "line-color": TROPICAL.routeCasing, "line-width": 7 },
  });
  map.addLayer({
    id,
    type: "line",
    source: id,
    layout: { "line-cap": "round" },
    paint: { "line-color": TROPICAL.route, "line-width": 3.5, "line-dasharray": [2, 1.5] },
  });
}

export const setRouteArcs = (map: MapLibreMap, id: string, stops: Point[]) =>
  map.getSource<GeoJSONSource>(id)?.setData(tripArcs(stops));
