import { invalid, write } from "@/lib/accounts/http";
import { safeNext } from "@/lib/accounts/paths";

/** The "Sign in" button on /sign-in/confirm: a plain form, so it works before scripts load. */
export const POST = (request: Request) =>
  write(request, "account", async (accounts) => {
    const form = await request.formData().catch(() => null);
    const token = form?.get("token");
    if (typeof token !== "string" || !token || token.length > 100) return invalid();
    return accounts.confirm(request, token, safeNext(form?.get("next")));
  });
