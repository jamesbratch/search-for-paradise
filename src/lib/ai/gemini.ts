// SERVER ONLY: uses GEMINI_API_KEY.

import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AiError, type AiProvider, type AiRequest } from "./types";

/**
 * A stable model on the free tier. Google's newest Flash models (gemini-3.8-flash and
 * gemini-3.6-flash) gave no reply at all within 45–60 seconds on this project's free
 * tier in December 2026, while this one answers in about 2–3 seconds.
 * GEMINI_MODEL overrides it.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const TIMEOUT_MS = 15_000;
/** Before asking once more after a 429: what Google asks for, within reason, else this. */
export const BUSY_WAIT_MS = 4_000;
export const MAX_BUSY_WAIT_MS = 10_000;

/** What a 429 says: which limit, its size and when to come back. Numbers and Google's own names only. */
function quotaOf(message: string) {
  const seconds = Number(/"retryDelay":\s*"([\d.]+)s"/.exec(message)?.[1]);
  return {
    quota: /"quotaId":\s*"([\w-]{1,100})"/.exec(message)?.[1],
    limit: /"quotaValue":\s*"(\d+)"/.exec(message)?.[1],
    waitMs: seconds > 0 ? Math.min(seconds * 1000, MAX_BUSY_WAIT_MS) : BUSY_WAIT_MS,
  };
}

/** Other 4xx answers are about the request itself: the key, the model or the region. */
const kindOf = (status: number) =>
  status === 429 ? "busy" : status >= 400 && status < 500 && status !== 408 ? "rejected" : "failed";

/** Logs status codes only: never the prompt, the reply or the key. */
const logFailure = (details: Record<string, unknown>) =>
  console.error("Gemini request failed", details);

export function createGeminiProvider({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
}: {
  apiKey: string;
  model?: string;
}): AiProvider {
  const client = new GoogleGenAI({ apiKey });

  async function attempt({ instructions, prompt, responseSchema, timeoutMs }: AiRequest, signal?: AbortSignal) {
    const started = Date.now();
    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction: instructions,
        responseMimeType: "application/json",
        responseJsonSchema: responseSchema,
        // Little thinking keeps replies well inside the time limit.
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        abortSignal: signal ?? AbortSignal.timeout(TIMEOUT_MS),
        // Retries are decided below, not by the SDK.
        httpOptions: { timeout: timeoutMs ?? TIMEOUT_MS, retryOptions: { attempts: 1 } },
      },
    });
    const usage = response.usageMetadata;
    // Timing and token counts only, to keep an eye on speed and free-tier use.
    console.info("Gemini reply", {
      model,
      ms: Date.now() - started,
      promptTokens: usage?.promptTokenCount,
      thoughtTokens: usage?.thoughtsTokenCount,
      replyTokens: usage?.candidatesTokenCount,
    });
    const text = response.text;
    if (!text) throw new AiError("failed", "empty-reply");
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiError("failed", "invalid-json");
    }
  }

  return {
    label: "Google Gemini",
    async askForJson(input) {
      // A request's own limit covers both tries.
      const signal = input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined;
      // One retry: at once for a server error, after a short wait for a rate limit.
      for (let tries = 1; ; tries++) {
        try {
          return await attempt(input, signal);
        } catch (error) {
          if (error instanceof AiError) {
            logFailure({ code: error.code });
            throw error;
          }
          if (error instanceof ApiError) {
            const busy = error.status === 429 ? quotaOf(error.message) : null;
            logFailure({ status: error.status, attempt: tries, ...(busy?.quota && { quota: busy.quota, limit: busy.limit }) });
            // A day's quota doesn't come back in seconds.
            if (busy && tries === 1 && !busy.quota?.includes("PerDay")) {
              await new Promise((resolve) => setTimeout(resolve, busy.waitMs));
              continue;
            }
            if (error.status >= 500 && tries === 1) continue;
            throw new AiError(kindOf(error.status), String(error.status));
          }
          const name = error instanceof Error ? error.name : "unknown";
          logFailure({ reason: name });
          throw new AiError("failed", name);
        }
      }
    },
  };
}
