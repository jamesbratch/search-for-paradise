import { answer, notFound, signedInWrite } from "@/lib/accounts/http";

type Context = RouteContext<"/api/trips/[id]/share">;

/** POST gives the trip's read-only link: { token }, for /shared/<token>. */
export const POST = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    const token = await accounts.trips.share(session.userId, (await params).id);
    return token ? answer({ token }) : notFound();
  });

/** DELETE stops every link to the trip. */
export const DELETE = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    await accounts.trips.unshare(session.userId, (await params).id);
    return new Response(null, { status: 204 });
  });
