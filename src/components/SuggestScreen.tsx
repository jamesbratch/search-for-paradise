"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { TROPICAL } from "@/lib/map-style";
import { SiteHeader } from "@/components/SiteHeader";
import { count } from "@/lib/counts/client";
import { formatDates, formatNights } from "@/lib/format";
import { CURRENCIES } from "@/lib/schemas";
import { errorIn, RESTING, type SuggestError } from "@/lib/suggest/errors";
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
  MAX_REFRESHES,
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
import { FindingIdeas } from "./FindingIdeas";
import { ADULT_OPTIONS, DateField, SelectField } from "./FormFields";
import { RegionChoices } from "./RegionChoices";

// MapLibre needs the browser (WebGL, workers), so the maps are never server-rendered.
const MiniRouteMap = dynamic(() => import("./MiniRouteMap"), {
  ssr: false,
  loading: () => <p className="p-3 text-sm text-body">Loading map…</p>,
});

type Values = { arrive: string; leave: string; adults: number; currency: Currency };

const DATE_ERRORS = {
  "invalid-date": "Choose your arrive and leave dates.",
  "arrive-in-past": "Your arrive date must be today or later.",
  "leave-not-after-arrive": "Your leave date must be after your arrive date.",
  "too-long": `Trips can be up to ${MAX_TRIP_NIGHTS} nights.`,
};

const BUSY = "Suggestions are busy right now. Try again shortly, or pick places yourself.";
/** "Try again" only where that can help. */
export const ERRORS: Record<SuggestError, string> = {
  busy: BUSY,
  failed: "Suggestions aren’t working right now. Try again, or pick places yourself.",
  resting: RESTING,
  unavailable: "Suggestions aren’t available at the moment. Pick places yourself.",
  "no-options":
    "We couldn’t put together routes for these choices. Try other interests, or pick places yourself.",
  "too-few-places": "We don’t know enough places here to suggest routes yet. Pick places yourself.",
};

/** Under "Here's a route from our list.": why there are no AI ideas, and whether to try again. */
export const WHY_OURS: Record<SuggestError, string> = {
  busy: "AI ideas are busy right now — try again for more.",
  failed: "AI ideas are busy right now — try again for more.",
  resting: "AI ideas are resting until tomorrow — try again after midnight UTC for more.",
  unavailable: "AI ideas aren’t available at the moment.",
  "no-options": "The AI had no ideas we could use this time — try again for more.",
  "too-few-places": "",
};

/** `generatedBy` null: a route of our own, and `because` is why the AI gave none. */
type Answer = { generatedBy: string | null; because?: SuggestError; options: SuggestedRoute[] };
type Results = Answer & {
  key: string;
  values: Values;
};

