import type { NextRequest } from "next/server";
import { platform } from "@/lib/platform";
import { MIN_SUGGEST_NIGHTS, suggestRequestSchema } from "@/lib/suggest/options";
import { nightsBetween } from "@/lib/trip-logic";
import { visitorOf } from "@/lib/visitor";

const STATUS = { busy: 429, failed: 503, unavailable: 501, "no-options": 502, "too-few-places": 422 } as const;

/** Yesterday in UTC, so that a traveller whose day starts earlier is never refused. */
const earliestStart = (now: number) =>
  new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** POST /api/suggest returns 3–4 checked route options for a country (fewer if some fail checks). */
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
  const result = (await platform.allow("suggest", visitor))
    ? await platform.suggest(parsed.data, visitor)
    : ({ ok: false, error: "busy" } as const);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      {
        status: STATUS[result.error],
        headers: result.error === "busy" ? { "Retry-After": "60" } : undefined,
      },
    );
  }
  return Response.json({ generatedBy: result.generatedBy, options: result.options });
}
