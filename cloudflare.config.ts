import { bindings, defineConfig, defineWorker, exports } from "cf/config";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { REQUESTS_PER_MINUTE } from "./src/lib/platform/types.ts";

const name = "search-for-paradise";

/** Counted per visitor in each Cloudflare location. The ids are ours, unique in the account. */
const perMinute = (namespace: string, limit: number) =>
  bindings.rateLimit({ namespace, simple: { limit, period: 60 } });

/** The keys the app reads from the Worker's environment. Names only: this file is committed. */
export const KEYS = [
  "AGODA_SITE_ID",
  "AGODA_API_KEY",
  "GEMINI_API_KEY",
  "TRAVELPAYOUTS_TOKEN",
  "TRAVELPAYOUTS_MARKER",
  "TRAVELPAYOUTS_TRS",
];
/** Settings with a default, so only declared when .env.local has them. */
export const OPTIONAL_SETTINGS = ["AI_PROVIDER", "GEMINI_MODEL", "SUGGEST_DAILY_CAP"];

/**
 * `npm run dev:cloudflare` gives the Worker a value from .env.local only if its name is
 * declared here, and warns about a declared one that is missing. (A .dev.vars file would
 * need the same, and replaces .env.local if there is one.) Not declared for a deploy,
 * where a missing one could refuse it: there the keys are set on the Worker itself.
 */
function localKeys() {
  const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  const names = [...KEYS, ...OPTIONAL_SETTINGS.filter((setting) => local[setting])];
  return Object.fromEntries(names.map((key) => [key, bindings.secret()]));
}

export default defineConfig(({ mode }) => ({
  worker: defineWorker({
    name,
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-24",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    exports: {
      SharedState: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      // Agoda's licence: this bucket must stay private. Never turn on its r2.dev address
      // or connect a domain to it.
      HOTELS: bindings.r2({ name: "search-for-paradise-hotels" }),
      SHARED: bindings.durableObject({ worker: name, exportName: "SharedState" }),
      LIMIT_PRICES: perMinute("1001", REQUESTS_PER_MINUTE.prices),
      LIMIT_FLIGHTS: perMinute("1002", REQUESTS_PER_MINUTE.flights),
      LIMIT_TIMETABLE: perMinute("1003", REQUESTS_PER_MINUTE.timetable),
      LIMIT_HOTELS: perMinute("1004", REQUESTS_PER_MINUTE.hotels),
      LIMIT_SUGGEST: perMinute("1005", REQUESTS_PER_MINUTE.suggest),
      ...(mode === "development" ? localKeys() : {}),
    },
  }),
}));
