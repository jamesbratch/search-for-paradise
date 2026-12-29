import { answer, invalid, signedInWrite } from "@/lib/accounts/http";
import { readTrip, tripTitle } from "@/lib/accounts/paths";
import { countQuietly } from "@/lib/counts/service";
import { platform } from "@/lib/platform";
import { serializeTrip } from "@/lib/trip-url";

/** POST /api/trips saves { trip }, the text after "/trip?". The same trip again is kept once. */
export const POST = (request: Request) =>
  signedInWrite(request, async (accounts, session) => {
    const body = await request.json().catch(() => null);
    const trip = readTrip(body?.trip);
    if (!trip) return invalid();
    const saved = await accounts.trips.save(session.userId, tripTitle(trip), serializeTrip(trip));
    if (!saved) return answer({ error: "full" }, 409);
    if (saved.isNew) await countQuietly(platform.counts, "trip-saved");
    return answer({ id: saved.id });
  });
