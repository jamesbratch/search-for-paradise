"use client";

import { type KeyboardEvent, useEffect, useId, useState } from "react";
import type { RegionPicker } from "@/lib/place-index";
import { MIN_QUERY_LENGTH } from "@/lib/place-search";
import { pickerQuestion } from "@/lib/regions";
import { looksLikeSentence, MAX_TEXT, offersIdeas } from "@/lib/suggest/describe";
import type { CountryEntry } from "@/lib/suggest/countries";
import { dayTripFrom } from "@/lib/day-trips";
import type { DayTrip, Place } from "@/lib/types";
import { adviceText } from "./AdviceWarning";
import { CoverageLabel, placeSubtitle } from "./CoverageLabel";
import { RegionChoices } from "./RegionChoices";

const DEBOUNCE_MS = 150;

type FoundDayTrip = { trip: DayTrip; base: Place };

type SearchResult = {
  query: string;
  countries: CountryEntry[];
  places: Place[];
  /** For places that are regions: where to stay instead. */
  pickers: RegionPicker[];
  dayTrips: FoundDayTrip[];
  failed: boolean;
};

/** The offer of ideas for a description, then countries, which lead to AI suggestions, then places to add, then day trips. */
type Option =
  | { type: "ideas"; text: string }
  | { type: "country"; country: CountryEntry }
  | { type: "place"; place: Place }
  | ({ type: "day-trip" } & FoundDayTrip);

/** Latest results for the query. Earlier ones stay until the next arrive. */
function usePlaceResults(query: string): SearchResult | null {
  const [result, setResult] = useState<SearchResult | null>(null);
  const searchable = query.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/places?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error(`Search failed: ${response.status}`);
        const { countries, places, pickers, dayTrips } = await response.json();
        setResult({ query, countries, places, pickers: pickers ?? [], dayTrips: dayTrips ?? [], failed: false });
      } catch {
        if (controller.signal.aborted) return;
        setResult({ query, countries: [], places: [], pickers: [], dayTrips: [], failed: true });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchable]);

  return searchable ? result : null;
}

/**
 * A combobox: focus stays in the input while the arrow keys move through results.
 * Results push the page down rather than floating, so they stay scrollable above
 * a phone's keyboard, and they stay open when that keyboard is dismissed.
 */
