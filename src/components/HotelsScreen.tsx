"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  agodaCityIdOf,
  buildAgodaCityLink,
  buildAgodaLink,
} from "@/lib/agoda-link";
import { formatDates, formatOccupancy } from "@/lib/format";
import {
  filterHotels,
  type HotelFilters,
  NO_FILTERS,
} from "@/lib/hotel-filters";
import {
  HOTEL_SORTS,
  type HotelSort,
  hotelsToCompare,
  needsPrices,
  sortHotels,
  sortNote,
} from "@/lib/hotel-sort";
import { stopDates } from "@/lib/trip-logic";
import { baseHotelsPath, hotelsPath, serializeTrip } from "@/lib/trip-url";
import type { Hotel, Place, PlannedTrip } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { AdviceWarning } from "./AdviceWarning";
import { HotelCard } from "./HotelCard";
import { HotelFilterChips } from "./HotelFilterChips";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import { useHotelPrices } from "./use-hotel-prices";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const HotelMap = dynamic(() => import("./HotelMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-body">Loading map…</p>,
});

const PAGE_SIZE = 20;
const NO_PRICES = new Map();

type HotelList = { status: "loading" | "failed" | "ready"; hotels: Hotel[] };

const NO_HOTELS: HotelList = { status: "ready", hotels: [] };

