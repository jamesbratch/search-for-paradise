// DEV ONLY: /dev/map-styles, the trip map's look (A, final) beside the two others. The ".dev.tsx" extension
// is a page only under `next dev` (see next.config.ts), so production builds leave it
// out. Not linked from anywhere.

import type { Metadata } from "next";
import { MapStylePreview } from "@/dev/map-styles/MapStylePreview";
import { previewLegs, type PreviewStop } from "@/dev/map-styles/route";
import { getPlace } from "@/lib/place-index";
import { transportFor } from "@/lib/transport";

export const metadata: Metadata = { title: "Map styles (dev)", robots: { index: false } };

const TRIP: [string, number][] = [
  ["agoda-15903", 7], // Boracay Island
  ["area-el-nido", 7],
  ["area-panglao", 7],
];

export default function MapStylesPage() {
  const stops: PreviewStop[] = TRIP.map(([id, nights]) => {
    const place = getPlace(id)!;
    return {
      id,
      name: place.name,
      lat: place.lat,
      lng: place.lng,
      nights,
      airport: transportFor(id).airport?.iata ?? null,
    };
  });
  return <MapStylePreview stops={stops} legs={previewLegs(stops)} />;
}
