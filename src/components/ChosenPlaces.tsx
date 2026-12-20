import type { Place } from "@/lib/types";
import { CoverageLabel, placeSubtitle } from "./CoverageLabel";

export function ChosenPlaces({
  places,
  onRemove,
}: {
  places: Place[];
  onRemove: (id: string) => void;
}) {
  if (!places.length) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">
        Nothing here yet. Search, or tap a popular place.
      </p>
    );
  }

  return (
    <ol className="mt-2 grid gap-2">
      {places.map((place) => (
        <li
          key={place.id}
          className="flex items-center gap-3 rounded-lg border border-slate-300 py-1.5 pr-1 pl-3"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{place.name}</span>
            <span className="block text-sm text-slate-600">
              {placeSubtitle(place)}
            </span>
          </span>
          <CoverageLabel place={place} />
          <button
            type="button"
            aria-label={`Remove ${place.name}`}
            onClick={() => onRemove(place.id)}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-xl text-slate-600 hover:bg-slate-100"
          >
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
