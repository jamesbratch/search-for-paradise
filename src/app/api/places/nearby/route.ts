import type { NextRequest } from "next/server";
import { getPlace, placeEntries } from "@/lib/place-index";
import { suggestPlaces } from "@/lib/suggest-places";

const MAX_IDS = 30;

/**
 * GET /api/places/nearby?near=area-ubud,area-gili-air returns the chips to show
 * under "Your places": places near those, or popular ones for an empty list.
 * Unknown ids are ignored.
 */
export function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("near") ?? "")
    .split(",")
    .filter(Boolean)
    .slice(0, MAX_IDS);
  const chosen = ids.flatMap((id) => getPlace(id) ?? []);
  return Response.json(suggestPlaces(placeEntries, chosen), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
