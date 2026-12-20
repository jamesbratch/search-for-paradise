"use client";

import {
  type LngLat,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { Destination } from "@/lib/types";

const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

// MapLibre locates its worker relative to its own module URL, which bundling breaks.
setWorkerUrl(
  new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
);

/** Leaves room around the outermost markers for their labels. */
const FIT_PADDING = { top: 48, bottom: 72, left: 64, right: 64 };

/** A selected marker closer than this to the map edge is panned into view. */
const EDGE_MARGIN = 56;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

function createMarkerElement(name: string, onClick: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-pressed", "false");
  button.className =
    "group grid size-11 cursor-pointer place-items-center aria-pressed:z-10";

  const dot = document.createElement("span");
  dot.className =
    "size-5 rounded-full border-2 border-white bg-teal-700 shadow-md group-aria-pressed:size-7 group-aria-pressed:bg-orange-600";

  const label = document.createElement("span");
  label.className =
    "absolute top-9 left-1/2 -translate-x-1/2 rounded bg-white/90 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-slate-900 shadow-sm";
  label.textContent = name;

  button.append(dot, label);
  button.addEventListener("click", onClick);
  return button;
}

export default function DestinationMap({
  destinations,
  selectedId,
  onSelect,
}: {
  destinations: Destination[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef(new Map<string, Marker>());
  /** Map centre before we auto-panned, so closing the panel can restore it. */
  const centerBeforePanRef = useRef<LngLat | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const markers = markersRef.current;

    const bounds = new LngLatBounds();
    for (const d of destinations) bounds.extend([d.lng, d.lat]);

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      bounds,
      fitBoundsOptions: { padding: FIT_PADDING },
      // Never collapse the OpenStreetMap credit behind an "i" button.
      attributionControl: { compact: false },
    });
    mapRef.current = map;

    // Once the user moves the map themselves, leave it where they put it.
    map.on("movestart", (event) => {
      if (event.originalEvent) centerBeforePanRef.current = null;
    });

    for (const d of destinations) {
      const element = createMarkerElement(d.name, () => onSelect(d.id));
      markers.set(
        d.id,
        new Marker({ element }).setLngLat([d.lng, d.lat]).addTo(map),
      );
    }

    return () => {
      markers.clear();
      centerBeforePanRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, [destinations, onSelect]);

  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      marker
        .getElement()
        .setAttribute("aria-pressed", String(id === selectedId));
    }

    const map = mapRef.current;
    if (!map) return;

    const selected = selectedId && markersRef.current.get(selectedId);
    if (!selected) {
      if (centerBeforePanRef.current) {
        map.easeTo({ center: centerBeforePanRef.current });
        centerBeforePanRef.current = null;
      }
      return;
    }

    // Opening the panel has just shrunk the map, which may have pushed the marker
    // out of view: pan just far enough to bring it back.
    map.resize();
    const { x, y } = map.project(selected.getLngLat());
    const { clientWidth, clientHeight } = map.getContainer();
    const dx = x - clamp(x, EDGE_MARGIN, clientWidth - EDGE_MARGIN);
    const dy = y - clamp(y, EDGE_MARGIN, clientHeight - EDGE_MARGIN);
    if (dx !== 0 || dy !== 0) {
      centerBeforePanRef.current ??= map.getCenter();
      map.panBy([dx, dy]);
    }
  }, [selectedId]);

  return <div ref={containerRef} className="h-full w-full" />;
}
