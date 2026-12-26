import { z } from "zod";
import { answer, busy, invalid, write } from "@/lib/accounts/http";
import { safeNext } from "@/lib/accounts/paths";

const bodySchema = z.object({ email: z.string().trim().max(254).pipe(z.email()), next: z.string().optional() });

/** POST /api/account/link sends a sign-in link to an email address. */
export const POST = (request: Request) =>
  write(request, "signin", async (accounts) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid();
    return (await accounts.sendLink(request, body.data.email, safeNext(body.data.next))) === "sent" ? answer({ sent: true }) : busy();
  });