const askForRoutes = (body: string, signal?: AbortSignal) =>
  fetch("/api/suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal });

/** The request body sent for "Show different ideas", or null once the visit's refreshes are used. */
export function refreshRequest(
  request: object,
  refreshesUsed: number,
  shown: SuggestedRoute[][],
): (Record<string, unknown> & { refresh: number; avoid: string[][] }) | null {
  if (refreshesUsed >= MAX_REFRESHES) return null;
  return {
    ...request,
    refresh: refreshesUsed + 1,
    avoid: shown.flat().map((option) => option.stops.map((s) => s.place.id)),
  };
}

const REFRESH_ERRORS: Record<SuggestError, string> = {
  busy: "Suggestions are busy right now. Try again shortly.",
  failed: "Couldn’t get new ideas right now. Try again shortly.",
  resting: RESTING,
  unavailable: "New ideas aren’t available at the moment.",
  "no-options": "No new ideas this time. Try again, or change your answers.",
  "too-few-places": ERRORS["too-few-places"],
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
  const [error, setError] = useState<SuggestError | null>(
    canSuggest ? null : "too-few-places",
  );
  const [results, setResults] = useState<Results | null>(null);
  /** "Show different ideas" so far in this visit, and every set shown, to avoid repeats. */
  const [refreshesUsed, setRefreshesUsed] = useState(0);
  const [shownSets, setShownSets] = useState<SuggestedRoute[][]>([]);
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
        const response = await askForRoutes(requestKey!, controller.signal);
        if (!response.ok) {
          const kind = await errorIn(response);
          if (controller.signal.aborted) return;
          setError(kind);
          window.history.replaceState(null, "", formPath);
          return;
        }
        const answer: Answer = await response.json();
        if (controller.signal.aborted) return;
        setResults({ ...answer, key: requestKey!, values });
        setShownSets([answer.options]);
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
    // A route of our own is only shown until the AI answers: ask again.
    if (results?.generatedBy === null) setResults(null);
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

  async function showDifferentIdeas(): Promise<SuggestError | null> {
    const body = request && shown ? refreshRequest(request, refreshesUsed, shownSets) : null;
    if (!body || !shown) return null;
    try {
      const response = await askForRoutes(JSON.stringify(body));
      if (!response.ok) return await errorIn(response);
      const answer: Answer = await response.json();
      setRefreshesUsed(body.refresh);
      setShownSets((sets) => [...sets, answer.options]);
      setResults({ ...shown, ...answer });
      return null;
    } catch {
      return "failed";
    }
  }

  /** From a route of our own: the same question again. Uses none of the visit's refreshes. */
  async function askAiAgain(): Promise<SuggestError | null> {
    if (!shown) return null;
    try {
      const response = await askForRoutes(shown.key);
      if (!response.ok) return await errorIn(response);
      const answer: Answer = await response.json();
      if (answer.generatedBy === null) return answer.because ?? "failed";
      setResults({ ...shown, ...answer, because: undefined });
      setShownSets([answer.options]);
      return null;
    } catch {
      return "failed";
    }
  }

  if (shown) {
    return (
      <SuggestResults
        countryName={countryName}
        results={shown}
        onBack={backToForm}
        refreshesLeft={MAX_REFRESHES - refreshesUsed}
        onRefresh={shown.generatedBy === null ? askAiAgain : showDifferentIdeas}
      />
    );
  }

  return (
    <>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-2">
        <SiteHeader />
        <Link
          href="/"
          className="-ml-2 flex h-11 w-fit items-center px-2 font-medium text-brand"
        >
          <span aria-hidden="true">‹&nbsp;</span>Search
        </Link>
        <h1 className="text-2xl font-semibold">Route ideas for {countryName}</h1>
        <p className="mt-1 text-sm text-body">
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
              <span className="font-normal text-body">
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
                    <span className="rounded-full border border-muted px-3 py-1.5 text-sm whitespace-nowrap group-hover:bg-section group-disabled:border-line group-disabled:text-muted/60 group-aria-pressed:border-brand group-aria-pressed:bg-pink group-aria-pressed:text-heading">
                      {INTERESTS[interest]}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="mt-3 mb-3">
            <legend className="text-sm font-medium">Pace</legend>
            <div className="mt-1 grid grid-cols-3 overflow-hidden rounded-lg border border-muted">
              {(Object.keys(PACES) as Pace[]).map((key) => (
                <label
                  key={key}
                  className="flex min-h-11 cursor-pointer flex-col items-center justify-center border-l border-muted px-1 text-center text-sm first:border-l-0 has-checked:bg-pink has-checked:text-heading has-focus-visible:outline-2 has-focus-visible:outline-offset-[-4px] has-focus-visible:outline-brand"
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

          <div className="sticky bottom-0 -mx-4 mt-auto border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {error && (
              <p
                role={error === "resting" ? "status" : "alert"}
                className={`mb-2 rounded-lg p-3 text-sm ${error === "resting" ? "bg-brand-soft text-heading" : "bg-amber-100 text-amber-950"}`}
              >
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
              className="h-12 w-full cursor-pointer rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-line disabled:text-body"
            >
              {loading ? "Suggesting routes…" : "Suggest routes"}
            </button>
            <p
              id="suggest-problem"
              aria-live="polite"
              className="mt-1 text-sm text-body empty:hidden"
            >
              {loading ? <FindingIdeas first="This usually takes about 10 seconds." /> : canSuggest ? problem : null}
            </p>
          </div>
        </form>
      </main>
      <SiteFooter />
    </>
  );
}

export function SuggestResults({
  countryName,
  results,
  onBack,
  refreshesLeft,
  onRefresh,
}: {
  countryName: string;
  results: Results;
  onBack: () => void;
  refreshesLeft: number;
  /** Resolves with an error, or null once the new ideas are shown. */
  onRefresh: () => Promise<SuggestError | null>;
}) {
  const { values, options, generatedBy, because = "failed" } = results;
  /** Ours, not the AI's: the button then asks the AI again. */
  const ours = generatedBy === null;
  const nights = options[0].stops.reduce((sum, s) => sum + s.nights, 0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<SuggestError | null>(null);

  async function refresh() {
    setRefreshing(true);
    setRefreshError(null);
    const error = await onRefresh();
    setRefreshError(error);
    setRefreshing(false);
  }

  return (
    <>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-8">
        <header className="pt-2 pb-3">
          <SiteHeader />
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 flex h-11 cursor-pointer items-center px-2 font-medium text-brand"
          >
            <span aria-hidden="true">‹&nbsp;</span>Change answers
          </button>
          <h1 className="text-lg leading-tight font-semibold md:text-2xl">
            Route ideas for {countryName}
          </h1>
          <p className="text-sm text-body">
            {formatDates(values.arrive, values.leave)} · {formatNights(nights)}
          </p>
          {ours ? (
            <p role="status" className="mt-2 rounded-lg bg-brand-soft px-3 py-2 text-sm text-heading">
              <strong>Here’s a route from our list.</strong> {WHY_OURS[because]} Check transport and
              weather before booking.
            </p>
          ) : (
            <p className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-xs text-heading">
              <strong>AI suggestions</strong> · generated by {generatedBy}. Places are
              from our list; check transport and weather before booking.
            </p>
          )}
        </header>

        <ol
          aria-label="Route options"
          aria-busy={refreshing}
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          {options.map((option) => (
            <OptionCard
              key={`${results.key}:${option.stops.map((s) => s.place.id).join(",")}`}
              option={option}
              values={values}
              ours={ours}
            />
          ))}
        </ol>

        <div className="mt-4 flex flex-col items-center gap-1 text-center">
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing || (!ours && refreshesLeft <= 0)}
            className="h-11 w-full cursor-pointer rounded-lg border border-brand px-4 text-sm font-semibold text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:border-line disabled:text-muted md:w-auto"
          >
            {ours
              ? refreshing ? "Asking for AI ideas…" : "Try AI ideas again"
              : refreshing ? "Finding different ideas…" : "Show different ideas"}
          </button>
          <p aria-live="polite" className="w-full max-w-60 text-xs text-body">
            {refreshing ? (
              <FindingIdeas first="This usually takes about 10 seconds." />
            ) : refreshError
              ? REFRESH_ERRORS[refreshError]
              : ours ? null
              : refreshesLeft > 0
                ? `${refreshesLeft} more ${refreshesLeft === 1 ? "set" : "sets"} of ideas this visit`
                : "That’s all the new ideas for this visit."}
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** "3 stops · 14 nights" */
export const routeFacts = (option: SuggestedRoute) =>
  `${option.stops.length} stops · ${formatNights(option.stops.reduce((sum, s) => sum + s.nights, 0))}`;

/** `ours`: a route from our own list, so nothing on it is called an AI suggestion. */
export function OptionCard({ option, values, ours = false }: { option: SuggestedRoute; values: Values; ours?: boolean }) {
  /** Towns picked for stops the AI gave as a region ("Palawan"), by region id. */
  const [picked, setPicked] = useState<Record<string, Place>>({});
  const stops = option.stops.map((stop) => ({ ...stop, place: picked[stop.place.id] ?? stop.place }));
  const placeKey = stops.map((s) => s.place.id).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the places change only with their ids
  const places = useMemo(() => stops.map((s) => s.place), [placeKey]);
  // A region left unpicked still opens: the trip screen asks again.
  const tripHref = routeTripPath(
    stops.map((s) => ({ placeId: s.place.id, nights: s.nights })),
    values,
  );
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-line bg-white">
      <div className="relative h-40" style={{ background: TROPICAL.water }}>
        <MiniRouteMap stops={places} />
      </div>
      <div className="flex flex-1 flex-col p-3">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg leading-snug font-semibold">{option.title}</h2>
          <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${ours ? "bg-brand-soft text-heading" : "bg-accent-soft text-heading"}`}>
            {ours ? "From our list" : "AI suggestion"}
          </span>
        </div>
        <p className="text-sm text-body">{routeFacts(option)}</p>
        {option.chips.length > 0 && (
          <ul aria-label="Themes" className="mt-1.5 flex flex-wrap gap-1.5">
            {option.chips.map((chip) => (
              <li key={chip} className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-950 ring-1 ring-amber-200">
                {chip}
              </li>
            ))}
          </ul>
        )}
        {option.summary && (
          <p className="mt-2 text-sm text-heading">
            <span className="font-semibold">Why this fits: </span>
            {option.summary}
          </p>
        )}

        <ol aria-label="Stops" className="mt-2 space-y-1">
          {stops.map((stop, i) => (
            <li key={option.stops[i].place.id} className="flex gap-2 text-sm">
              <span
                aria-hidden="true"
                className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-pink text-[11px] font-bold text-heading"
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                {stop.travel && <p className="text-xs text-body">{stop.travel}</p>}
                <span className="font-medium">{stop.place.name}</span>{" "}
                <span className="text-body">{formatNights(stop.nights)}</span>{" "}
                <CoverageLabel place={stop.place} />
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

        <div className="mt-auto pt-3">
          <Link
            href={tripHref}
            prefetch={false}
            onClick={() => count("trip-created")}
            className="flex h-11 items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Use this route
          </Link>
        </div>
      </div>
    </li>
  );
}
