import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MyTrips, type TripCard } from "@/components/MyTrips";
import { SiteFooter } from "@/components/PrivacyLink";
import { RoutePreview } from "@/components/RoutePreview";
import { SiteHeader } from "@/components/SiteHeader";
import { pageSession } from "@/lib/accounts/page-session";
import { MY_TRIPS, readTrip } from "@/lib/accounts/paths";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { assignedNights, nightsBetween } from "@/lib/trip-logic";

export const metadata: Metadata = {
  title: "My trips",
  robots: { index: false },
};

export default async function MyTripsPage() {
  if (!platform.accounts) notFound();
  const session = await pageSession();
  if (!session) redirect(`/sign-in?next=${MY_TRIPS}`);

  const trips = (await platform.accounts.trips.list(session.userId)).map(({ id, title, tripUrl, shareToken }): TripCard => {
    // A place can leave the list after a trip was saved.
    const trip = readTrip(tripUrl);
    if (!trip) return { id, title, shareToken, route: null };
    const { startDate, endDate } = trip;
    const places = trip.stops.map((stop) => getPlace(stop.destinationId)!);
    const range = nightsBetween(startDate, endDate);
    return {
      id,
      title,
      shareToken,
      route: {
        href: `/trip?${tripUrl}&saved=${id}`,
        startDate,
        endDate,
        nights: range.ok ? range.nights : assignedNights(trip.stops),
        stopCount: places.length,
        countries: [...new Map(places.map((p) => [p.countryCode, { code: p.countryCode, name: p.country }])).values()],
        preview: <RoutePreview stops={places} />,
      },
    };
  });
  return (
    <div className="brand-top">
      <main className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 pt-2">
        <SiteHeader />
        <h1 className="mt-3 text-3xl font-semibold">My trips</h1>
        <MyTrips email={session.email} trips={trips} serverToday={new Date().toISOString().slice(0, 10)} />
        <SiteFooter />
      </main>
    </div>
  );
}
