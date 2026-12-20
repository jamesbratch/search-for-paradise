import type { NextRequest } from "next/server";
import { placeEntries } from "@/lib/place-index";
import { searchPlaces } from "@/lib/place-search";

const MAX_QUERY_LENGTH = 80;

/** GET /api/places?q=ubud returns the best matching places, at most 8. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") ?? "";
  return Response.json({
    places: searchPlaces(query.slice(0, MAX_QUERY_LENGTH), placeEntries),
  });
}
