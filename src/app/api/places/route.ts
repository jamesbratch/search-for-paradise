import type { NextRequest } from "next/server";
import { searchDayTrips } from "@/lib/day-trips";
import { getPlace, placeEntries, regionPicker } from "@/lib/place-index";
import { searchPlaces } from "@/lib/place-search";
import { searchCountries } from "@/lib/suggest/countries";

const MAX_QUERY_LENGTH = 80;

/**
 * GET /api/places?q=ubud returns the best matching places, at most 8, any countries
 * whose name matches (for AI suggestions), and the picker of any place that is a
 * region ("Palawan is a province: where will you stay?"). And up to 5 day trips, each with
 * the place to stay for it.
 */
export function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(
    0,
    MAX_QUERY_LENGTH,
  );
  const places = searchPlaces(query, placeEntries);
  return Response.json({
    countries: searchCountries(query),
    places,
    dayTrips: searchDayTrips(query).map((trip) => ({ trip, base: getPlace(trip.baseId)! })),
    pickers: places.flatMap((place) => regionPicker(place.id) ?? []),
  });
}
