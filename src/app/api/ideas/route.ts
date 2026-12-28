import type { NextRequest } from "next/server";
import { isKnownPlace } from "@/lib/place-index";
import { platform } from "@/lib/platform";
import { describeRequestSchema, ideasRequestSchema } from "@/lib/suggest/describe";
import { errorResponse } from "@/lib/suggest/errors";
import { visitorOf } from "@/lib/visitor";

/**
 * POST /api/ideas. With { text }, a trip described in words: what we understood of it.
 * With that, as ids and choices: 3 to 6 places from our list. The AI's limits cover both,
 * with /api/suggest's; past them, answers come from our own data.
 */
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  const words = describeRequestSchema.safeParse(body);
  const wanted = ideasRequestSchema.safeParse(body);
  if (!words.success && !(wanted.success && wanted.data.anchorIds.every(isKnownPlace))) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const visitor = visitorOf(request);
  if (!(await platform.allow("ideas", visitor))) return errorResponse("busy");
  // Past this one there are still places, just without the AI.
  const mayAskAi = await platform.allow("suggest", visitor);
  const result = words.success ? await platform.understand(words.data.text, visitor, mayAskAi) : await platform.ideas(wanted.data!, visitor, mayAskAi);
  if (!result.ok) return errorResponse(result.error);
  const { generatedBy } = result;
  return Response.json("ideas" in result ? { generatedBy, ideas: result.ideas } : { generatedBy, understood: result.understood });
}
