"use client";

import {
  LngLatBounds,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { type CSSProperties, useCallback, useEffect, useRef } from "react";
import { createMap } from "@/lib/create-map";
import { distanceKm } from "@/lib/geo";
import { isLocalTrip, legGuide, type PlaceTransport } from "@/lib/legs";
import { TROPICAL } from "@/lib/map-style";
import { type Box, fitStops, namesThatFit, placeExtraPins, placeNames, spread } from "@/lib/pin-layout";
import { arcMiddle, legMode } from "@/lib/route-arcs";
import type { DayTrip, Place } from "@/lib/types";
import { createAddPin, createDayTripPin, createModeIcon, createStopPin, createTether, markTapped, moveName, nameSize } from "./map-pins";
import { addRouteArcs, setRouteArcs } from "./route-layers";
import type { FullScreen } from "./use-full-screen";

const ROUTE_ID = "route-order";

/** A trip with one stop, or close ones, should still show its surroundings. */
const MAX_FIT_ZOOM = 10;
/** While choosing: one place, with those round it to add. */
const FIRST_PLACE_ZOOM = 7;

/** Below this zoom the "add" pins are hidden: the map then shows whole countries. */
const ADD_PINS_ZOOM = 6.5;
/** Between a 24px "add" pin and any other, so that neither is tapped by mistake. */
const ADD_PIN_GAP = 40;

/** A stop's 36px pin; and between two, room for a 44px tap on each. */
const PIN_RADIUS = 18;
const PIN_GAP = 44;
/** Half a leg's 32px icon. */
const ICON_RADIUS = 16;
/** A name reaches this far below its pin's edge. */
const NAME_ROOM = 28;
/** The map's credit, on one line. */
const CREDIT_LINE = 24;

const position = ({ lng, lat }: Place): [number, number] => [lng, lat];

const NONE: Place[] = [];
const NO_DAY_TRIPS: DayTrip[] = [];

export default function RouteMap({
  stops,
  coveredHeight,
  showNames,
  suggestions = NONE,
  popular,
  dayTrips = NO_DAY_TRIPS,
  onAdd,
  onStopTap,
  fullScreen,
  transport,
}: {
  /** The trip's places, in order. */
  stops: Place[];
  /** Pixels at the bottom of the map hidden behind the mobile sheet. */
  coveredHeight: number;
  showNames: boolean;
  /** Places to offer as "+" pins, the nearest first. */
  suggestions?: Place[];
  /**
   * For choosing places (the home page): these always show, at any zoom, and are what the map
   * shows before there are stops. Adding a place on the map then leaves the map where it is.
   */
  popular?: Place[];
  /** Day trips from the stops: a small mark each, for those whose position we know. */
  dayTrips?: DayTrip[];
  /** Without it, the map shows only the route, with no pins to add places. */
  onAdd?: (placeId: string) => void;
  /** Tapping a stop's pin shows its name, and calls this. */
  onStopTap?: (placeId: string) => void;
  /** On phones, "Expand map" opens it. Then the map shows only the route. */
  fullScreen: FullScreen;
  /**
   * Airports by place id. With it, each leg's middle shows how it is
   * usually travelled, as far as we know (see legMode).
   */
  transport?: Record<string, PlaceTransport>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const stopsRef = useRef(stops);
  const choosing = popular !== undefined;
  /** The place last added by its pin, not in the panel. */
  const addedHereRef = useRef<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLParagraphElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pinsRef = useRef<{ place: Place; marker: Marker; tether: ReturnType<typeof createTether> }[]>([]);
  const addPinsRef = useRef<{ place: Place; marker: Marker }[]>([]);
  const iconsRef = useRef<Marker[]>([]);
  /** The stop whose pin was tapped last: its name shows whatever is under it. */
  const tappedRef = useRef<string | null>(null);
  const { isOpen, open, close } = fullScreen;
  const withNames = showNames || isOpen;
  const withNamesRef = useRef(withNames);

  /** What lies over the map: our label and button, in its own pixels. */
  const overlays = useCallback((raisedBy = 0): Box[] => {
    const { left, top } = wrapperRef.current!.getBoundingClientRect();
    return [labelRef.current, buttonRef.current].flatMap((element) => {
      const box = element?.getBoundingClientRect();
      return box?.width ? [{ left: box.left - left - 4, top: box.top - top - 4 - raisedBy, right: box.right - left + 4, bottom: box.bottom - top + 4 }] : [];
    });
  }, []);
  /** The map's credit line. It is empty, with no height, until the map's data has come. */
  const creditHeight = () => Math.max(CREDIT_LINE, wrapperRef.current!.querySelector<HTMLElement>(".maplibregl-ctrl-attrib")?.offsetHeight ?? 0);

  /** Sets apart pins that would hide each other at this zoom, and shows the names there is room for. */
  const layOut = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const pins = pinsRef.current;
    const places = pins.map(({ place }) => map.project(position(place)));
    const spots = spread(places, PIN_GAP);
    // While choosing, a name goes on whichever side of its pin has room, so that more show.
    const { clientWidth, clientHeight } = map.getContainer();
    const boxes = choosing
      ? placeNames(spots, pins.map(({ marker }) => nameSize(marker.getElement())), {
          radius: PIN_RADIUS,
          bounds: { left: 4, top: 4, right: clientWidth - 4, bottom: clientHeight - creditHeight() - 2 },
          obstacles: overlays(),
        })
      : null;
    const fits = boxes ? boxes.map((box) => box !== null) : namesThatFit(spots, pins.map(({ place }) => place.name), PIN_RADIUS);
    pins.forEach(({ place, marker, tether }, i) => {
      const aside = { x: spots[i].x - places[i].x, y: spots[i].y - places[i].y };
      marker.setOffset([aside.x, aside.y]);
      tether.pointAt(aside);
      const element = marker.getElement();
      const tapped = tappedRef.current === place.id;
      element.style.zIndex = tapped ? "30" : "";
      if (boxes) moveName(element, spots[i], boxes[i]);
      const name = element.querySelector<HTMLElement>("[data-name]");
      // A place on offer.
      if (!name) return void (element.dataset.fits = String(withNamesRef.current && fits[i]));
      markTapped(element, tapped);
      name.style.display = tapped || (withNamesRef.current && fits[i]) ? "block" : "none";
      // Without room it lies over another pin, which must still take its own taps.
      name.style.pointerEvents = fits[i] ? "" : "none";
    });
    const extra = addPinsRef.current;
    const showing = pins.map(({ place }, i) => ({
      spot: spots[i],
      name: tappedRef.current === place.id || (withNamesRef.current && fits[i]) ? place.name : null,
      box: boxes?.[i] ?? undefined,
    }));
    const placed = placeExtraPins(showing, extra.map(({ place }) => ({ spot: map.project(position(place)), name: place.name })), { radius: PIN_RADIUS, gap: ADD_PIN_GAP });
    extra.forEach(({ marker }, i) => {
      const element = marker.getElement();
      element.style.display = placed[i] === "hidden" || map.getZoom() < ADD_PINS_ZOOM ? "none" : "";
      element.dataset.fits = String(withNamesRef.current && placed[i] === "named");
    });
    for (const icon of iconsRef.current) {
      const at = map.project(icon.getLngLat());
      const hidden = spots.some((pin) => Math.hypot(pin.x - at.x, pin.y - at.y) < PIN_RADIUS + ICON_RADIUS);
      icon.getElement().style.display = hidden ? "none" : "";
    }
  }, [choosing, overlays]);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = createMap(containerRef.current);
    mapRef.current = map;

    for (const change of ["zoom", "rotate", "pitch"] as const) map.on(change, layOut);
    // Names keep inside the map's edges.
    if (choosing) for (const change of ["load", "moveend"] as const) map.on(change, layOut);
    map.on("click", () => {
      tappedRef.current = null;
      layOut();
    });

    map.on("style.load", () => {
      addRouteArcs(map, ROUTE_ID, stopsRef.current);
    });

    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, [layOut, choosing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Before the style has loaded there is no source yet; it starts from this ref.
    stopsRef.current = stops;
    setRouteArcs(map, ROUTE_ID, stops);

    const addMarker = (place: Place, element: HTMLElement) =>
      new Marker({ element }).setLngLat(position(place)).addTo(map);

    const canAdd = onAdd && (choosing || !isOpen);
    const add = (place: Place) => {
      addedHereRef.current = place.id;
      onAdd?.(place.id);
    };
    const isStop = (place: Place) => stops.some((s) => s.id === place.id);
    const offered = popular?.filter((place) => !isStop(place)) ?? NONE;
    addPinsRef.current = suggestions
      .filter((place) => canAdd && !isStop(place) && !offered.some((o) => o.id === place.id))
      .map((place) => ({ place, marker: addMarker(place, createAddPin(place.name, () => add(place))) }));
    const added = addPinsRef.current.map((pin) => pin.marker);
    for (const { name, lat, lng } of dayTrips) {
      if (lat === undefined || lng === undefined) continue;
      added.push(new Marker({ element: createDayTripPin(name) }).setLngLat([lng, lat]).addTo(map));
    }
    // Before the pins, so that every line runs under them.
    const pinned = [...stops, ...offered];
    const tethers = pinned.map(() => createTether());
    added.push(...pinned.map((place, i) => addMarker(place, tethers[i].element)));
    pinsRef.current = pinned.map((place, i) => {
      if (i >= stops.length) return { place, tether: tethers[i], marker: addMarker(place, createAddPin(place.name, () => add(place), { popular: true })) };
      const onTap = () => {
        tappedRef.current = place.id;
        layOut();
        onStopTap?.(place.id);
      };
      return { place, tether: tethers[i], marker: addMarker(place, createStopPin(place.name, i + 1, { onTap })) };
    });
    layOut();
    return () => {
      [...added, ...pinsRef.current.map((pin) => pin.marker)].forEach((marker) => marker.remove());
      pinsRef.current = [];
      addPinsRef.current = [];
    };
  }, [stops, suggestions, popular, choosing, dayTrips, onAdd, onStopTap, isOpen, layOut]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !transport) return;
    const markers = stops.slice(1).map((to, i) => {
      const from = stops[i];
      const airports = {
        from: transport[from.id]?.airport?.iata ?? null,
        to: transport[to.id]?.airport?.iata ?? null,
      };
      const km = Math.round(distanceKm(from, to));
      const mode = legMode({
        guide: legGuide(km, !!airports.from && !!airports.to, isLocalTrip(from, to, km)),
        airports,
      });
      return new Marker({ element: createModeIcon(mode) })
        .setLngLat(arcMiddle(from, to))
        .addTo(map);
    });
    iconsRef.current = markers;
    layOut();
    return () => {
      iconsRef.current = [];
      markers.forEach((marker) => marker.remove());
    };
  }, [stops, transport, layOut]);

  // Changes only when a stop is added or removed, so that changing nights or the
  // order never moves the map.
  const stopPositions = JSON.stringify((stops.length ? stops : (popular ?? NONE)).map(position).sort());
  const lastStop = stops.at(-1)?.id;
  const fitted = useRef<{ map: MapLibreMap; stops: string; count: number; coveredHeight: number; isOpen: boolean } | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    const wrapper = wrapperRef.current;
    if (!map || !wrapper) return;
    withNamesRef.current = withNames;
    const points: [number, number][] = JSON.parse(stopPositions);
    const before = fitted.current;
    fitted.current = { map, stops: stopPositions, count: stops.length, coveredHeight, isOpen };
    if (choosing && before?.map === map && before.coveredHeight === coveredHeight && before.isOpen === isOpen) {
      const addedHere = stops.length > before.count && addedHereRef.current === lastStop;
      const removed = stops.length > 0 && stops.length < before.count;
      if (addedHere || removed || before.stops === stopPositions) return layOut();
    }

    if (coveredHeight === 0 && !isOpen && !choosing) {
      const bounds = new LngLatBounds();
      for (const lngLat of points) bounds.extend(lngLat);
      map.fitBounds(bounds, {
        animate: false,
        maxZoom: MAX_FIT_ZOOM,
        // The bottom clears the attribution, plus the pin's name when shown.
        padding: { top: 32, bottom: withNames ? 72 : 44, left: 56, right: 56 },
      });
      return layOut();
    }

    // Going to full screen or back has just changed its size.
    map.resize();
    const { width, height } = wrapper.getBoundingClientRect();
    // While choosing, names find their own room: the closer the view, the further apart the pins.
    const names = withNames && !choosing ? NAME_ROOM : 0;
    // Raised by a name's height, so that names stay clear of them too.
    const obstacles = overlays(names);
    const credit = creditHeight();
    const side = withNames && !choosing ? 24 : 6;
    const { center, zoom } = fitStops(
      points.map(([lng, lat]) => ({ lng, lat })),
      {
        width,
        height,
        inset: { left: side, right: side, top: 6, bottom: (isOpen ? 0 : coveredHeight) + credit + 4 + names },
        obstacles,
        radius: PIN_RADIUS,
        gap: PIN_GAP,
        maxZoom: choosing && points.length === 1 ? FIRST_PLACE_ZOOM : MAX_FIT_ZOOM,
      },
    );
    map.jumpTo({ center, zoom, bearing: 0, pitch: 0 });
    layOut();
  }, [stopPositions, stops.length, lastStop, choosing, coveredHeight, withNames, isOpen, layOut, overlays]);

  // The keyboard goes with the button that was pressed: to "Close", and back.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen !== wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  return (
    <div
      ref={wrapperRef}
      style={{ "--covered-height": `${isOpen ? 0 : coveredHeight}px` } as CSSProperties}
      className="route-map h-full w-full"
    >
      <div ref={containerRef} className="h-full w-full" />
      <button
        ref={buttonRef}
        type="button"
        onClick={isOpen ? close : open}
        className={`absolute top-[max(0.5rem,env(safe-area-inset-top))] right-2 z-10 flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-muted bg-white px-3 text-sm font-semibold text-heading shadow ${isOpen ? "" : "md:hidden"}`}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-2">
          <path d={isOpen ? "m4 4 12 12M16 4 4 16" : "M12 3h5v5M17 3l-6 6M8 17H3v-5M3 17l6-6"} />
        </svg>
        {isOpen ? "Close" : "Expand map"}
      </button>
      {stops.length > 1 && (
        <p
          ref={labelRef}
          className="pointer-events-none absolute bottom-[calc(var(--covered-height)+1.75rem)] left-2 z-10 rounded px-2 py-1 text-xs font-medium shadow-sm"
          style={{ background: TROPICAL.pinLabelBg, color: TROPICAL.pinLabelText }}
        >
          Route order, not a travel path
        </p>
      )}
    </div>
  );
}
