/**
 * "failed" may work next time; "unavailable" won't until we fix something, e.g. a missing
 * key; "resting" is over at 00:00 UTC, when the AI's free daily allocation starts again.
 */
export type SuggestError = "busy" | "failed" | "resting" | "unavailable" | "no-options" | "too-few-places";

export const STATUS: Record<SuggestError, number> = { busy: 429, failed: 503, resting: 503, unavailable: 501, "no-options": 502, "too-few-places": 422 };

/** Said as it is, not as something gone wrong. */
export const RESTING = "Ideas are resting until tomorrow — try again after midnight UTC.";

export const errorResponse = (error: SuggestError) =>
  Response.json({ error }, { status: STATUS[error], headers: error === "busy" ? { "Retry-After": "60" } : undefined });

/** In the browser: the kind in a failed answer, or by its status when it isn't one of ours. */
export async function errorIn(response: Response): Promise<SuggestError> {
  const body: unknown = await response.json().catch(() => null);
  const kind = (body as { error?: unknown } | null)?.error;
  if (typeof kind === "string" && Object.hasOwn(STATUS, kind)) return kind as SuggestError;
  return response.status === 429 ? "busy" : "failed";
}
