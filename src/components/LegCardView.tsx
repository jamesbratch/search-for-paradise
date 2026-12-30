import { useId } from "react";
import { AffiliateTag } from "./Affiliate";
import { FLIGHT_LINK, MAIN_LINK, QUIET_LINK, QUIET_SEARCH_ACTION, QUIET_SEARCH_PROMPT, SEARCH_LABEL, TwelveGoSearch } from "./TwelveGoSearch";
import {
  farAirportLines,
  FLIGHT_CHECKING,
  FLIGHT_NO_DATA,
  FLIGHT_NO_DATA_SEARCH,
  FLIGHT_UNAVAILABLE,
  FLIGHT_UNAVAILABLE_SEARCH,
  type FlightPreview,
  flightPreviewText,
  formatFlightTime,
  flightSourceNote,
  replacedAirportLines,
  ticketAirportsText,
} from "@/lib/flights/preview";
import { boatNote, crossesWater } from "@/lib/islands";
import { boatTierText, type LegTransport, type PartnerCta, roadTierText } from "@/lib/leg-transport";
import { flightAirportsText, guideText, isFlightLeg, type Leg } from "@/lib/legs";
import { legPierNote } from "@/lib/piers";
import { PierNote } from "./PierNote";
import {
  boatsFirst,
  formatDurationRange,
  formatPriceRange,
  listsNoBoat,
  modeLine,
  rowMode,
  type Timetable,
} from "@/lib/timetable/types";

const kmFormat = new Intl.NumberFormat("en-GB");

export const TIMETABLE_NOTE =
  "Typical timetable from 12Go. Times and prices vary by date: check live times on 12Go.";

/** Above the transport lines: they are 12Go's typical figures, never live ones. */
export const TYPICAL_LABEL = "Typical prices from 12Go · not live";

/** Under the transport lines, where a boat may go: 12Go's service takes no travel date, so seasonal boats may be missing. */
export const SEASONAL_BOATS_NOTE = "Seasonal boats may not appear here: check your date on 12Go.";

/** 12Go's timetable couldn't be had (blocked, timeout, error): never left unsaid. */
export const TIMETABLE_UNAVAILABLE = "Typical times unavailable right now: check 12Go for live times.";
/** While the timetable is asked for, and once that has taken a few seconds: 12Go can need 30. */
export const TIMETABLE_CHECKING = "Checking 12Go…";
export const TIMETABLE_STILL_CHECKING = "Still checking 12Go…";

/** Once a card, after the last line of our own guesses. */
const ROUGH_GUIDE = <span className="text-slate-600"> (rough guide)</span>;

/**
 * A leg card's content, from its LegTransport (leg-transport.ts). It sits under the
 * previous stop, whose check-out date is the travel date in its links. One 12Go button
 * at most, whatever is known, and one of Aviasales' or Klook's.
 */
