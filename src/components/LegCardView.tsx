import { AFFILIATE_CARD_NOTE } from "./Affiliate";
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
import { formatTravelDayWithYear } from "@/lib/format";
import { BOAT_ROUGH_GUIDE_TEXT, boatTierText, type LegTransport, roadTierText, ROUGH_GUIDE_TEXT } from "@/lib/leg-transport";
import { flightAirportsText, guideText, isFlightLeg, type Leg } from "@/lib/legs";
import { legPierNote } from "@/lib/piers";
import { PierNote } from "./PierNote";
import { TwelveGoSearch } from "./TwelveGoSearch";

const kmFormat = new Intl.NumberFormat("en-GB");

export const SEARCH_LABEL = "Search this leg on 12Go";
/** On flight legs, where flights lead: one quieter line for the ground options. */
export const QUIET_SEARCH_PROMPT = "Ferry or bus instead?";
export const QUIET_SEARCH_ACTION = "Search on 12Go";

/** 12Go on a local trip, which few book ahead: plain text, not in bold. */
const QUIET_LINK = "text-body underline underline-offset-4 group-hover:text-heading";
const MAIN_LINK = "brand-link";

/**
 * A leg card's content, from its LegTransport (leg-transport.ts). It sits under the
 * previous stop. First how people usually go and how far it is; all else, with one way to
 * 12Go and at most one of Aviasales' or Klook's, opens with "Transport options".
 */
export function LegCardView({
  leg,
  transport,
  flights = null,
  flightsChecking = false,
}: {
  leg: Leg;
  transport: LegTransport;
  /** Recent flight prices from Aviasales, once loaded (flight legs only). */
  flights?: FlightPreview | null;
  /** While they are being asked for. */
  flightsChecking?: boolean;
}) {
  const { from, to, flight } = leg;
  const { tier, primaryCta, secondaryCta, roadDistanceKm, driveTimeMin } = transport;
  const isFlight = isFlightLeg(leg);
  // By road only a routing provider's distance will do; elsewhere the straight line, called that.
  const distance =
    tier !== "road" ? `${kmFormat.format(Math.max(1, leg.km))} km in a straight line` : roadDistanceKm !== undefined ? `${kmFormat.format(roadDistanceKm)} km by road` : null;
  return (
    <>
      <p className="text-base">
        <span className="font-bold text-heading">
          {tier === "road" ? roadTierText(transport) : tier === "boat" ? boatTierText(transport) : guideText(leg)}
        </span>
        {distance && ` · ${distance}`}
      </p>
      <details className="group/options">
        <summary className="-mx-4 flex h-11 cursor-pointer list-none items-center gap-1.5 px-4 font-semibold text-brand hover:text-brand-dark [&::-webkit-details-marker]:hidden">
          Transport options
          <span className="sr-only">
            : {from.name} to {to.name}
          </span>
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 fill-none stroke-current stroke-2 group-open/options:rotate-180">
            <path d="m5 7.5 5 5 5-5" />
          </svg>
        </summary>
        <div className="space-y-2 border-t border-line pt-3 pb-2">
          {isFlight && (
            <FlightLines leg={leg} flight={flight} flights={flights} checking={flightsChecking} hasSearch={!!secondaryCta} />
          )}
          <p>
            {driveTimeMin !== undefined && `About ${formatFlightTime(driveTimeMin)} by road without traffic. `}
            {tier === "boat" ? BOAT_ROUGH_GUIDE_TEXT : ROUGH_GUIDE_TEXT}
          </p>
          <PierNote note={legPierNote(from, to)} />
          <p className="font-semibold text-heading">{AFFILIATE_CARD_NOTE}</p>
          {secondaryCta?.provider === "aviasales" && !flightsChecking && <PartnerLink cta={secondaryCta} leg={leg} className="-mx-4 px-4" />}
          <div>
            <TwelveGoAction href={primaryCta.href} leg={leg} isFlight={isFlight} quiet={transport.local} />
          </div>
          {secondaryCta?.provider === "klook" && <PartnerLink cta={secondaryCta} leg={leg} className="-mx-4 px-4" />}
        </div>
      </details>
    </>
  );
}

