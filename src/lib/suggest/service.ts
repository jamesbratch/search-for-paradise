// SERVER ONLY.

import { AiError, type AiProvider, type AiRequest } from "../ai";
import { HELD_BACK_CHECKED, heldBackIn, isHeldBack } from "../held-back";
import { getPlace, type RegionPicker, regionPicker } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createStoredLimiter } from "../rate-limit";
import { REGIONS } from "../regions";
import { createMemoryStore, type Store } from "../store";
import { nightsBetween } from "../trip-logic";
import type { Place } from "../types";
import { buildCandidates } from "./candidates";
import type { SuggestError } from "./errors";
import { fallbackRoute } from "./fallback";
import { isChipTrue, isTextTrue, summaryOf } from "./interest-tags";
import { tidyStops } from "./near-stops";
import { stopRange, type SuggestRequest } from "./options";
import { buildPrompt, responseSchema } from "./prompt";
import { inShortestOrder, tooFar } from "./route-order";
import { validateSuggestions } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Requests that ask the AI, from one visitor. */
export const AI_A_MINUTE = 5;
export const AI_A_DAY = 30;

export type SuggestedRoute = {
  /** The theme, e.g. "Island hopper". */
  title: string;
  /** 0–3 theme tags. */
  chips: string[];
  /** One "why this fits" line. */
  summary: string;
  /** `picker` is set for a region that is never a stop: the user picks a town. */
  /** `travel`, on our own routes only: the rough guide to getting there from the stop before. Never a time. */
  stops: { place: Place; nights: number; picker?: RegionPicker; travel?: string }[];
};

/** Regions the model might name anyway, though they are never candidates. */
const PICKER_REGIONS = REGIONS.filter((r) => !r.addable && !isHeldBack(r.id)).map((r) => ({
  id: r.id,
  name: getPlace(r.id)!.name,
  optionIds: r.optionIds,
}));

/** The AI's stops in the shortest order, from the end it started nearer to; null where one is too far from the rest. */
function arrange(placeIds: string[]): string[] | null {
  const stops = placeIds.map((id) => ({ place: getPlace(id)! }));
  if (tooFar(stops.map((s) => s.place))) return null;
  return inShortestOrder(stops, stops[0].place).map((s) => s.place.id);
}

export type SuggestResult =
  | { ok: true; generatedBy: string; options: SuggestedRoute[] }
  /** Our own route, not the AI's: `because` says why there is no answer from it. */
  | { ok: true; generatedBy: null; because: SuggestError; options: SuggestedRoute[] }
  | { ok: false; error: SuggestError };

/**
 * A request's cache key: the same answer suits any dates in the same month.
 * "Show different ideas" (refresh) is never cached: it asks for a new set.
 */
export const cacheKey = (r: SuggestRequest, nights: number) =>
  [r.countryCode, r.startDate.slice(0, 7), nights, r.interests.toSorted().join("+"), r.pace].join("|");

/** For the whole of one question for routes, a second try included. After it, our own route is shown. */
export const ROUTES_TIMEOUT_MS = 12_000;

const DEFAULT_DAILY_CAP = 200;
/** SUGGEST_DAILY_CAP: AI calls a day for everyone. */
export const dailyCapFrom = (setting: string | undefined) => {
  const cap = Number(setting);
  return cap > 0 ? cap : DEFAULT_DAILY_CAP;
};

export type AiAnswer =
  /** `giveBack`: takes the question off the visitor's and everyone's counts again. */
  | { ok: true; raw: unknown; label: string; giveBack: () => void }
  /** `asked`: false when the AI never got the question, so nothing was counted. */
  | { ok: false; error: SuggestError; asked: boolean; giveBack: () => void };

/**
 * The only way to ask the AI, within the limits: 5 a minute and 30 a day per visitor, and
 * the daily cap for everyone. Only questions really sent count, and one that any limit
 * stops counts towards none. Services given the same store count together.
 */
export function createAiGate({ getProvider, dailyCap, store }: { getProvider: () => AiProvider | null; dailyCap: number; store: Store }) {
  const minute = createStoredLimiter(store, "ai-minute", AI_A_MINUTE, 60_000);
  const day = createStoredLimiter(store, "ai-day", AI_A_DAY, DAY_MS);
  const everyone = createStoredLimiter(store, "suggest-all", dailyCap, DAY_MS);

  return async function askAi(request: AiRequest, visitor: string, now: number): Promise<AiAnswer> {
    const provider = getProvider();
    const nothingCounted = () => {};
    if (!provider) return { ok: false, error: "unavailable", asked: false, giveBack: nothingCounted };
    if (provider.isResting?.(now)) return { ok: false, error: "resting", asked: false, giveBack: nothingCounted };
    const limit = !minute.hasRoom(visitor, now) ? "visitor-minute" : !day.hasRoom(visitor, now) ? "visitor-day" : !everyone.hasRoom("all", now) ? "everyone-day" : null;
    if (limit) {
      // Which limit, never whose.
      console.info("AI not asked", { limit });
      return { ok: false, error: "busy", asked: false, giveBack: nothingCounted };
    }
    // Counted before it is sent, so that several at once can't pass the limits.
    minute(visitor, now);
    day(visitor, now);
    everyone("all", now);
    const giveBack = () => {
      minute.giveBack(visitor, now);
      day.giveBack(visitor, now);
      everyone.giveBack("all", now);
    };
    try {
      return { ok: true, raw: await provider.askForJson(request), label: provider.label, giveBack };
    } catch (error) {
      const kind = error instanceof AiError ? error.kind : "failed";
      return { ok: false, error: kind === "rejected" ? "unavailable" : kind, asked: true, giveBack };
    }
  };
}