export function LegCardView({
  leg,
  transport,
  timetable = null,
  unavailable = false,
  checking = false,
  slow = false,
  expanded = false,
  onToggle,
  flights = null,
  flightsChecking = false,
  twelveGoForm = false,
}: {
  leg: Leg;
  transport: LegTransport;
  /** The one `transport` was made from, for the "Typical timetable" expander. */
  timetable?: Timetable | null;
  /** 12Go was asked and couldn't answer. */
  unavailable?: boolean;
  /** While 12Go's timetable is being asked for. */
  checking?: boolean;
  /** It has been asked for some seconds. */
  slow?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  /** Recent flight prices from Aviasales, once loaded (flight legs only). */
  flights?: FlightPreview | null;
  /** While they are being asked for. */
  flightsChecking?: boolean;
  /** TWELVE_GO_FORM: 12Go's own search form in a frame, in place of the link to it. */
  twelveGoForm?: boolean;
}) {
  const panelId = useId();
  const { from, to, flight } = leg;
  const { tier, primaryCta, secondaryCta } = transport;
  const byBoat = crossesWater(from, to);
  const hasTimetable = tier === "timetable" && timetable !== null;
  // A road all the way, and no boat beside it on 12Go: nothing seasonal to miss.
  const mayHaveBoat = !leg.byLand || (timetable?.routes[0]?.rows.some((r) => rowMode(r, byBoat).boat) ?? false);
  const isFlight = isFlightLeg(leg);
  const mayFly = isFlight || (timetable?.routes[0]?.rows.some((r) => r.type === "flight") ?? false);
  const islandNote = hasTimetable && listsNoBoat(timetable, byBoat) ? boatNote(from, to, mayFly) : null;
  // On flight legs flights lead: no 12Go status lines, and its search is a quieter line.
  const status = isFlight || hasTimetable ? null : checking ? (slow ? TIMETABLE_STILL_CHECKING : TIMETABLE_CHECKING) : unavailable ? TIMETABLE_UNAVAILABLE : null;
  // A ground leg's search waits for 12Go's answer, which may bring the route's own page.
  const hasRoad = transport.roadDistanceKm !== undefined;
  const showSearch = primaryCta.kind === "search" && (isFlight || !checking);
  return (
    <>
      <p>
        {tier === "road" ? roadTierText(transport) : tier === "boat" ? boatTierText(transport) : `${kmFormat.format(leg.km)} km · ${guideText(leg)}`}
        {!hasRoad && ROUGH_GUIDE}
      </p>
      {transport.roadDistanceKm !== undefined && (
        <p>
          {kmFormat.format(transport.roadDistanceKm)} km by road
          {transport.driveTimeMin !== undefined && ` · about ${formatFlightTime(transport.driveTimeMin)} without traffic`}
          {ROUGH_GUIDE}
        </p>
      )}
      {isFlight && (
        <FlightLines leg={leg} flight={flight} flights={flights} checking={flightsChecking} cta={secondaryCta} />
      )}
      <PierNote note={legPierNote(from, to)} className="my-1.5" />
      {status && (
        <p role="status" className="mt-0.5 text-slate-600">
          {status}
        </p>
      )}
      {hasTimetable && (
        <>
          <p className="mt-1 text-[11px] leading-4 text-slate-600">{TYPICAL_LABEL}</p>
          <ul aria-label="Typical on 12Go">
            {transport.modes.map((mode) => (
              <li key={mode.label}>{modeLine(mode)}</li>
            ))}
          </ul>
          {islandNote && <p>{islandNote}</p>}
          {mayHaveBoat && <p className="text-[11px] leading-4 text-slate-600">{SEASONAL_BOATS_NOTE}</p>}
        </>
      )}
      {hasTimetable && (
        <div className="-mx-3 flex flex-wrap items-center justify-between">
          {primaryCta.kind === "route" ? (
            <PartnerLink cta={primaryCta} leg={leg} quiet={transport.local} stacked className="pr-1 pl-3" />
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="flex h-11 cursor-pointer items-center px-3 font-semibold text-teal-800"
          >
            Typical timetable
            <span aria-hidden="true">&nbsp;{expanded ? "▴" : "▾"}</span>
          </button>
        </div>
      )}
      {!hasTimetable && primaryCta.kind === "route" && <PartnerLink cta={primaryCta} leg={leg} quiet={transport.local} className="-mx-3 px-3" />}
      {showSearch && !twelveGoForm && (
        <PartnerLink
          cta={{ ...primaryCta, label: isFlight ? QUIET_SEARCH_ACTION : SEARCH_LABEL }}
          leg={leg}
          lead={isFlight ? QUIET_SEARCH_PROMPT : undefined}
          quiet={transport.local}
          className="-mx-3 px-3"
        />
      )}
      {showSearch && twelveGoForm && <TwelveGoSearch from={primaryCta.from} to={primaryCta.to} date={leg.date} quiet={isFlight ? "flight" : transport.local ? "local" : undefined} />}
      {secondaryCta?.provider === "klook" && !checking && (
        <PartnerLink cta={secondaryCta} leg={leg} className="-mx-3 px-3" />
      )}
      {!hasTimetable && !showSearch && primaryCta.kind !== "route" && <div className="h-1.5" />}
      {hasTimetable && expanded && (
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
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** A link out to 12Go, Aviasales or Klook, in a new tab. `quiet`: 12Go's on a local trip. */
function PartnerLink({
  cta,
  leg,
  lead,
  quiet = false,
  stacked = false,
  className,
}: {
  cta: { provider: string; href: string; label: string };
  leg: Leg;
  /** Words before a lighter link: 12Go's on a flight leg, where flights lead. */
  lead?: string;
  quiet?: boolean;
  /** The tag under the words, to leave room for a button beside them. */
  stacked?: boolean;
  className: string;
}) {
  return (
    <a
      href={cta.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      data-link-source={cta.provider}
      className={`group flex h-11 ${stacked ? "flex-col items-start justify-center" : "items-center gap-1.5"} ${className}`}
    >
      {lead && <span className="text-slate-600">{lead}</span>}
      <span className={lead ? FLIGHT_LINK : quiet ? QUIET_LINK : MAIN_LINK}>
        {cta.label}
        <span aria-hidden="true">&nbsp;↗</span>
        <span className="sr-only">
          : {leg.from.name} to {leg.to.name} (opens in a new tab)
        </span>
      </span>
      <AffiliateTag />
    </a>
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
  flight,
  flights,
  checking,
  cta,
}: {
  leg: Leg;
  flight: Leg["flight"];
  flights: FlightPreview | null;
  checking: boolean;
  /** Aviasales' live search. */
  cta?: PartnerCta;
}) {
  // On a leg with a far airport nothing is named before the prices say which one.
  const airports = (flights && ticketAirportsText(flights)) ?? (flight && flightAirportsText(flight.from, flight.to));
  const text = flights ? flightPreviewText(flights, leg.date) : null;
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
          {cta ? FLIGHT_NO_DATA_SEARCH : FLIGHT_NO_DATA}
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
            <p className="text-slate-600">{cta ? FLIGHT_UNAVAILABLE_SEARCH : FLIGHT_UNAVAILABLE}</p>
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
      {cta && !checking && <PartnerLink cta={cta} leg={leg} className="-mx-3 px-3" />}
    </>
  );
}
