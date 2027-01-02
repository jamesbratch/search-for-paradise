import type { ReactNode } from "react";
import { suggestOrder } from "@/lib/trip-logic";
import type { Place, TripStop } from "@/lib/types";

/** Reorders only when tapped. Two stops have nothing to reorder, so it hides. */
export function SuggestOrder({
  stops,
  places,
  canUndo,
  onSuggest,
  onUndo,
  children,
}: {
  stops: TripStop[];
  places: Place[];
  canUndo: boolean;
  onSuggest: (suggested: TripStop[]) => void;
  onUndo: () => void;
  /** At the end of the same row, which is there for it alone with two stops. */
  children?: ReactNode;
}) {
  if (stops.length < 3) return children ? <div className="mb-2 flex justify-end md:hidden">{children}</div> : null;

  const placeById = new Map(places.map((p) => [p.id, p]));
  const suggested = suggestOrder(stops, (id) => placeById.get(id)!);
  const alreadyOrdered = suggested.every(
    (s, i) => s.destinationId === stops[i].destinationId,
  );

  return (
    <div className="mb-3 border-b border-line pb-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 md:gap-3">
        <button
          type="button"
          disabled={alreadyOrdered}
          aria-describedby="suggest-order-note"
          onClick={() => onSuggest(suggested)}
          className="h-11 cursor-pointer rounded-lg border border-brand px-4 text-sm font-semibold text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:border-line disabled:bg-white disabled:text-muted"
        >
          Suggest order
        </button>
        {canUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="h-11 min-w-11 cursor-pointer px-2 text-sm font-medium text-brand underline"
          >
            Undo
          </button>
        )}
        {children}
      </div>
      <p id="suggest-order-note" className="mt-1 text-sm text-body">
        {alreadyOrdered
          ? "Already in nearest-next order from your first stop."
          : "Nearest next stop, in a straight line from your first stop."}
      </p>
    </div>
  );
}
