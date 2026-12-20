"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { fullGuidePlaces } from "@/lib/destinations";
import { formatNights } from "@/lib/format";
import { buildStops, checkTripDates, MAX_TRIP_NIGHTS } from "@/lib/trip-logic";
import { CURRENCIES, MAX_ADULTS } from "@/lib/schemas";
import {
  DEFAULT_ADULTS,
  DEFAULT_CURRENCY,
  serializeTrip,
} from "@/lib/trip-url";
import type { Currency, Place, PlannedTrip } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { ChosenPlaces } from "./ChosenPlaces";
import { PlaceSearch } from "./PlaceSearch";

const DATE_ERRORS = {
  "invalid-date": "Choose your arrive and leave dates.",
  "arrive-in-past": "Your arrive date must be today or later.",
  "leave-not-after-arrive": "Your leave date must be after your arrive date.",
  "too-long": `Trips can be up to ${MAX_TRIP_NIGHTS} nights.`,
};

const FIELD_CLASS =
  "mt-0.5 block h-11 w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 text-base font-normal";

export function PlacePicker({
  trip,
  tripPlaces,
}: {
  trip: PlannedTrip | null;
  tripPlaces: Place[];
}) {
  const router = useRouter();
  const today = useToday();
  const [arrive, setArrive] = useState(trip?.startDate ?? "");
  const [leave, setLeave] = useState(trip?.endDate ?? "");
  const [chosen, setChosen] = useState(tripPlaces);
  const [adults, setAdults] = useState(trip?.adults ?? DEFAULT_ADULTS);
  const [currency, setCurrency] = useState(trip?.currency ?? DEFAULT_CURRENCY);
  const chosenIds = chosen.map((p) => p.id);

  const range = checkTripDates(arrive, leave, today ?? "");
  const built = range.ok
    ? buildStops(trip?.stops ?? [], chosenIds, range.nights)
    : null;

  let problem: string | null = null;
  if (!range.ok) problem = DATE_ERRORS[range.error];
  else if (chosen.length === 0) problem = "Add at least one place.";
  else if (!built?.ok)
    problem = `${chosen.length} places need at least ${formatNights(chosen.length)}. Remove a place or add more days.`;

  function addPlace(place: Place) {
    setChosen((places) =>
      places.some((p) => p.id === place.id) ? places : [...places, place],
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (problem || !built?.ok) return;
    const { stops } = built;
    router.push(
      `/trip?${serializeTrip({
        startDate: arrive,
        endDate: leave,
        stops,
        adults,
        currency,
      })}`,
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      <PlaceSearch chosenIds={chosenIds} onChoose={addPlace} />

      <div className="mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 className="font-semibold">Your places</h2>
          <p aria-live="polite" className="text-sm text-slate-700">
            {chosen.length} selected ·{" "}
            {range.ok ? formatNights(range.nights) : "– nights"}
          </p>
        </div>
        <ChosenPlaces
          places={chosen}
          onRemove={(id) =>
            setChosen((places) => places.filter((p) => p.id !== id))
          }
        />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2">
        <DateField
          label="Arrive"
          value={arrive}
          min={today ?? undefined}
          onChange={setArrive}
        />
        <DateField label="Leave" value={leave} onChange={setLeave} />
        <SelectField
          label="Adults"
          value={String(adults)}
          options={Array.from({ length: MAX_ADULTS }, (_, i) => String(i + 1))}
          onChange={(value) => setAdults(Number(value))}
        />
        <SelectField
          label="Currency"
          value={currency}
          options={CURRENCIES}
          onChange={(value) => setCurrency(value as Currency)}
        />
      </div>

      <h2 className="mt-4 text-sm font-medium">Popular in Thailand</h2>
      {/* One scrolling row on phones, so it stays clear of the button below.
          "relative" keeps its screen-reader text from widening the page. */}
      <ul className="relative -mx-4 mt-1 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 md:flex-wrap">
        {fullGuidePlaces.map((place) => {
          const added = chosenIds.includes(place.id);
          return (
            <li key={place.id} className="shrink-0">
              <button
                type="button"
                disabled={added}
                onClick={() => addPlace(place)}
                className="h-11 cursor-pointer rounded-full border border-teal-700 px-4 text-sm font-medium text-teal-800 hover:bg-teal-50 disabled:cursor-default disabled:border-teal-700 disabled:bg-teal-50 disabled:text-slate-600"
              >
                <span aria-hidden="true">{added ? "✓ " : "+ "}</span>
                {place.name}
                {added && <span className="sr-only"> (added)</span>}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 mt-auto border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="submit"
          disabled={problem !== null}
          aria-describedby="build-problem"
          className="h-12 w-full cursor-pointer rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
        >
          Build my route
        </button>
        <p
          id="build-problem"
          aria-live="polite"
          className="mt-1 text-sm text-slate-700 empty:hidden"
        >
          {problem}
        </p>
      </div>
    </form>
  );
}

function DateField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="min-w-0 text-sm font-medium">
      {label}
      <input
        type="date"
        required
        value={value}
        min={min}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="min-w-0 text-sm font-medium">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      >
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}
