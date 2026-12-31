import { DAY_TRIP_NOTE, dayTripFrom } from "@/lib/day-trips";
import type { DayTrip } from "@/lib/types";

/** The day trips from a stop. Without `onRemove`, only to read. */
export function DayTrips({
  trips,
  baseName,
  onRemove,
  className = "",
}: {
  trips: DayTrip[];
  baseName: string;
  onRemove?: (id: string) => void;
  className?: string;
}) {
  if (!trips.length) return null;
  return (
    <div className={`rounded-lg bg-accent-soft py-1.5 pr-1 pl-3 text-sm text-heading ${className}`}>
      <ul>
        {trips.map(({ id, name, lat }) => (
          <li key={id} className="flex items-center gap-1">
            <span className="min-w-0 flex-1 py-1">
              <span className="block font-semibold">{name}</span>
              <span className="block">
                {dayTripFrom(baseName)}
                {lat === undefined && " · not on the map"}
              </span>
            </span>
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onRemove(id)}
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-xl hover:bg-accent-soft"
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="py-0.5 pr-2 text-sm">{DAY_TRIP_NOTE}</p>
    </div>
  );
}