/** `none`: we know there are none, so nothing is asked for. */
function useHotels(placeId: string, none: boolean): HotelList & { retry: () => void } {
  const [list, setList] = useState<HotelList>(none ? NO_HOTELS : { status: "loading", hotels: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (none) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/hotels?place=${placeId}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Hotels failed: ${response.status}`);
        const hotels = (await response.json())?.hotels;
        if (!Array.isArray(hotels)) throw new Error("Hotels failed: no list");
        setList({ status: "ready", hotels });
      } catch {
        if (controller.signal.aborted) return;
        setList({ status: "failed", hotels: [] });
      }
    }
    load();
    return () => controller.abort();
  }, [placeId, none, attempt]);

  return {
    ...list,
    retry() {
      setList({ status: "loading", hotels: [] });
      setAttempt((n) => n + 1);
    },
  };
}

export function HotelsScreen({
  trip,
  stopNumber,
  kept = "",
  place,
  baseFor,
  cid,
}: {
  trip: PlannedTrip;
  /** Counted from 1. */
  stopNumber: number;
  /** keptParams' text, for the links back to the trip. */
  kept?: string;
  /** Whose hotels: the stop, or the nearest base when the stop has none. */
  place: Place;
  /** The stop's name, when `place` is its base. */
  baseFor?: string;
  cid: string;
}) {
  const base = place.kind === "area" ? place.noHotels : undefined;
  const { status, hotels, retry: retryHotels } = useHotels(place.id, base !== undefined);
  const [filters, setFilters] = useState<HotelFilters>(NO_FILTERS);
  const [sort, setSort] = useState<HotelSort>("reviewed");
  const [shownCount, setShownCount] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** On wider screens this scrolls, not the list: the footer is at its end. */
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollToStart = () => [listRef, panelRef].forEach((box) => box.current?.scrollTo({ top: 0, left: 0 }));

  const matching = useMemo(
    () => filterHotels(hotels, filters),
    [hotels, filters],
  );
  // A hotel picked on the map may be further down the list: it is brought to the front.
  const selected = matching.find((h) => h.agodaHotelId === selectedId);

  const { adults, currency } = trip;
  const { checkIn, checkOut } = stopDates(trip.startDate, trip.stops)[
    stopNumber - 1
  ];
  const today = useToday();
  const bookable = today !== null && checkIn >= today;
  const stay = bookable ? { checkIn, checkOut } : null;
  const noHotels = status === "ready" && !hotels.length;
  // For dates that have passed there are no prices: "Highest rated" is then by score alone.
  const byPrice = needsPrices(sort) || (sort === "rated" && bookable);
  // Sorting by price needs every price first: only then does the list move, once.
  const compared = byPrice ? hotelsToCompare(matching, sort) : matching;
  const wanted = byPrice
    ? compared
    : sortHotels(matching, sort, NO_PRICES).slice(0, shownCount);
  const { prices, retry: retryPrices } = useHotelPrices(
    (selected ? [selected, ...wanted] : wanted).map((h) => h.agodaHotelId),
    bookable ? { checkIn, checkOut, adults, currency } : null,
  );
  const answered = compared.filter((h) => prices.has(h.agodaHotelId)).length;
  const comparing = byPrice && answered < compared.length;
  const sorted = useMemo(
    () => (comparing ? compared : sortHotels(compared, sort, prices)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `compared` changes with `matching`, `sort` and `byPrice`
    [comparing, matching, sort, byPrice, prices],
  );
  const shown = sorted.slice(0, shownCount);
  const cards =
    selected && !shown.includes(selected) ? [selected, ...shown] : shown;
  const pricesFailed = cards.some((h) => {
    const price = prices.get(h.agodaHotelId);
    return price && "failed" in price;
  });

  useEffect(() => {
    if (selectedId === null) return;
    listRef.current
      ?.querySelector(`[data-hotel-id="${selectedId}"]`)
      ?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
  }, [selectedId]);

  function toStart() {
    setShownCount(PAGE_SIZE);
    scrollToStart();
  }

  function changeFilters(next: HotelFilters) {
    setFilters(next);
    toStart();
  }

  // The list has just been put in order: its start is what was asked for.
  useEffect(() => {
    if (!comparing) scrollToStart();
  }, [comparing]);

  let message = "";
  if (status === "loading") message = "Loading hotels…";
  else if (!matching.length) message = "No hotels match these filters.";

  return (
    <>
    {/* The map takes the room left on the screen, but never less than 11rem: a small phone's page scrolls instead. */}
    <main className="grid min-h-dvh shrink-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(11rem,1fr)_auto_auto] md:h-dvh md:grid-cols-[400px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)_auto]">
      <header className="border-b border-line px-4 pb-2 md:border-r">
        <SiteHeader small />
        <div className="flex h-11 items-center justify-between">
          <Link
            href={`/trip?${serializeTrip(trip)}${kept}`}
            prefetch={false}
            className="-ml-2 flex h-11 items-center px-2 font-medium text-brand"
          >
            <span aria-hidden="true">‹&nbsp;</span>Trip
          </Link>
          <StopLinks trip={trip} stopNumber={stopNumber} kept={kept} />
        </div>
        <h1 className="text-lg leading-tight font-semibold">
          Hotels in {place.name}
        </h1>
        <p className="text-sm text-body">
          {formatDates(checkIn, checkOut)} ·{" "}
          {noHotels
            ? formatOccupancy(adults)
            : `Prices for ${formatOccupancy(adults)}`}
          {place.kind === "area" && " · approximate area"}
        </p>
        {baseFor && <p className="text-sm text-body">The nearest base for {baseFor}</p>}
        <AdviceWarning place={place} className="mt-1" />
        {today !== null && !bookable && (
          <p className="mt-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-950">
            These dates have started or passed, so there are no live prices.
          </p>
        )}
        {!noHotels && (
          <HotelFilterChips filters={filters} onChange={changeFilters}>
            <SortSelect
              sort={sort}
              canCompare={bookable}
              onChange={(next) => {
                setSort(next);
                toStart();
              }}
            />
          </HotelFilterChips>
        )}
        {byPrice && matching.length > 0 && (
          <p role="status" className="text-xs text-body">
            {comparing
              ? `Checking Agoda’s prices: ${answered} of ${compared.length}…`
              : sortNote(sort, matching.length)}
          </p>
        )}
        {pricesFailed && !comparing && (
          <p role="alert" className="mt-1 flex items-center justify-between gap-2 rounded bg-amber-100 pl-2 text-xs text-amber-950">
            Agoda’s live prices aren’t loading right now.
            <button
              type="button"
              onClick={retryPrices}
              className="h-11 shrink-0 cursor-pointer px-3 font-semibold underline"
            >
              Try again
            </button>
          </p>
        )}
      </header>

      <div className="relative isolate min-h-0 bg-section md:col-start-2 md:row-span-3 md:row-start-1">
        <HotelMap
          place={place}
          hotels={hotels}
          matching={matching}
          selectedId={selected ? selectedId : null}
          onSelect={setSelectedId}
        />
      </div>

      {/* As tall as a row of cards from the start, so that the map does not shrink
          after it has been fitted to the hotels. */}
      <div ref={panelRef} className="relative min-h-52 border-t border-line md:col-start-1 md:row-start-2 md:flex md:min-h-0 md:flex-col md:overflow-y-auto md:border-t-0 md:border-r">
        {base ? (
          <div className="p-4">
            <p className="font-semibold">No hotels listed here. Nearest base: {base.base.name}</p>
            {base.camping && (
              <p className="mt-1 text-sm text-body">
                People do stay overnight here, camping or in homestays. We don’t list those: check what’s open before you go.
              </p>
            )}
            <Link
              href={baseHotelsPath(trip, stopNumber, base.base.id, kept)}
              prefetch={false}
              className="mt-3 flex h-11 items-center justify-center rounded-lg bg-brand px-3 text-sm font-semibold text-white hover:bg-brand-dark md:max-w-xs"
            >
              See hotels in {base.base.name}
            </Link>
          </div>
        ) : noHotels || status === "failed" ? (
          <div className="p-4" role={noHotels ? undefined : "alert"}>
            <p className="font-semibold">
              {noHotels
                ? "We don’t list hotels here yet"
                : "Hotels aren’t loading right now"}
            </p>
            <p className="mt-1 text-sm text-body">
              {noHotels
                ? `Agoda may still have places to stay in ${place.name} for your dates.`
                : `Try again, or look for places to stay in ${place.name} on Agoda.`}
            </p>
            {!noHotels && (
              <button
                type="button"
                onClick={retryHotels}
                className="mt-3 h-11 w-full cursor-pointer rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-dark md:max-w-xs"
              >
                Try again
              </button>
            )}
            <a
              href={buildAgodaCityLink({
                cid,
                cityId: agodaCityIdOf(place),
                currency,
                adults,
                stay,
              })}
              target="_blank"
              rel="sponsored noopener noreferrer"
              className="mt-3 flex h-11 items-center justify-center rounded-lg border border-brand text-sm font-semibold text-brand hover:bg-brand-soft md:max-w-xs"
            >
              Search hotels on Agoda
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        ) : message ? (
          <p role="status" className="p-4 text-body">
            {message}
          </p>
        ) : (
          // "relative" keeps the cards' screen-reader text from widening the page.
          <ul
            ref={listRef}
            aria-label={`Hotels: ${HOTEL_SORTS[sort].toLowerCase()} first`}
            className="relative flex snap-x gap-3 overflow-x-auto px-4 py-3 md:flex-col md:overflow-x-visible"
          >
            {cards.map((hotel) => (
              <HotelCard
                key={hotel.agodaHotelId}
                hotel={hotel}
                selected={hotel.agodaHotelId === selectedId}
                nights={trip.stops[stopNumber - 1].nights}
                price={
                  today === null || bookable
                    ? prices.get(hotel.agodaHotelId)
                    : { hotelId: hotel.agodaHotelId, unavailable: true }
                }
                fallbackLink={buildAgodaLink({
                  cid,
                  hotelId: hotel.agodaHotelId,
                  currency,
                  adults,
                  stay,
                })}
              />
            ))}
            {sorted.length > shownCount && (
              <li className="shrink-0 self-center">
                <button
                  type="button"
                  onClick={() => setShownCount((n) => n + PAGE_SIZE)}
                  className="h-11 cursor-pointer rounded-lg border border-brand px-4 text-sm font-semibold text-brand hover:bg-brand-soft"
                >
                  Show more
                </button>
              </li>
            )}
          </ul>
        )}
        <SiteFooter className="mt-auto max-md:hidden" />
      </div>

      <p data-price-note="" className="border-t border-line px-4 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] text-xs text-body md:border-r">
        {base ? null : noHotels
          ? "Affiliate link"
          : "Prices from Agoda for your dates · Affiliate links"}
      </p>
    </main>
    {/* Phones: below the map and the cards, which fill the screen. */}
    <SiteFooter className="md:hidden" />
    </>
  );
}

function SortSelect({
  sort,
  canCompare,
  onChange,
}: {
  sort: HotelSort;
  /** False without live prices, for dates that have passed. */
  canCompare: boolean;
  onChange: (sort: HotelSort) => void;
}) {
  return (
    <label className="flex h-11 shrink-0 items-center gap-1.5 text-sm">
      Sort
      <select
        value={sort}
        onChange={(event) => onChange(event.target.value as HotelSort)}
        // 16px on phones: iOS zooms in on anything smaller.
        className="h-9 cursor-pointer rounded-full border border-muted bg-white px-2 text-base md:text-sm"
      >
        {(Object.keys(HOTEL_SORTS) as HotelSort[]).map((key) => (
          <option key={key} value={key} disabled={needsPrices(key) && !canCompare}>
            {HOTEL_SORTS[key]}
          </option>
        ))}
      </select>
    </label>
  );
}

function StopLinks({
  trip,
  stopNumber,
  kept,
}: {
  trip: PlannedTrip;
  stopNumber: number;
  kept: string;
}) {
  const count = trip.stops.length;
  const linkClass =
    "grid size-11 place-items-center text-xl font-medium text-brand";
  return (
    <nav aria-label="Stops" className="-mr-2 flex items-center text-sm">
      {stopNumber > 1 && (
        <Link
          href={hotelsPath(trip, stopNumber - 1, kept)}
          prefetch={false}
          aria-label="Hotels for the previous stop"
          className={linkClass}
        >
          ‹
        </Link>
      )}
      <span className="px-1 text-body">
        Stop {stopNumber} of {count}
      </span>
      {stopNumber < count ? (
        <Link
          href={hotelsPath(trip, stopNumber + 1, kept)}
          prefetch={false}
          aria-label="Hotels for the next stop"
          className={linkClass}
        >
          ›
        </Link>
      ) : (
        <span className="w-2" />
      )}
    </nav>
  );
}
