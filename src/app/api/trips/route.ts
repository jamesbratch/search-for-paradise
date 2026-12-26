import { answer, invalid, signedInWrite } from "@/lib/accounts/http";
import { readTrip, tripTitle } from "@/lib/accounts/paths";
import { serializeTrip } from "@/lib/trip-url";

/** POST /api/trips saves { trip }, the text after "/trip?". The same trip again is kept once. */
export const POST = (request: Request) =>
  signedInWrite(request, async (accounts, session) => {
    const body = await request.json().catch(() => null);
    const trip = readTrip(body?.trip);
    if (!trip) return invalid();
    const id = await accounts.trips.save(session.userId, tripTitle(trip), serializeTrip(trip));
    return id ? answer({ id }) : answer({ error: "full" }, 409);
  });
