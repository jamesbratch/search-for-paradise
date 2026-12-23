import type { NextRequest } from "next/server";
import { getPlace } from "@/lib/place-index";
import { createRateLimiter } from "@/lib/rate-limit";
import { blockGate } from "@/lib/timetable/block-gate";
import { readLearnedNames, saveLearnedName, mergeLearnedNames } from "@/lib/timetable/learned-names";
import { createNameStore, fileNames } from "@/lib/timetable/name-store";
import { createTimetableService } from "@/lib/timetable/service";

const REQUESTS_PER_MINUTE = 60;

// Slugs confirmed while running are kept in data/12go-names-learned.json and read
// back here, on top of data/12go-names.json.
const names = createNameStore({
  entries: mergeLearnedNames(fileNames, readLearnedNames((id) => getPlace(id)?.name)),
  gate: blockGate,
  persist: (entry) => saveLearnedName(entry),
});
const { getTimetable } = createTimetableService({ names, gate: blockGate });
const isAllowed = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

/**
 * GET /api/timetable?from=phuket&to=koh-phi-phi returns 12Go's typical timetable
 * for the leg (or null), why there is none ("status") and 12Go's slugs for both
 * places when they are known.
 *
 * status: "ok"; "none" when 12Go has no timetable for the leg; "unavailable" when it
 * couldn't be asked or didn't answer (blocked, timeout, error, busy). Unavailable
 * answers are never cached by the browser, so the card can try again later.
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
  const status = outcome.status === "error" ? "unavailable" : outcome.status;
  return Response.json(
    {
      status,
      timetable: outcome.status === "ok" ? outcome.timetable : null,
      slugs: { from: names.slugOf(from.id), to: names.slugOf(to.id) },
    },
    { headers: { "Cache-Control": status === "unavailable" ? "no-store" : "private, max-age=3600" } },
  );
}
