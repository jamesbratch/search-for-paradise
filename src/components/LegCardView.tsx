import { AffiliateTag } from "./Affiliate";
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
import { boatTierText, type LegTransport, type PartnerCta, roadTierText } from "@/lib/leg-transport";
import { flightAirportsText, guideText, isFlightLeg, type Leg } from "@/lib/legs";
import { legPierNote } from "@/lib/piers";
import { PierNote } from "./PierNote";
import { TwelveGoSearch } from "./TwelveGoSearch";

const kmFormat = new Intl.NumberFormat("en-GB");

export const SEARCH_LABEL = "Search this leg on 12Go";
/** On flight legs, where flights lead: one quieter line for the ground options. */
export const QUIET_SEARCH_PROMPT = "Ferry or bus instead?";
export const QUIET_SEARCH_ACTION = "Search on 12Go";

/** 12Go on a local trip, which few book ahead: plain text, not a button in bold. */
const QUIET_LINK = "text-slate-600 underline underline-offset-2 group-hover:text-slate-900";
const MAIN_LINK = "text-sm font-semibold text-teal-800 group-hover:underline";
/** Beside QUIET_SEARCH_PROMPT. */
const FLIGHT_LINK = "font-semibold text-teal-800 group-hover:underline";

/** Once a card, after the last line of our own guesses. */
const ROUGH_GUIDE = <span className="text-slate-600"> (rough guide)</span>;

/**
 * A leg card's content, from its LegTransport (leg-transport.ts). It sits under the
 * previous stop. One way to 12Go, and at most one of Aviasales' or Klook's.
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
  const { tier, primaryCta, secondaryCta } = transport;
  const isFlight = isFlightLeg(leg);
  return (
    <>
      <p>
        {tier === "road" ? roadTierText(transport) : tier === "boat" ? boatTierText(transport) : `${kmFormat.format(leg.km)} km · ${guideText(leg)}`}
        {transport.roadDistanceKm === undefined && ROUGH_GUIDE}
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
      <TwelveGoAction href={primaryCta.href} leg={leg} isFlight={isFlight} quiet={transport.local} />
      {secondaryCta?.provider === "klook" && <PartnerLink cta={secondaryCta} leg={leg} className="-mx-3 px-3" />}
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
        <p className="mt-1">{travelling}</p>
        <PartnerLink cta={{ provider: "12go", href, label }} leg={leg} lead={lead} quiet={quiet} className="-mx-3 px-3" />
      </>
    );
  }
  return (
    <TwelveGoSearch
      legKey={`${leg.from.id}>${leg.to.id}`}
      travelling={travelling}
      label={`Search ${places} on 12Go`}
      className="group -mx-3 flex h-11 w-[calc(100%+1.5rem)] cursor-pointer items-center gap-1.5 px-3 text-left"
    >
      {lead && <span className="text-slate-600">{lead}</span>}
      <span className={lead ? FLIGHT_LINK : quiet ? QUIET_LINK : MAIN_LINK}>
        {label}
        <span className="sr-only">: {places} (opens a search form here)</span>
      </span>
      <AffiliateTag />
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
