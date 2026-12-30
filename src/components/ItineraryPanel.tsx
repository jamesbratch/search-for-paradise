"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { formatDatesWithYear, formatNights } from "@/lib/format";
import type { Snap } from "@/lib/map-sheet";
import type { SaveState } from "@/lib/accounts/save-state";
import type { KlookDestination } from "@/lib/klook";
import { NO_TRANSPORT, type PlaceTransport } from "@/lib/legs";
import type { RegionPicker } from "@/lib/place-index";
import {
  assignedNights,
  changeNights,
  isPastTrip,
  moveStop,
  nightsStatus,
  removeStop,
  reorderStop,
  stopDates,
} from "@/lib/trip-logic";
import { hotelsPath, serializeTrip } from "@/lib/trip-url";
import { townInRegionStop } from "@/lib/regions";
import type { DayTrip, Place, PlannedTrip, TripStop } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { useDndContext } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { AffiliateNote } from "./Affiliate";
import { LegCard } from "./LegCard";
import { NightsBadge } from "./NightsBadge";
import { PrivacyLink } from "./PrivacyLink";
import { RoadCredit } from "./RoadCredit";
import { SaveTrip } from "./SaveTrip";
import { SiteHeader } from "./SiteHeader";
import { DRAGGING, SortableList, useSortableRow } from "./SortableList";
import { StopCard } from "./StopCard";
import { SuggestOrder } from "./SuggestOrder";
import type { EditStops } from "./TripPlanner";
import { useSheet } from "./use-sheet";

