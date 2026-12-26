import { z } from "zod";
import { answer, invalid, notFound, signedInWrite } from "@/lib/accounts/http";
import { MAX_TITLE_LENGTH } from "@/lib/accounts/title";

const bodySchema = z.object({ title: z.string().trim().min(1).max(MAX_TITLE_LENGTH) });
type Context = RouteContext<"/api/trips/[id]">;

export const PATCH = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid();
    const { id } = await params;
    return (await accounts.trips.rename(session.userId, id, body.data.title)) ? answer({ title: body.data.title }) : notFound();
  });

export const DELETE = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    await accounts.trips.remove(session.userId, (await params).id);
    return new Response(null, { status: 204 });
  });
