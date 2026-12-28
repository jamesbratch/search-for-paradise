import { z } from "zod";
import { answer, invalid, write } from "@/lib/accounts/http";
import { safeNext } from "@/lib/accounts/paths";
import { visitorOf } from "@/lib/visitor";

const bodySchema = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  // People copy spaces too.
  code: z.string().max(20).transform((code) => code.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{6}$/)),
  next: z.string().optional(),
});

/** POST /api/account/code signs in with the 6-digit code from the email. */
export const POST = (request: Request) =>
  write(request, "account", async (accounts) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid();
    const { email, code, next } = body.data;
    const result = await accounts.signInWithCode(request, email, code, visitorOf(request));
    if (result === "too-many") return answer({ error: "too-many-codes" }, 429);
    // The same for a wrong, used and expired one, and for an address that never asked.
    if (result === "wrong") return answer({ error: "wrong-code" }, 400);
    const signedIn = answer({ next: safeNext(next) });
    for (const cookie of result.cookies) signedIn.headers.append("Set-Cookie", cookie);
    return signedIn;
  });
