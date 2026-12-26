// SERVER ONLY. Which save buttons the trip page shows.

import { keptParams } from "../trip-url";
import { pageSession } from "./page-session";
import { savedText } from "./paths";
import { platform } from "@/lib/platform";

/** The saved trip on screen: its id, and its text as last saved. */
export type SavedTripState = { id: string; trip: string };
export type SaveState = { saved: SavedTripState | null; copy: boolean };

/**
 * Null where there are no accounts. A trip counts as saved only for its owner: the id in
 * the address may have come with a link from someone else. Links without one, which are
 * most, need no session check.
 */
export async function saveStateFor(params: URLSearchParams): Promise<SaveState | null> {
  const { accounts } = platform;
  if (!accounts) return null;
  const { savedId, copy } = keptParams(params);
  const session = savedId || copy ? await pageSession() : null;
  if (!session) return { saved: null, copy: false };
  const mine = savedId ? await accounts.trips.get(session.userId, savedId) : null;
  return { saved: mine && { id: mine.id, trip: savedText(mine.tripUrl) }, copy };
}
