// SERVER ONLY. What every accounts route checks before it does anything.

// "@/lib/platform", never a relative path: the Cloudflare build swaps that name (vite.config.ts).
import { platform } from "@/lib/platform";
import { visitorOf } from "@/lib/visitor";
import type { Accounts, Session } from "./service";

export const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

export const notFound = () => answer({ error: "not-found" }, 404);
export const invalid = () => answer({ error: "invalid" }, 400);
export const busy = () => answer({ error: "busy" }, 429, { "Retry-After": "60" });

/** Another site can make a browser send a request here, but not hide that it did. */
const fromThisSite = (request: Request) =>
  request.headers.get("origin") === new URL(request.url).origin || request.headers.get("sec-fetch-site") === "same-origin";

/** Runs a write from one of our own pages. 404 wherever accounts are off. */
export async function write(
  request: Request,
  limit: "signin" | "account",
  run: (accounts: Accounts) => Promise<Response>,
): Promise<Response> {
  const { accounts } = platform;
  if (!accounts) return notFound();
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  if (!(await platform.allow(limit, visitorOf(request)))) return busy();
  try {
    return await run(accounts);
  } catch (error) {
    // The kind only: messages can hold an address or a trip.
    console.error(`[accounts] ${new URL(request.url).pathname}: ${error instanceof Error ? error.name : "error"}`);
    return answer({ error: "failed" }, 500);
  }
}

/** The same, for someone signed in. */
export const signedInWrite = (request: Request, run: (accounts: Accounts, session: Session) => Promise<Response>) =>
  write(request, "account", async (accounts) => {
    const session = await accounts.session(new URL(request.url).origin, request.headers);
    return session ? run(accounts, session) : answer({ error: "signed-out" }, 401);
  });
