// SERVER ONLY. The password on the private preview: HTTP Basic Auth, any username.
// worker/index.ts puts it in front of every route on Cloudflare; src/proxy.dev.tsx does
// under `npm run dev`, when .env.local has a PREVIEW_PASSWORD.

import { createHash, timingSafeEqual } from "node:crypto";
import type { Store } from "./store";

/** Wrong passwords one address may send before it is locked out, even with the right one. */
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;

/** Counts wrong passwords by address. Either call may throw: the lock then stays shut. */
export interface LoginGuard {
  isLocked(visitor: string): boolean | Promise<boolean>;
  /** Counts one; true when the address is now locked out. */
  failed(visitor: string): boolean | Promise<boolean>;
}

/** The count starts at the first wrong password and is forgotten LOCKOUT_MS later. */
export function createLoginGuard(store: Store, now = Date.now) {
  const read = (visitor: string) => store.get<{ count: number; ends: number }>(`login:${visitor}`, now());
  return {
    isLocked: (visitor: string) => (read(visitor)?.count ?? 0) >= MAX_FAILED_LOGINS,
    failed(visitor: string) {
      const { count, ends } = read(visitor) ?? { count: 0, ends: now() + LOCKOUT_MS };
      if (count < MAX_FAILED_LOGINS) store.set(`login:${visitor}`, { count: count + 1, ends }, ends);
      return count + 1 >= MAX_FAILED_LOGINS;
    },
  } satisfies LoginGuard;
}

/** Equal-length digests, so the time taken says nothing about the password or its length. */
const digest = (text: string) => createHash("sha256").update(text).digest();
const matches = (given: string, password: string) => timingSafeEqual(digest(given), digest(password));

/** The password in an Authorization header; null when it holds no Basic login. */
function givenPassword(header: string | null): string | null {
  const encoded = /^basic +(\S+)$/i.exec(header?.trim() ?? "")?.[1];
  if (!encoded) return null;
  const login = Buffer.from(encoded, "base64").toString("utf8");
  // The username ends at the first colon; a password may hold more of them.
  return login.includes(":") ? login.slice(login.indexOf(":") + 1) : "";
}

/** True when the header holds the right password. Never when no password is set. */
export function hasPassword(authorization: string | null, password: string | undefined): boolean {
  const given = givenPassword(authorization);
  return Boolean(password) && given !== null && matches(given, password!);
}

const NO_INDEX = "noindex, nofollow";

const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": NO_INDEX,
      ...headers,
    },
  });

/** Null when the request may go on; otherwise the answer to give instead. */
export async function previewLock({
  authorization,
  visitor,
  password,
  openWithoutPassword = false,
  guard,
}: {
  authorization: string | null;
  visitor: string;
  password: string | undefined;
  /** Local development only. Anywhere else a missing password shuts the site. */
  openWithoutPassword?: boolean;
  guard: LoginGuard;
}): Promise<Response | null> {
  if (!password) return openWithoutPassword ? null : refuse(503, "Preview not configured");

  const given = givenPassword(authorization);
  const askForLogin = () =>
    refuse(401, "Password needed", { "WWW-Authenticate": 'Basic realm="Preview", charset="UTF-8"' });
  if (given === null) return askForLogin();

  const right = matches(given, password);
  let locked: boolean;
  try {
    locked = right ? await guard.isLocked(visitor) : await guard.failed(visitor);
  } catch {
    return refuse(503, "Preview unavailable: try again in a minute");
  }
  if (locked) {
    return refuse(429, "Too many wrong passwords: try again in 15 minutes", { "Retry-After": String(LOCKOUT_MS / 1000) });
  }
  return right ? null : askForLogin();
}

/** The same response, telling search engines to keep out. */
export function withNoIndex(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("X-Robots-Tag", NO_INDEX);
  return copy;
}
