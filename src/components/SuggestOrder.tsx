import { suggestOrder } from "@/lib/trip-logic";
import type { Place, TripStop } from "@/lib/types";

/** Reorders only when tapped. Two stops have nothing to reorder, so it hides. */
export function SuggestOrder({
  stops,
  places,
  canUndo,
  onSuggest,
  onUndo,
}: {
  stops: TripStop[];
  places: Place[];
  canUndo: boolean;
  onSuggest: (suggested: TripStop[]) => void;
  onUndo: () => void;
}) {
  if (stops.length < 3) return null;

  const placeById = new Map(places.map((p) => [p.id, p]));
  const suggested = suggestOrder(stops, (id) => placeById.get(id)!);
  const alreadyOrdered = suggested.every(
    (s, i) => s.destinationId === stops[i].destinationId,
  );

  return (
    <div className="mb-3 border-b border-slate-200 pb-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={alreadyOrdered}
          aria-describedby="suggest-order-note"
          onClick={() => onSuggest(suggested)}
          className="h-11 cursor-pointer rounded-lg border border-teal-700 px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-white disabled:text-slate-500"
        >
          Suggest order
        </button>
        {canUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="h-11 min-w-11 cursor-pointer px-2 text-sm font-medium text-teal-800 underline"
          >
            Undo
          </button>
        )}
      </div>
      <p id="suggest-order-note" className="mt-1 text-xs text-slate-600">
        {alreadyOrdered
          ? "Already in nearest-next order from your first stop."
          : "Nearest next stop, in a straight line from your first stop."}
      </p>
    </div>
  );
}
