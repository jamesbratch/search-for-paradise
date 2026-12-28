import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MyTrips, type TripRow } from "@/components/MyTrips";
import { SiteFooter } from "@/components/PrivacyLink";
import { SiteLogo } from "@/components/SiteLogo";
import { pageSession } from "@/lib/accounts/page-session";
import { MY_TRIPS, readTrip } from "@/lib/accounts/paths";
import { formatDatesWithYear } from "@/lib/format";
import { platform } from "@/lib/platform";

export const metadata: Metadata = {
  title: "My trips",
  robots: { index: false },
};

export default async function MyTripsPage() {
  if (!platform.accounts) notFound();
  const session = await pageSession();
  if (!session) redirect(`/sign-in?next=${MY_TRIPS}`);

  const trips = (await platform.accounts.trips.list(session.userId)).map(({ id, title, tripUrl, shareToken }): TripRow => {
    // A place can leave the list after a trip was saved.
    const trip = readTrip(tripUrl);
    return {
      id,
      title,
      shareToken,
      href: trip && `/trip?${tripUrl}&saved=${id}`,
      dates: trip && formatDatesWithYear(trip.startDate, trip.endDate),
    };
  });
  return (
    <div className="brand-top">
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-2">
        <SiteLogo />
        <Link href="/" prefetch={false} className="-ml-2 flex h-11 w-fit items-center px-2 font-medium text-teal-800">
          <span aria-hidden="true">‹&nbsp;</span>New trip
        </Link>
        <h1 className="text-2xl font-semibold">My trips</h1>
        <MyTrips email={session.email} trips={trips} />
        <SiteFooter />
      </main>
    </div>
  );
}
