"use client";

import { arrayMove } from "@dnd-kit/sortable";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { count } from "@/lib/counts/client";
import { dayTripsFor } from "@/lib/day-trips";
import { formatNights } from "@/lib/format";
import { buildStops, checkTripDates, MAX_TRIP_NIGHTS, replaceStop } from "@/lib/trip-logic";
import { CURRENCIES } from "@/lib/schemas";
import { suggestPath } from "@/lib/suggest/links";
import type { RegionPicker } from "@/lib/place-index";
import type { Suggestions } from "@/lib/suggest-places";
import {
  DEFAULT_ADULTS,
  DEFAULT_CURRENCY,
  serializeTrip,
} from "@/lib/trip-url";
import type { CountryCode, Currency, DayTrip, Place, PlannedTrip } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { ChosenPlaces } from "./ChosenPlaces";
import { ADULT_OPTIONS, DateField, SelectField } from "./FormFields";
import { PlaceSearch } from "./PlaceSearch";
import { SiteFooter } from "./SiteFooter";
import { TripIdeas } from "./TripIdeas";
import { useFullScreen } from "./use-full-screen";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const RouteMap = dynamic(() => import("./RouteMap"), { ssr: false });

export const HOME_TITLE = "Plan an island-hopping route in Southeast Asia";

const DATE_ERRORS = {
  "invalid-date": "Choose your arrive and leave dates.",
  "arrive-in-past": "Your arrive date must be today or later.",
  "leave-not-after-arrive": "Your leave date must be after your arrive date.",
  "too-long": `Trips can be up to ${MAX_TRIP_NIGHTS} nights.`,
};

/**
 * The home page: the form, and the map that shows what is chosen in it. Both add places. It starts
 * with the search and the map's popular places; the rest comes with the first place.
 */
