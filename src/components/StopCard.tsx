import Link from "next/link";
import type { ReactNode } from "react";
import { formatDates, formatNights } from "@/lib/format";
import { KLOOK_REL, type KlookDestination, klookLink } from "@/lib/klook";
import { MAX_TRIP_NIGHTS, type StopDates } from "@/lib/trip-logic";
import type { RegionPicker } from "@/lib/place-index";
import { regionTownNote, splitNote } from "@/lib/regions";
import type { DayTrip, Place } from "@/lib/types";
import { pierNote } from "@/lib/piers";
import { AdviceWarning } from "./AdviceWarning";
import { PierNote } from "./PierNote";
import { AffiliateTag } from "./Affiliate";
import { CoverageLabel } from "./CoverageLabel";
import { DayTrips } from "./DayTrips";
import { RegionChoices } from "./RegionChoices";

export function StopCard({
  number,
  place,
  nights,
  dates,
  hotelsHref,
  isFirst,
  isLast,
  onChangeNights,
  onMove,
  onRemove,
  split,
  chosenIds = [],
  onReplace,
  klook,
  dragHandle,
  townInside,
  dayTrips = [],
  onRemoveDayTrip,
}: {
  number: number;
  place: Place;
  nights: number;
  dates: StopDates;
  hotelsHref: string;
  isFirst: boolean;
  isLast: boolean;
  onChangeNights: (delta: -1 | 1) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  /** Set when this stop is a region that has since been split into towns. */
  split?: RegionPicker;
  chosenIds?: string[];
  onReplace?: (place: Place) => void;
  /** The place's Klook destination, if it has one: else the link searches Klook. */
  klook?: KlookDestination;
  /** The grip for dragging the stop into a new order, when there's more than one. */
  dragHandle?: ReactNode;
  /** For "all of Bali": the name of a Bali town that is also a stop. */
  townInside?: string;
  dayTrips?: DayTrip[];
  onRemoveDayTrip?: (id: string) => void;
}) {
  const { name } = place;
  return (
    <div>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-pink text-base font-bold text-heading"
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="text-xl leading-8 font-bold">{name}</h2>
            <CoverageLabel place={place} />
          </div>
          <div className="-mb-1 flex items-center justify-between">
            <p className="text-sm text-body">
              {formatDates(dates.checkIn, dates.checkOut)}
            </p>
            <Link
              href={hotelsHref}
              prefetch={false}
              aria-label={`Hotels in ${name}`}
              className="-mr-2 flex h-11 items-center px-2 text-sm brand-link"
            >
              Hotels<span aria-hidden="true">&nbsp;›</span>
            </Link>
          </div>
        </div>
        {dragHandle && <div className="-mt-2 -mr-2">{dragHandle}</div>}
      </div>
      <AdviceWarning place={place} className="mt-2 ml-11" />
      <PierNote note={pierNote(place)} className="mt-2 ml-11 text-sm" />
      <DayTrips trips={dayTrips} baseName={name} onRemove={onRemoveDayTrip} className="mt-2 ml-11" />
      {townInside && (
        <div className="mt-2 ml-11 flex items-center gap-2 rounded-lg bg-amber-50 py-1 pr-1 pl-3 text-sm text-amber-950">
          <p className="min-w-0 flex-1">{regionTownNote(townInside, name)}</p>
          <button
            type="button"
            aria-label={`Remove all of ${name}`}
            disabled={isFirst && isLast}
            onClick={onRemove}
            className="h-11 shrink-0 cursor-pointer rounded-md px-3 font-semibold text-red-800 hover:bg-amber-100"
          >
            Remove
          </button>
        </div>
      )}
      {split && onReplace && (
        <div className="mt-2 ml-11">
          <RegionChoices
            picker={split}
            heading={splitNote(name)}
            chosenIds={chosenIds}
            offerAll={false}
            onChoose={onReplace}
          />
        </div>
      )}
      <div className="mt-1 flex items-center justify-between">
        <div className="flex items-center" role="group" aria-label={`Nights in ${name}`}>
          <IconButton
            label={`One night less in ${name}`}
            disabled={nights <= 1}
            onClick={() => onChangeNights(-1)}
          >
            −
          </IconButton>
          <span aria-live="polite" className="min-w-16 text-center text-sm">
            {formatNights(nights)}
          </span>
          <IconButton
            label={`One night more in ${name}`}
            disabled={nights >= MAX_TRIP_NIGHTS}
            onClick={() => onChangeNights(1)}
          >
            +
          </IconButton>
        </div>
        <div className="flex items-center">
          <IconButton
            label={`Move ${name} up`}
            disabled={isFirst}
            onClick={() => onMove(-1)}
          >
            ↑
          </IconButton>
          <IconButton
            label={`Move ${name} down`}
            disabled={isLast}
            onClick={() => onMove(1)}
          >
            ↓
          </IconButton>
          <button
            type="button"
            aria-label={`Remove ${name}`}
            // A trip needs at least one stop.
            disabled={isFirst && isLast}
            onClick={onRemove}
            className="-mr-2 h-11 cursor-pointer px-2 text-sm text-red-800 disabled:cursor-not-allowed disabled:text-muted/60"
          >
            Remove
          </button>
        </div>
      </div>
      {/* A region still to be split has no things to do of its own: its towns do. */}
      {!split && (
        <a
            href={klookLink(name, klook).href}
            target="_blank"
            rel={KLOOK_REL}
            className="mt-1 flex min-h-11 items-center gap-2 text-sm"
          >
            <span className="brand-link">
              Things to do in {klook?.linkName ?? name} on Klook
              <span className="sr-only"> (opens in a new tab)</span>
            </span>
            <AffiliateTag />
          </a>
      )}
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="group grid size-11 cursor-pointer place-items-center disabled:cursor-not-allowed"
    >
      <span className="grid size-8 place-items-center rounded-full border border-muted text-lg leading-none group-hover:bg-section group-disabled:border-line group-disabled:bg-white group-disabled:text-muted/60">
        {children}
      </span>
    </button>
  );
}
