import { useId } from "react";
import { TwelveGoSearch } from "./TwelveGoSearch";
import {
  farAirportLines,
  FLIGHT_BUTTON,
  FLIGHT_CHECKING,
  FLIGHT_NO_DATA,
  FLIGHT_NO_DATA_SEARCH,
  FLIGHT_UNAVAILABLE,
  FLIGHT_UNAVAILABLE_SEARCH,
  type FlightPreview,
  flightPreviewText,
  flightSourceNote,
  replacedAirportLines,
  ticketAirportsText,
} from "@/lib/flights/preview";
import { boatNote, crossesWater } from "@/lib/islands";
import { KLOOK_DISCLOSURE as AFFILIATE_DISCLOSURE } from "@/lib/klook";
import { flightAirportsText, guideText, type Leg, withTravelDate } from "@/lib/legs";
import {
  boatsFirst,
  formatDurationRange,
  formatPriceRange,
  listsNoBoat,
  rowMode,
  type Timetable,
  timetableSummary,
} from "@/lib/timetable/types";

const kmFormat = new Intl.NumberFormat("en-GB");

export const TIMETABLE_NOTE =
  "Typical timetable from 12Go. Times and prices vary by date: check live times on 12Go.";

/** Above the transport lines: they are 12Go's typical figures, never live ones. */
export const TYPICAL_LABEL = "Typical prices from 12Go · not live";

/** Under the transport lines: 12Go's service takes no travel date, so seasonal boats may be missing. */
export const SEASONAL_BOATS_NOTE = "Seasonal boats may not appear here: check your date on 12Go.";

/** 12Go's timetable couldn't be had (blocked, timeout, error): never left unsaid. */
export const TIMETABLE_UNAVAILABLE = "Typical times unavailable right now: check 12Go for live times.";
/** While the timetable is asked for, and once that has taken a few seconds: 12Go can need 30. */
export const TIMETABLE_CHECKING = "Checking 12Go…";
export const TIMETABLE_STILL_CHECKING = "Still checking 12Go…";
/** Both ends have 12Go slugs and 12Go has no typical timetable for the leg. */
export const TIMETABLE_NONE = "No typical times for this leg on 12Go.";

/** One or both ends have no 12Go slug yet, so we can't say whether 12Go runs the leg. */
export const notMatchedText = (places: { name: string }[]) =>
  `We haven't matched ${places.map((p) => p.name).join(" and ")} to 12Go yet: search this leg below.`;

/** Why a loaded leg has no timetable. */
export type TimetableGap = "unavailable" | "none";

/**
 * A leg card's content. It sits under the previous stop, whose check-out date is
 * the travel date in its links. 12Go's timetable, once loaded, adds a summary line per
 * kind of transport and a "Typical timetable" expander.
 */
