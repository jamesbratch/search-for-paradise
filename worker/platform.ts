// The Cloudflare side of src/lib/platform (see vite.config.ts).

import { env } from "cloudflare:workers";
import type { Database } from "../src/lib/accounts/database";
import { type Accounts, createAccounts } from "../src/lib/accounts/service";
import type { LimitedRoute, Platform } from "../src/lib/platform/types";
import type { LegTimetable } from "../src/lib/timetable/twelve-go";
import type { SharedState, SharedStateName } from "./shared-state";

const limiters: Record<LimitedRoute, RateLimit> = {
  prices: env.LIMIT_PRICES,
  flights: env.LIMIT_FLIGHTS,
  timetable: env.LIMIT_TIMETABLE,
  roads: env.LIMIT_ROADS,
  hotels: env.LIMIT_HOTELS,
  suggest: env.LIMIT_SUGGEST,
  signin: env.LIMIT_SIGNIN,
  account: env.LIMIT_ACCOUNT,
};

const objects = env.SHARED as unknown as DurableObjectNamespace<SharedState>;
const shared = (name: SharedStateName) => objects.getByName(name);

/** The object can restart mid-request (a deploy, say): answer as when the service is down. */
const failed = (name: SharedStateName, error: unknown) =>
  console.error(`[shared-state] ${name}: ${error instanceof Error ? error.name : "error"}`);

/**
 * A local trial (docs/accounts.md): a deployed Worker has none of these, so accounts are
 * off there. Links go to the console, as there is no email provider yet.
 */
function accountsFrom(settings: Record<string, unknown>): Accounts | null {
  const { DB, BETTER_AUTH_SECRET: secret, GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = settings;
  if (!DB || typeof secret !== "string" || !secret || settings.MAGIC_LINKS_TO_CONSOLE !== "1") return null;
  return createAccounts({
    db: DB as Database,
    secret,
    google: typeof clientId === "string" && typeof clientSecret === "string" && clientId && clientSecret ? { clientId, clientSecret } : null,
    deliver: async (_email, url) => console.log(`[accounts] sign-in link (trial, no email sent): ${url}`),
    allowAddress: (key) => shared("login").linkAllowed(key),
  });
}

export const platform: Platform = {
  accounts: accountsFrom(env as unknown as Record<string, unknown>),

  allow: async (route, visitor) => (await limiters[route].limit({ key: visitor })).success,

  // scripts/build-place-hotels.mjs writes one ready-made answer per place, so nothing is
  // parsed here. It writes one for places without hotels too: a missing file is a fault.
  hotels: async (place) => (await env.HOTELS.get(`places/${place.id}.json`))?.body ?? null,

  async timetable(from, to) {
    try {
      // The remote call's type forgets that names and slugs are pairs.
      return (await shared("12go").timetable(from.id, to.id)) as LegTimetable;
    } catch (error) {
      failed("12go", error);
      return { outcome: { status: "error", reason: "network" }, slugs: { from: null, to: null } };
    }
  },

  // Left to fail: an export that looked empty could be saved over the real file.
  twelveGoExport: async (view) => shared("12go").twelveGoExport(view),

  async road(from, to) {
    try {
      return await shared("roads").road(from.id, to.id);
    } catch (error) {
      failed("roads", error);
      return null;
    }
  },

  async flightPreview(query) {
    try {
      return await shared("flights").flightPreview(query);
    } catch (error) {
      failed("flights", error);
      return { status: "unavailable", month: null, airports: null, direct: null, withStops: null, liveUrl: null };
    }
  },

  async suggest(request, visitor) {
    try {
      return await shared("suggest").suggest(request, visitor);
    } catch (error) {
      failed("suggest", error);
      return { ok: false, error: "failed" };
    }
  },
};
