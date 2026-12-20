"use client";

import {
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { type CSSProperties, useEffect, useRef } from "react";
import { destinations, getDestination } from "@/lib/destinations";
import type { TripStop } from "@/lib/types";
import { createAddPin, createStopPin } from "./map-pins";

const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

// MapLibre locates its worker relative to its own module URL, which bundling breaks.
setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

const ROUTE_ID = "route-order";

const position = (id: string): [number, number] => {
  const { lng, lat } = getDestination(id);
  return [lng, lat];
};

const routeLine = (stops: TripStop[]) => ({
  type: "Feature" as const,
  properties: {},
  geometry: {
    type: "LineString" as const,
    coordinates: stops.map((s) => position(s.destinationId)),
  },
});

export default function RouteMap({
  stops,
  coveredHeight,
  showNames,
  onAdd,
}: {
  stops: TripStop[];
  /** Pixels at the bottom of the map hidden behind the mobile sheet. */
  coveredHeight: number;
  showNames: boolean;
  onAdd: (destinationId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const stopsRef = useRef(stops);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: position(destinations[0].id),
      zoom: 7,
      // Never collapse the OpenStreetMap credit behind an "i" button.
      attributionControl: { compact: false },
    });
    mapRef.current = map;

    map.on("style.load", () => {
      map.addSource(ROUTE_ID, {
        type: "geojson",
        data: routeLine(stopsRef.current),
      });
      map.addLayer({
        id: ROUTE_ID,
        type: "line",
        source: ROUTE_ID,
        paint: {
          "line-color": "#0f766e",
          "line-width": 2.5,
          "line-dasharray": [2, 2],
        },
      });
    });

    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Before the style has loaded there is no source yet; it starts from this ref.
    stopsRef.current = stops;
    map.getSource<GeoJSONSource>(ROUTE_ID)?.setData(routeLine(stops));

    const markers = destinations.map((d) => {
      const index = stops.findIndex((s) => s.destinationId === d.id);
      const element =
        index === -1
          ? createAddPin(d.name, () => onAdd(d.id))
          : createStopPin(d.name, index + 1);
      return new Marker({ element }).setLngLat(position(d.id)).addTo(map);
    });
    return () => markers.forEach((marker) => marker.remove());
  }, [stops, onAdd]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Every destination has a pin, in the trip or not, so always fit all of them.
    const bounds = new LngLatBounds();
    for (const d of destinations) bounds.extend(position(d.id));
    map.fitBounds(bounds, {
      animate: false,
      padding: {
        top: 32,
        // Clears the attribution, plus the pin's name when shown.
        bottom: coveredHeight + (showNames ? 72 : 44),
        left: 56,
        right: 56,
      },
    });
  }, [coveredHeight, showNames]);

  return (
    <div
      data-names={showNames}
      style={{ "--covered-height": `${coveredHeight}px` } as CSSProperties}
      className="route-map group/map h-full w-full"
    >
      <div ref={containerRef} className="h-full w-full" />
      <p className="pointer-events-none absolute bottom-[calc(var(--covered-height)+1.75rem)] left-2 z-10 rounded bg-white/90 px-2 py-1 text-xs text-slate-800 shadow-sm">
        Route order, not a travel path
      </p>
    </div>
  );
}
