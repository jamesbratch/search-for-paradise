/** "failed" may work next time; "unavailable" won't until we fix something, e.g. a missing key. */
export type SuggestError = "busy" | "failed" | "unavailable" | "no-options" | "too-few-places";

export const STATUS: Record<SuggestError, number> = { busy: 429, failed: 503, unavailable: 501, "no-options": 502, "too-few-places": 422 };

export const errorResponse = (error: SuggestError) =>
  Response.json({ error }, { status: STATUS[error], headers: error === "busy" ? { "Retry-After": "60" } : undefined });

export const ERROR_BY_STATUS: Record<number, SuggestError> = {
  429: "busy",
  501: "unavailable",
  502: "no-options",
  422: "too-few-places",
};
