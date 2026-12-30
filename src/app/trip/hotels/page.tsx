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
  title: "Hotels",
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
  const stop = getPlace(trip.stops[stopNumber - 1].destinationId)!;
  // "&base=": the hotels of the nearest base, for a stop that has none.
  const base = stop.kind === "area" && stop.noHotels?.base.id === params.get("base") ? getPlace(stop.noHotels.base.id) : undefined;
  return (
    <HotelsScreen
      // A different stop or trip starts afresh, with its own hotels and prices.
      key={params.toString()}
      trip={trip}
      kept={keptParams(params).text}
      stopNumber={stopNumber}
      place={base ?? stop}
      {...(base && { baseFor: stop.name })}
      // Public: it appears in every affiliate link. The API key stays on the server.
      cid={process.env.AGODA_SITE_ID ?? ""}
    />
  );
}
