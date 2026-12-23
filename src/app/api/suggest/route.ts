import type { NextRequest } from "next/server";
import { getAiProvider } from "@/lib/ai";
import { placeEntries } from "@/lib/place-index";
import { MIN_SUGGEST_NIGHTS, suggestRequestSchema } from "@/lib/suggest/options";
import { createSuggestionService } from "@/lib/suggest/service";
import { nightsBetween } from "@/lib/trip-logic";

const DEFAULT_DAILY_CAP = 200;
const dailyCap = Number(process.env.SUGGEST_DAILY_CAP) || DEFAULT_DAILY_CAP;

const suggest = createSuggestionService({
  getProvider: () => getAiProvider(),
  entries: placeEntries,
  dailyCap: dailyCap > 0 ? dailyCap : DEFAULT_DAILY_CAP,
});

const STATUS = { busy: 429, failed: 503, "no-options": 502, "too-few-places": 422 } as const;

/** The caller's address. Only trustworthy behind a proxy that sets this header. */
const clientIp = (request: NextRequest) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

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

  const result = await suggest(parsed.data, clientIp(request));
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
