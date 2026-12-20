import { Suspense } from "react";
import { PlacePicker } from "@/components/PlacePicker";
import { getPlace, isKnownPlace } from "@/lib/place-index";
import { parseTripParams, toUrlSearchParams } from "@/lib/trip-url";

type SearchParams = PageProps<"/">["searchParams"];

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-6">
      <p className="text-sm text-slate-600">Island Hopper (working title)</p>
      <h1 className="mt-2 text-2xl font-semibold">Check your islands</h1>
      <p className="mt-1 text-slate-600">
        Choose your dates and the places you want to stay.
      </p>
      <Suspense fallback={<p className="mt-6 text-slate-600">Loading…</p>}>
        <Picker searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Pre-fills the form when the URL holds a trip, as it does after "Edit". */
async function Picker({ searchParams }: { searchParams: SearchParams }) {
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  const unreadable = !trip && (params.has("notice") || params.has("stops"));

  return (
    <>
      {unreadable && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
        >
          We couldn’t read that trip link. Choose your dates and places to start
          again.
        </p>
      )}
      {/* Keyed so that a different trip in the URL always refills the form. */}
      <PlacePicker
        key={params.toString()}
        trip={trip}
        tripPlaces={trip?.stops.map((s) => getPlace(s.destinationId)!) ?? []}
      />
    </>
  );
}
