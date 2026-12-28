import type { NextRequest } from "next/server";
import { getPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { withoutImpossibleDrives } from "@/lib/timetable/plausible";
import { visitorOf } from "@/lib/visitor";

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
  if (!(await platform.allow("timetable", visitorOf(request)))) {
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
  const { outcome, slugs } = await platform.timetable(from, to);
  const status = outcome.status === "error" ? "unavailable" : outcome.status;
  return Response.json(
    {
      status,
      timetable: outcome.status === "ok" ? withoutImpossibleDrives(outcome.timetable, from, to) : null,
      slugs,
    },
    { headers: { "Cache-Control": status === "unavailable" ? "no-store" : "private, max-age=3600" } },
  );
}
