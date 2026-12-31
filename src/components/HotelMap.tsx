"use client";

import { BRAND } from "@/lib/brand";
import {
  type GeoJSONSource,
  LngLatBounds,
  type Map as MapLibreMap,
  type MapMouseEvent,
} from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createMap } from "@/lib/create-map";
import type { Hotel, Place } from "@/lib/types";

const HOTELS = "hotels";
const CLUSTERS = "hotel-clusters";
const PINS = "hotel-pins";
const SELECTED = "selected-hotel";

/** Pins are small, so a tap this many pixels away still counts (44px across). */
const TAP_RADIUS = 22;
const MAX_FIT_ZOOM = 14;

const toGeoJson = (hotels: Hotel[]) => ({
  type: "FeatureCollection" as const,
  features: hotels.map((h) => ({
    type: "Feature" as const,
    properties: { id: h.agodaHotelId },
    geometry: { type: "Point" as const, coordinates: [h.lng, h.lat] },
  })),
});

/** Bounds of the middle 90% each way: a few hotels have wrong coordinates. */
function typicalBounds(hotels: Hotel[]): LngLatBounds {
  const range = (values: number[]) => {
    const sorted = values.toSorted((a, b) => a - b);
    const trim = Math.floor(sorted.length * 0.05);
    return [sorted[trim], sorted[sorted.length - 1 - trim]];
  };
  const [west, east] = range(hotels.map((h) => h.lng));
  const [south, north] = range(hotels.map((h) => h.lat));
  return new LngLatBounds([west, south], [east, north]);
}

function addHotelLayers(map: MapLibreMap) {
  map.addSource(HOTELS, {
    type: "geojson",
    data: toGeoJson([]),
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 15,
  });
  map.addLayer({
    id: CLUSTERS,
    type: "circle",
    source: HOTELS,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": BRAND.accent,
      "circle-radius": ["step", ["get", "point_count"], 14, 10, 17, 50, 21],
      "circle-stroke-color": BRAND.navy,
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: `${CLUSTERS}-count`,
    type: "symbol",
    source: HOTELS,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": BRAND.heading },
  });
  map.addLayer({
    id: PINS,
    type: "circle",
    source: HOTELS,
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": BRAND.accent,
      "circle-radius": 7,
      "circle-stroke-color": BRAND.navy,
      "circle-stroke-width": 2,
    },
  });
  // A source of its own, so the selected hotel shows even inside a cluster.
  map.addSource(SELECTED, { type: "geojson", data: toGeoJson([]) });
  map.addLayer({
    id: SELECTED,
    type: "circle",
    source: SELECTED,
    paint: {
      "circle-color": BRAND.pink,
      "circle-radius": 10,
      "circle-stroke-color": BRAND.navy,
      "circle-stroke-width": 3,
    },
  });
}

/** Selects the nearest pin to a tap, or zooms into a cluster until it splits. */
async function handleTap(
  map: MapLibreMap,
  event: MapMouseEvent,
  onSelect: (hotelId: number) => void,
) {
  const { x, y } = event.point;
  const nearby = map
    .queryRenderedFeatures(
      [
        [x - TAP_RADIUS, y - TAP_RADIUS],
        [x + TAP_RADIUS, y + TAP_RADIUS],
      ],
      { layers: [CLUSTERS, PINS] },
    )
    .flatMap((feature) => {
      if (feature.geometry.type !== "Point") return [];
      const [lng, lat] = feature.geometry.coordinates;
      const point = map.project([lng, lat]);
      return [
        {
          properties: feature.properties,
          center: [lng, lat] as [number, number],
          distance: Math.hypot(point.x - x, point.y - y),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance);
  const nearest = nearby[0];
  if (!nearest) return;

  if (nearest.properties.cluster) {
    const zoom = await map
      .getSource<GeoJSONSource>(HOTELS)!
      .getClusterExpansionZoom(nearest.properties.cluster_id);
    map.easeTo({ center: nearest.center, zoom });
  } else {
    onSelect(nearest.properties.id);
  }
}

export default function HotelMap({
  place,
  hotels,
  matching,
  selectedId,
  onSelect,
}: {
  place: Place;
  /** All of the stop's hotels. These decide what area the map shows. */
  hotels: Hotel[];
  /** Those that pass the filters. These are the pins. */
  matching: Hotel[];
  selectedId: number | null;
  onSelect: (hotelId: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [styleLoaded, setStyleLoaded] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = createMap(containerRef.current);
    mapRef.current = map;
    map.jumpTo({ center: [place.lng, place.lat], zoom: 10 });

    map.on("style.load", () => {
      addHotelLayers(map);
      setStyleLoaded(true);
    });
    map.on("click", (event) => handleTap(map, event, onSelect));
    for (const layer of [CLUSTERS, PINS]) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    return () => {
      setStyleLoaded(false);
      mapRef.current = null;
      map.remove();
    };
  }, [place, onSelect]);

  useEffect(() => {
    if (!hotels.length) return;
    mapRef.current?.fitBounds(typicalBounds(hotels), {
      padding: 32,
      maxZoom: MAX_FIT_ZOOM,
      animate: false,
    });
  }, [hotels]);

  useEffect(() => {
    if (!styleLoaded) return;
    mapRef.current
      ?.getSource<GeoJSONSource>(HOTELS)
      ?.setData(toGeoJson(matching));
  }, [matching, styleLoaded]);

  useEffect(() => {
    if (!styleLoaded) return;
    mapRef.current
      ?.getSource<GeoJSONSource>(SELECTED)
      ?.setData(
        toGeoJson(matching.filter((h) => h.agodaHotelId === selectedId)),
      );
  }, [matching, selectedId, styleLoaded]);

  return <div ref={containerRef} className="h-full w-full" />;
}
