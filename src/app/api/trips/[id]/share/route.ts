import { answer, notFound, signedInWrite } from "@/lib/accounts/http";
import { countQuietly } from "@/lib/counts/service";
import { platform } from "@/lib/platform";

type Context = RouteContext<"/api/trips/[id]/share">;

/** POST gives the trip's read-only link: { token }, for /shared/<token>. */
export const POST = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    const shared = await accounts.trips.share(session.userId, (await params).id);
    if (!shared) return notFound();
    if (shared.isNew) await countQuietly(platform.counts, "trip-shared");
    return answer({ token: shared.token });
  });

/** DELETE stops every link to the trip. */
export const DELETE = (request: Request, { params }: Context) =>
  signedInWrite(request, async (accounts, session) => {
    await accounts.trips.unshare(session.userId, (await params).id);
    return new Response(null, { status: 204 });
  });
