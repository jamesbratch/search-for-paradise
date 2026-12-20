"use client";

import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { MIN_QUERY_LENGTH } from "@/lib/place-search";
import type { Place } from "@/lib/types";
import { CoverageLabel, placeSubtitle } from "./CoverageLabel";

const DEBOUNCE_MS = 150;

type SearchResult = { query: string; places: Place[]; failed: boolean };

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
        const { places } = await response.json();
        setResult({ query, places, failed: false });
      } catch {
        if (controller.signal.aborted) return;
        setResult({ query, places: [], failed: true });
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
  onChoose,
}: {
  chosenIds: string[];
  onChoose: (place: Place) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const result = usePlaceResults(text.trim());
  const places = result?.places ?? [];
  const optionId = (index: number) => `${id}-option-${index}`;

  function updateText(value: string) {
    setText(value);
    setActiveIndex(-1);
  }

  function choose(place: Place) {
    if (chosenIds.includes(place.id)) return;
    onChoose(place);
    updateText("");
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && places.length) {
      event.preventDefault();
      const from = activeIndex === -1 && step === -1 ? 0 : activeIndex;
      setActiveIndex((from + step + places.length) % places.length);
    } else if (event.key === "Enter") {
      // Never submit the whole form from the search box.
      event.preventDefault();
      if (places[activeIndex]) choose(places[activeIndex]);
    } else if (event.key === "Escape") {
      updateText("");
    }
  }

  let message = "";
  if (result?.failed) message = "Search isn’t working right now. Try again.";
  else if (result && !places.length)
    message = `No places found for “${result.query}”.`;

  return (
    <div className="mt-5">
      <label htmlFor={`${id}-input`} className="text-sm font-medium">
        Search a place in Southeast Asia
      </label>
      <input
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={places.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={
          activeIndex >= 0 ? optionId(activeIndex) : undefined
        }
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="e.g. Ubud, Hoi An, Koh Tao"
        value={text}
        onChange={(event) => updateText(event.target.value)}
        onKeyDown={handleKeyDown}
        className="mt-1 block h-12 w-full rounded-lg border border-slate-400 bg-white px-3 text-base"
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Places"
        className="mt-1 divide-y divide-slate-200 rounded-lg border border-slate-300 empty:hidden"
      >
        {places.map((place, index) => {
          const added = chosenIds.includes(place.id);
          return (
            <li
              key={place.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === activeIndex}
              aria-disabled={added}
              // Keep focus, and a phone's keyboard, in the input.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(place)}
              className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-slate-100 aria-disabled:cursor-default aria-disabled:text-slate-500 aria-selected:bg-teal-100"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {place.name}
                  {added && <span className="font-normal"> (added)</span>}
                </span>
                <span className="block text-sm text-slate-600">
                  {placeSubtitle(place)}
                </span>
              </span>
              <CoverageLabel place={place} />
            </li>
          );
        })}
      </ul>
      <p role="status" className="mt-1 text-sm text-slate-700">
        {message}
        {places.length > 0 && (
          <span className="sr-only">
            {places.length} {places.length === 1 ? "result" : "results"}
          </span>
        )}
      </p>
    </div>
  );
}
