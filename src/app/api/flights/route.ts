import type { NextRequest } from "next/server";
import { buildLeg } from "@/lib/legs";
import { createFlightService } from "@/lib/flights/service";
import { getPlace } from "@/lib/place-index";
import { createRateLimiter } from "@/lib/rate-limit";
import { transportFor } from "@/lib/transport";

const REQUESTS_PER_MINUTE = 60;
const MAX_ADULTS = 9;

const { getFlightPreview } = createFlightService();
const isAllowed = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

/** Yesterday in UTC, so that a traveller whose day starts earlier is never refused. */
const earliestDate = (now: number) => new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * GET /api/flights?from=area-cebu-city&to=agoda-18041&date=2027-02-04&adults=2
 * returns recent flight prices for a leg the cards treat as a flight (an airport at
 * each end, far enough apart), from Aviasales' Data API, and a Travelpayouts partner
 * link to Aviasales' live search. Never live prices; the token stays on the server.
 */
export async function GET(request: NextRequest) {
  if (!isAllowed(clientIp(request))) {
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
  const { flight } = buildLeg({
    from,
    to,
    fromTransport: transportFor(from.id),
    toTransport: transportFor(to.id),
    date,
    today: null,
  });
  if (!flight) return Response.json({ error: "Not a flight leg" }, { status: 404 });

  const preview = await getFlightPreview({
    origin: flight.from.iata,
    destination: flight.to.iata,
    date,
    adults,
    market: from.countryCode.toLowerCase(),
  });
  return Response.json(preview, {
    headers: { "Cache-Control": preview.status === "unavailable" ? "no-store" : "private, max-age=3600" },
  });
}
