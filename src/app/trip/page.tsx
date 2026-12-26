import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TripPlanner } from "@/components/TripPlanner";
import { saveStateFor } from "@/lib/accounts/save-state";
import { fullGuidePlaces } from "@/lib/destinations";
import { klookDestinationsFor } from "@/lib/klook-data";
import { getPlace, isKnownPlace, type RegionPicker, regionPicker } from "@/lib/place-index";
import { isPickerOnly } from "@/lib/regions";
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
  const params = toUrlSearchParams(await searchParams);
  const trip = parseTripParams(params, isKnownPlace);
  if (!trip) redirect(INVALID_TRIP_PATH);

  const ids = trip.stops.map((s) => s.destinationId);
  // Older links may hold a region since split up ("Palawan"): offer its towns.
  const splits: Record<string, RegionPicker> = Object.fromEntries(
    ids.filter(isPickerOnly).map((id) => [id, regionPicker(id)!]),
  );
  const optionIds = Object.values(splits).flatMap((s) => s.options.map((p) => p.id));
  // Stops added on this page are full guides or a split region's towns.
  const placeIds = [...ids, ...optionIds, ...fullGuidePlaces.map((p) => p.id)];
  return (
    <TripPlanner
      tripPlaces={ids.map((id) => getPlace(id)!)}
      splits={splits}
      transport={transportForPlaces(placeIds)}
      klook={klookDestinationsFor(placeIds)}
      save={await saveStateFor(params)}
    />
  );
}
