import Link from "next/link";
import { Suspense } from "react";
import { HomeHero } from "@/components/HomeHero";
import { PlacePicker } from "@/components/PlacePicker";
import { SiteFooter } from "@/components/PrivacyLink";
import { SiteHeader } from "@/components/SiteHeader";
import { getPlace, isKnownPlace, placeEntries, splitsFor } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { suggestPlaces } from "@/lib/suggest-places";
import { keptParams, parseTripParams, toUrlSearchParams } from "@/lib/trip-url";

type SearchParams = PageProps<"/">["searchParams"];

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col bg-warm">
      <div className="bg-white">
        <div className="mx-auto max-w-5xl px-4 py-1.5 md:px-8">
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
        </div>
      </div>
      <main className="flex flex-1 flex-col">
        <HomeHero />
        {/* Over the photo's edge: a sheet on phones, a card on wider screens. */}
        <div className="relative -mt-6 flex w-full flex-1 flex-col rounded-t-3xl bg-white px-4 pt-5 md:mx-auto md:-mt-16 md:mb-16 md:max-w-2xl md:flex-none md:rounded-3xl md:px-8 md:pt-8 md:shadow-xl">
          <Suspense fallback={<p className="pb-6">Loading…</p>}>
            <Picker searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
      <SiteFooter dark />
    </div>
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
      className="my-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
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
