import type { NextRequest } from "next/server";
import { getHotels } from "@/lib/hotels";
import { getPlace } from "@/lib/place-index";

/** GET /api/hotels?place=koh-lanta returns up to 500 hotels, most reviewed first. */
export async function GET(request: NextRequest) {
  const place = getPlace(request.nextUrl.searchParams.get("place") ?? "");
  if (!place) return Response.json({ error: "Unknown place" }, { status: 404 });
  return Response.json({ hotels: await getHotels(place) });
}
