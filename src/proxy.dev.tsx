// `npm run dev` only, by its name (see pageExtensions in next.config.ts): the preview
// password, if .env.local has one. On Cloudflare worker/index.ts does this.

import { type NextRequest, NextResponse } from "next/server";
import { createLoginGuard, previewLock } from "@/lib/preview-lock";
import { createMemoryStore } from "@/lib/store";
import { visitorOf } from "@/lib/visitor";

const guard = createLoginGuard(createMemoryStore());

export async function proxy(request: NextRequest) {
  const refused = await previewLock({
    authorization: request.headers.get("authorization"),
    visitor: visitorOf(request),
    password: process.env.PREVIEW_PASSWORD,
    openWithoutPassword: true,
    guard,
  });
  return refused ?? NextResponse.next();
}
