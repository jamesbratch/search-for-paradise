import type { Place } from "@/lib/types";

export function CoverageLabel({ place }: { place: Place }) {
  const fullGuide = place.coverage === "full-guide";
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm ${fullGuide ? "bg-brand-soft text-brand" : "bg-section text-body"}`}
    >
      {fullGuide ? "Full guide" : place.kind === "area" && place.noHotels ? "Map only" : "Map & hotels"}
    </span>
  );
}

/** "Indonesia", or "Indonesia · approximate area" for places we derived ourselves. */
export const placeSubtitle = (place: Place) =>
  place.kind === "area"
    ? `${place.country} · approximate area`
    : place.country;
