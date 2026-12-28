// SERVER ONLY. Better Auth, set up to keep an email address and nothing else about a person.

import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import { magicLink } from "better-auth/plugins/magic-link";
import type { Database } from "./database";
import { CODE_TRIES, LINK_MINUTES, SESSION_DAYS } from "./limits";
import { forgetPendingSignIns } from "./trips";

export type AuthOptions = {
  /** "https://example.com": where links lead and the only origin trusted. */
  origin: string;
  db: Database;
  secret: string;
  google: { clientId: string; clientSecret: string } | null;
  sendLink(email: string, token: string, next: string): Promise<void>;
};

const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scope: null,
};

export function createAuth({ origin, db, secret, google, sendLink }: AuthOptions) {
  return betterAuth({
    baseURL: origin,
    basePath: "/api/auth",
    secret,
    // Better Auth recognises a D1 database by itself.
    database: db as never,
    trustedOrigins: [origin],
    emailAndPassword: { enabled: false },
    socialProviders: google
      ? {
          google: {
            ...google,
            // Without "profile", Google never sends a name or picture.
            disableDefaultScope: true,
            scope: ["openid", "email"],
            includeGrantedScopes: false,
            disableIdTokenSignIn: true,
            mapProfileToUser: () => ({ name: "", image: undefined }),
          },
        }
      : {},
    session: {
      // Fixed: reading a session writes nothing, and it always ends.
      expiresIn: SESSION_DAYS * 24 * 60 * 60,
      disableSessionRefresh: true,
      // Every check reads the database, so signing out or deleting counts at once.
      cookieCache: { enabled: false },
    },
    account: {
      // In an encrypted cookie: sign-in state is then never in the table of link tokens.
      storeStateStrategy: "cookie",
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: "", image: null } }) },
        update: { before: async (user) => ({ data: { ...user, name: "", image: null } }) },
      },
      session: {
        create: {
          before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
          after: (session) => forgetPendingSignIns(db, session.userId),
        },
      },
      // Google's tokens are only needed while signing in; the ID token names the person.
      account: {
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
    },
    advanced: {
      useSecureCookies: origin.startsWith("https:"),
      ipAddress: { disableIpTracking: true },
    },
    // Ours instead (service.ts): this one needs the address it no longer keeps.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    plugins: [
      magicLink({
        expiresIn: LINK_MINUTES * 60,
        storeToken: "hashed",
        sendMagicLink: ({ email, token, url }) => sendLink(email, token, new URL(url).searchParams.get("callbackURL") ?? "/"),
      }),
      // The code in the same email. service.ts makes and sends it, so this never sends one.
      emailOTP({
        otpLength: 6,
        expiresIn: LINK_MINUTES * 60,
        allowedAttempts: CODE_TRIES,
        // Keyed: a plain hash of six digits is undone by trying them all.
        storeOTP: { hash: async (code) => createHmac("sha256", secret).update(`sign-in-code:${code}`).digest("base64url") },
        sendVerificationOTP: async () => {
          throw new Error("codes go out with the link");
        },
      }),
    ],
  });
}
