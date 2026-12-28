"use client";

import { LngLatBounds, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createMap } from "@/lib/create-map";
import { spread } from "@/lib/pin-layout";
import { miniMapPadding } from "@/lib/route-arcs";
import type { Place } from "@/lib/types";
import { createStopPin } from "./map-pins";
import { addRouteArcs } from "./route-layers";

const ARCS = "mini-route";
/** Between the middles of two 28px pins. */
const PIN_GAP = 30;

/**
 * A small, still map of one route option: numbered pins and gentle arcs in the app's
 * Tropical style. It starts only once its card is near the screen, so a page of
 * options doesn't open every map at once.
 */
export default function MiniRouteMap({ stops }: { stops: Place[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        setVisible(true);
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !containerRef.current) return;
    const container = containerRef.current;
    const map = createMap(container, { interactive: false, compactAttribution: true });
    map.on("style.load", () => addRouteArcs(map, ARCS, stops));
    // MapLibre opens a compact credit at first and closes it on the first drag, which
    // a still map never gets: close it once loaded. The "i" button still opens it.
    map.once("idle", () =>
      container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"),
    );
    const bounds = new LngLatBounds();
    for (const place of stops) bounds.extend([place.lng, place.lat]);
    map.fitBounds(bounds, {
      animate: false,
      maxZoom: 9,
      padding: miniMapPadding(container.clientWidth, container.clientHeight),
    });
    // It never moves, so pins that would overlap are set apart once.
    const spots = stops.map((place) => map.project([place.lng, place.lat]));
    spread(spots, PIN_GAP).forEach(({ x, y }, i) =>
      new Marker({ element: createStopPin(stops[i].name, i + 1, { compact: true }), offset: [x - spots[i].x, y - spots[i].y] })
        .setLngLat([stops[i].lng, stops[i].lat])
        .addTo(map),
    );
    return () => map.remove();
  }, [visible, stops]);

  return <div ref={containerRef} className="mini-route-map h-full w-full" />;
}
