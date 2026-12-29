import { isTurnedOn } from "@/lib/timetable/service";
import { embedHtml, parseFormParams } from "@/lib/twelve-go-form";

/**
 * GET /embed/12go-form?from=Kuta%20Lombok&to=Gili%20Trawangan&sub_id=sfp-leg: a tiny
 * page with only 12Go's search form and its "Powered by" link, for the leg card's
 * sandboxed iframe. Nothing from 12Go runs on the trip page itself, and this server
 * never contacts 12Go: the form's script loads in the traveller's browser, in the frame.
 * Only with TWELVE_GO_FORM on: else 404, so that nothing on the site frames 12Go.
 * from/to: letters, digits, spaces and hyphens only; sub_id: one of ours. Else 400.
 */
export function GET(request: Request) {
  if (!isTurnedOn(process.env.TWELVE_GO_FORM)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const params = parseFormParams(new URL(request.url).searchParams);
  const common = {
    // Only our own pages may frame it, so no one else can show our affiliate form.
    "Content-Security-Policy": "frame-ancestors 'self'",
    "X-Robots-Tag": "noindex",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
  if (!params) {
    return new Response("Bad request", {
      status: 400,
      headers: { ...common, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(embedHtml(params), {
    headers: { ...common, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