export function PlaceSearch({
  chosenIds,
  chosenDayTripIds,
  onChoose,
  onChooseDayTrip,
  onChooseCountry,
  ideasFor,
  onDescribe,
}: {
  chosenIds: string[];
  chosenDayTripIds: string[];
  /** With the place it is from, which becomes a stop if it isn't one. */
  onChooseDayTrip: (trip: DayTrip, base: Place) => void;
  onChoose: (place: Place) => void;
  onChooseCountry: (country: CountryEntry) => void;
  /** The description whose ideas are open: the list stays shut for it. */
  ideasFor: string | null;
  onDescribe: (text: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  /** A region chosen from the results: its towns are offered instead. */
  const [picking, setPicking] = useState<RegionPicker | null>(null);
  const query = text.trim();
  const sentence = looksLikeSentence(query);
  // A description isn't a place's name, and stays out of web addresses.
  const result = usePlaceResults(sentence ? "" : query);
  const matches = result && !result.failed && result.query === query ? result.countries.length + result.places.length + result.dayTrips.length : null;
  const pickerOf = (place: Place) => result?.pickers.find((p) => p.place.id === place.id);
  // While a region's towns are offered, the results step aside.
  const options: Option[] = picking || query === ideasFor
    ? []
    : [
        ...(offersIdeas(query, matches) ? [{ type: "ideas" as const, text: query }] : []),
        ...(result?.countries ?? []).map((country) => ({
          type: "country" as const,
          country,
        })),
        ...(result?.places ?? []).map((place) => ({
          type: "place" as const,
          place,
        })),
        ...(result?.dayTrips ?? []).map((found) => ({ type: "day-trip" as const, ...found })),
      ];
  const optionId = (index: number) => `${id}-option-${index}`;

  function updateText(value: string) {
    setText(value);
    setActiveIndex(-1);
    setPicking(null);
  }

  function choose(option: Option) {
    if (option.type === "ideas") {
      setActiveIndex(-1);
      return onDescribe(option.text);
    }
    if (option.type === "country") return onChooseCountry(option.country);
    if (option.type === "day-trip") {
      if (chosenDayTripIds.includes(option.trip.id)) return;
      onChooseDayTrip(option.trip, option.base);
      return updateText("");
    }
    const picker = pickerOf(option.place);
    if (picker) return setPicking(picker);
    if (chosenIds.includes(option.place.id)) return;
    onChoose(option.place);
    updateText("");
  }

  function chooseFromRegion(place: Place) {
    if (chosenIds.includes(place.id)) return;
    onChoose(place);
    updateText("");
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length) {
      event.preventDefault();
      const from = activeIndex === -1 && step === -1 ? 0 : activeIndex;
      setActiveIndex((from + step + options.length) % options.length);
    } else if (event.key === "Enter") {
      // Never submit the whole form from the search box.
      event.preventDefault();
      const option = options[activeIndex] ?? (sentence ? options[0] : undefined);
      if (option) choose(option);
    } else if (event.key === "Escape") {
      updateText("");
    }
  }

  let message = "";
  if (result?.failed) message = "Search isn’t working right now. Try again.";
  else if (result && !options.length && !picking && query !== ideasFor)
    message = `No places found for “${result.query}”.`;

  return (
    <div>
      <label htmlFor={`${id}-input`} className="sr-only">
        Where in Southeast Asia?
      </label>
      <input
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={
          activeIndex >= 0 ? optionId(activeIndex) : undefined
        }
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="Search a place, or describe your trip"
        maxLength={MAX_TEXT}
        value={text}
        onChange={({ target }) => {
          // On phones, to the top of the screen: results need the room above the keyboard.
          if (!text && window.matchMedia("(max-width: 767px)").matches) target.scrollIntoView({ block: "start", behavior: "smooth" });
          updateText(target.value);
        }}
        onKeyDown={handleKeyDown}
        className="block h-14 scroll-mt-3 w-full rounded-lg border-2 border-brand bg-white px-4 text-base placeholder:text-muted"
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Places"
        className="mt-1 divide-y divide-line rounded-lg border border-line empty:hidden"
      >
        {options.map((option, index) => {
          const common = {
            id: optionId(index),
            // Keep focus, and a phone's keyboard, in the input.
            onMouseDown: (event: { preventDefault: () => void }) =>
              event.preventDefault(),
            onClick: () => choose(option),
            className:
              "flex min-h-14 cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-section aria-disabled:cursor-default aria-disabled:text-muted aria-selected:bg-accent-soft",
          } as const;
          if (option.type === "ideas") {
            return (
              <li key="ideas" role="option" aria-selected={index === activeIndex} {...common}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-heading break-words">
                    <span aria-hidden="true">✨ </span>Get ideas: “{option.text}”
                  </span>
                  <span className="block text-sm text-body">
                    Your words go to Cloudflare’s AI. Leave out personal details.
                  </span>
                </span>
              </li>
            );
          }
          if (option.type === "country") {
            const { country } = option;
            return (
              <li key={country.countryCode} role="option" aria-selected={index === activeIndex} {...common}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-heading">
                    Get suggestions for {country.name}
                  </span>
                  <span className="block text-sm text-body">
                    Routes for your dates and interests
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-sm font-medium text-heading">
                  AI suggestions
                </span>
              </li>
            );
          }
          if (option.type === "day-trip") {
            const { trip, base } = option;
            const added = chosenDayTripIds.includes(trip.id);
            return (
              <li key={trip.id} role="option" aria-selected={index === activeIndex} {...common} aria-disabled={added}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-heading">
                    {trip.name}
                    {added && <span className="font-normal"> (added)</span>}
                  </span>
                  <span className="block text-sm text-body">
                    {base.country} · {dayTripFrom(base.name)}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-sm font-medium text-heading">Day trip</span>
              </li>
            );
          }
          const { place } = option;
          const added = chosenIds.includes(place.id);
          const picker = pickerOf(place);
          return (
            <li key={place.id} role="option" aria-selected={index === activeIndex} {...common} aria-disabled={added}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-heading">
                  {place.name}
                  {added && <span className="font-normal"> (added)</span>}
                </span>
                <span className="block text-sm text-body">
                  {picker
                    ? `${place.country} · ${picker.kind}: choose where to stay`
                    : placeSubtitle(place)}
                </span>
                {/* The link to GOV.UK is on the place once it is added: a result is one button. */}
                {place.advice && (
                  <span className="block text-sm font-medium text-red-800">
                    <span aria-hidden="true">⚠ </span>
                    {adviceText(place.advice)}
                  </span>
                )}
              </span>
              {picker ? (
                <span aria-hidden="true" className="shrink-0 text-lg text-brand">›</span>
              ) : (
                <CoverageLabel place={place} />
              )}
            </li>
          );
        })}
      </ul>
      {picking && (
        <div className="mt-2">
          <RegionChoices
            picker={picking}
            heading={pickerQuestion(picking.place.name, picking.kind)}
            chosenIds={chosenIds}
            onChoose={chooseFromRegion}
            onCancel={() => setPicking(null)}
          />
        </div>
      )}
      <p role="status" className="mt-1 text-sm text-body">
        {message}
        {options.length > 0 && (
          <span className="sr-only">
            {options.length} {options.length === 1 ? "result" : "results"}
          </span>
        )}
      </p>
    </div>
  );
}
