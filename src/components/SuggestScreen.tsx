"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { formatDates, formatNights } from "@/lib/format";
import { CURRENCIES } from "@/lib/schemas";
import {
  parseSuggestParams,
  routeTripPath,
  type SuggestState,
  suggestPath,
} from "@/lib/suggest/links";
import {
  INTERESTS,
  type Interest,
  MAX_INTERESTS,
  MAX_TRIP_NIGHTS,
  MIN_SUGGEST_NIGHTS,
  PACES,
  type Pace,
} from "@/lib/suggest/options";
import type { SuggestedRoute } from "@/lib/suggest/service";
import { checkTripDates } from "@/lib/trip-logic";
import { pickerQuestion } from "@/lib/regions";
import type { Currency, Place } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { CoverageLabel } from "./CoverageLabel";
import { ADULT_OPTIONS, DateField, SelectField } from "./FormFields";
import { RegionChoices } from "./RegionChoices";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const RouteMap = dynamic(() => import("./RouteMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-slate-600">Loading map…</p>,
});

type Values = { arrive: string; leave: string; adults: number; currency: Currency };

const DATE_ERRORS = {
  "invalid-date": "Choose your arrive and leave dates.",
  "arrive-in-past": "Your arrive date must be today or later.",
  "leave-not-after-arrive": "Your leave date must be after your arrive date.",
  "too-long": `Trips can be up to ${MAX_TRIP_NIGHTS} nights.`,
};

type ErrorKind = "busy" | "failed" | "no-options" | "too-few-places";

const BUSY = "Suggestions are busy right now. Try again shortly, or pick places yourself.";
const ERRORS: Record<ErrorKind, string> = {
  busy: BUSY,
  failed: "Suggestions aren’t working right now. Try again, or pick places yourself.",
  "no-options":
    "We couldn’t put together routes for these choices. Try other interests, or pick places yourself.",
  "too-few-places": "We don’t know enough places here to suggest routes yet. Pick places yourself.",
};
const ERROR_BY_STATUS: Record<number, ErrorKind> = {
  429: "busy",
  502: "no-options",
  422: "too-few-places",
};

type Results = {
  key: string;
  generatedBy: string;
  options: SuggestedRoute[];
  values: Values;
};

/** What stops a request; null when the choices are complete. */
function problemWith(
  state: Pick<SuggestState, "arrive" | "leave" | "interests">,
  today: string,
): string | null {
  const range = checkTripDates(state.arrive, state.leave, today);
  if (!range.ok) return DATE_ERRORS[range.error];
  if (range.nights < MIN_SUGGEST_NIGHTS)
    return `Suggestions need at least ${formatNights(MIN_SUGGEST_NIGHTS)}.`;
  if (!state.interests.length) return "Choose at least one interest.";
  return null;
}

/**
 * Every choice lives in the URL, and "view=routes" means routes were asked for.
 * So a refresh, or Back from the trip, asks again, and the server's cache answers
 * without another AI call.
 */
