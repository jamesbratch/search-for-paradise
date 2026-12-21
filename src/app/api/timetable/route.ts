import type { NextRequest } from "next/server";
import { getPlace, parentCity } from "@/lib/place-index";
import { createRateLimiter } from "@/lib/rate-limit";
import { createTimetableService } from "@/lib/timetable/service";

const REQUESTS_PER_MINUTE = 60;

const { getTimetable } = createTimetableService({ parentOf: parentCity });
const isAllowed = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

/**
 * GET /api/timetable?from=phuket&to=koh-phi-phi returns 12Go's typical timetable
 * for the leg, or `timetable: null` when there is none or it could not be read.
 */
export async function GET(request: NextRequest) {
  if (!isAllowed(clientIp(request))) {
    return Response.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  const params = request.nextUrl.searchParams;
  const from = getPlace(params.get("from") ?? "");
  const to = getPlace(params.get("to") ?? "");
  if (!from || !to || from.id === to.id) {
    return Response.json({ error: "Unknown leg" }, { status: 404 });
  }
  const outcome = await getTimetable(from, to);
  return Response.json(
    { timetable: outcome.status === "ok" ? outcome.timetable : null },
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
