// SERVER ONLY. Local files and this process's memory: `npm run dev`, `next start` and
// tests. The Cloudflare build swaps this module for worker/platform.ts (vite.config.ts).

import { getAiProvider } from "../ai";
import { createFlightService } from "../flights/service";
import { getHotels } from "../hotels";
import { getPlace, placeEntries } from "../place-index";
import { createRateLimiter } from "../rate-limit";
import { createRoadService } from "../roads/service";
import { createMemoryStore } from "../store";
import { createIdeasService } from "../suggest/ideas";
import { createSuggestionService, dailyCapFrom } from "../suggest/service";
import { mergeLearnedNames, readLearnedNames, saveLearnedName } from "../timetable/learned-names";
import { fileNames } from "../timetable/name-store";
import { createTwelveGo } from "../timetable/twelve-go";
import { airportsWithin, flightEndsFor, transportFor } from "../transport";
import { type LimitedRoute, type Platform, REQUESTS_PER_MINUTE } from "./types";

const limiters = Object.fromEntries(
  Object.entries(REQUESTS_PER_MINUTE).map(([route, limit]) => [route, createRateLimiter(limit, 60_000)]),
) as Record<LimitedRoute, ReturnType<typeof createRateLimiter>>;

// Slugs confirmed while running are kept in data/12go-names-learned.json and read
// back here, on top of data/12go-names.json.
const { timetable, adminExport } = createTwelveGo({
  entries: mergeLearnedNames(fileNames, readLearnedNames((id) => getPlace(id)?.name)),
  persist: (entry) => saveLearnedName(entry),
});
const { getFlightPreview, getDirectAirports } = createFlightService();
const { getRoad } = createRoadService();
/** One store, so that both ways to ask the AI share its limits. */
const ai = {
  getProvider: () => getAiProvider(),
  entries: placeEntries,
  dailyCap: dailyCapFrom(process.env.SUGGEST_DAILY_CAP),
  store: createMemoryStore(),
};
const suggest = createSuggestionService(ai);
const { understand, ideas } = createIdeasService({
  ...ai,
  data: { transportOf: transportFor, flightEndsOf: flightEndsFor, airportsOf: airportsWithin, directAirports: getDirectAirports },
});

export const platform: Platform = {
  allow: async (route, visitor) => limiters[route](visitor),
  hotels: async (place) => JSON.stringify({ hotels: await getHotels(place) }),
  timetable,
  twelveGoExport: async (view) => adminExport(view),
  road: getRoad,
  flightPreview: getFlightPreview,
  suggest: (request, visitor) => suggest(request, visitor),
  understand: (text, visitor, mayAskAi) => understand(text, visitor, undefined, mayAskAi),
  ideas: (request, visitor, mayAskAi) => ideas(request, visitor, undefined, mayAskAi),
  // They need a Cloudflare D1 database: `npm run dev:cloudflare`.
  accounts: null,
  feedback: null,
};
