// The Cloudflare Worker: one address, the preview password, then vinext serves the app. SharedState
// holds what every server must agree on.

/// <reference types="vite/types/importMeta.d.ts" />
import app from "vinext/server/fetch-handler";
import type { Database } from "../src/lib/accounts/database";
import { deleteExpired } from "../src/lib/accounts/trips";
import { deleteOldFeedback } from "../src/lib/feedback/service";
import { type LoginGuard, previewLock, withNoIndex } from "../src/lib/preview-lock";
import { siteAddressFor } from "../src/lib/site-address";
import { visitorOf } from "../src/lib/visitor";
import type { SharedState, SharedStateName } from "./shared-state";

export { SharedState } from "./shared-state";

const REMEMBER_MS = 60_000;
/** Addresses that logged in on this server in the last minute, so a page's many files don't each ask SharedState. */
let loggedIn = new Map<string, number>();

const sharedState = (env: Env, name: SharedStateName) =>
  (env.SHARED as unknown as DurableObjectNamespace<SharedState>).getByName(name);

function guardFor(env: Env): LoginGuard {
  const shared = sharedState(env, "login");
  return {
    async isLocked(visitor) {
      const now = Date.now();
      if ((loggedIn.get(visitor) ?? 0) > now) return false;
      const locked = await shared.loginLocked(visitor);
      if (!locked) {
        if (loggedIn.size >= 1000) loggedIn = new Map();
        loggedIn.set(visitor, now + REMEMBER_MS);
      }
      return locked;
    },
    async failed(visitor) {
      loggedIn.delete(visitor);
      // Keeps a flood of guesses away from SharedState, which has locked the address by then.
      if (!(await env.LIMIT_LOGIN.limit({ key: visitor })).success) return true;
      return shared.loginFailed(visitor);
    },
  };
}

export default {
  async fetch(request, env, ctx) {
    const address = siteAddressFor(request.url);
    if (address) return withNoIndex(new Response(null, { status: 301, headers: { Location: address } }));
    const refused = await previewLock({
      authorization: request.headers.get("authorization"),
      visitor: visitorOf(request),
      // A secret, so it is not in cloudflare.config.ts except for local runs.
      password: (env as unknown as { PREVIEW_PASSWORD?: string }).PREVIEW_PASSWORD,
      // Replaced when built: always false in a deployed Worker.
      openWithoutPassword: import.meta.env.DEV,
      guard: guardFor(env),
    });
    if (refused) return withNoIndex(refused);
    // vinext leaves these files to Cloudflare, which now sends every request here first.
    const isBuildFile = new URL(request.url).pathname.startsWith("/_next/static/");
    return withNoIndex(isBuildFile ? await env.ASSETS.fetch(request) : await app.fetch(request, env, ctx));
  },

  /** Every 15 minutes (cloudflare.config.ts). Waits, as the lookups would stop with this run. */
  async scheduled(_controller, env) {
    const runs = [
      // Both do nothing unless TWELVE_GO_RESOLVER and TWELVE_GO_PREFETCH say "on".
      sharedState(env, "12go").resolveNext(),
      sharedState(env, "12go").warmTimetables(),
      sharedState(env, "roads").warmRoads(),
      deleteExpired(env.DB as unknown as Database),
      deleteOldFeedback(env.DB as unknown as Database),
    ];
    // None stops another; one that failed still fails the run.
    await Promise.allSettled(runs);
    await Promise.all(runs);
  },
} satisfies ExportedHandler<Env>;
