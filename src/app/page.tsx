import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { HOME_TITLE, PlacePicker } from "@/components/PlacePicker";
import { SiteHeader } from "@/components/SiteHeader";
import { getPlace, isKnownPlace, placeEntries, splitsFor } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { routeIdeaCountries } from "@/lib/suggest/candidates";
import { suggestPlaces } from "@/lib/suggest-places";
import { keptParams, parseTripParams, toUrlSearchParams } from "@/lib/trip-url";

type SearchParams = PageProps<"/">["searchParams"];

// The place list never changes while we run, so this is worked out once, when first asked for.
let ideaCountries: ReturnType<typeof routeIdeaCountries> | undefined;

/** Phones: header, map, panel, on a page that scrolls. Wider: the panel beside a map as tall as the screen. */
export default function Home({ searchParams }: PageProps<"/">) {
  const header = (
    <>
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
    </>
  );
  return (
    <main className="grid flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_1fr] md:h-dvh md:flex-none md:grid-cols-[400px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]">
      <Suspense
        fallback={
          <>
            <div className="px-4 py-1.5">{header}</div>
            <h1 className="row-start-3 px-4 pt-4 text-xl font-bold md:row-start-2">{HOME_TITLE}</h1>
            <div className="row-start-2 h-[40svh] bg-section md:col-start-2 md:row-span-2 md:row-start-1 md:h-auto" />
          </>
        }
      >
        <Picker searchParams={searchParams} header={header} />
      </Suspense>
    </main>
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
async function Picker({ searchParams, header }: { searchParams: SearchParams; header: ReactNode }) {
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  const tripPlaces = trip?.stops.map((s) => getPlace(s.destinationId)!) ?? [];

  return (
    // Keyed so that a different trip in the URL always refills the form.
    <PlacePicker
      key={params.toString()}
      header={header}
      trip={trip}
      kept={trip ? keptParams(params).text : ""}
      tripPlaces={tripPlaces}
      splits={splitsFor(tripPlaces.map((p) => p.id))}
      initialSuggestions={suggestPlaces(placeEntries, tripPlaces)}
      popular={suggestPlaces(placeEntries, [])}
      ideaCountries={(ideaCountries ??= routeIdeaCountries(placeEntries))}
    />
  );
}
