"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addStop } from "@/lib/trip-logic";
import {
  INVALID_TRIP_PATH,
  parseTripParams,
  serializeTrip,
} from "@/lib/trip-url";
import type { TripStop } from "@/lib/types";
import { ItineraryPanel } from "./ItineraryPanel";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const RouteMap = dynamic(() => import("./RouteMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-slate-600">Loading map…</p>,
});

export type EditStops = (edit: (stops: TripStop[]) => TripStop[]) => void;

/**
 * The URL is the only copy of the trip. Edits start from window.location rather
 * than the last render, so quick repeated taps never overwrite each other.
 */
const editStops: EditStops = (edit) => {
  const trip = parseTripParams(new URLSearchParams(window.location.search));
  if (!trip) return;
  const query = serializeTrip({ ...trip, stops: edit(trip.stops) });
  window.history.replaceState(null, "", `?${query}`);
};

export function TripPlanner() {
  const router = useRouter();
  const query = useSearchParams().toString();
  const trip = useMemo(
    () => parseTripParams(new URLSearchParams(query)),
    [query],
  );
  const [expanded, setExpanded] = useState(true);
  /** How much of the map's bottom edge the mobile sheet covers; null until measured. */
  const [coveredHeight, setCoveredHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!trip) router.replace(INVALID_TRIP_PATH);
  }, [trip, router]);

  const handleAdd = useCallback(
    (id: string) => editStops((stops) => addStop(stops, id)),
    [],
  );

  if (!trip) return null;

  return (
    <main className="relative h-dvh overflow-hidden md:flex">
      <ItineraryPanel
        trip={trip}
        expanded={expanded}
        onToggleExpanded={() => setExpanded((value) => !value)}
        onEditStops={editStops}
        onCoveredHeightChange={setCoveredHeight}
      />
      <div className="absolute inset-0 isolate bg-slate-100 md:relative md:flex-1">
        {coveredHeight !== null && (
          <RouteMap
            stops={trip.stops}
            coveredHeight={coveredHeight}
            // Names collide in the small strip of map above an open sheet.
            showNames={coveredHeight === 0 || !expanded}
            onAdd={handleAdd}
          />
        )}
      </div>
    </main>
  );
}
