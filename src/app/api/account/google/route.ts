import { notFound, write } from "@/lib/accounts/http";
import { safeNext } from "@/lib/accounts/paths";

/** POST /api/account/google answers with the Google page to go to: { url }. */
export const POST = (request: Request) =>
  write(request, "signin", async (accounts) => {
    if (!accounts.hasGoogle) return notFound();
    const body = await request.json().catch(() => null);
    return accounts.startGoogle(request, safeNext(body?.next));
  });
