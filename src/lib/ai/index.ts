// SERVER ONLY. To add a provider: write a file like workers-ai.ts and list it here.

import type { Store } from "../store";
import { createGeminiProvider } from "./gemini";
import type { AiProvider } from "./types";
import { createWorkersAiProvider, type WorkersAi } from "./workers-ai";

type Env = Record<string, string | undefined>;
/** What only a Worker has: its AI binding, and the store that every visitor's requests share. */
type OnCloudflare = { ai: WorkersAi | undefined; store: Store };

const DEFAULT_PROVIDER = "workers-ai";

const PROVIDERS: Record<string, (env: Env, worker?: OnCloudflare) => AiProvider | null> = {
  "workers-ai": (_, worker) => (worker?.ai ? createWorkersAiProvider({ ai: worker.ai, store: worker.store }) : null),
  // Only when asked for: Google's free tier isn't for apps offered in the EEA, UK or Switzerland.
  gemini: (env) =>
    env.GEMINI_API_KEY
      ? createGeminiProvider({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined })
      : null,
};

/** The provider named by AI_PROVIDER (default "workers-ai"), or null if it is not set up. */
export function getAiProvider(env: Env = process.env, worker?: OnCloudflare): AiProvider | null {
  const name = (env.AI_PROVIDER || DEFAULT_PROVIDER).toLowerCase();
  const create = PROVIDERS[name];
  if (!create) {
    console.error("Unknown AI_PROVIDER", { name: name.slice(0, 20) });
    return null;
  }
  const provider = create(env, worker);
  if (!provider) console.error("AI provider is not configured", { name });
  return provider;
}

export type { AiProvider, AiRequest } from "./types";
export { AiError } from "./types";
export type { WorkersAi } from "./workers-ai";
