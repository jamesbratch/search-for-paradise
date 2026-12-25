import type { NextRequest } from "next/server";
import { platform } from "@/lib/platform";
import { hasPassword } from "@/lib/preview-lock";
import { ADMIN_VIEWS, type AdminView } from "@/lib/timetable/twelve-go";

/**
 * GET /api/admin/12go-names: the 12Go slugs confirmed while running, ready to replace
 * data/12go-names-learned.json. ?view=lookups: places without one, for
 * data/12go-lookups.json. ?view=progress: how far the background resolver is.
 *
 * Checks the preview password itself, so it stays shut when the site opens to the public.
 */
export async function GET(request: NextRequest) {
  const password = process.env.PREVIEW_PASSWORD;
  const localWithoutPassword = !password && process.env.NODE_ENV !== "production";
  if (!localWithoutPassword && !hasPassword(request.headers.get("authorization"), password)) {
    return new Response("Password needed", {
      status: 401,
      headers: { "Cache-Control": "no-store", "WWW-Authenticate": 'Basic realm="Preview", charset="UTF-8"' },
    });
  }
  const view = request.nextUrl.searchParams.get("view") ?? "names";
  if (!ADMIN_VIEWS.includes(view as AdminView)) {
    return Response.json({ error: `view is one of: ${ADMIN_VIEWS.join(", ")}` }, { status: 400 });
  }
  return new Response(await platform.twelveGoExport(view as AdminView), {
    headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" },
  });
}
