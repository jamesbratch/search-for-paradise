// Deployed by Workers Builds from GitHub: see docs/cloudflare-deploy.md.

import { bindings, defineConfig, defineWorker, exports, triggers } from "cf/config";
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
  "TRAVELPAYOUTS_TOKEN",
  "TRAVELPAYOUTS_MARKER",
  "TRAVELPAYOUTS_TRS",
  "ORS_API_KEY",
];
/** Settings with a default, so only declared when a local env file has them. */
export const OPTIONAL_SETTINGS = [
  "AI_PROVIDER",
  // Only for AI_PROVIDER=gemini. The live Worker keeps its key as a secret, unused.
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "SUGGEST_DAILY_CAP",
  "TWELVE_GO_FORM",
  "TWELVE_GO_PREFETCH",
  "TWELVE_GO_RESOLVER",
  // Accounts (docs/accounts.md): off unless all but MAGIC_LINKS_TO_CONSOLE, which is local only, are there.
  "BETTER_AUTH_SECRET",
  "MAGIC_LINKS_TO_CONSOLE",
  "RESEND_API_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
];
/** The preview's password. Locally optional; a deployed Worker without it answers 503. */
export const PASSWORD = "PREVIEW_PASSWORD";

/**
 * Accounts and saved trips. In the EU, fixed when it was made (docs/accounts.md).
 */
export const DATABASE = { id: "e9c62ddc-dc32-4741-a16b-b193da0d0637", name: "search-for-paradise-accounts" };
/** For local runs, in .cloudflare/state on this computer. The id is made up; scripts/accounts-setup.mjs uses it too. */
export const LOCAL_DATABASE = "00000000-0000-4000-8000-000000000001";

/**
 * `npm run dev:cloudflare` gives the Worker a value from .env.local only if its name is
 * declared here, and warns about a declared one that is missing. (A .dev.vars file would
 * need the same, and replaces .env.local if there is one.) Not declared for a deploy,
 * where a missing one could refuse it: there the keys are set on the Worker itself.
 */
function localBindings() {
  // The second is written by `npm run accounts:setup`, and wins, as in Vite.
  const local = Object.assign(
    {},
    ...[".env.local", ".env.development.local"].filter(existsSync).map((file) => parseEnv(readFileSync(file, "utf8"))),
  );
  const names = [...KEYS, ...[...OPTIONAL_SETTINGS, PASSWORD].filter((setting) => local[setting])];
  return {
    ...Object.fromEntries(names.map((key) => [key, bindings.secret()])),
    // Workers AI has no local copy. The real one needs a Cloudflare sign-in to start, and uses the day's Neurons.
    AI: bindings.ai({ dev: { remote: local.AI_PROVIDER === "workers-ai" } }),
  };
}

export default defineConfig(({ mode }) => ({
  worker: defineWorker({
    name,
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-24",
    // The site, and www, which the Worker sends to it (src/lib/site-address.ts, not imported
    // here for the reason at LIMIT_LOGIN). A deploy makes their DNS records and certificates.
    domains: ["searchforparadise.com", "www.searchforparadise.com"],
    // Kept only to send older links to the site. No address per version or branch.
    workersDev: true,
    previewUrls: false,
    // Logs in the dashboard, without trip dates and places from the addresses.
    observability: { enabled: true, redactQueryString: true },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      // Every request, static files too: the preview password is checked in the Worker.
      // Once it goes: ["/*", "!/_next/static/*", "!/*/_next/static/*"].
      runWorkerFirst: true,
    },
    // One place's 12Go name (src/lib/timetable/resolver.ts), one timetable (service.ts) and up to five road legs
    // (src/lib/roads/service.ts) at a time.
    triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })],
    exports: {
      SharedState: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      // Agoda's licence: this bucket must stay private. Never turn on its r2.dev address
      // or connect a domain to it.
      HOTELS: bindings.r2({ name: "search-for-paradise-hotels" }),
      DB: bindings.d1(DATABASE),
      // Route and place ideas (src/lib/ai/workers-ai.ts).
      AI: bindings.ai(),
      SHARED: bindings.durableObject({ worker: name, exportName: "SharedState" }),
      LIMIT_PRICES: perMinute("1001", REQUESTS_PER_MINUTE.prices),
      LIMIT_FLIGHTS: perMinute("1002", REQUESTS_PER_MINUTE.flights),
      LIMIT_TIMETABLE: perMinute("1003", REQUESTS_PER_MINUTE.timetable),
      LIMIT_HOTELS: perMinute("1004", REQUESTS_PER_MINUTE.hotels),
      LIMIT_IDEAS: perMinute("1011", REQUESTS_PER_MINUTE.ideas),
      LIMIT_SIGNIN: perMinute("1008", REQUESTS_PER_MINUTE.signin),
      LIMIT_ACCOUNT: perMinute("1009", REQUESTS_PER_MINUTE.account),
      LIMIT_FEEDBACK: perMinute("1010", REQUESTS_PER_MINUTE.feedback),
      LIMIT_COUNT: perMinute("1012", REQUESTS_PER_MINUTE.count),
      LIMIT_ROADS: perMinute("1007", REQUESTS_PER_MINUTE.roads),
      // MAX_FAILED_LOGINS in src/lib/preview-lock.ts. Not imported: `vite dev` can't load a
      // file in the Worker once this one has imported it.
      LIMIT_LOGIN: perMinute("1006", 10),
      ...(mode === "development" ? { DB: bindings.d1({ id: LOCAL_DATABASE, name: "accounts-local" }), ...localBindings() } : {}),
    },
  }),
}));
