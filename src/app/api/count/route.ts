import { fromOurPage, invalid, notFound } from "@/lib/accounts/http";
import { type CountedEvent, FROM_BROWSER } from "@/lib/counts/events";
import { platform } from "@/lib/platform";

const MAX_LENGTH = 40;

/** POST /api/count adds one to today's total of the event named in the body. Nothing else is read or kept. */
export const POST = (request: Request) =>
  fromOurPage(request, "count", async () => {
    if (!platform.counts) return notFound();
    const event = await request.text();
    if (event.length > MAX_LENGTH || !FROM_BROWSER.includes(event as CountedEvent)) return invalid();
    await platform.counts.add(event as CountedEvent);
    return new Response(null, { status: 204 });
  });
