import type { NextRequest } from "next/server";
import { buildLeg } from "@/lib/legs";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { flightEndsFor, transportFor } from "@/lib/transport";
import { visitorOf } from "@/lib/visitor";

const MAX_ADULTS = 9;

/** Yesterday in UTC, so that a traveller whose day starts earlier is never refused. */
const earliestDate = (now: number) => new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * GET /api/flights?from=area-cebu-city&to=agoda-18041&date=2027-02-04&adults=2
 * returns recent flight prices for a leg the cards treat as a flight (an airport at
 * each end, or further away on a long leg), from Aviasales' Data API, and a Travelpayouts partner
 * link to Aviasales' live search. Never live prices; the token stays on the server.
 */
export async function GET(request: NextRequest) {
  if (!(await platform.allow("flights", visitorOf(request)))) {
    return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const params = request.nextUrl.searchParams;
  const from = getPlace(params.get("from") ?? "");
  const to = getPlace(params.get("to") ?? "");
  const date = params.get("date") ?? "";
  const adults = Number(params.get("adults"));
  if (!from || !to || from.id === to.id) {
    return Response.json({ error: "Unknown leg" }, { status: 404 });
  }
  if (!isDate(date) || date < earliestDate(Date.now()) || !Number.isInteger(adults) || adults < 1 || adults > MAX_ADULTS) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  // The same test as the card's: only legs it shows as flights.
  const { flight, farFlight } = buildLeg({
    from,
    to,
    fromTransport: transportFor(from.id),
    toTransport: transportFor(to.id),
    date,
    today: null,
  });
  if (!flight && !farFlight) return Response.json({ error: "Not a flight leg" }, { status: 404 });

  const preview = await platform.flightPreview({
    from: flightEndsFor(from.id),
    to: flightEndsFor(to.id),
    date,
    adults,
    market: from.countryCode.toLowerCase(),
  });
  return Response.json(preview, {
    headers: { "Cache-Control": preview.status === "unavailable" ? "no-store" : "private, max-age=3600" },
  });
}
