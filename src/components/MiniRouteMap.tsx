"use client";

import { LngLatBounds, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createMap } from "@/lib/create-map";
import { miniMapPadding } from "@/lib/route-arcs";
import type { Place } from "@/lib/types";
import { createStopPin } from "./map-pins";
import { addRouteArcs } from "./route-layers";

const ARCS = "mini-route";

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
    stops.forEach((place, i) =>
      new Marker({ element: createStopPin(place.name, i + 1, { compact: true }) }).setLngLat([place.lng, place.lat]).addTo(map),
    );
    const bounds = new LngLatBounds();
    for (const place of stops) bounds.extend([place.lng, place.lat]);
    map.fitBounds(bounds, {
      animate: false,
      maxZoom: 9,
      padding: miniMapPadding(container.clientWidth, container.clientHeight),
    });
    return () => map.remove();
  }, [visible, stops]);

  return <div ref={containerRef} className="mini-route-map h-full w-full" />;
}
