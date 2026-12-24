import type { NextRequest } from "next/server";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { visitorOf } from "@/lib/visitor";

/**
 * GET /api/hotels?place=koh-lanta returns up to 500 hotels, most reviewed first.
 * Limited per visitor, to slow bulk copying of Agoda's licensed data.
 */
export async function GET(request: NextRequest) {
  if (!(await platform.allow("hotels", visitorOf(request)))) {
    return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const place = getPlace(request.nextUrl.searchParams.get("place") ?? "");
  if (!place) return Response.json({ error: "Unknown place" }, { status: 404 });
  const body = await platform.hotels(place);
  if (body === null) {
    // Never an empty list: that would look like a place without hotels.
    console.error(`[hotels] no data for ${place.id}`);
    return Response.json({ error: "Hotels are unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "private" } });
}
