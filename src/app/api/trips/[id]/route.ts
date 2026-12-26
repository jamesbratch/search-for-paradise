import { z } from "zod";
import { answer, invalid, notFound, signedInWrite } from "@/lib/accounts/http";
import { readTrip, titleAfterEdit } from "@/lib/accounts/paths";
import { MAX_TITLE_LENGTH } from "@/lib/accounts/title";
import { serializeTrip } from "@/lib/trip-url";

const bodySchema = z.union([
  z.strictObject({ title: z.string().trim().min(1).max(MAX_TITLE_LENGTH) }),
  z.strictObject({ trip: z.string() }),
]);
type Context = RouteContext<"/api/trips/[id]">;

/** PATCH renames the trip with { title }, or replaces it with { trip }, the text after "/trip?". */
export const PATCH = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid();
    const { id } = await params;
    if ("title" in body.data) {
      return (await accounts.trips.rename(session.userId, id, body.data.title)) ? answer({ title: body.data.title }) : notFound();
    }
    const trip = readTrip(body.data.trip);
    if (!trip) return invalid();
    const before = await accounts.trips.get(session.userId, id);
    if (!before) return notFound();
    const title = titleAfterEdit(before, trip);
    const result = await accounts.trips.update(session.userId, id, title, serializeTrip(trip));
    if (!result) return notFound();
    return result === "same" ? answer({ error: "same" }, 409) : answer({ id, title });
  });

export const DELETE = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    await accounts.trips.remove(session.userId, (await params).id);
    return new Response(null, { status: 204 });
  });
