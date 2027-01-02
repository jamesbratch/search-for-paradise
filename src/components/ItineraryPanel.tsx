"use client";

import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { formatDatesShort, formatDatesWithYear, formatNights } from "@/lib/format";
import { SHEET_HEIGHT, type Snap } from "@/lib/map-sheet";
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
import { LegCard } from "./LegCard";
import { NightsBadge, NightsNote } from "./NightsBadge";
import { RoadCredit } from "./RoadCredit";
import { SaveTrip } from "./SaveTrip";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import { DRAGGING, SortableList, useSortableRow } from "./SortableList";
import { StopCard } from "./StopCard";
import { SuggestOrder } from "./SuggestOrder";
import type { EditStops } from "./TripPlanner";
import { useSheet } from "./use-sheet";

/** Under the map below 768px, 400px side panel from 768px up. */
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
  onMapHeightChange,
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
  /** How far up the panel comes, on phones. */
  snap: Snap;
  onSnap: (snap: Snap) => void;
  /** While the map is full screen. */
  inert?: boolean;
  onEditStops: EditStops;
  /** The stops before "Suggest order", while that can still be undone. */
  undoStops: TripStop[] | null;
  onSuggestOrder: (suggested: TripStop[]) => void;
  onMapHeightChange: (height: number) => void;
}) {
  const { panel, header, list, ...sheet } = useSheet({ snap, onSnap, onMapHeightChange });

  const assigned = assignedNights(trip.stops);
  const status = nightsStatus(trip);
  const [explains, setExplains] = useState(false);
  const badge = <NightsBadge status={status} isOpen={explains} onToggle={() => setExplains(!explains)} />;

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
      // At first; from then on useSheet sets it.
      style={{ "--sheet": SHEET_HEIGHT.half } as CSSProperties}
      className="relative flex shrink-0 flex-col border-line bg-white max-md:h-(--sheet) max-md:overflow-clip max-md:border-t md:h-full md:w-[400px] md:border-r"
    >
      {/* Its 44px reach down over the heading, but not over the warning at its right. */}
      <button
        type="button"
        aria-label={snap === "half" ? "Resize map: drag, or tap for the full list" : "Resize map: drag, or tap for half"}
        {...sheet.handle}
        className={`relative z-20 mx-auto h-3 w-40 shrink-0 cursor-grab touch-none active:cursor-grabbing md:hidden after:absolute after:top-0 after:left-0 after:h-11 ${status.status === "matches" ? "after:right-0" : "after:right-20"}`}
      >
        <span aria-hidden="true" className="mx-auto mt-2 block h-1 w-10 rounded-full bg-muted" />
      </button>
      <header ref={header} {...sheet.draggable} className="relative z-10 shrink-0 border-b border-line bg-white px-4 md:pb-3 max-md:touch-none max-md:select-none max-md:shadow-[0_3px_6px_rgb(0_0_0/0.1)]">
        {/* On phones it is above the map (TripPlanner). */}
        <div className="pt-1 max-md:hidden">
          <SiteHeader small />
        </div>
        <div className="flex h-11 items-center gap-3 md:justify-between md:gap-2">
          <Link
            href={`/?${serializeTrip(trip)}${kept}`}
            prefetch={false}
            draggable={false}
            className="-ml-2 flex h-11 items-center px-2 brand-link"
          >
            <span aria-hidden="true">‹&nbsp;</span>Edit
          </Link>
          {/* One line: beside a warning, the nights drop out of sight where there is no room for them. */}
          <h1 className="flex h-6 min-w-0 flex-1 flex-wrap overflow-hidden font-semibold whitespace-nowrap md:hidden">
            <span className="sr-only">Your route, </span>
            <span>{formatDatesShort(trip.startDate, trip.endDate)}</span>
            <span>&nbsp;· {formatNights(assigned)}</span>
          </h1>
          <div className="md:hidden">{badge}</div>
          <p className="text-sm text-body max-md:hidden">
            {formatDatesWithYear(trip.startDate, trip.endDate)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 max-md:hidden">
          <h1 className="text-2xl font-bold tracking-tight">
            Your route · {formatNights(assigned)}
          </h1>
          {badge}
        </div>
        {explains && <NightsNote status={status} assigned={assigned} />}
        {today && isPastTrip(trip, today) && (
          <p className="mt-2 rounded bg-amber-100 max-md:mt-0 max-md:mb-2 px-2 py-1 text-sm text-amber-950">
            These dates are in the past
          </p>
        )}
      </header>

      <div
        ref={list}
        className={`min-h-0 flex-1 flex flex-col overflow-y-auto bg-white overscroll-contain px-4 pt-4 ${body}`}
      >
        <SuggestOrder
          stops={trip.stops}
          places={places}
          canUndo={undoStops !== null}
          onSuggest={onSuggestOrder}
          onUndo={() => undoStops && onEditStops(() => undoStops)}
        >
          {snap === "half" && (
            <button
              type="button"
              onClick={sheet.showFull}
              className="ml-auto flex h-11 cursor-pointer items-center gap-1 rounded-lg bg-brand-soft px-3 text-sm font-semibold text-brand md:hidden"
            >
              Show full list
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-2">
                <path d="m5 12.5 5-5 5 5" />
              </svg>
            </button>
          )}
        </SuggestOrder>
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
        <div className="h-6 shrink-0" />
        <SiteFooter className="-mx-4 mt-auto" />
      </div>

      <footer
        className={`shrink-0 border-t max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 border-line bg-white px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${body}`}
      >
        <Link
          href={hotelsPath(trip, 1, kept)}
          prefetch={false}
          className="flex h-11 items-center justify-center rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark max-md:flex-1 max-md:whitespace-nowrap"
        >
          See hotels for each stop
        </Link>
        {save && <SaveTrip key={save.saved?.id} trip={serializeTrip(trip)} {...save} inBar />}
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
