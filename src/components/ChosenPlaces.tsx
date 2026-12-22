"use client";

import type { Place } from "@/lib/types";
import { CoverageLabel, placeSubtitle } from "./CoverageLabel";
import { DRAGGING, SortableList, useSortableRow } from "./SortableList";

export function ChosenPlaces({
  places,
  onRemove,
  onMove,
}: {
  places: Place[];
  onRemove: (id: string) => void;
  /** A place dragged to another position. */
  onMove: (id: string, toIndex: number) => void;
}) {
  if (!places.length) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">
        Nothing here yet. Search, or tap a popular place.
      </p>
    );
  }

  return (
    <SortableList
      id="your-places"
      items={places.map(({ id, name }) => ({ id, name }))}
      onMove={onMove}
    >
      <ol className="mt-2 grid gap-2">
        {places.map((place) => (
          <ChosenPlace
            key={place.id}
            place={place}
            canMove={places.length > 1}
            onRemove={() => onRemove(place.id)}
          />
        ))}
      </ol>
    </SortableList>
  );
}

function ChosenPlace({
  place,
  canMove,
  onRemove,
}: {
  place: Place;
  canMove: boolean;
  onRemove: () => void;
}) {
  const { setNodeRef, style, handle, isDragging } = useSortableRow(
    place.id,
    place.name,
  );
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-1 rounded-lg border border-slate-300 bg-white py-1.5 pr-1 ${canMove ? "pl-0.5" : "pl-3"} ${isDragging ? DRAGGING : ""}`}
    >
      {canMove && handle}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{place.name}</span>
        <span className="block text-sm text-slate-600">
          {placeSubtitle(place)}
        </span>
      </span>
      <span className="ml-2">
        <CoverageLabel place={place} />
      </span>
      <button
        type="button"
        aria-label={`Remove ${place.name}`}
        onClick={onRemove}
        className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-xl text-slate-600 hover:bg-slate-100"
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  );
}
