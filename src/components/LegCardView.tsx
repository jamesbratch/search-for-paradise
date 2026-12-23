import { useId } from "react";
import { TwelveGoSearch } from "./TwelveGoSearch";
import { FLIGHT_NOTE, flightAirportsText, LEG_GUIDE_TEXT, type Leg, withTravelDate } from "@/lib/legs";
import {
  formatDurationRange,
  formatPriceRange,
  type Timetable,
  timetableSummary,
  TRANSPORT_ICON,
  TRANSPORT_LABEL,
} from "@/lib/timetable/types";

const kmFormat = new Intl.NumberFormat("en-GB");

export const TIMETABLE_NOTE =
  "Typical timetable from 12Go. Times and prices vary by date: check live times on 12Go.";

/** Above the transport lines: they are 12Go's typical figures, never live ones. */
export const TYPICAL_LABEL = "Typical prices from 12Go · not live";

/** 12Go's timetable couldn't be had (blocked, timeout, error): never left unsaid. */
export const TIMETABLE_UNAVAILABLE = "Typical times unavailable right now: check 12Go for live times.";
/** Both ends have 12Go slugs and 12Go has no typical timetable for the leg. */
export const TIMETABLE_NONE = "No typical times for this leg: check 12Go for options.";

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
  expanded = false,
  onToggle,
  today = null,
}: {
  leg: Leg;
  timetable?: Timetable | null;
  /** Once asked: why there is no timetable, if there isn't one. */
  gap?: TimetableGap | null;
  /** While 12Go's timetable is being asked for. */
  checking?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  today?: string | null;
}) {
  const panelId = useId();
  const { from, to, flight, link } = leg;
  const route = `${from.name} to ${to.name}`;
  const lines = timetable ? timetableSummary(timetable) : [];
  const summary = lines.length > 0;
  return (
    <>
      <p>
        {kmFormat.format(leg.km)} km · {LEG_GUIDE_TEXT[leg.guide]}{" "}
        <span className="text-slate-600">(rough guide)</span>
      </p>
      {flight && (
        <>
          <p className="mt-0.5 font-semibold">
            <span aria-hidden="true">✈ </span>
            {flightAirportsText(flight.from, flight.to)}
          </p>
          <p className="text-slate-600">{FLIGHT_NOTE}</p>
        </>
      )}
      {checking && (
        <p role="status" className="mt-0.5 text-slate-600">
          Checking 12Go…
        </p>
      )}
      {!checking && !summary && gap === "unavailable" && (
        <p role="status" className="mt-0.5 text-slate-600">
          {TIMETABLE_UNAVAILABLE}
        </p>
      )}
      {!checking && !summary && gap === "none" && (
        <p className="mt-0.5 text-slate-600">
          {leg.unmatched.length === 0 ? TIMETABLE_NONE : notMatchedText(leg.unmatched)}
        </p>
      )}
      {!checking && !summary && gap !== null && <TwelveGoSearch from={from.name} to={to.name} date={leg.date} />}
      {summary && (
        <>
          <p className="mt-1 text-[11px] leading-4 text-slate-600">{TYPICAL_LABEL}</p>
          <ul aria-label="Typical on 12Go">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {!link && !summary && <div className="h-1.5" />}
      {(link || summary) && (
      <div className="-mx-3 flex flex-wrap items-center justify-between">
        {link ? (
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
      {summary && timetable && expanded && (
        <div id={panelId} className="border-t border-slate-200 pt-2 pb-1">
          <p className="rounded bg-amber-50 px-2 py-1 text-amber-950">{TIMETABLE_NOTE}</p>
          {timetable.routes.map((r) => (
            <div key={r.name} className="mt-2">
              <h3 className="font-semibold text-slate-900">{r.name}</h3>
              <ul className="mt-1 space-y-1.5">
                {r.rows.map((row, i) => (
                  <li key={i}>
                    <p className="font-medium text-slate-900">
                      <span aria-hidden="true">{TRANSPORT_ICON[row.type]} </span>
                      {[
                        TRANSPORT_LABEL[row.type],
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
