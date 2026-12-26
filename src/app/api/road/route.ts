import type { NextRequest } from "next/server";
import { buildLeg, isRoadLeg } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { transportFor } from "@/lib/transport";
import { visitorOf } from "@/lib/visitor";

/**
 * GET /api/road?from=area-loboc&to=area-panglao returns the road distance and drive time
 * of a leg with a road all the way, from openrouteservice, or null when they can't be had.
 * Island and flight legs are refused: they are never looked up.
 */
export async function GET(request: NextRequest) {
  if (!(await platform.allow("roads", visitorOf(request)))) {
    return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const params = request.nextUrl.searchParams;
  const from = getPlace(params.get("from") ?? "");
  const to = getPlace(params.get("to") ?? "");
  if (!from || !to || from.id === to.id) return Response.json({ error: "Unknown leg" }, { status: 404 });
  // The same test as the card's. The date plays no part in it.
  const leg = buildLeg({ from, to, fromTransport: transportFor(from.id), toTransport: transportFor(to.id), date: "" });
  if (!isRoadLeg(leg)) return Response.json({ error: "Not a road leg" }, { status: 404 });

  const road = await platform.road(from, to);
  return Response.json({ road }, { headers: { "Cache-Control": road ? "private, max-age=86400" : "no-store" } });
}
