"use client";

// DEV ONLY (used by /dev/map-styles). One variant of the trip map.

import { LngLatBounds, type Map as MapLibreMap, Marker, type StyleSpecification } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { createMap } from "@/lib/create-map";
import { LEG_MODE_ICON, tripArcs } from "@/lib/route-arcs";
import type { PreviewLeg, PreviewStop } from "./route";
import { adjustStyle, type Palette, type Variant } from "./style";

const ARCS = "route-arcs";

function stopPin(stop: PreviewStop, number: number, p: Palette, onTap: () => void) {
  const pin = document.createElement("button");
  pin.type = "button";
  pin.setAttribute("aria-label", `Stop ${number}: ${stop.name}. Zoom in`);
  // 44px tap target around a 36px pin, the name below it.
  pin.className = "relative z-10 grid size-11 cursor-pointer place-items-center";
  const dot = document.createElement("span");
  dot.className = "grid size-9 place-items-center rounded-full text-base font-bold shadow-lg";
  Object.assign(dot.style, { background: p.pin, color: p.pinText, border: `3px solid ${p.routeCasing}` });
  dot.textContent = String(number);
  const label = document.createElement("span");
  label.className =
    "absolute top-full left-1/2 -mt-0.5 -translate-x-1/2 rounded-md px-2 py-0.5 text-sm font-bold whitespace-nowrap shadow";
  Object.assign(label.style, { background: p.pinLabelBg, color: p.pinLabelText });
  label.textContent = stop.name;
  pin.append(dot, label);
  pin.addEventListener("click", onTap);
  return pin;
}

/** As the real map's createModeIcon, in the variant's colours. */
function modeIcon(leg: PreviewLeg, p: Palette) {
  const { icon, label } = LEG_MODE_ICON[leg.mode];
  const element = document.createElement("span");
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", label);
  if (leg.mode === "unknown") {
    element.className = "pointer-events-none block size-3 rounded-full shadow";
    Object.assign(element.style, { background: p.iconBorder, border: `2px solid ${p.iconBg}` });
    return element;
  }
  element.className = "pointer-events-none grid size-8 place-items-center rounded-full text-lg leading-none font-bold shadow";
  Object.assign(element.style, { background: p.iconBg, border: `2px solid ${p.iconBorder}`, color: p.iconBorder });
  element.textContent = icon;
  return element;
}

export default function PreviewMap({
  variant,
  liberty,
  stops,
  legs,
}: {
  variant: Variant;
  liberty: StyleSpecification;
  stops: PreviewStop[];
  legs: PreviewLeg[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const p = variant.palette;

  useEffect(() => {
    if (!containerRef.current) return;
    const narrow = window.matchMedia("(max-width: 767px)").matches;
    const map: MapLibreMap = createMap(containerRef.current, {
      style: adjustStyle(liberty, variant),
      // On phones one finger swipes between the variants; two fingers move the map.
      cooperativeGestures: narrow,
    });

    map.on("style.load", () => {
      map.addSource(ARCS, { type: "geojson", data: tripArcs(stops) });
      map.addLayer({
        id: `${ARCS}-casing`,
        type: "line",
        source: ARCS,
        layout: { "line-cap": "round" },
        paint: { "line-color": p.routeCasing, "line-width": 7 },
      });
      map.addLayer({
        id: ARCS,
        type: "line",
        source: ARCS,
        layout: { "line-cap": "round" },
        paint: { "line-color": p.route, "line-width": 3.5, "line-dasharray": [2, 1.5] },
      });
    });

    const markers = [
      ...legs.map((leg) => new Marker({ element: modeIcon(leg, p) }).setLngLat(leg.middle)),
      ...stops.map((stop, i) =>
        new Marker({ element: stopPin(stop, i + 1, p, () => map.flyTo({ center: [stop.lng, stop.lat], zoom: 11 })) }).setLngLat([
          stop.lng,
          stop.lat,
        ]),
      ),
    ];
    markers.forEach((marker) => marker.addTo(map));

    const bounds = new LngLatBounds();
    for (const stop of stops) bounds.extend([stop.lng, stop.lat]);
    for (const leg of legs) bounds.extend(leg.middle);
    map.fitBounds(bounds, { animate: false, padding: { top: 40, bottom: 84, left: 64, right: 64 } });

    return () => map.remove();
  }, [liberty, variant, stops, legs, p]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      <p
        className="pointer-events-none absolute bottom-8 left-2 z-10 rounded px-2 py-1 text-xs font-medium shadow-sm"
        style={{ background: p.pinLabelBg, color: p.pinLabelText }}
      >
        Route order, not a travel path
      </p>
    </div>
  );
}
