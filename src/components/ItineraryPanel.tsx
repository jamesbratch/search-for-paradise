"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatDatesWithYear, formatNights } from "@/lib/format";
import {
  assignedNights,
  changeNights,
  isPastTrip,
  moveStop,
  nightsStatus,
  removeStop,
  stopDates,
} from "@/lib/trip-logic";
import { serializeTrip } from "@/lib/trip-url";
import type { Place, PlannedTrip, TripStop } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { NightsBadge } from "./NightsBadge";
import { StopCard } from "./StopCard";
import { SuggestOrder } from "./SuggestOrder";
import type { EditStops } from "./TripPlanner";

/** Bottom sheet over the map below 768px, 400px side panel from 768px up. */
export function ItineraryPanel({
  trip,
  places,
  expanded,
  onToggleExpanded,
  onEditStops,
  undoStops,
  onSuggestOrder,
  onCoveredHeightChange,
}: {
  trip: PlannedTrip;
  /** The place for each stop, in the same order as trip.stops. */
  places: Place[];
  expanded: boolean;
  onToggleExpanded: () => void;
  onEditStops: EditStops;
  /** The stops before "Suggest order", while that can still be undone. */
  undoStops: TripStop[] | null;
  onSuggestOrder: (suggested: TripStop[]) => void;
  onCoveredHeightChange: (height: number) => void;
}) {
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const observer = new ResizeObserver(() =>
      onCoveredHeightChange(desktop.matches ? 0 : panel.offsetHeight),
    );
    observer.observe(panel);
    return () => observer.disconnect();
  }, [onCoveredHeightChange]);

  const today = useToday();
  const dates = stopDates(trip.startDate, trip.stops);
  // The collapsed state only applies to the mobile sheet.
  const body = expanded ? "" : "max-md:hidden";

  return (
    <section
      ref={panelRef}
      aria-label="Itinerary"
      className={`absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl bg-white shadow-[0_-4px_16px_rgb(0_0_0/0.15)] md:static md:h-full md:w-[400px] md:shrink-0 md:rounded-none md:border-r md:border-slate-200 md:shadow-none ${expanded ? "h-[55dvh]" : ""}`}
    >
      <div
        aria-hidden="true"
        className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300 md:hidden"
      />
      <header className="shrink-0 border-b border-slate-200 px-4 pb-3 max-md:pb-2">
        <div className="flex h-11 items-center justify-between gap-2 md:mt-2">
          <Link
            href={`/?${serializeTrip(trip)}`}
            prefetch={false}
            className="-ml-2 flex h-11 items-center px-2 font-medium text-teal-800"
          >
            <span aria-hidden="true">‹&nbsp;</span>Edit
          </Link>
          <p className="text-sm text-slate-700">
            {formatDatesWithYear(trip.startDate, trip.endDate)}
          </p>
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse itinerary" : "Expand itinerary"}
            className="-mr-2 grid size-11 cursor-pointer place-items-center text-slate-700 md:hidden"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className={`size-5 fill-none stroke-current stroke-2 ${expanded ? "" : "rotate-180"}`}
            >
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <h1 className="text-lg font-semibold">
            Your route · {formatNights(assignedNights(trip.stops))}
          </h1>
          <NightsBadge status={nightsStatus(trip)} />
        </div>
        {today && isPastTrip(trip, today) && (
          <p className="mt-2 rounded bg-amber-100 px-2 py-1 text-xs text-amber-950">
            These dates are in the past
          </p>
        )}
      </header>

      <div
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 ${body}`}
      >
        <SuggestOrder
          stops={trip.stops}
          places={places}
          canUndo={undoStops !== null}
          onSuggest={onSuggestOrder}
          onUndo={() => undoStops && onEditStops(() => undoStops)}
        />
        <ol>
        {trip.stops.map((stop, index) => (
          <li key={stop.destinationId}>
            {index > 0 && <TransferDivider />}
            <StopCard
              number={index + 1}
              place={places[index]}
              nights={stop.nights}
              dates={dates[index]}
              isFirst={index === 0}
              isLast={index === trip.stops.length - 1}
              onChangeNights={(delta) =>
                onEditStops((stops) =>
                  changeNights(stops, stop.destinationId, delta),
                )
              }
              onMove={(offset) =>
                onEditStops((stops) =>
                  moveStop(stops, stop.destinationId, offset),
                )
              }
              onRemove={() =>
                onEditStops((stops) => removeStop(stops, stop.destinationId))
              }
            />
          </li>
        ))}
        </ol>
      </div>

      <footer
        className={`shrink-0 border-t border-slate-200 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-center ${body}`}
      >
        <button
          type="button"
          disabled
          aria-describedby="hotels-note"
          className="h-11 w-full cursor-not-allowed rounded-lg bg-slate-200 font-semibold text-slate-600"
        >
          See hotels for each stop
        </button>
        <p id="hotels-note" className="mt-1 text-xs text-slate-600">
          Coming soon
        </p>
      </footer>
    </section>
  );
}

function TransferDivider() {
  return (
    <div className="flex items-center gap-3 py-2 text-xs text-slate-600">
      <span className="h-px flex-1 bg-slate-300" />
      Transfer
      <span className="h-px flex-1 bg-slate-300" />
    </div>
  );
}