/** Bottom sheet over the map below 768px, 400px side panel from 768px up. */
export function ItineraryPanel({
  trip,
  places,
  transport,
  klook = {},
  splits = {},
  save = null,
  kept = "",
  onReplaceStop,
  snap,
  onSnap,
  inert,
  onEditStops,
  dayTrips = [],
  onRemoveDayTrip,
  undoStops,
  onSuggestOrder,
  onCoveredHeightChange,
}: {
  /** Day trips from the stops, each shown on its stop's card. */
  dayTrips?: DayTrip[];
  onRemoveDayTrip?: (id: string) => void;
  trip: PlannedTrip;
  /** The place for each stop, in the same order as trip.stops. */
  places: Place[];
  /** Airport and land by place id; places without either are missing. */
  transport: Record<string, PlaceTransport>;
  /** Klook destinations by place id; places without one get Klook's search. */
  klook?: Record<string, KlookDestination>;
  /** Stops at regions since split up, with the towns to choose from. */
  splits?: Record<string, RegionPicker>;
  /** What can be saved; null without accounts. */
  save?: SaveState | null;
  /** keptParams' text, for links that stay with this trip. */
  kept?: string;
  onReplaceStop?: (id: string, replacementId: string) => void;
  /** How large the map above the panel is, on phones. */
  snap: Snap;
  onSnap: (snap: Snap) => void;
  /** While the map is full screen. */
  inert?: boolean;
  onEditStops: EditStops;
  /** The stops before "Suggest order", while that can still be undone. */
  undoStops: TripStop[] | null;
  onSuggestOrder: (suggested: TripStop[]) => void;
  onCoveredHeightChange: (height: number) => void;
}) {
  const { panel, header, ...sheet } = useSheet({ snap, onSnap, onCoveredHeightChange });

  const today = useToday();
  const dates = stopDates(trip.startDate, trip.stops);
  const stopIds = trip.stops.map((s) => s.destinationId);
  const townName = (regionId: string) => {
    const townId = townInRegionStop(regionId, stopIds);
    return townId ? places[stopIds.indexOf(townId)]?.name : undefined;
  };
  // The panel's height only applies to the mobile sheet.
  const body = sheet.showsBody ? "" : "max-md:hidden";

  return (
    <section
      ref={panel}
      aria-label="Itinerary"
      inert={inert}
      style={{ "--sheet": sheet.height } as CSSProperties}
      className="absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl bg-white shadow-[0_-4px_16px_rgb(0_0_0/0.15)] md:static md:h-full md:w-[400px] md:shrink-0 md:rounded-none md:border-r md:border-slate-200 md:shadow-none max-md:h-(--sheet) max-md:overflow-clip"
    >
      {/* Its 44px reach down over the dates, which aren't for tapping. */}
      <button
        type="button"
        aria-label={snap === "large" ? "Resize map: drag, or tap for half" : "Resize map: drag, or tap for a large map"}
        {...sheet.handle}
        className="relative z-10 mx-auto h-3 w-40 shrink-0 cursor-grab touch-none active:cursor-grabbing md:hidden after:absolute after:inset-x-0 after:top-0 after:h-11"
      >
        <span aria-hidden="true" className="mx-auto mt-2 block h-1 w-10 rounded-full bg-slate-400" />
      </button>
      <header ref={header} className="shrink-0 border-b border-slate-200 px-4 pb-3 max-md:pb-2">
        {/* On phones it is above the map (TripPlanner). */}
        <div className="pt-1 max-md:hidden">
          <SiteHeader small />
        </div>
        <div className="flex h-11 items-center justify-between gap-2">
          <Link
            href={`/?${serializeTrip(trip)}${kept}`}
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
            onClick={sheet.toggle}
            aria-expanded={snap !== "large"}
            aria-label={snap !== "large" ? "Collapse itinerary" : "Expand itinerary"}
            className="-mr-2 grid size-11 cursor-pointer place-items-center text-slate-700 md:hidden"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className={`size-5 fill-none stroke-current stroke-2 ${snap !== "large" ? "" : "rotate-180"}`}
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
        <SortableList
          id="route"
          items={trip.stops.map((stop, index) => ({
            id: stop.destinationId,
            name: places[index].name,
          }))}
          onMove={(id, toIndex) =>
            onEditStops((stops) => reorderStop(stops, id, toIndex))
          }
        >
          <ol>
            {trip.stops.map((stop, index) => (
              <RouteStop
                key={stop.destinationId}
                id={stop.destinationId}
                name={places[index].name}
                canMove={trip.stops.length > 1}
                leg={
                  index > 0 && (
                    <LegCard
                      from={places[index - 1]}
                      to={places[index]}
                      fromTransport={
                        transport[places[index - 1].id] ?? NO_TRANSPORT
                      }
                      toTransport={transport[places[index].id] ?? NO_TRANSPORT}
                      date={dates[index - 1].checkOut}
                      adults={trip.adults}
                    />
                  )
                }
              >
                {(dragHandle) => (
                  <StopCard
                    number={index + 1}
                    place={places[index]}
                    nights={stop.nights}
                    dates={dates[index]}
                    hotelsHref={hotelsPath(trip, index + 1, kept)}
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
                      onEditStops((stops) =>
                        removeStop(stops, stop.destinationId),
                      )
                    }
                    split={splits[stop.destinationId]}
                    klook={klook[stop.destinationId]}
                    chosenIds={stopIds}
                    onReplace={(replacement) =>
                      onReplaceStop?.(stop.destinationId, replacement.id)
                    }
                    dragHandle={dragHandle}
                    dayTrips={dayTrips.filter((d) => d.baseId === stop.destinationId)}
                    onRemoveDayTrip={onRemoveDayTrip}
                    townInside={townName(stop.destinationId)}
                  />
                )}
              </RouteStop>
            ))}
          </ol>
        </SortableList>
        <RoadCredit places={places} />
        {/* A lone region still to be split has no links out. */}
        {(trip.stops.length > 1 || !splits[stopIds[0]]) && <AffiliateNote />}
        <p className="mt-2 text-[11px] leading-4 text-slate-600">
          <PrivacyLink />
        </p>
      </div>

      <footer
        className={`shrink-0 border-t border-slate-200 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${body}`}
      >
        <Link
          href={hotelsPath(trip, 1, kept)}
          prefetch={false}
          className="flex h-11 w-full items-center justify-center rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800"
        >
          See hotels for each stop
        </Link>
        {save && <SaveTrip key={save.saved?.id} trip={serializeTrip(trip)} {...save} />}
      </footer>
    </section>
  );
}


/** One stop on the route, with the leg that leads to it, draggable by its grip. */
function RouteStop({
  id,
  name,
  canMove,
  leg,
  children,
}: {
  id: string;
  name: string;
  canMove: boolean;
  leg: ReactNode;
  children: (dragHandle: ReactNode) => ReactNode;
}) {
  const { setNodeRef, style, handle, isDragging } = useSortableRow(id, name);
  // Legs are for the old order while a stop is dragged: fade them till the drop.
  const dragging = useDndContext().active !== null;
  return (
    <li ref={setNodeRef} data-stop={id} style={style} className={isDragging ? DRAGGING : ""}>
      {leg && (
        <div className={dragging ? "opacity-30 transition-opacity" : "transition-opacity"}>
          {leg}
        </div>
      )}
      {children(canMove ? handle : undefined)}
    </li>
  );
}
