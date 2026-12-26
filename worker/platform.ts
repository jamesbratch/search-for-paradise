// The Cloudflare side of src/lib/platform (see vite.config.ts).

import { env } from "cloudflare:workers";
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
};

const objects = env.SHARED as unknown as DurableObjectNamespace<SharedState>;
const shared = (name: SharedStateName) => objects.getByName(name);

/** The object can restart mid-request (a deploy, say): answer as when the service is down. */
const failed = (name: SharedStateName, error: unknown) =>
  console.error(`[shared-state] ${name}: ${error instanceof Error ? error.name : "error"}`);

export const platform: Platform = {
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
