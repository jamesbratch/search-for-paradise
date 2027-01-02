"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { count } from "@/lib/counts/client";
import { dayTripsFor } from "@/lib/day-trips";
import type { KlookDestination } from "@/lib/klook";
import type { Snap } from "@/lib/map-sheet";
import { addStop, replaceStop } from "@/lib/trip-logic";
import type { SaveState } from "@/lib/accounts/save-state";
import { keptParams, parseTripParams, serializeTrip } from "@/lib/trip-url";
import type { PlaceTransport } from "@/lib/legs";
import type { RegionPicker } from "@/lib/place-index";
import type { Place, PlannedTrip, TripStop } from "@/lib/types";
import { ItineraryPanel } from "./ItineraryPanel";
import { SiteHeader } from "./SiteHeader";
import { useFullScreen } from "./use-full-screen";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const RouteMap = dynamic(() => import("./RouteMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-body">Loading map…</p>,
});

/** Brings a stop's card into view in the panel. */
const showStop = (id: string) =>
  document.querySelector(`[data-stop="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });

export type EditStops = (edit: (stops: TripStop[]) => TripStop[]) => void;

/**
 * `tripPlaces` are the stops in the URL when the page loaded. Edits here only ever
 * add `suggestions`, so together they cover every stop without the full list.
 * `transport` covers the same places.
 */
export function TripPlanner({
  tripPlaces,
  suggestions,
  splits = {},
  transport,
  klook = {},
  save = null,
}: {
  tripPlaces: Place[];
  /** Places near them that the map offers to add. */
  suggestions: Place[];
  /** Stops at regions since split up, by place id, with the towns to choose from. */
  splits?: Record<string, RegionPicker>;
  transport: Record<string, PlaceTransport>;
  /** Klook destinations by place id, for the same places. */
  klook?: Record<string, KlookDestination>;
  /** What can be saved; null without accounts. */
  save?: SaveState | null;
}) {
  const query = useSearchParams().toString();
  const placeById = useMemo(
    () =>
      new Map(
        [
          ...suggestions,
          ...tripPlaces,
          ...Object.values(splits).flatMap((s) => s.options),
        ].map((p) => [p.id, p]),
      ),
    [tripPlaces, suggestions, splits],
  );
  const trip = useMemo(
    () => parseTripParams(new URLSearchParams(query), (id) => placeById.has(id)),
    [query, placeById],
  );
  const places = useMemo(
    () => trip?.stops.map((s) => placeById.get(s.destinationId)!) ?? [],
    [trip, placeById],
  );

  const dayTrips = useMemo(() => dayTripsFor(trip?.dayTripIds, places.map((p) => p.id)), [trip, places]);

  const [snap, setSnap] = useState<Snap>("half");
  const fullScreen = useFullScreen();
  /** The map's height above the panel on phones, once the panel is still; 0 beside it, null until measured. */
  const [mapHeight, setMapHeight] = useState<number | null>(null);
  /** The stops before the last "Suggest order", and the trip it belongs to. */
  const [undo, setUndo] = useState<{ stops: TripStop[]; query: string } | null>(
    null,
  );

  /**
   * The URL is the only copy of the trip. Edits start from window.location rather
   * than the last render, so quick repeated taps never overwrite each other.
   */
  const editTrip = useCallback(
    (edit: (trip: PlannedTrip) => PlannedTrip) => {
      const params = new URLSearchParams(window.location.search);
      const current = parseTripParams(params, (id) => placeById.has(id));
      if (!current) return;
      const next = serializeTrip(edit(current));
      window.history.replaceState(null, "", `?${next}${keptParams(params).text}`);
      setUndo(null);
    },
    [placeById],
  );

  const editStops: EditStops = useCallback((edit) => editTrip((trip) => ({ ...trip, stops: edit(trip.stops) })), [editTrip]);

  const handleAdd = useCallback(
    (id: string) => {
      count("place-added");
      editStops((stops) => addStop(stops, id));
    },
    [editStops],
  );

  const handleReplace = useCallback(
    (id: string, replacementId: string) =>
      editStops((stops) => replaceStop(stops, id, replacementId)),
    [editStops],
  );

  // The server has already redirected unreadable links. This is only reached while
  // the page is hidden and the URL belongs to another page.
  if (!trip) return null;

  function handleSuggestOrder(suggested: TripStop[]) {
    if (!trip) return;
    editStops(() => suggested);
    setUndo({
      stops: trip.stops,
      query: new URLSearchParams(window.location.search).toString(),
    });
  }

  return (
    // overflow-clip, not -hidden: a hidden box can still be scrolled by focus or
    // scrollIntoView, lifting the map off the top and
    // leaving a blank strip under the panel.
    <main className="flex h-dvh flex-col overflow-clip">
      <div inert={fullScreen.isOpen} className="shrink-0 border-b border-line px-4 md:hidden">
        <SiteHeader small />
      </div>
      {/* On phones the map ends where the panel starts, and never runs on behind it: iOS Safari then draws
          the map over the panel's background, on coming here from "Build my route". */}
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <ItineraryPanel
          trip={trip}
          places={places}
          transport={transport}
          klook={klook}
          splits={splits}
          save={save}
          kept={keptParams(new URLSearchParams(query)).text}
          onReplaceStop={handleReplace}
          snap={snap}
          onSnap={setSnap}
          inert={fullScreen.isOpen}
          onEditStops={editStops}
          dayTrips={dayTrips}
          onRemoveDayTrip={(id) => editTrip((trip) => ({ ...trip, dayTripIds: trip.dayTripIds?.filter((d) => d !== id) }))}
          undoStops={undo?.query === query ? undo.stops : null}
          onSuggestOrder={handleSuggestOrder}
          onMapHeightChange={setMapHeight}
        />
        {/* The same map either way, so only one is ever open. */}
        <div
          {...(fullScreen.isOpen && { role: "dialog", "aria-modal": true, "aria-label": "Route map" })}
          className={`isolate bg-section ${fullScreen.isOpen ? "fixed inset-0 z-50" : "relative min-h-0 flex-1 overflow-clip"}`}
        >
          {mapHeight !== null && (
            <RouteMap
              stops={places}
              mapHeight={mapHeight}
              // Names collide in the small piece of map above an open sheet.
              showNames={mapHeight === 0 || snap === "collapsed"}
              suggestions={suggestions}
              dayTrips={dayTrips}
              onAdd={handleAdd}
              onStopTap={showStop}
              fullScreen={fullScreen}
              transport={transport}
            />
          )}
        </div>
      </div>
    </main>
  );
}
