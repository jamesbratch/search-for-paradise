import { busy, notFound } from "@/lib/accounts/http";
import { platform } from "@/lib/platform";
import { visitorOf } from "@/lib/visitor";

/** Where Google sends people back to: the only address of Better Auth's own that is open. */
export async function GET(request: Request) {
  if (!platform.accounts) return notFound();
  if (!(await platform.allow("account", visitorOf(request)))) return busy();
  return platform.accounts.finishGoogle(request);
}
