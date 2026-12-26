// SERVER ONLY. The signed-in person, for pages. Route handlers use http.ts.

import { headers } from "next/headers";
import { platform } from "@/lib/platform";
import type { Session } from "./service";

/** Null when nobody is signed in, or there are no accounts. */
export async function pageSession(): Promise<Session | null> {
  if (!platform.accounts) return null;
  const requestHeaders = await headers();
  // The address the page was opened at, as a route handler sees it in request.url.
  const host = requestHeaders.get("host") ?? "localhost";
  const scheme = /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
  return platform.accounts.session(`${scheme}://${host}`, requestHeaders);
}