/** The leg's hand-made 12Go link if it has one, else a button that opens their search form here. */
function TwelveGoAction({ href, leg, isFlight, quiet }: { href: string | null; leg: Leg; isFlight: boolean; quiet: boolean }) {
  const label = isFlight ? QUIET_SEARCH_ACTION : SEARCH_LABEL;
  const lead = isFlight ? QUIET_SEARCH_PROMPT : undefined;
  const places = `${leg.from.name} to ${leg.to.name}`;
  const travelling = `Travelling ${formatTravelDayWithYear(leg.date)} from ${places}.`;
  if (href) {
    return (
      <>
        <p>{travelling}</p>
        <PartnerLink cta={{ provider: "12go", href, label }} leg={leg} lead={lead} quiet={quiet} className="-mx-4 px-4" />
      </>
    );
  }
  return (
    <TwelveGoSearch
      legKey={`${leg.from.id}>${leg.to.id}`}
      travelling={travelling}
      label={`Search ${places} on 12Go`}
      className="group -mx-4 flex h-11 w-[calc(100%+2rem)] cursor-pointer items-center gap-1.5 px-4 text-left"
    >
      {lead && <span className="text-body">{lead}</span>}
      <span className={quiet ? QUIET_LINK : MAIN_LINK}>
        {label}
        <span className="sr-only">: {places} (opens a search form here)</span>
      </span>
    </TwelveGoSearch>
  );
}

/** A link out to 12Go, Aviasales or Klook, in a new tab. `quiet`: 12Go's on a local trip. */
function PartnerLink({
  cta,
  leg,
  lead,
  quiet = false,
  className,
}: {
  cta: { provider: string; href: string; label: string };
  leg: Leg;
  /** Words before a lighter link: 12Go's on a flight leg, where flights lead. */
  lead?: string;
  quiet?: boolean;
  className: string;
}) {
  return (
    <a
      href={cta.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      data-link-source={cta.provider}
      className={`group flex h-11 items-center gap-1.5 ${className}`}
    >
      {lead && <span className="text-body">{lead}</span>}
      <span className={quiet ? QUIET_LINK : MAIN_LINK}>
        {cta.label}
        <span aria-hidden="true">&nbsp;↗</span>
        <span className="sr-only">
          : {leg.from.name} to {leg.to.name} (opens in a new tab)
        </span>
      </span>
    </a>
  );
}

/**
 * A flight leg's lines: what recent Aviasales searches found (never live, and never
 * "no flights exist") and the nearest airports.
 * Before any answer, the airports; when the prices can't be had, the airports and
 * a line saying so.
 */
function FlightLines({
  leg,
  flight,
  flights,
  checking,
  hasSearch,
}: {
  leg: Leg;
  flight: Leg["flight"];
  flights: FlightPreview | null;
  checking: boolean;
  /** Whether Aviasales' live search is on the card too. */
  hasSearch: boolean;
}) {
  // On a leg with a far airport nothing is named before the prices say which one.
  const airports = (flights && ticketAirportsText(flights)) ?? (flight && flightAirportsText(flight.from, flight.to));
  const text = flights ? flightPreviewText(flights, leg.date) : null;
  return (
    <div className="space-y-1">
      {checking && (
        <p role="status" className="font-semibold text-heading">
          <span aria-hidden="true">✈ </span>
          {FLIGHT_CHECKING}
        </p>
      )}
      {!checking && flights && text && (
        <>
          <p className="font-semibold text-heading">
            <span aria-hidden="true">✈ </span>
            {text}
          </p>
          <p>{flightSourceNote(flights, leg.date)}</p>
        </>
      )}
      {!checking && !text && flights?.status === "none" && (
        <p className="font-semibold text-heading">
          <span aria-hidden="true">✈ </span>
          {hasSearch ? FLIGHT_NO_DATA_SEARCH : FLIGHT_NO_DATA}
        </p>
      )}
      {!checking && !text && flights?.status !== "none" ? (
        <>
          {airports && (
            <p className="font-semibold text-heading">
              <span aria-hidden="true">✈ </span>
              {airports}
            </p>
          )}
          {flights?.status === "unavailable" && (
            <p className="text-body">{hasSearch ? FLIGHT_UNAVAILABLE_SEARCH : FLIGHT_UNAVAILABLE}</p>
          )}
        </>
      ) : (
        airports && <p>{airports}</p>
      )}
      {!checking &&
        flights &&
        [...farAirportLines(flights, leg.from.name, leg.to.name), ...replacedAirportLines(flights)].map((line) => (
          <p key={line} className="text-body">
            {line}
          </p>
        ))}
    </div>
  );
}
