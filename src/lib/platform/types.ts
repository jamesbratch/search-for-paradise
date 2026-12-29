import type { Accounts } from "../accounts/service";
import type { Counts } from "../counts/service";
import type { FeedbackBox } from "../feedback/service";
import type { FlightPreview } from "../flights/preview";
import type { FlightQuery } from "../flights/service";
import type { RoadInfo } from "../leg-transport";
import type { SuggestRequest } from "../suggest/options";
import type { IdeasRequest } from "../suggest/describe";
import type { IdeasResult, UnderstandResult } from "../suggest/ideas";
import type { SuggestResult } from "../suggest/service";
import type { AdminView, LegTimetable } from "../timetable/twelve-go";
import type { Place } from "../types";

/** Requests a minute from one visitor, per API route. cloudflare.config.ts reads this too. */
export const REQUESTS_PER_MINUTE = {
  prices: 30,
  flights: 60,
  timetable: 60,
  roads: 60,
  hotels: 60,
  /** Route and trip ideas, AI or not. What asks the AI has its own limits: createAiGate. */
  ideas: 60,
  /** Asking for a sign-in link, or for Google's page. */
  signin: 5,
  /** Every other accounts and saved trips request. */
  account: 30,
  feedback: 3,
  /** One total going up by one (src/lib/counts). */
  count: 60,
} as const;
export type LimitedRoute = keyof typeof REQUESTS_PER_MINUTE;

/** What the API routes need from wherever the app runs. */
export interface Platform {
  /** False when the visitor has used up this minute's requests to the route. */
  allow(route: LimitedRoute, visitor: string): Promise<boolean>;
  /** The JSON answer of /api/hotels for a place; null when its data can't be found. */
  hotels(place: Place): Promise<BodyInit | null>;
  timetable(from: Place, to: Place): Promise<LegTimetable>;
  /** JSON text for /api/admin/12go-names. */
  twelveGoExport(view: AdminView): Promise<string>;
  /** Null without a key, or when it can't be had. Only for legs isRoadLeg accepts. */
  road(from: Place, to: Place): Promise<RoadInfo | null>;
  flightPreview(query: FlightQuery): Promise<FlightPreview>;
  suggest(request: SuggestRequest, visitor: string): Promise<SuggestResult>;
  /** What a trip described in words says; then places for it. */
  understand(text: string, visitor: string): Promise<UnderstandResult>;
  ideas(request: IdeasRequest, visitor: string): Promise<IdeasResult>;
  /** Null where there are no accounts: their pages and routes then answer 404. */
  accounts: Accounts | null;
  /** Null without a database to keep it in. */
  feedback: FeedbackBox | null;
  /** Daily totals; null without a database. */
  counts: Counts | null;
}
