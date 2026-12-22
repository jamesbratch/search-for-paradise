import type { NextRequest } from "next/server";
import { getPlace, parentCity } from "@/lib/place-index";
import { createRateLimiter } from "@/lib/rate-limit";
import { createNameStore } from "@/lib/timetable/name-store";
import { createTimetableService } from "@/lib/timetable/service";

const REQUESTS_PER_MINUTE = 60;

const names = createNameStore({ parentOf: parentCity });
const { getTimetable } = createTimetableService({ parentOf: parentCity, names });
const isAllowed = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

/**
 * GET /api/timetable?from=phuket&to=koh-phi-phi returns 12Go's typical timetable
 * for the leg (or null) and 12Go's slugs for both places when they are known.
 * A place without a resolved 12Go name is looked up in the background, so a
 * later visit can link straight to the route.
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
  // After the leg, which may already have taught us both slugs.
  names.ensure(from);
  names.ensure(to);
  return Response.json(
    {
      timetable: outcome.status === "ok" ? outcome.timetable : null,
      slugs: { from: names.slugOf(from.id), to: names.slugOf(to.id) },
    },
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