export function SuggestScreen({
  countryName,
  canSuggest,
  initial,
}: {
  countryName: string;
  canSuggest: boolean;
  initial: SuggestState;
}) {
  const today = useToday();
  const searchParams = useSearchParams();
  const url = useMemo(
    () => parseSuggestParams(new URLSearchParams(searchParams.toString())) ?? initial,
    [searchParams, initial],
  );
  const { countryCode } = initial;
  const [values, setValues] = useState<Values>(initial);
  const [interests, setInterests] = useState<Interest[]>(initial.interests);
  const [pace, setPace] = useState<Pace>(initial.pace);
  const [error, setError] = useState<ErrorKind | null>(
    canSuggest ? null : "too-few-places",
  );
  const [results, setResults] = useState<Results | null>(null);
  /** True when this page added the routes entry to history, so Back returns to the form. */
  const [pushedRoutes, setPushedRoutes] = useState(false);

  const set = (change: Partial<Values>) => setValues((v) => ({ ...v, ...change }));
  const problem = problemWith({ ...values, interests }, today ?? "");

  // The request the URL asks for, once today's date is known on this device.
  const request =
    url.showRoutes && canSuggest && today !== null && !problemWith(url, today)
      ? {
          countryCode,
          startDate: url.arrive,
          endDate: url.leave,
          interests: url.interests,
          pace: url.pace,
        }
      : null;
  // Only these go to the server: nothing about the traveller.
  const requestKey = request ? JSON.stringify(request) : null;
  const shown = results && results.key === requestKey ? results : null;
  const loading = requestKey !== null && !shown && !error;

  useEffect(() => {
    if (!requestKey || results?.key === requestKey) return;
    const controller = new AbortController();
    const values = { arrive: url.arrive, leave: url.leave, adults: url.adults, currency: url.currency };
    const formPath = suggestPath(countryCode, values, { interests: url.interests, pace: url.pace });
    async function load() {
      try {
        const response = await fetch("/api/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: requestKey,
          signal: controller.signal,
        });
        if (!response.ok) {
          setError(ERROR_BY_STATUS[response.status] ?? "failed");
          window.history.replaceState(null, "", formPath);
          return;
        }
        const { generatedBy, options } = await response.json();
        setResults({ key: requestKey!, generatedBy, options, values });
      } catch {
        if (controller.signal.aborted) return;
        setError("failed");
        window.history.replaceState(null, "", formPath);
      }
    }
    load();
    return () => controller.abort();
  }, [requestKey, results?.key, countryCode, url]);

  // A routes link that cannot be requested (e.g. dates now past) shows the form instead.
  useEffect(() => {
    if (url.showRoutes && today !== null && !requestKey && canSuggest) {
      window.history.replaceState(
        null,
        "",
        suggestPath(countryCode, url, { interests: url.interests, pace: url.pace }),
      );
    }
  }, [url, today, requestKey, canSuggest, countryCode]);

  function toggleInterest(interest: Interest) {
    setInterests((list) =>
      list.includes(interest)
        ? list.filter((i) => i !== interest)
        : list.length < MAX_INTERESTS
          ? [...list, interest]
          : list,
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (problem || loading || !canSuggest) return;
    setError(null);
    const choices = { interests, pace };
    // The form entry keeps these choices, so Back from the routes returns to them.
    window.history.replaceState(null, "", suggestPath(countryCode, values, choices));
    window.history.pushState(
      null,
      "",
      suggestPath(countryCode, values, { ...choices, showRoutes: true }),
    );
    setPushedRoutes(true);
  }

  function backToForm() {
    if (pushedRoutes) {
      setPushedRoutes(false);
      window.history.back();
    } else {
      // Opened straight on the routes (a refresh or a link): Back returns to them.
      window.history.pushState(
        null,
        "",
        suggestPath(countryCode, url, { interests: url.interests, pace: url.pace }),
      );
    }
  }

  if (shown) {
    return (
      <SuggestResults countryName={countryName} results={shown} onBack={backToForm} />
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-2">
      <Link
        href="/"
        className="-ml-2 flex h-11 w-fit items-center px-2 font-medium text-teal-800"
      >
        <span aria-hidden="true">‹&nbsp;</span>Search
      </Link>
      <h1 className="text-2xl font-semibold">Route ideas for {countryName}</h1>
      <p className="mt-1 text-sm text-slate-600">
        AI suggestions from places on our list. You can change everything after.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2">
          <DateField
            label="Arrive"
            value={values.arrive}
            min={today ?? undefined}
            onChange={(arrive) => set({ arrive })}
          />
          <DateField label="Leave" value={values.leave} onChange={(leave) => set({ leave })} />
          <SelectField
            label="Adults"
            value={String(values.adults)}
            options={ADULT_OPTIONS}
            onChange={(adults) => set({ adults: Number(adults) })}
          />
          <SelectField
            label="Currency"
            value={values.currency}
            options={CURRENCIES}
            onChange={(currency) => set({ currency: currency as Currency })}
          />
        </div>

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">
            Interests{" "}
            <span className="font-normal text-slate-600">
              (up to {MAX_INTERESTS}; {interests.length} chosen)
            </span>
          </legend>
          <div className="mt-1 flex flex-wrap gap-x-2">
            {(Object.keys(INTERESTS) as Interest[]).map((interest) => {
              const on = interests.includes(interest);
              return (
                <button
                  key={interest}
                  type="button"
                  aria-pressed={on}
                  disabled={!on && interests.length >= MAX_INTERESTS}
                  onClick={() => toggleInterest(interest)}
                  className="group flex h-11 cursor-pointer items-center disabled:cursor-not-allowed"
                >
                  <span className="rounded-full border border-slate-400 px-3 py-1.5 text-sm whitespace-nowrap group-hover:bg-slate-100 group-disabled:border-slate-200 group-disabled:text-slate-400 group-aria-pressed:border-teal-700 group-aria-pressed:bg-teal-700 group-aria-pressed:text-white">
                    {INTERESTS[interest]}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-3 mb-3">
          <legend className="text-sm font-medium">Pace</legend>
          <div className="mt-1 grid grid-cols-3 overflow-hidden rounded-lg border border-slate-400">
            {(Object.keys(PACES) as Pace[]).map((key) => (
              <label
                key={key}
                className="flex min-h-11 cursor-pointer flex-col items-center justify-center border-l border-slate-400 px-1 text-center text-sm first:border-l-0 has-checked:bg-teal-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-[-4px] has-focus-visible:outline-teal-700"
              >
                <input
                  type="radio"
                  name="pace"
                  value={key}
                  checked={pace === key}
                  onChange={() => setPace(key)}
                  className="sr-only"
                />
                <span className="font-medium">{PACES[key].label}</span>
                {PACES[key].hint && <span className="text-xs">({PACES[key].hint})</span>}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="sticky bottom-0 -mx-4 mt-auto border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p role="alert" className="mb-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
              {ERRORS[error]}{" "}
              <Link href="/" className="font-semibold underline">
                Back to search
              </Link>
            </p>
          )}
          <button
            type="submit"
            disabled={problem !== null || loading || !canSuggest}
            aria-describedby="suggest-problem"
            className="h-12 w-full cursor-pointer rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
          >
            {loading ? "Suggesting routes…" : "Suggest routes"}
          </button>
          <p
            id="suggest-problem"
            aria-live="polite"
            className="mt-1 text-sm text-slate-700 empty:hidden"
          >
            {loading ? "This usually takes a few seconds." : canSuggest ? problem : null}
          </p>
        </div>
      </form>
    </main>
  );
}

function SuggestResults({
  countryName,
  results,
  onBack,
}: {
  countryName: string;
  results: Results;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState(0);
  const { values, options, generatedBy } = results;
  const nights = options[0].stops.reduce((sum, s) => sum + s.nights, 0);

  return (
    <main className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_14rem_minmax(0,1fr)] md:grid-cols-[440px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]">
      <header className="border-b border-slate-200 px-4 pb-3 md:border-r">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 flex h-11 cursor-pointer items-center px-2 font-medium text-teal-800"
        >
          <span aria-hidden="true">‹&nbsp;</span>Change answers
        </button>
        <h1 className="text-lg leading-tight font-semibold">
          Route ideas for {countryName}
        </h1>
        <p className="text-sm text-slate-600">
          {formatDates(values.arrive, values.leave)} · {formatNights(nights)}
        </p>
        <p className="mt-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-950">
          <strong>AI suggestions</strong> · generated by {generatedBy}. Places are
          from our list; check transport and weather before booking.
        </p>
      </header>

      <div className="relative isolate min-h-0 bg-slate-100 md:col-start-2 md:row-span-2 md:row-start-1">
        <RouteMap
          stops={options[selected].stops.map((s) => s.place)}
          coveredHeight={0}
          showNames
        />
      </div>

      <ol
        aria-label="Route options"
        className="min-h-0 space-y-3 overflow-y-auto border-t border-slate-200 p-4 md:col-start-1 md:row-start-2 md:border-t-0 md:border-r"
      >
        {options.map((option, index) => (
          <OptionCard
            key={index}
            number={index + 1}
            option={option}
            selected={index === selected}
            onSelect={() => setSelected(index)}
            values={values}
          />
        ))}
      </ol>
    </main>
  );
}

function OptionCard({
  number,
  option,
  selected,
  onSelect,
  values,
}: {
  number: number;
  option: SuggestedRoute;
  selected: boolean;
  onSelect: () => void;
  values: Values;
}) {
  /** Towns picked for stops the AI gave as a region ("Palawan"), by region id. */
  const [picked, setPicked] = useState<Record<string, Place>>({});
  const stops = option.stops.map((stop) => ({ ...stop, place: picked[stop.place.id] ?? stop.place }));
  // A region left unpicked still opens: the trip screen asks again.
  const tripHref = routeTripPath(
    stops.map((s) => ({ placeId: s.place.id, nights: s.nights })),
    values,
  );
  return (
    // Tapping anywhere on the card previews it; the button does the same for keyboards.
    <li
      onClick={onSelect}
      aria-current={selected}
      className="cursor-pointer rounded-lg border border-slate-300 p-3 aria-current:border-teal-700 aria-current:ring-2 aria-current:ring-teal-700"
    >
      <p className="text-xs font-medium text-slate-600">Option {number}</p>
      <h2 className="font-semibold">{option.title}</h2>
      {option.summary && <p className="mt-0.5 text-sm text-slate-700">{option.summary}</p>}

      <ol className="mt-2 space-y-2">
        {stops.map((stop, i) => (
          <li key={option.stops[i].place.id} className="flex gap-2">
            <span
              aria-hidden="true"
              className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-teal-700 text-xs font-semibold text-white"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium">{stop.place.name}</span>
                <span className="text-sm text-slate-600">{formatNights(stop.nights)}</span>
                <CoverageLabel place={stop.place} />
              </div>
              {stop.reason && <p className="text-sm text-slate-700">{stop.reason}</p>}
              {stop.picker && !picked[stop.picker.place.id] && (
                <div className="mt-1">
                  <RegionChoices
                    picker={stop.picker}
                    heading={pickerQuestion(stop.picker.place.name, stop.picker.kind)}
                    chosenIds={stops.map((s) => s.place.id)}
                    offerAll={false}
                    onChoose={(place) =>
                      setPicked((all) => ({ ...all, [stop.picker!.place.id]: place }))
                    }
                  />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {option.seasonNote && (
        <div className="mt-2 rounded bg-sky-50 px-2 py-1.5 text-sm text-sky-950">
          <p className="text-xs font-semibold">
            AI suggestion: check the weather for your dates
          </p>
          <p>{option.seasonNote}</p>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="h-11 cursor-pointer rounded-lg border border-teal-700 text-sm font-semibold text-teal-800 hover:bg-teal-50 aria-pressed:bg-teal-50"
        >
          {selected ? "Shown on map" : "Show on map"}
        </button>
        <Link
          href={tripHref}
          prefetch={false}
          onClick={(event) => event.stopPropagation()}
          className="flex h-11 items-center justify-center rounded-lg bg-teal-700 text-sm font-semibold text-white hover:bg-teal-800"
        >
          Use this route
        </Link>
      </div>
    </li>
  );
}
