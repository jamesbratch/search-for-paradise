import type { NextRequest } from "next/server";
import { placeEntries } from "@/lib/place-index";
import { searchPlaces } from "@/lib/place-search";
import { searchCountries } from "@/lib/suggest/countries";

const MAX_QUERY_LENGTH = 80;

/**
 * GET /api/places?q=ubud returns the best matching places, at most 8, and any
 * countries whose name matches, for AI suggestions.
 */
export function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(
    0,
    MAX_QUERY_LENGTH,
  );
  return Response.json({
    countries: searchCountries(query),
    places: searchPlaces(query, placeEntries),
  });
}