export function LegCardView({
  leg,
  timetable = null,
  gap = null,
  checking = false,
  slow = false,
  expanded = false,
  onToggle,
  today = null,
  flights = null,
  flightsChecking = false,
}: {
  leg: Leg;
  timetable?: Timetable | null;
  /** Once asked: why there is no timetable, if there isn't one. */
  gap?: TimetableGap | null;
  /** While 12Go's timetable is being asked for. */
  checking?: boolean;
  /** It has been asked for some seconds. */
  slow?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  today?: string | null;
  /** Recent flight prices from Aviasales, once loaded (flight legs only). */
  flights?: FlightPreview | null;
  /** While they are being asked for. */
  flightsChecking?: boolean;
}) {
  const panelId = useId();
  const { from, to, flight, link } = leg;
  const route = `${from.name} to ${to.name}`;
  const byBoat = crossesWater(from, to);
  const lines = timetable ? timetableSummary(timetable, byBoat) : [];
  const mayFly = flight !== null || leg.farFlight || (timetable?.routes[0]?.rows.some((r) => r.type === "flight") ?? false);
  const islandNote = timetable && listsNoBoat(timetable, byBoat) ? boatNote(from, to, mayFly) : null;
  const summary = lines.length > 0;
  // On flight legs flights lead: 12Go's status lines and search button give way to
  // one quieter line, and its route link shows only with a typical timetable.
  const isFlight = flight !== null || leg.farFlight;
  const showLink = link !== null && (!isFlight || summary);
  return (
    <>
      <p>
        {kmFormat.format(leg.km)} km · {guideText(leg)}{" "}
        <span className="text-slate-600">(rough guide)</span>
      </p>
      {isFlight && <FlightLines leg={leg} flights={flights} checking={flightsChecking} />}
      {checking && !isFlight && (
        <p role="status" className="mt-0.5 text-slate-600">
          {slow ? TIMETABLE_STILL_CHECKING : TIMETABLE_CHECKING}
        </p>
      )}
      {!isFlight && !checking && !summary && gap === "unavailable" && (
        <p role="status" className="mt-0.5 text-slate-600">
          {TIMETABLE_UNAVAILABLE}
        </p>
      )}
      {!isFlight && !checking && !summary && gap === "none" && (
        <p className="mt-0.5 text-slate-600">
          {leg.unmatched.length === 0 ? TIMETABLE_NONE : notMatchedText(leg.unmatched)}
        </p>
      )}
      {!isFlight && !checking && !summary && gap !== null && (
        <TwelveGoSearch from={from.name} to={to.name} date={leg.date} />
      )}
      {summary && (
        <>
          <p className="mt-1 text-[11px] leading-4 text-slate-600">{TYPICAL_LABEL}</p>
          <ul aria-label="Typical on 12Go">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {islandNote && <p>{islandNote}</p>}
          <p className="text-[11px] leading-4 text-slate-600">{SEASONAL_BOATS_NOTE}</p>
        </>
      )}
      {!showLink && !summary && !isFlight && <div className="h-1.5" />}
      {(showLink || summary) && (
      <div className="-mx-3 flex flex-wrap items-center justify-between">
        {showLink && link ? (
          <a
            href={link.href}
            target="_blank"
            rel="sponsored noopener noreferrer"
            data-link-source={link.source}
            className="flex h-11 items-center pr-1 pl-3 text-sm font-semibold text-teal-800 hover:underline"
          >
            {link.label}
            <span aria-hidden="true">&nbsp;↗</span>
            <span className="sr-only">: {route} (opens in a new tab)</span>
          </a>
        ) : (
          <span />
        )}
        {summary && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="flex h-11 cursor-pointer items-center pr-3 pl-1 font-semibold text-teal-800"
          >
            Typical timetable
            <span aria-hidden="true">&nbsp;{expanded ? "▴" : "▾"}</span>
          </button>
        )}
      </div>
      )}
      {isFlight && !summary && <TwelveGoSearch from={from.name} to={to.name} date={leg.date} quiet />}
      {summary && timetable && expanded && (
        <div id={panelId} className="border-t border-slate-200 pt-2 pb-1">
          <p className="rounded bg-amber-50 px-2 py-1 text-amber-950">{TIMETABLE_NOTE}</p>
          {timetable.routes.map((r, n) => (
            <div key={r.name} className="mt-2">
              <h3 className="font-semibold text-slate-900">{r.name}</h3>
              <ul className="mt-1 space-y-1.5">
                {boatsFirst(r.rows, n === 0 && byBoat).map((row, i) => (
                  <li key={i}>
                    <p className="font-medium text-slate-900">
                      <span aria-hidden="true">{rowMode(row, n === 0 && byBoat).icon} </span>
                      {[
                        rowMode(row, n === 0 && byBoat).label,
                        row.priceUsd && formatPriceRange(row.priceUsd),
                        row.durationMinutes && formatDurationRange(row.durationMinutes),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <ul>
                      {row.classes.map((c, j) => (
                        <li key={j}>
                          {c.name}
                          {c.departures.length > 0 && (
                            <span className="text-slate-600">: {c.departures.join(", ")}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              {r.link && (
                <a
                  href={withTravelDate(r.link, leg.date, today)}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  className="-mx-3 flex h-11 items-center px-3 font-semibold text-teal-800 hover:underline"
                >
                  More info / Tickets on 12Go
                  <span aria-hidden="true">&nbsp;↗</span>
                  <span className="sr-only">: {r.name} (opens in a new tab)</span>
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * A flight leg's lines: what recent Aviasales searches found (never live, and never
 * "no flights exist"), the nearest airports, and a partner link to the live search.
 * Before any answer, the airports; when the prices can't be had, the airports and
 * a line saying so.
 */
function FlightLines({
  leg,
  flights,
  checking,
}: {
  leg: Leg;
  flights: FlightPreview | null;
  checking: boolean;
}) {
  const { flight } = leg;
  // On a leg with a far airport nothing is named before the prices say which one.
  const airports = (flights && ticketAirportsText(flights)) ?? (flight && flightAirportsText(flight.from, flight.to));
  const text = flights ? flightPreviewText(flights, leg.date) : null;
  const liveUrl = flights?.liveUrl ?? null;
  const route = `${leg.from.name} to ${leg.to.name}`;
  return (
    <>
      {checking && (
        <p role="status" className="mt-0.5 font-semibold">
          <span aria-hidden="true">✈ </span>
          {FLIGHT_CHECKING}
        </p>
      )}
      {!checking && flights && text && (
        <>
          <p className="mt-0.5 font-semibold">
            <span aria-hidden="true">✈ </span>
            {text}
          </p>
          <p className="text-[11px] leading-4 text-slate-600">{flightSourceNote(flights, leg.date)}</p>
        </>
      )}
      {!checking && !text && flights?.status === "none" && (
        <p className="mt-0.5 font-semibold">
          <span aria-hidden="true">✈ </span>
          {liveUrl ? FLIGHT_NO_DATA_SEARCH : FLIGHT_NO_DATA}
        </p>
      )}
      {!checking && !text && flights?.status !== "none" ? (
        <>
          {airports && (
            <p className="mt-0.5 font-semibold">
              <span aria-hidden="true">✈ </span>
              {airports}
            </p>
          )}
          {flights?.status === "unavailable" && (
            <p className="text-slate-600">{liveUrl ? FLIGHT_UNAVAILABLE_SEARCH : FLIGHT_UNAVAILABLE}</p>
          )}
        </>
      ) : (
        airports && <p className="text-slate-600">{airports}</p>
      )}
      {!checking &&
        flights &&
        [...farAirportLines(flights, leg.from.name, leg.to.name), ...replacedAirportLines(flights)].map((line) => (
          <p key={line} className="text-slate-600">
            {line}
          </p>
        ))}
      {liveUrl && !checking && (
        <>
          <a
            href={liveUrl}
            target="_blank"
            rel="sponsored noopener noreferrer"
            data-link-source="aviasales"
            className="-mx-3 flex h-11 items-center px-3 text-sm font-semibold text-teal-800 hover:underline"
          >
            {FLIGHT_BUTTON}
            <span aria-hidden="true">&nbsp;↗</span>
            <span className="sr-only">: {route} on Aviasales (opens in a new tab)</span>
          </a>
          <p className="-mt-1.5 mb-1 text-[11px] leading-4 text-slate-600">{AFFILIATE_DISCLOSURE}</p>
        </>
      )}
    </>
  );
}
