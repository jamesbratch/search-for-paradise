import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TripPlanner } from "@/components/TripPlanner";
import { saveStateFor } from "@/lib/accounts/save-state";
import { klookDestinationsFor } from "@/lib/klook-data";
import { getPlace, isKnownPlace, placeEntries, splitsFor } from "@/lib/place-index";
import { isTurnedOn } from "@/lib/timetable/service";
import { nearbyPlaces } from "@/lib/suggest-places";
import { transportForPlaces } from "@/lib/transport";
import {
  INVALID_TRIP_PATH,
  parseTripParams,
  toUrlSearchParams,
} from "@/lib/trip-url";

export const metadata: Metadata = {
  title: "Your route",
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
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  if (!trip) redirect(INVALID_TRIP_PATH);

  const ids = trip.stops.map((s) => s.destinationId);
  // Older links may hold a region since split up ("Palawan"): offer its towns.
  const splits = splitsFor(ids);
  const optionIds = Object.values(splits).flatMap((s) => s.options.map((p) => p.id));
  const tripPlaces = ids.map((id) => getPlace(id)!);
  // The same suggestions as under "Your places", in the trip's own countries.
  const suggestions = nearbyPlaces(placeEntries, tripPlaces).map(({ place }) => place);
  // Stops added on this page are suggestions or a split region's towns.
  const placeIds = [...ids, ...optionIds, ...suggestions.map((p) => p.id)];
  return (
    <TripPlanner
      tripPlaces={tripPlaces}
      suggestions={suggestions}
      splits={splits}
      transport={transportForPlaces(placeIds)}
      klook={klookDestinationsFor(placeIds)}
      save={await saveStateFor(params)}
      twelveGoForm={isTurnedOn(process.env.TWELVE_GO_FORM)}
    />
  );
}
