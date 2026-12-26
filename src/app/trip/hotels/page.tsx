import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HotelsScreen } from "@/components/HotelsScreen";
import { getPlace, isKnownPlace } from "@/lib/place-index";
import {
  INVALID_TRIP_PATH,
  keptParams,
  parseStopNumber,
  parseTripParams,
  toUrlSearchParams,
} from "@/lib/trip-url";

export const metadata: Metadata = {
  title: "Hotels · Island Hopper (working title)",
};

type SearchParams = PageProps<"/trip/hotels">["searchParams"];

export default function HotelsPage({
  searchParams,
}: PageProps<"/trip/hotels">) {
  return (
    <Suspense fallback={<p className="p-4 text-slate-600">Loading hotels…</p>}>
      <Hotels searchParams={searchParams} />
    </Suspense>
  );
}

async function Hotels({ searchParams }: { searchParams: SearchParams }) {
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  if (!trip) redirect(INVALID_TRIP_PATH);

  const stopNumber = parseStopNumber(params, trip.stops.length);
  return (
    <HotelsScreen
      // A different stop or trip starts afresh, with its own hotels and prices.
      key={params.toString()}
      trip={trip}
      kept={keptParams(params).text}
      stopNumber={stopNumber}
      place={getPlace(trip.stops[stopNumber - 1].destinationId)!}
      // Public: it appears in every affiliate link. The API key stays on the server.
      cid={process.env.AGODA_SITE_ID ?? ""}
    />
  );
}
