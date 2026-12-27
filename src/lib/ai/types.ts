/** What any AI provider is asked for: routes, ideas or what a message says. Nothing here is specific to one provider. */
export type AiRequest = {
  /** Fixed rules, sent as system instructions. */
  instructions: string;
  /** The request itself. Never contains keys, nor anything about the traveller beyond their own words. */
  prompt: string;
  /** JSON Schema the reply must follow. */
  responseSchema: object;
};

export interface AiProvider {
  /** Shown to users, e.g. "Google Gemini". */
  readonly label: string;
  /** Returns the parsed JSON reply, unchecked. Throws AiError on failure. */
  askForJson(input: AiRequest): Promise<unknown>;
}

/**
 * "busy" for rate limits and quotas; "rejected" when asking again can't help (a wrong key
 * or model, say); "failed" for everything else, which may work next time.
 */
export class AiError extends Error {
  constructor(
    readonly kind: "busy" | "rejected" | "failed",
    /** HTTP status or a short code, safe to log. */
    readonly code: string,
  ) {
    super(`AI request failed: ${kind} (${code})`);
    this.name = "AiError";
  }
}
