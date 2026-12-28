// SERVER ONLY.

import { AiError, type AiProvider, type AiRequest } from "../ai";
import { getPlace, type RegionPicker, regionPicker } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createStoredLimiter } from "../rate-limit";
import { REGIONS } from "../regions";
import { createMemoryStore, type Store } from "../store";
import { nightsBetween } from "../trip-logic";
import type { Place } from "../types";
import { buildCandidates } from "./candidates";
import type { SuggestError } from "./errors";
import { stopRange, type SuggestRequest } from "./options";
import { buildPrompt, responseSchema } from "./prompt";
import { validateSuggestions } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type SuggestedRoute = {
  /** The theme, e.g. "Island hopper". */
  title: string;
  /** 0–3 theme tags. */
  chips: string[];
  /** One "why this fits" line. */
  summary: string;
  seasonNote: string | null;
  /** `picker` is set for a region that is never a stop: the user picks a town. */
  stops: { place: Place; nights: number; picker?: RegionPicker }[];
};

/** Regions the model might name anyway, though they are never candidates. */
const PICKER_REGIONS = REGIONS.filter((r) => !r.addable).map((r) => ({
  id: r.id,
  name: getPlace(r.id)!.name,
  optionIds: r.optionIds,
}));

export type SuggestResult =
  | { ok: true; generatedBy: string; options: SuggestedRoute[] }
  | { ok: false; error: SuggestError };

/**
 * A request's cache key: the same answer suits any dates in the same month.
 * "Show different ideas" (refresh) is never cached: it asks for a new set.
 */
export const cacheKey = (r: SuggestRequest, nights: number) =>
  [r.countryCode, r.startDate.slice(0, 7), nights, r.interests.toSorted().join("+"), r.pace].join("|");

const DEFAULT_DAILY_CAP = 200;
/** SUGGEST_DAILY_CAP: AI calls a day for everyone. */
export const dailyCapFrom = (setting: string | undefined) => {
  const cap = Number(setting);
  return cap > 0 ? cap : DEFAULT_DAILY_CAP;
};

/**
 * 30 requests a day per visitor, and the daily cap on AI calls for everyone. Services
 * given the same store count together.
 */
export const createSuggestionLimits = (store: Store, dailyCap: number) => ({
  perVisitor: createStoredLimiter(store, "suggest-visitor", 30, DAY_MS),
  everyone: createStoredLimiter(store, "suggest-all", dailyCap, DAY_MS),
});

/**
 * One question to the AI, within the daily cap for everyone. Nothing is asked, or counted,
 * while it is resting.
 */
export async function askAi(
  request: AiRequest,
  { getProvider, everyone, now }: { getProvider: () => AiProvider | null; everyone: (key: string, now?: number) => boolean; now: number },
): Promise<{ ok: true; raw: unknown; label: string } | { ok: false; error: SuggestError }> {
  const provider = getProvider();
  if (!provider) return { ok: false, error: "unavailable" };
  if (provider.isResting?.(now)) return { ok: false, error: "resting" };
  if (!everyone("all", now)) return { ok: false, error: "busy" };
  try {
    return { ok: true, raw: await provider.askForJson(request), label: provider.label };
  } catch (error) {
    const kind = error instanceof AiError ? error.kind : "failed";
    return { ok: false, error: kind === "rejected" ? "unavailable" : kind };
  }
}

/**
 * Suggestions with limits on cost: 30 a day per address and a daily cap on AI calls
 * for everyone (the route also allows 5 a minute per address). Answers are cached for
 * 24 hours; "Show different ideas" is not cached and counts against every limit.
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
  /** Finished answers (`idea:`) and both daily counts. */
  store?: Store;
}) {
  const { perVisitor, everyone } = createSuggestionLimits(store, dailyCap);
  /** Requests in progress, shared between visitors: on Cloudflare only inside the Durable Object. */
  const inFlight = new Map<string, Promise<SuggestResult>>();

  async function generate(request: SuggestRequest, nights: number, now: number): Promise<SuggestResult> {
    const candidates = buildCandidates(request.countryCode, entries);
    const stops = stopRange(request.pace, nights, candidates.length);
    if (stops.max < 2) return { ok: false, error: "too-few-places" };
    // Only our own place ids go back to the model, never anything else from the client.
    const known = new Set(candidates.map((c) => c.id));
    const avoid = (request.avoid ?? [])
      .map((route) => route.filter((id) => known.has(id)))
      .filter((route) => route.length > 0);
    const answer = await askAi(
      { ...buildPrompt(request, nights, candidates, stops, avoid), responseSchema: responseSchema(stops) },
      { getProvider, everyone, now },
    );
    if (!answer.ok) return answer;

    const { options, corrections } = validateSuggestions(answer.raw, {
      candidates,
      nights,
      avoid,
      pickers: PICKER_REGIONS.filter((r) => getPlace(r.id)?.countryCode === request.countryCode),
    });
    if (corrections.length) console.info("Suggestions corrected", corrections);
    if (!options.length) return { ok: false, error: "no-options" };
    return {
      ok: true,
      generatedBy: answer.label,
      options: options.map((option) => ({
        ...option,
        stops: option.stops.map(({ placeId, picker, ...stop }) => ({
          ...stop,
          place: getPlace(placeId)!,
          ...(picker && { picker: regionPicker(placeId)! }),
        })),
      })),
    };
  }

  return async function suggest(request: SuggestRequest, clientKey: string, now = Date.now()): Promise<SuggestResult> {
    if (!perVisitor(clientKey, now)) {
      return { ok: false, error: "busy" };
    }
    const range = nightsBetween(request.startDate, request.endDate);
    if (!range.ok) return { ok: false, error: "failed" };

    // A refresh counts against the limits above and the daily cap, like any request.
    if (request.refresh) return generate(request, range.nights, now);

    const key = cacheKey(request, range.nights);
    const cached = store.get<SuggestResult>(`idea:${key}`, now);
    if (cached) return cached;
    // The same request at the same time makes one AI call.
    const pending = inFlight.get(key);
    if (pending) return pending;

    const work = generate(request, range.nights, now);
    inFlight.set(key, work);
    try {
      const result = await work;
      // Only good answers are remembered; anything else may work next time.
      if (result.ok || result.error === "too-few-places") store.set(`idea:${key}`, result, now + CACHE_MS);
      return result;
    } finally {
      inFlight.delete(key);
    }
  };
}
