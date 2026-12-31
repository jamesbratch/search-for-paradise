import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdviceWarning } from "@/components/AdviceWarning";
import { DayTrips } from "@/components/DayTrips";
import { PierNote } from "@/components/PierNote";
import { pierNote } from "@/lib/piers";
import { SiteFooter } from "@/components/SiteFooter";
import { RoutePreview } from "@/components/RoutePreview";
import { SaveTrip } from "@/components/SaveTrip";
import { SiteHeader } from "@/components/SiteHeader";
import { pageSession } from "@/lib/accounts/page-session";
import { readTrip } from "@/lib/accounts/paths";
import { dayTripsFor } from "@/lib/day-trips";
import { formatDates, formatDatesWithYear, formatNights } from "@/lib/format";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { stopDates } from "@/lib/trip-logic";
import { serializeTrip } from "@/lib/trip-url";

export const metadata: Metadata = {
  title: "Shared trip",
  robots: { index: false, follow: false },
  // The address is the key to the trip.
  referrer: "no-referrer",
};

/** Read-only: the trip's name and route, and nothing about whose it is. */
export default async function SharedTripPage({ params }: PageProps<"/shared/[token]">) {
  const { token } = await params;
  const shared = await platform.accounts?.trips.shared(token);
  const trip = shared && readTrip(shared.tripUrl);
  if (!trip) notFound();

  const session = await pageSession();
  const ownId = session && (await platform.accounts!.trips.ownShared(session.userId, token));
  const text = serializeTrip(trip);
  const dayTrips = dayTripsFor(trip.dayTripIds, trip.stops.map((s) => s.destinationId));
  const dates = stopDates(trip.startDate, trip.stops);
  const planner = `/trip?${text}${ownId ? `&saved=${ownId}` : "&copy=1"}`;
  return (
    <>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pt-2 pb-8">
        <SiteHeader />
        <p className="mt-4 text-sm text-body">Shared trip</p>
        <h1 className="text-2xl font-semibold break-words">{shared.title}</h1>
        <p className="mt-1 text-sm text-body">{formatDatesWithYear(trip.startDate, trip.endDate)}</p>
        <Link href={planner} prefetch={false} tabIndex={-1} className="mt-4 block overflow-hidden rounded-xl border border-line">
          <RoutePreview stops={trip.stops.map((stop) => getPlace(stop.destinationId)!)} />
        </Link>
        <ol className="mt-4 divide-y divide-line border-y border-line">
          {trip.stops.map((stop, index) => (
            <li key={stop.destinationId} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">
                  {index + 1}. {getPlace(stop.destinationId)!.name}
                </span>
                <span className="shrink-0 text-sm text-body">
                  {formatNights(stop.nights)} · {formatDates(dates[index].checkIn, dates[index].checkOut)}
                </span>
              </div>
              <DayTrips trips={dayTrips.filter((d) => d.baseId === stop.destinationId)} baseName={getPlace(stop.destinationId)!.name} className="mt-2" />
              <AdviceWarning place={getPlace(stop.destinationId)!} className="mt-2" />
              <PierNote note={pierNote(getPlace(stop.destinationId)!)} className="mt-2 text-sm" />
            </li>
          ))}
        </ol>
        <Link
          href={planner}
          prefetch={false}
          className="mt-6 flex h-12 items-center justify-center rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark"
        >
          {ownId ? "Open in the planner" : "Open a copy in the planner"}
        </Link>
        {session && !ownId && <SaveTrip trip={text} copy />}
      </main>
      <SiteFooter />
    </>
  );
}
