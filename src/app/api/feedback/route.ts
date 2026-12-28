import { z } from "zod";
import { answer, busy, fromOurPage, invalid, notFound } from "@/lib/accounts/http";
import { MAX_LENGTH, pagePath } from "@/lib/feedback/details";
import { platform } from "@/lib/platform";

const optional = (max: number) => z.string().trim().max(max).default("");
const bodySchema = z.object({
  tryingTo: optional(MAX_LENGTH.tryingTo),
  message: z.string().trim().min(1).max(MAX_LENGTH.message),
  email: optional(MAX_LENGTH.email).pipe(z.union([z.literal(""), z.email()])),
  rating: z.number().int().min(1).max(5).nullable().default(null),
  page: z.string().startsWith("/").max(MAX_LENGTH.page),
  browser: z.string().trim().min(1).max(MAX_LENGTH.browser),
  /** A field people can't see. */
  leaveEmpty: z.string().default(""),
});
/** All fields at their longest, in the widest letters. */
const MAX_BYTES = 40_000;

/** POST /api/feedback stores a message from the Feedback button and emails it to us. */
export const POST = (request: Request) =>
  fromOurPage(request, "feedback", async () => {
    if (!platform.feedback) return notFound();
    const text = await request.text();
    if (text.length > MAX_BYTES) return invalid();
    const body = bodySchema.safeParse(parse(text));
    if (!body.success) return invalid();
    const { tryingTo, message, email, rating, page, browser, leaveEmpty } = body.data;
    // A robot filled it in: let it think that worked.
    if (leaveEmpty) return answer({ sent: true });
    const result = await platform.feedback.submit({
      message: tryingTo ? `Trying to: ${tryingTo}\n\n${message}` : message,
      rating,
      page: pagePath(page),
      browser,
      email: email || null,
    });
    return result === "sent" ? answer({ sent: true }) : busy();
  });

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
