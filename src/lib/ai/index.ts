// SERVER ONLY. To add a provider: write a file like gemini.ts and list it here.

import { createGeminiProvider } from "./gemini";
import type { AiProvider } from "./types";

type Env = Record<string, string | undefined>;

const PROVIDERS: Record<string, (env: Env) => AiProvider | null> = {
  gemini: (env) =>
    env.GEMINI_API_KEY
      ? createGeminiProvider({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined })
      : null,
};

/** The provider named by AI_PROVIDER (default "gemini"), or null if it is not set up. */
export function getAiProvider(env: Env = process.env): AiProvider | null {
  const name = (env.AI_PROVIDER || "gemini").toLowerCase();
  const create = PROVIDERS[name];
  if (!create) {
    console.error("Unknown AI_PROVIDER", { name: name.slice(0, 20) });
    return null;
  }
  const provider = create(env);
  if (!provider) console.error("AI provider is not configured", { name });
  return provider;
}

export type { AiProvider, AiRequest } from "./types";
export { AiError } from "./types";
