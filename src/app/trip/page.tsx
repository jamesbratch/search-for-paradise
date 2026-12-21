import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TripPlanner } from "@/components/TripPlanner";
import { fullGuidePlaces } from "@/lib/destinations";
import { getPlace, isKnownPlace } from "@/lib/place-index";
import { transportForPlaces } from "@/lib/transport";
import {
  INVALID_TRIP_PATH,
  parseTripParams,
  toUrlSearchParams,
} from "@/lib/trip-url";

export const metadata: Metadata = {
  title: "Your route · Island Hopper (working title)",
};

type SearchParams = PageProps<"/trip">["searchParams"];

export default function TripPage({ searchParams }: PageProps<"/trip">) {
  return (
    <Suspense
      fallback={<p className="p-4 text-slate-600">Loading your route…</p>}
    >
      <Trip searchParams={searchParams} />
    </Suspense>
  );
}

/** Looks up the trip's places here because the full list stays on the server. */
async function Trip({ searchParams }: { searchParams: SearchParams }) {
  const trip = parseTripParams(
    toUrlSearchParams(await searchParams),
    isKnownPlace,
  );
  if (!trip) redirect(INVALID_TRIP_PATH);

  const ids = trip.stops.map((s) => s.destinationId);
  return (
    <TripPlanner
      tripPlaces={ids.map((id) => getPlace(id)!)}
      // Stops added on this page are always full guides, so include all of them.
      transport={transportForPlaces([...ids, ...fullGuidePlaces.map((p) => p.id)])}
    />
  );
}
