"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { destinations } from "@/lib/destinations";
import { formatNights } from "@/lib/format";
import {
  buildStops,
  checkTripDates,
  localToday,
  MAX_TRIP_NIGHTS,
} from "@/lib/trip-logic";
import { parseTripParams, serializeTrip } from "@/lib/trip-url";
import type { PlannedTrip } from "@/lib/types";
import { DestinationOption } from "./DestinationOption";

const DATE_ERRORS = {
  "invalid-date": "Choose your arrive and leave dates.",
  "arrive-in-past": "Your arrive date must be today or later.",
  "leave-not-after-arrive": "Your leave date must be after your arrive date.",
  "too-long": `Trips can be up to ${MAX_TRIP_NIGHTS} nights.`,
};

export function IslandPicker() {
  const params = useSearchParams();
  const trip = parseTripParams(params);
  const unreadable = !trip && (params.has("notice") || params.has("stops"));

  return (
    <>
      {unreadable && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
        >
          We couldn’t read that trip link. Choose your dates and islands to
          start again.
        </p>
      )}
      {/* Keyed so that a different trip in the URL always refills the form. */}
      <PickerForm key={params.toString()} trip={trip} />
    </>
  );
}

function PickerForm({ trip }: { trip: PlannedTrip | null }) {
  const router = useRouter();
  const [arrive, setArrive] = useState(trip?.startDate ?? "");
  const [leave, setLeave] = useState(trip?.endDate ?? "");
  const [selected, setSelected] = useState<string[]>(
    () => trip?.stops.map((s) => s.destinationId) ?? [],
  );

  const today = localToday();
  const range = checkTripDates(arrive, leave, today);
  const built = range.ok
    ? buildStops(trip?.stops ?? [], selected, range.nights)
    : null;

  let problem: string | null = null;
  if (!range.ok) problem = DATE_ERRORS[range.error];
  else if (selected.length === 0) problem = "Select at least one island.";
  else if (!built?.ok)
    problem = `${selected.length} islands need at least ${formatNights(selected.length)}. Remove an island or add more days.`;

  function toggle(id: string) {
    setSelected((ids) =>
      ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id],
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (problem || !built?.ok) return;
    const { stops } = built;
    router.push(
      `/trip?${serializeTrip({ startDate: arrive, endDate: leave, stops })}`,
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      <div className="mt-6 grid grid-cols-2 gap-3">
        <DateField
          label="Arrive"
          value={arrive}
          min={today}
          onChange={setArrive}
        />
        <DateField label="Leave" value={leave} onChange={setLeave} />
      </div>

      <p aria-live="polite" className="mt-6 font-semibold">
        {selected.length} selected ·{" "}
        {range.ok ? formatNights(range.nights) : "– nights"}
      </p>
      <fieldset className="mt-2 mb-6 grid gap-2">
        <legend className="sr-only">Islands</legend>
        {destinations.map((d) => (
          <DestinationOption
            key={d.id}
            destination={d}
            checked={selected.includes(d.id)}
            onToggle={() => toggle(d.id)}
          />
        ))}
      </fieldset>

      <div className="sticky bottom-0 -mx-4 mt-auto border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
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
          className="mt-2 text-sm text-slate-700 empty:hidden"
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
        className="mt-1 block h-12 w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 text-base font-normal"
      />
    </label>
  );
}
