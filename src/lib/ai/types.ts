/** What any AI provider is asked for: routes, ideas or what a message says. Nothing here is specific to one provider. */
export type AiRequest = {
  /** Fixed rules, sent as system instructions. */
  instructions: string;
  /** The request itself. Never contains keys, nor anything about the traveller beyond their own words. */
  prompt: string;
  /** JSON Schema the reply must follow. */
  responseSchema: object;
  /** For the whole request, a second try included, where the provider's own limit is too long to wait. */
  timeoutMs?: number;
  /** For long answers: the provider's faster model, where it has one. */
  fast?: true;
};

export interface AiProvider {
  /** Shown to users, e.g. "Cloudflare Workers AI". */
  readonly label: string;
  /** Returns the parsed JSON reply, unchecked. Throws AiError on failure. */
  askForJson(input: AiRequest): Promise<unknown>;
  /** True while the day's free allocation is used up: not to be asked until it starts again. */
  isResting?(now: number): boolean;
}

/**
 * "busy" for rate limits and quotas; "resting" when the day's free allocation is used up,
 * until 00:00 UTC; "rejected" when asking again can't help (a wrong key
 * or model, say); "failed" for everything else, which may work next time.
 */
export class AiError extends Error {
  constructor(
    readonly kind: "busy" | "resting" | "rejected" | "failed",
    /** HTTP status or a short code, safe to log. */
    readonly code: string,
  ) {
    super(`AI request failed: ${kind} (${code})`);
    this.name = "AiError";
  }
}
