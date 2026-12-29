// SERVER ONLY. Accounts and saved trips. Better Auth is loaded at the first request that
// needs it, so pages without an account don't pay for it.

import { createHmac } from "node:crypto";
import type { AuthOptions, createAuth } from "./auth";
import type { Database } from "./database";
import { createTripStore, deleteUser } from "./trips";

/** How recent the sign-in must be to delete the account. */
export const RECENT_SIGN_IN_MS = 15 * 60 * 1000;

export type Session = { userId: string; email: string; emailVerified: boolean; signedInAt: number };

export type AccountsOptions = Pick<AuthOptions, "db" | "secret" | "google"> & {
  db: Database;
  /** Sends one sign-in link, and the code that does the same. */
  deliver(email: string, url: string, code: string): Promise<void>;
  /** Counts a link for an address, named by a keyed hash. False when it has had too many. */
  allowAddress(key: string): Promise<boolean>;
  /** Counts wrong codes, by the same hash and by visitor (code-guard.ts). */
  codes: {
    tryCode(key: string, visitor: string): Promise<boolean>;
    codeWorked(key: string, visitor: string): Promise<void>;
  };
};

export function createAccounts({ db, secret, google, deliver, allowAddress, codes }: AccountsOptions) {
  let current: { origin: string; auth: Promise<ReturnType<typeof createAuth>> } | null = null;

  /** Names an address in the limits without holding it. */
  const keyOf = (address: string) => createHmac("sha256", secret).update(address).digest("base64url");

  function authFor(origin: string) {
    if (current?.origin !== origin) {
      const auth = import("./auth").then(({ createAuth }) =>
        createAuth({
          origin,
          db,
          secret,
          google,
          sendLink: async (email, token, next) => {
            // Replaces the address's last code.
            const code = await (await authFor(origin)).api.createVerificationOTP({ body: { email, type: "sign-in" } });
            await deliver(email, `${origin}/sign-in/confirm?token=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`, code);
          },
        }),
      );
      current = { origin, auth };
      // A failed load is tried again.
      auth.catch(() => (current = null));
    }
    return current!.auth;
  }

  /** Better Auth's own answer, with only the headers it needs. */
  async function ask(request: Request, path: string, body?: unknown): Promise<Response> {
    const { origin } = new URL(request.url);
    const headers = new Headers({ origin });
    const cookie = request.headers.get("cookie");
    if (cookie) headers.set("cookie", cookie);
    if (body !== undefined) headers.set("content-type", "application/json");
    const auth = await authFor(origin);
    return auth.handler(
      new Request(`${origin}/api/auth${path}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) }),
    );
  }

  /** Back to the sign-in page, which reads the "error" Better Auth adds. */
  const failedPath = (next: string) => `/sign-in?next=${encodeURIComponent(next)}`;

  return {
    hasGoogle: google !== null,
    trips: createTripStore(db),

    async session(origin: string, headers: Headers): Promise<Session | null> {
      // No cookie, no session: nothing to load or look up.
      if (!headers.get("cookie")?.includes("better-auth.session_token=")) return null;
      const found = await (await authFor(origin)).api.getSession({ headers: new Headers({ cookie: headers.get("cookie")! }) });
      return found && { userId: found.user.id, email: found.user.email, emailVerified: found.user.emailVerified, signedInAt: new Date(found.session.createdAt).getTime() };
    },

    /** The same answer whether or not the address has an account. */
    async sendLink(request: Request, email: string, next: string): Promise<"sent" | "busy"> {
      const address = email.toLowerCase();
      if (!(await allowAddress(keyOf(address)))) return "busy";
      const answer = await ask(request, "/sign-in/magic-link", { email: address, callbackURL: next });
      if (!answer.ok) throw new Error(`sign-in link: ${answer.status}`);
      return "sent";
    },

    /** Uses up a link's token: a redirect to `next` with the session cookie, or back to the sign-in page. */
    async confirm(request: Request, token: string, next: string): Promise<Response> {
      const answer = await ask(
        request,
        `/magic-link/verify?${new URLSearchParams({ token, callbackURL: next, errorCallbackURL: failedPath(next) })}`,
      );
      // 303: the browser opens the next page with GET, after the form's POST.
      return new Response(null, { status: answer.headers.has("location") ? 303 : 400, headers: answer.headers });
    },

    /** Uses up the code last sent to an address. A new session's cookies, or why there is none. */
    async signInWithCode(request: Request, email: string, code: string, visitor: string): Promise<{ cookies: string[] } | "wrong" | "too-many"> {
      const address = email.toLowerCase();
      if (!(await codes.tryCode(keyOf(address), visitor))) return "too-many";
      const answer = await ask(request, "/sign-in/email-otp", { email: address, otp: code });
      if (answer.status >= 500) throw new Error(`sign-in code: ${answer.status}`);
      if (!answer.ok) return "wrong";
      await codes.codeWorked(keyOf(address), visitor);
      // Not the answer itself: it holds the session's token, which scripts must not see.
      return { cookies: answer.headers.getSetCookie() };
    },

    /** Google's page to go to, with the cookie that ties the answer to this browser. */
    async startGoogle(request: Request, next: string): Promise<Response> {
      return ask(request, "/sign-in/social", {
        provider: "google",
        callbackURL: next,
        errorCallbackURL: failedPath(next),
        disableRedirect: true,
      });
    },

    finishGoogle: (request: Request): Promise<Response> => ask(request, `/callback/google${new URL(request.url).search}`),

    signOut: (request: Request): Promise<Response> => ask(request, "/sign-out", {}),

    /** False when the sign-in is too long ago. */
    async deleteAccount(session: Session): Promise<boolean> {
      if (Date.now() - session.signedInAt > RECENT_SIGN_IN_MS) return false;
      await deleteUser(db, session.userId, session.email);
      return true;
    },
  };
}

export type Accounts = ReturnType<typeof createAccounts>;
