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
import { stopDates } from "@/lib/trip-logic";
import { hotelsPath, serializeTrip } from "@/lib/trip-url";
import type { Hotel, Place, PlannedTrip } from "@/lib/types";
import { useToday } from "@/lib/use-today";
import { HotelCard } from "./HotelCard";
import { HotelFilterChips } from "./HotelFilterChips";
import { PrivacyLink } from "./PrivacyLink";
import { SiteHeader } from "./SiteHeader";
import { useHotelPrices } from "./use-hotel-prices";

// MapLibre needs the browser (WebGL, workers), so the map is never server-rendered.
const HotelMap = dynamic(() => import("./HotelMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-slate-600">Loading map…</p>,
});

const PAGE_SIZE = 20;

type HotelList = { status: "loading" | "failed" | "ready"; hotels: Hotel[] };

function useHotels(placeId: string): HotelList {
  const [list, setList] = useState<HotelList>({ status: "loading", hotels: [] });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/hotels?place=${placeId}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Hotels failed: ${response.status}`);
        setList({ status: "ready", hotels: (await response.json()).hotels });
      } catch {
        if (controller.signal.aborted) return;
        setList({ status: "failed", hotels: [] });
      }
    }
    load();
    return () => controller.abort();
  }, [placeId]);

  return list;
}

export function HotelsScreen({
  trip,
  stopNumber,
  kept = "",
  place,
  cid,
}: {
  trip: PlannedTrip;
  /** Counted from 1. */
  stopNumber: number;
  /** keptParams' text, for the links back to the trip. */
  kept?: string;
  place: Place;
  cid: string;
}) {
  const { status, hotels } = useHotels(place.id);
  const [filters, setFilters] = useState<HotelFilters>(NO_FILTERS);
  const [shownCount, setShownCount] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const matching = useMemo(
    () => filterHotels(hotels, filters),
    [hotels, filters],
  );
  const shown = matching.slice(0, shownCount);
  // A hotel picked on the map may be further down the list: bring it to the front.
  const selected = matching.find((h) => h.agodaHotelId === selectedId);
  const cards =
    selected && !shown.includes(selected) ? [selected, ...shown] : shown;

  const { adults, currency } = trip;
  const { checkIn, checkOut } = stopDates(trip.startDate, trip.stops)[
    stopNumber - 1
  ];
  const today = useToday();
  const bookable = today !== null && checkIn >= today;
  const stay = bookable ? { checkIn, checkOut } : null;
  const noHotels = status === "ready" && !hotels.length;
  const prices = useHotelPrices(
    cards.map((h) => h.agodaHotelId),
    bookable ? { checkIn, checkOut, adults, currency } : null,
  );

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

  function changeFilters(next: HotelFilters) {
    setFilters(next);
    setShownCount(PAGE_SIZE);
    listRef.current?.scrollTo({ top: 0, left: 0 });
  }

  let message = "";
  if (status === "loading") message = "Loading hotels…";
  else if (status === "failed")
    message = "Hotels aren’t loading right now. Go back and try again.";
  else if (!matching.length) message = "No hotels match these filters.";

  return (
    <main className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto_auto] md:grid-cols-[400px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)_auto]">
      <header className="border-b border-slate-200 px-4 pb-2 md:border-r">
        <SiteHeader small />
        <div className="flex h-11 items-center justify-between">
          <Link
            href={`/trip?${serializeTrip(trip)}${kept}`}
            prefetch={false}
            className="-ml-2 flex h-11 items-center px-2 font-medium text-teal-800"
          >
            <span aria-hidden="true">‹&nbsp;</span>Trip
          </Link>
          <StopLinks trip={trip} stopNumber={stopNumber} kept={kept} />
        </div>
        <h1 className="text-lg leading-tight font-semibold">
          Hotels in {place.name}
        </h1>
        <p className="text-sm text-slate-600">
          {formatDates(checkIn, checkOut)} ·{" "}
          {noHotels
            ? formatOccupancy(adults)
            : `Prices for ${formatOccupancy(adults)}`}
          {place.kind === "area" && " · approximate area"}
        </p>
        {place.coverage === "map-hotels" && (
          <p className="text-xs text-slate-600">
            Transport details not checked yet
          </p>
        )}
        {today !== null && !bookable && (
          <p className="mt-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-950">
            These dates have started or passed, so there are no live prices.
          </p>
        )}
        {!noHotels && (
          <HotelFilterChips filters={filters} onChange={changeFilters} />
        )}
      </header>

      <div className="relative isolate min-h-0 bg-slate-100 md:col-start-2 md:row-span-3 md:row-start-1">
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
      <div className="min-h-48 border-t border-slate-200 md:col-start-1 md:min-h-0 md:row-start-2 md:overflow-hidden md:border-t-0 md:border-r">
        {noHotels ? (
          <div className="p-4">
            <p className="font-semibold">We don’t list hotels here yet</p>
            <p className="mt-1 text-sm text-slate-600">
              Agoda may still have places to stay in {place.name} for your
              dates.
            </p>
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
              className="mt-3 flex h-11 items-center justify-center rounded-lg border border-teal-700 text-sm font-semibold text-teal-800 hover:bg-teal-50 md:max-w-xs"
            >
              Search hotels on Agoda
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        ) : message ? (
          <p role="status" className="p-4 text-slate-700">
            {message}
          </p>
        ) : (
          // "relative" keeps the cards' screen-reader text from widening the page.
          <ul
            ref={listRef}
            aria-label="Hotels, most reviewed first"
            className="relative flex snap-x gap-3 overflow-x-auto px-4 py-3 md:h-full md:flex-col md:overflow-x-hidden md:overflow-y-auto"
          >
            {cards.map((hotel) => (
              <HotelCard
                key={hotel.agodaHotelId}
                hotel={hotel}
                selected={hotel.agodaHotelId === selectedId}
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
            {matching.length > shownCount && (
              <li className="shrink-0 self-center">
                <button
                  type="button"
                  onClick={() => setShownCount((n) => n + PAGE_SIZE)}
                  className="h-11 cursor-pointer rounded-lg border border-teal-700 px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50"
                >
                  Show more
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      <footer className="border-t border-slate-200 px-4 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] text-xs text-slate-600 md:border-r">
        {noHotels
          ? "Affiliate link: we may earn a commission at no extra cost to you."
          : "Prices from Agoda for your dates. Affiliate links: we may earn a commission at no extra cost to you."}{" "}
        <PrivacyLink />
      </footer>
    </main>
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
    "grid size-11 place-items-center text-xl font-medium text-teal-800";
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
      <span className="px-1 text-slate-700">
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