/** Our own route when there is no answer from the AI; the error itself where our list has none. */
export function withoutAi(request: SuggestRequest, entries: SearchEntry[], error: SuggestError): SuggestResult {
  // "Show different ideas" leaves the routes already on screen, so it needs none.
  const route = request.refresh ? null : fallbackRoute(request, entries);
  return route ? { ok: true, generatedBy: null, because: error, options: [route] } : { ok: false, error };
}

/**
 * Suggestions, within the AI's limits (createAiGate). Answers are cached for 24 hours,
 * and a cached one counts towards no limit; "Show different ideas" always asks the AI.
 * When the AI has no answer in time, the visitor gets a route of our own instead
 * (fallback.ts): it counts towards no limit and is never cached, so trying again asks the AI.
 */
export function createSuggestionService({
  getProvider,
  entries,
  dailyCap,
  store = createMemoryStore(),
}: {
  getProvider: () => AiProvider | null;
  entries: SearchEntry[];
  dailyCap: number;
  /** Finished answers (`idea:`) and the AI limits' counts. */
  store?: Store;
}) {
  const askAi = createAiGate({ getProvider, dailyCap, store });
  /** Requests in progress, shared between visitors: on Cloudflare only inside the Durable Object. */
  const inFlight = new Map<string, Promise<SuggestResult>>();

  async function generate(request: SuggestRequest, nights: number, visitor: string, now: number): Promise<SuggestResult> {
    const candidates = buildCandidates(request.countryCode, entries);
    const stops = stopRange(request.pace, nights, candidates.length);
    if (stops.max < 2) return { ok: false, error: "too-few-places" };
    // Only our own place ids go back to the model, never anything else from the client.
    const known = new Set(candidates.map((c) => c.id));
    const avoid = (request.avoid ?? [])
      .map((route) => route.filter((id) => known.has(id)))
      .filter((route) => route.length > 0);
    const answer = await askAi(
      { ...buildPrompt(request, nights, candidates, stops, avoid), responseSchema: responseSchema(stops), timeoutMs: ROUTES_TIMEOUT_MS, fast: true },
      visitor,
      now,
    );
    const ownRoute = (error: SuggestError) => {
      const result = withoutAi(request, entries, error);
      if (result.ok) {
        answer.giveBack();
        console.info("Route from our own list", { because: error });
      }
      return result;
    };
    if (!answer.ok) return ownRoute(answer.error);

    const list = candidates.map(({ id, hotelCount }) => ({ place: getPlace(id)!, hotelCount }));
    const { options, corrections } = validateSuggestions(answer.raw, {
      candidates,
      nights,
      minStops: stops.min,
      avoid,
      heldBack: heldBackIn(request.countryCode),
      tidy: (stops) => {
        // A region still to be chosen in isn't anywhere yet.
        const [asked, set] = [stops.filter((s) => s.picker), stops.filter((s) => !s.picker)];
        const tidied = tidyStops(set.map((s) => ({ place: getPlace(s.placeId)!, nights: s.nights })), list, request.interests);
        return [...tidied.map(({ place, nights }) => ({ placeId: place.id, nights })), ...asked];
      },
      arrange,
      isChipTrue,
      isTextTrue,
      pickers: PICKER_REGIONS.filter((r) => getPlace(r.id)?.countryCode === request.countryCode),
    });
    if (corrections.length) console.info("Suggestions corrected", corrections);
    if (!options.length) return ownRoute("no-options");
    return {
      ok: true,
      generatedBy: answer.label,
      options: options.map((option) => ({
        ...option,
        // Where the AI's own line couldn't be used, what our tags say.
        summary: option.summary || summaryOf(option.stops.map((s) => getPlace(s.placeId)!), request.interests),
        stops: option.stops.map(({ placeId, picker, ...stop }) => ({
          ...stop,
          place: getPlace(placeId)!,
          ...(picker && { picker: regionPicker(placeId)! }),
        })),
      })),
    };
  }

  return async function suggest(request: SuggestRequest, clientKey: string, now = Date.now()): Promise<SuggestResult> {
    const range = nightsBetween(request.startDate, request.endDate);
    if (!range.ok) return { ok: false, error: "failed" };

    if (request.refresh) return generate(request, range.nights, clientKey, now);

    const key = cacheKey(request, range.nights);
    // An answer from before the held-back list last changed may have a place that is on it now.
    // The number goes up whenever what we check or ask changes: older answers don't meet it.
    const kept = `idea:4:${HELD_BACK_CHECKED}:${key}`;
    const cached = store.get<SuggestResult>(kept, now);
    if (cached) return cached;
    // The same request at the same time makes one AI call.
    const pending = inFlight.get(key);
    if (pending) return pending;

    const work = generate(request, range.nights, clientKey, now);
    inFlight.set(key, work);
    try {
      const result = await work;
      // Only good answers are remembered; anything else may work next time.
      if (result.ok ? result.generatedBy !== null : result.error === "too-few-places") store.set(kept, result, now + CACHE_MS);
      return result;
    } finally {
      inFlight.delete(key);
    }
  };
}