export function PlacePicker({
  header,
  trip,
  kept = "",
  tripPlaces,
  splits = {},
  initialSuggestions,
  popular,
  ideaCountries,
}: {
  header?: ReactNode;
  trip: PlannedTrip | null;
  /** keptParams' text: a saved trip stays that trip after "Edit". */
  kept?: string;
  tripPlaces: Place[];
  /** Those that are regions since split up, with the towns to choose from. */
  splits?: Record<string, RegionPicker>;
  /** The chips for tripPlaces, worked out on the server. */
  initialSuggestions: Suggestions;
  /** The chips for an empty list. */
  popular: Suggestions;
  /** The countries the route-ideas screen can help with. */
  ideaCountries: { code: CountryCode; name: string }[];
}) {
  const router = useRouter();
  const today = useToday();
  const [arrive, setArrive] = useState(trip?.startDate ?? "");
  const [leave, setLeave] = useState(trip?.endDate ?? "");
  const [chosen, setChosen] = useState(tripPlaces);
  /** The trip's stops, for their nights: a town chosen for a split region takes its nights. */
  const [previous, setPrevious] = useState(trip?.stops ?? []);
  const [adults, setAdults] = useState(trip?.adults ?? DEFAULT_ADULTS);
  const [currency, setCurrency] = useState(trip?.currency ?? DEFAULT_CURRENCY);
  /** The trip described in words whose ideas are shown. Never put in the URL. */
  const [ideasFor, setIdeasFor] = useState<string | null>(null);
  const chosenIds = chosen.map((p) => p.id);
  const [dayTripIds, setDayTripIds] = useState(trip?.dayTripIds ?? []);
  // Those of a place taken out again go with it.
  const dayTrips = useMemo(() => dayTripsFor(dayTripIds, chosen.map((p) => p.id)), [dayTripIds, chosen]);
  const suggestions = useSuggestions(
    chosenIds,
    tripPlaces.map((p) => p.id).join(","),
    initialSuggestions,
    popular,
  );

  const fullScreen = useFullScreen();
  const popularOnMap = useMemo(() => popular.places.map(({ place }) => place), [popular]);
  const nearby = useMemo(() => suggestions.places.map(({ place }) => place), [suggestions]);
  const addFromMap = useCallback(
    (id: string) => {
      const place = [...popularOnMap, ...nearby].find((p) => p.id === id);
      if (!place) return;
      count("place-added");
      setChosen((places) => (places.some((p) => p.id === id) ? places : [...places, place]));
    },
    [popularOnMap, nearby],
  );

  const range = checkTripDates(arrive, leave, today ?? "");
  const built = range.ok
    ? buildStops(previous, chosenIds, range.nights)
    : null;

  let problem: string | null = null;
  if (!range.ok) problem = DATE_ERRORS[range.error];
  else if (chosen.length === 0) problem = "Add at least one place.";
  else if (!built?.ok)
    problem = `${chosen.length} places need at least ${formatNights(chosen.length)}. Remove a place or add more days.`;

  function addPlace(place: Place) {
    if (!chosenIds.includes(place.id)) count("place-added");
    setChosen((places) =>
      places.some((p) => p.id === place.id) ? places : [...places, place],
    );
  }

  function addDayTrip(dayTrip: DayTrip, base: Place) {
    addPlace(base);
    setDayTripIds([...dayTrips.map((d) => d.id), dayTrip.id]);
  }

  function replacePlace(id: string, town: Place) {
    setPrevious((stops) => replaceStop(stops, id, town.id));
    setChosen((places) =>
      places.some((p) => p.id === town.id)
        ? places.filter((p) => p.id !== id)
        : places.map((p) => (p.id === id ? town : p)),
    );
  }

  const routeIdeasPath = (country: CountryCode) =>
    suggestPath(country, {
      arrive: range.ok ? arrive : "",
      leave: range.ok ? leave : "",
      adults,
      currency,
    });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (problem || !built?.ok) return;
    const { stops } = built;
    // After "Edit" it is the same trip.
    if (!trip) count("trip-created");
    router.push(
      `/trip?${serializeTrip({
        startDate: arrive,
        endDate: leave,
        stops,
        adults,
        currency,
        dayTripIds,
      })}${kept}`,
    );
  }

  return (
    <>
      <div inert={fullScreen.isOpen} className="px-4 py-1.5 md:border-r md:border-line">
        {header}
      </div>
      <div inert={fullScreen.isOpen} className="relative row-start-3 flex min-w-0 flex-col md:row-start-2 md:overflow-y-auto md:border-r md:border-line">
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col px-4 pt-4">
          <h1 className="mb-3 text-xl leading-tight font-bold text-balance">{HOME_TITLE}</h1>
          <PlaceSearch
            chosenIds={chosenIds}
            chosenDayTripIds={dayTrips.map((d) => d.id)}
            onChoose={addPlace}
            onChooseDayTrip={addDayTrip}
            onChooseCountry={(country) => router.push(routeIdeasPath(country.countryCode))}
            ideasFor={ideasFor}
            onDescribe={setIdeasFor}
          />
          {ideasFor !== null && (
            <TripIdeas key={ideasFor} text={ideasFor} chosenIds={chosenIds} onAdd={addPlace} onClose={() => setIdeasFor(null)} />
          )}

          {/* There from the start, so that the first place is announced too. */}
          <p role="status" className="sr-only">
            {chosen.length > 0 && `${chosen.length} ${chosen.length === 1 ? "place" : "places"} in your trip`}
          </p>
          {chosen.length === 0 ? (
            <>
              <p className="text-sm text-body">Or tap a popular place on the map.</p>
              <h2 className="mt-8 text-base font-semibold">Not sure where to go?</h2>
              <p id="ideas-for" className="mt-1 text-sm text-body">Get route ideas for</p>
              <ul aria-labelledby="ideas-for" className="mt-2 mb-6 grid grid-cols-2 gap-2">
                {ideaCountries.map(({ code, name }) => (
                  <li key={code}>
                    <Link
                      href={routeIdeasPath(code)}
                      prefetch={false}
                      className="flex h-11 items-center justify-center rounded-lg border border-brand bg-white px-3 text-sm font-semibold text-brand hover:bg-brand-soft"
                    >
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {suggestions.heading === "Near your places" && suggestions.places.length > 0 && (
                <>
                  <h2 className="mt-3 text-base font-semibold">{suggestions.heading}</h2>
                  {/* One scrolling row on phones, so the form below stays in sight.
                      "relative" keeps its screen-reader text from widening the page. */}
                  <ul className="relative -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 md:flex-wrap">
                    {suggestions.places.map(({ place, km }) => {
                      const added = chosenIds.includes(place.id);
                      return (
                        <li key={place.id} className="shrink-0">
                          <button
                            type="button"
                            disabled={added}
                            onClick={() => addPlace(place)}
                            className="h-11 cursor-pointer rounded-full border border-brand px-4 text-sm font-medium text-brand hover:bg-brand-soft disabled:cursor-default disabled:border-brand disabled:bg-pink disabled:text-heading"
                          >
                            <span aria-hidden="true">{added ? "✓ " : "+ "}</span>
                            {place.name}
                            {km !== null && (
                              <span className="font-normal text-body">
                                {" "}
                                · {kmFormat.format(km)} km
                                <span className="sr-only"> away</span>
                              </span>
                            )}
                            {added && <span className="sr-only"> (added)</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              <div className="mt-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <h2 className="text-xl font-bold">Your places</h2>
                  <p className="text-sm text-body">
                    {chosen.length} selected ·{" "}
                    {range.ok ? formatNights(range.nights) : "– nights"}
                  </p>
                </div>
                <ChosenPlaces
                  places={chosen}
                  splits={splits}
                  dayTrips={dayTrips}
                  onRemoveDayTrip={(id) => setDayTripIds((ids) => ids.filter((d) => d !== id))}
                  onReplace={replacePlace}
                  onRemove={(id) =>
                    setChosen((places) => places.filter((p) => p.id !== id))
                  }
                  onMove={(id, toIndex) =>
                    setChosen((places) => {
                      const from = places.findIndex((p) => p.id === id);
                      return from === -1 ? places : arrayMove(places, from, toIndex);
                    })
                  }
                />
              </div>

              <div className="mt-5 mb-5 grid grid-cols-2 gap-x-3 gap-y-2">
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
                  options={ADULT_OPTIONS}
                  onChange={(value) => setAdults(Number(value))}
                />
                <SelectField
                  label="Currency"
                  value={currency}
                  options={CURRENCIES}
                  onChange={(value) => setCurrency(value as Currency)}
                />
              </div>

              <div className="sticky bottom-0 -mx-4 mt-auto border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="submit"
                  disabled={problem !== null}
                  aria-describedby="build-problem"
                  className="h-12 w-full cursor-pointer rounded-lg bg-brand text-base font-bold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-line disabled:text-body"
                >
                  Build my route
                </button>
                <p
                  id="build-problem"
                  aria-live="polite"
                  className="mt-1 text-sm text-body empty:hidden"
                >
                  {problem}
                </p>
              </div>
            </>
          )}
        </form>
        <SiteFooter />
      </div>
      <div className="relative row-start-2 h-[40svh] md:col-start-2 md:row-span-2 md:row-start-1 md:h-auto">
        {/* The same map either way, so only one is ever open. */}
        <div
          {...(fullScreen.isOpen && { role: "dialog", "aria-modal": true, "aria-label": "Map of places" })}
          className={`isolate bg-section ${fullScreen.isOpen ? "fixed inset-0 z-50" : "absolute inset-0"}`}
        >
          <RouteMap
            stops={chosen}
            popular={popularOnMap}
            suggestions={nearby}
            dayTrips={dayTrips}
            onAdd={addFromMap}
            coveredHeight={0}
            showNames
            fullScreen={fullScreen}
          />
        </div>
      </div>
    </>
  );
}

const kmFormat = new Intl.NumberFormat("en-GB");

/**
 * The chips for the chosen places: the server's first answer, the popular ones for
 * an empty list, else fetched. The last chips stay while new ones load.
 */
function useSuggestions(
  chosenIds: string[],
  initialKey: string,
  initial: Suggestions,
  popular: Suggestions,
): Suggestions {
  const key = chosenIds.join(",");
  const [fetched, setFetched] = useState<{ key: string; value: Suggestions } | null>(null);
  const known = key === initialKey ? initial : key === "" ? popular : null;

  useEffect(() => {
    if (known) return;
    const controller = new AbortController();
    fetch(`/api/places/nearby?near=${encodeURIComponent(key)}`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Suggestions>) : null))
      .then((value) => value && setFetched({ key, value }))
      .catch(() => {});
    return () => controller.abort();
  }, [key, known]);

  if (known) return known;
  return fetched?.value ?? initial;
}
