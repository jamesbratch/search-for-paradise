import type { RegionPicker } from "@/lib/place-index";
import { allOfLabel } from "@/lib/regions";
import type { Place } from "@/lib/types";

/**
 * "Palawan is a province: where will you stay?" and its towns as buttons. For Bali
 * and Lombok (and only when `offerAll`), "Not sure yet: all of Bali" adds the region.
 */
export function RegionChoices({
  picker,
  heading,
  chosenIds = [],
  offerAll = picker.addable,
  onChoose,
  onCancel,
}: {
  picker: RegionPicker;
  heading: string;
  chosenIds?: string[];
  offerAll?: boolean;
  onChoose: (place: Place) => void;
  onCancel?: () => void;
}) {
  const canAddAll = offerAll && picker.addable;
  return (
    <div role="group" aria-label={heading} className="rounded-lg border border-teal-700 bg-teal-50 px-3 py-2">
      <p className="text-sm font-semibold text-slate-900">{heading}</p>
      <ul className="mt-1 flex flex-wrap gap-2">
        {picker.options.map((place) => {
          const added = chosenIds.includes(place.id);
          return (
            <li key={place.id}>
              <button
                type="button"
                disabled={added}
                onClick={() => onChoose(place)}
                className="h-11 cursor-pointer rounded-full border border-teal-700 bg-white px-4 text-sm font-medium text-teal-800 hover:bg-teal-100 disabled:cursor-default disabled:bg-teal-50 disabled:text-slate-600"
              >
                <span aria-hidden="true">{added ? "✓ " : "+ "}</span>
                {place.name}
                {added && <span className="sr-only"> (added)</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {canAddAll || onCancel ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
          {canAddAll ? (
            <button
              type="button"
              disabled={chosenIds.includes(picker.place.id)}
              onClick={() => onChoose(picker.place)}
              className="h-11 cursor-pointer text-sm font-semibold text-teal-800 hover:underline disabled:cursor-default disabled:text-slate-600 disabled:no-underline"
            >
              {allOfLabel(picker.place.name)}
            </button>
          ) : (
            <span />
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="h-11 cursor-pointer px-1 text-sm text-slate-700 hover:underline"
            >
              Back
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
