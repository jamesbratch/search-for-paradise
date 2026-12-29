import type { NextRequest } from "next/server";
import { platform } from "@/lib/platform";
import { errorResponse } from "@/lib/suggest/errors";
import { MIN_SUGGEST_NIGHTS, suggestRequestSchema } from "@/lib/suggest/options";
import { nightsBetween } from "@/lib/trip-logic";
import { visitorOf } from "@/lib/visitor";

/** Yesterday in UTC, so that a traveller whose day starts earlier is never refused. */
const earliestStart = (now: number) =>
  new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * POST /api/suggest returns 3–4 checked route options for a country (fewer if some fail
 * checks), or one from our own list when the AI has no answer in time.
 */
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = suggestRequestSchema.safeParse(body);
  const range = parsed.success
    ? nightsBetween(parsed.data.startDate, parsed.data.endDate)
    : null;
  if (
    !parsed.success ||
    !range?.ok ||
    range.nights < MIN_SUGGEST_NIGHTS ||
    parsed.data.startDate < earliestStart(Date.now())
  ) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const visitor = visitorOf(request);
  if (!(await platform.allow("ideas", visitor))) return errorResponse("busy");
  const result = await platform.suggest(parsed.data, visitor);
  if (!result.ok) return errorResponse(result.error);
  // `generatedBy` null: a route of our own, and `because` is why the AI gave none.
  return Response.json({
    generatedBy: result.generatedBy,
    ...(result.generatedBy === null && { because: result.because }),
    options: result.options,
  });
}
