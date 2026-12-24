import { bindings, defineConfig, defineWorker, exports } from "cf/config";
import { REQUESTS_PER_MINUTE } from "./src/lib/platform/types.ts";

const name = "search-for-paradise";

/** Counted per visitor in each Cloudflare location. The ids are ours, unique in the account. */
const perMinute = (namespace: string, limit: number) =>
  bindings.rateLimit({ namespace, simple: { limit, period: 60 } });

// No secrets here, by name or value: this file is committed. The app reads them from the
// Worker's environment, and does without the feature when one is missing (.env.example
// lists them). Locally they come from .env.local.
export default defineConfig({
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
    },
  }),
});
