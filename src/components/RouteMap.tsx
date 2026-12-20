"use client";

import {
  type GeoJSONSource,
  LngLatBounds,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { type CSSProperties, useEffect, useRef } from "react";
import { createMap } from "@/lib/create-map";
import { fullGuidePlaces } from "@/lib/destinations";
import type { Place } from "@/lib/types";
import { createAddPin, createStopPin } from "./map-pins";

const ROUTE_ID = "route-order";

/** A trip with one stop, or close ones, should still show its surroundings. */
const MAX_FIT_ZOOM = 10;

/**
 * Below this zoom the "add" pins are hidden. The closest two, Koh Phi Phi and Koh
 * Lanta, are then under 36px apart, and by zoom 5.9 their 24px circles would touch.
 * Any higher would hide them on small phones even for a trip around those islands.
 */
const ADD_PINS_ZOOM = 6.5;

/** From this zoom there is also room for their names. */
const ADD_PIN_NAMES_ZOOM = 7;

const zoomLevel = (zoom: number) => {
  if (zoom < ADD_PINS_ZOOM) return "far";
  return zoom < ADD_PIN_NAMES_ZOOM ? "middle" : "close";
};

const position = ({ lng, lat }: Place): [number, number] => [lng, lat];

const routeLine = (stops: Place[]) => ({
  type: "Feature" as const,
  properties: {},
  geometry: {
    type: "LineString" as const,
    coordinates: stops.map(position),
  },
});

export default function RouteMap({
  stops,
  coveredHeight,
  showNames,
  onAdd,
}: {
  /** The trip's places, in order. */
  stops: Place[];
  /** Pixels at the bottom of the map hidden behind the mobile sheet. */
  coveredHeight: number;
  showNames: boolean;
  /** Without it, the map shows only the route, with no pins to add places. */
  onAdd?: (placeId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const stopsRef = useRef(stops);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = createMap(containerRef.current);
    mapRef.current = map;

    map.on("zoom", () => {
      wrapperRef.current?.setAttribute("data-zoom", zoomLevel(map.getZoom()));
    });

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

    const addMarker = (place: Place, element: HTMLElement) =>
      new Marker({ element }).setLngLat(position(place)).addTo(map);

    const markers = [
      ...fullGuidePlaces
        .filter((place) => onAdd && !stops.some((s) => s.id === place.id))
        .map((place) =>
          addMarker(place, createAddPin(place.name, () => onAdd?.(place.id))),
        ),
      ...stops.map((place, index) =>
        addMarker(place, createStopPin(place.name, index + 1)),
      ),
    ];
    return () => markers.forEach((marker) => marker.remove());
  }, [stops, onAdd]);

  // Changes only when a stop is added or removed, so that changing nights or the
  // order never moves the map.
  const stopPositions = JSON.stringify(stops.map(position).sort());

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = new LngLatBounds();
    for (const lngLat of JSON.parse(stopPositions)) bounds.extend(lngLat);
    map.fitBounds(bounds, {
      animate: false,
      maxZoom: MAX_FIT_ZOOM,
      padding: {
        top: 32,
        // Clears the attribution, plus the pin's name when shown.
        bottom: coveredHeight + (showNames ? 72 : 44),
        left: 56,
        right: 56,
      },
    });
  }, [stopPositions, coveredHeight, showNames]);

  return (
    <div
      ref={wrapperRef}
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
