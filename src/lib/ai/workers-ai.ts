// SERVER ONLY: uses the Worker's AI binding, so it works only on Cloudflare.

import type { Store } from "../store";
import { AiError, type AiProvider, type AiRequest } from "./types";

/** The part of Cloudflare's AI binding used here. */
export type WorkersAi = {
  run(model: string, input: object, options?: { signal?: AbortSignal }): Promise<unknown>;
};

/** Neurons per token, for a reply that doesn't say what it used. */
type Model = { id: string; neuronsIn: number; neuronsOut: number };
/** The best of the five compared in December 2026: no wrong place ids, 3–11 seconds a call. */
export const WORKERS_AI_MODEL: Model = { id: "@cf/openai/gpt-oss-120b", neuronsIn: 31_818 / 1e6, neuronsOut: 68_182 / 1e6 };
/** For `fast` requests. Routes took it 4–9 seconds, and the other 8–28, past our limit in 4 of 5. */
export const FAST_WORKERS_AI_MODEL: Model = { id: "@cf/openai/gpt-oss-20b", neuronsIn: 18_182 / 1e6, neuronsOut: 27_273 / 1e6 };
/** For the whole of one request, a second try included, unless it sets its own. Waiting is free: the Durable Object only pays for CPU. */
export const TIMEOUT_MS = 12_000;
/** Before asking once more when Cloudflare is out of capacity. */
export const CAPACITY_WAIT_MS = 2_000;

/** What Cloudflare gives an account each day, for everything in it. */
export const DAILY_NEURONS = 10_000;
/** The most one of our requests has used. With less than this left, we stop. */
export const NEURONS_A_REQUEST = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Just after the reset, "used up" may still be about yesterday. */
const RESET_GRACE_MS = 10 * 60 * 1000;
/** 00:00 UTC, when Cloudflare's daily allocation starts again. */
export const nextReset = (now: number) => (Math.floor(now / DAY_MS) + 1) * DAY_MS;

const USED_KEY = "neurons-used";
const RESTING_KEY = "neurons-gone";

/** https://developers.cloudflare.com/workers-ai/platform/errors/ */
const ALLOCATION_USED = "3036";
const OUT_OF_CAPACITY = "3040";
/** About the request, the model or the account: asking again can't help. */
const REJECTED = new Set(["3003", "3006", "3023", "3039", "3041", "3042", "5004", "5005", "5007", "5016", "5018", "5019", "5028", "5035"]);

type Reply = {
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; neurons?: number };
};

/** Cloudflare's own number for an error ("3036: You have used up…"), or its name. Never its text, which may hold ours. */
const codeOf = (error: unknown) =>
  error instanceof Error ? (/\b([35]0\d\d): /.exec(error.message)?.[1] ?? error.name) : "unknown";

/** Logs codes and counts only: never the prompt or the reply. */
const logFailure = (details: Record<string, unknown>) => console.error("Workers AI request failed", details);

/** `store` keeps the day's count, so it must be the one every visitor's requests share. */
export function createWorkersAiProvider({ ai, store }: { ai: WorkersAi; store: Store }): AiProvider {
  const usedToday = (now: number) => store.get<number>(USED_KEY, now) ?? 0;
  /** Counted on the day the request started. Returns the new total. */
  function count(neurons: number, started: number) {
    const total = Math.round((usedToday(started) + neurons) * 10) / 10;
    // One that ran past midnight belongs to a day that no longer matters.
    if (Date.now() < nextReset(started)) store.set(USED_KEY, total, nextReset(started));
    return total;
  }

  async function attempt({ instructions, prompt, responseSchema, fast }: AiRequest, signal: AbortSignal) {
    const model = fast ? FAST_WORKERS_AI_MODEL : WORKERS_AI_MODEL;
    const started = Date.now();
    const input = {
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: { name: "reply", schema: responseSchema } },
      max_tokens: 6000,
      reasoning_effort: "low",
    };
    let stop = () => {};
    // The binding is told to stop too, but we never wait for it to.
    const timeUp = new Promise<never>((_, reject) => {
      stop = () => reject(signal.reason);
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop, { once: true });
    });
    let reply: Reply | null;
    try {
      reply = (await Promise.race([ai.run(model.id, input, { signal }), timeUp])) as Reply | null;
    } catch (error) {
      // What it used by then isn't said, so the most it could be is counted.
      if (signal.aborted) count(NEURONS_A_REQUEST, started);
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
    }

    const { prompt_tokens: promptTokens = 0, completion_tokens: replyTokens = 0, neurons } = reply?.usage ?? {};
    const used = typeof neurons === "number" ? neurons : promptTokens * model.neuronsIn + replyTokens * model.neuronsOut;
    console.info("Workers AI reply", {
      model: model.id,
      ms: Date.now() - started,
      promptTokens,
      replyTokens,
      neurons: Math.round(used * 10) / 10,
      neuronsToday: count(used, started),
    });
    const text = reply?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text) throw new AiError("failed", "empty-reply");
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiError("failed", reply?.choices?.[0]?.finish_reason === "length" ? "cut-off" : "invalid-json");
    }
  }

  return {
    label: "Cloudflare Workers AI",
    isResting: (now) => store.get(RESTING_KEY, now) === true || usedToday(now) > DAILY_NEURONS - NEURONS_A_REQUEST,

    async askForJson(input) {
      const signal = AbortSignal.timeout(input.timeoutMs ?? TIMEOUT_MS);
      const started = Date.now();
      for (let tries = 1; ; tries++) {
        try {
          return await attempt(input, signal);
        } catch (error) {
          const code = error instanceof AiError ? error.code : signal.aborted ? "timeout" : codeOf(error);
          logFailure({ code, attempt: tries });
          if (error instanceof AiError) throw error;
          if (code === ALLOCATION_USED) {
            const now = Date.now();
            if (now % DAY_MS < RESET_GRACE_MS) throw new AiError("busy", code);
            // The account's allocation, so other uses of it count too, whatever our own total says.
            store.set(RESTING_KEY, true, nextReset(started));
            throw new AiError("resting", code);
          }
          if (REJECTED.has(code)) throw new AiError("rejected", code);
          if (code === "timeout" || tries === 2) throw new AiError(code === OUT_OF_CAPACITY ? "busy" : "failed", code);
          if (code === OUT_OF_CAPACITY) await new Promise((resolve) => setTimeout(resolve, CAPACITY_WAIT_MS));
        }
      }
    },
  };
}
