// The Cloudflare side of src/lib/platform (see vite.config.ts).

import { env } from "cloudflare:workers";
import type { Database } from "../src/lib/accounts/database";
import { sendFeedbackEmail, sendSignInEmail } from "../src/lib/accounts/email";
import { type Accounts, createAccounts } from "../src/lib/accounts/service";
import { createCounts } from "../src/lib/counts/service";
import { createFeedback, type FeedbackBox } from "../src/lib/feedback/service";
import type { LimitedRoute, Platform } from "../src/lib/platform/types";
import type { LegTimetable } from "../src/lib/timetable/twelve-go";
import type { SharedState, SharedStateName } from "./shared-state";

const limiters: Record<LimitedRoute, RateLimit> = {
  prices: env.LIMIT_PRICES,
  flights: env.LIMIT_FLIGHTS,
  timetable: env.LIMIT_TIMETABLE,
  roads: env.LIMIT_ROADS,
  hotels: env.LIMIT_HOTELS,
  ideas: env.LIMIT_IDEAS,
  signin: env.LIMIT_SIGNIN,
  account: env.LIMIT_ACCOUNT,
  feedback: env.LIMIT_FEEDBACK,
  count: env.LIMIT_COUNT,
};

const objects = env.SHARED as unknown as DurableObjectNamespace<SharedState>;
const shared = (name: SharedStateName) => objects.getByName(name);

/** The object can restart mid-request (a deploy, say): answer as when the service is down. */
const failed = (name: SharedStateName, error: unknown) =>
  console.error(`[shared-state] ${name}: ${error instanceof Error ? error.name : "error"}`);

/**
 * Off without the database, the secret or a way to send links (docs/accounts.md).
 * MAGIC_LINKS_TO_CONSOLE=1 is for local runs, and wins: they then never send an email.
 */
function accountsFrom(settings: Record<string, unknown>): Accounts | null {
  const { DB, BETTER_AUTH_SECRET: secret, GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = settings;
  const { RESEND_API_KEY: resendKey } = settings;
  const toConsole = settings.MAGIC_LINKS_TO_CONSOLE === "1";
  if (!DB || typeof secret !== "string" || !secret) return null;
  if (!toConsole && (typeof resendKey !== "string" || !resendKey)) return null;
  return createAccounts({
    db: DB as Database,
    secret,
    google: typeof clientId === "string" && typeof clientSecret === "string" && clientId && clientSecret ? { clientId, clientSecret } : null,
    deliver: async (email, url, code) => {
      if (toConsole) console.log(`[accounts] sign-in code ${code}, or link (local, no email sent): ${url}`);
      else await sendSignInEmail(resendKey as string, email, url, code);
    },
    allowAddress: (key) => shared("login").linkAllowed(key),
    codes: {
      tryCode: (key, visitor) => shared("login").tryCode(key, visitor),
      codeWorked: (key, visitor) => shared("login").codeWorked(key, visitor),
    },
  });
}

/** Without a way to send email, feedback is only stored. MAGIC_LINKS_TO_CONSOLE is as above. */
function feedbackFrom({ DB, RESEND_API_KEY: resendKey, MAGIC_LINKS_TO_CONSOLE: toConsole }: Record<string, unknown>): FeedbackBox | null {
  if (!DB) return null;
  return createFeedback({
    db: DB as Database,
    deliver: async (feedback, isLast) => {
      if (toConsole === "1") console.log(`[feedback] stored (local, no email sent): ${JSON.stringify(feedback)}`);
      else if (typeof resendKey === "string" && resendKey) await sendFeedbackEmail(resendKey, feedback, isLast);
    },
  });
}

export const platform: Platform = {
  feedback: feedbackFrom(env as unknown as Record<string, unknown>),
  counts: env.DB ? createCounts({ db: env.DB as unknown as Database }) : null,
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
      // Loaded only here: it brings the whole list of places.
      const [{ withoutAi }, { placeEntries }] = await Promise.all([import("../src/lib/suggest/service"), import("../src/lib/place-index")]);
      return withoutAi(request, placeEntries, "failed");
    }
  },

  async understand(text, visitor) {
    try {
      return await shared("suggest").understand(text, visitor);
    } catch (error) {
      failed("suggest", error);
      return { ok: false, error: "failed" };
    }
  },

  async ideas(request, visitor) {
    try {
      return await shared("suggest").ideas(request, visitor);
    } catch (error) {
      failed("suggest", error);
      return { ok: false, error: "failed" };
    }
  },
};
