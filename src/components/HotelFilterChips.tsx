import type { ReactNode } from "react";
import type { HotelFilters } from "@/lib/hotel-filters";

const STARS = [
  { value: 3, label: "3+ stars" },
  { value: 4, label: "4+ stars" },
  { value: 5, label: "5 stars" },
] as const;

const SCORES = [
  { value: 8, label: "Score 8+" },
  { value: 9, label: "Score 9+" },
] as const;

/** Tapping a chip that is already on turns it off again. */
export function HotelFilterChips({
  filters,
  onChange,
  children,
}: {
  filters: HotelFilters;
  onChange: (filters: HotelFilters) => void;
  /** Before the chips, in the same row. */
  children?: ReactNode;
}) {
  const { minStars, minScore, hotelsOnly } = filters;
  return (
    <div
      role="group"
      aria-label="Sort and filter hotels"
      className="-mx-4 mt-1 flex gap-x-2 overflow-x-auto px-4 md:flex-wrap"
    >
      {children}
      <Chip
        label="Hotels & resorts"
        on={hotelsOnly}
        onToggle={() => onChange({ ...filters, hotelsOnly: !hotelsOnly })}
      />
      {STARS.map(({ value, label }) => (
        <Chip
          key={label}
          label={label}
          on={minStars === value}
          onToggle={() =>
            onChange({ ...filters, minStars: minStars === value ? null : value })
          }
        />
      ))}
      {SCORES.map(({ value, label }) => (
        <Chip
          key={label}
          label={label}
          on={minScore === value}
          onToggle={() =>
            onChange({ ...filters, minScore: minScore === value ? null : value })
          }
        />
      ))}
    </div>
  );
}

function Chip({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    // The button is 44px tall for tapping; the chip drawn inside it is smaller.
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className="group flex h-11 shrink-0 cursor-pointer items-center"
    >
      <span className="rounded-full border border-slate-400 px-3 py-1.5 text-sm whitespace-nowrap group-hover:bg-slate-100 group-aria-pressed:border-teal-700 group-aria-pressed:bg-teal-700 group-aria-pressed:text-white">
        {label}
      </span>
    </button>
  );
}
