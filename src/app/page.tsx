import Link from "next/link";
import { Suspense } from "react";
import { PlacePicker } from "@/components/PlacePicker";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getPlace, isKnownPlace, placeEntries, splitsFor } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { suggestPlaces } from "@/lib/suggest-places";
import { keptParams, parseTripParams, toUrlSearchParams } from "@/lib/trip-url";

type SearchParams = PageProps<"/">["searchParams"];

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-2">
        {/* The small logo: the larger one leaves no room for both on a phone. */}
        <SiteHeader small>
          {platform.accounts && (
            <Link href="/trips" prefetch={false} className="-my-3 py-3 text-sm whitespace-nowrap brand-link">
              My trips
            </Link>
          )}
        </SiteHeader>
        <Suspense fallback={null}>
          <LinkNotice searchParams={searchParams} />
        </Suspense>
        <h1 className="mt-2 text-2xl font-semibold">Where are you going?</h1>
        <Suspense fallback={<p className="mt-6 text-body">Loading…</p>}>
          <Picker searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

/** Explains why someone who opened a trip link has landed here instead. */
async function LinkNotice({ searchParams }: { searchParams: SearchParams }) {
  const params = toUrlSearchParams(await searchParams);
  const hasTripLink = params.has("notice") || params.has("stops");
  if (!hasTripLink || parseTripParams(params, isKnownPlace)) return null;

  return (
    <p
      role="status"
      className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
    >
      We couldn’t read that trip link. Choose your places and dates to start
      again.
    </p>
  );
}

/** Pre-fills the form when the URL holds a trip, as it does after "Edit". */
async function Picker({ searchParams }: { searchParams: SearchParams }) {
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  const tripPlaces = trip?.stops.map((s) => getPlace(s.destinationId)!) ?? [];

  return (
    // Keyed so that a different trip in the URL always refills the form.
    <PlacePicker
      key={params.toString()}
      trip={trip}
      kept={trip ? keptParams(params).text : ""}
      tripPlaces={tripPlaces}
      splits={splitsFor(tripPlaces.map((p) => p.id))}
      initialSuggestions={suggestPlaces(placeEntries, tripPlaces)}
      popular={suggestPlaces(placeEntries, [])}
    />
  );
}
