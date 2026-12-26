import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MyTrips, type TripRow } from "@/components/MyTrips";
import { MY_TRIPS, readTrip } from "@/lib/accounts/paths";
import { formatDatesWithYear } from "@/lib/format";
import { platform } from "@/lib/platform";

export const metadata: Metadata = {
  title: "My trips · Island Hopper (working title)",
  robots: { index: false },
};

export default async function MyTripsPage() {
  const requestHeaders = await headers();
  if (!platform.accounts) notFound();
  const session = await platform.accounts.session(originOf(requestHeaders), requestHeaders);
  if (!session) redirect(`/sign-in?next=${MY_TRIPS}`);

  const trips = (await platform.accounts.trips.list(session.userId)).map(({ id, title, tripUrl, shareToken }): TripRow => {
    // A place can leave the list after a trip was saved.
    const trip = readTrip(tripUrl);
    return {
      id,
      title,
      shareToken,
      href: trip && `/trip?${tripUrl}`,
      dates: trip && formatDatesWithYear(trip.startDate, trip.endDate),
    };
  });
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-4 pt-2 pb-8">
      <Link href="/" prefetch={false} className="-ml-2 flex h-11 w-fit items-center px-2 font-medium text-teal-800">
        <span aria-hidden="true">‹&nbsp;</span>New trip
      </Link>
      <h1 className="text-2xl font-semibold">My trips</h1>
      <MyTrips email={session.email} trips={trips} />
    </main>
  );
}

/** The address the page was opened at, as a route handler sees it in request.url. */
function originOf(requestHeaders: Headers): string {
  const host = requestHeaders.get("host") ?? "localhost";
  return `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https"}://${host}`;
}
