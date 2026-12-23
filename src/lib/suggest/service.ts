// SERVER ONLY.

import { AiError, type AiProvider } from "../ai";
import { getPlace, type RegionPicker, regionPicker } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createRateLimiter } from "../rate-limit";
import { REGIONS } from "../regions";
import { nightsBetween } from "../trip-logic";
import type { Place } from "../types";
import { buildCandidates } from "./candidates";
import { stopRange, type SuggestRequest } from "./options";
import { buildPrompt, responseSchema } from "./prompt";
import { validateSuggestions } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1_000;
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
  | { ok: false; error: "busy" | "failed" | "no-options" | "too-few-places" };

/**
 * A request's cache key: the same answer suits any dates in the same month.
 * "Show different ideas" (refresh) is never cached: it asks for a new set.
 */
export const cacheKey = (r: SuggestRequest, nights: number) =>
  [r.countryCode, r.startDate.slice(0, 7), nights, r.interests.toSorted().join("+"), r.pace].join("|");

/**
 * Suggestions with limits on cost: 5 a minute and 30 a day per address, and a daily
 * cap on AI calls for everyone. Answers are cached for 24 hours; "Show different
 * ideas" is not cached and counts against every limit. All counts live in
 * this process's memory, so they reset on restart.
 */
export function createSuggestionService({
  getProvider,
  entries,
  dailyCap,
}: {
  getProvider: () => AiProvider | null;
  entries: SearchEntry[];
  dailyCap: number;
}) {
  const perMinute = createRateLimiter(5, 60_000);
  const perDay = createRateLimiter(30, DAY_MS);
  const everyone = createRateLimiter(dailyCap, DAY_MS);
  const cache = new Map<string, { result: Promise<SuggestResult>; expires: number }>();

  async function generate(request: SuggestRequest, nights: number): Promise<SuggestResult> {
    const candidates = buildCandidates(request.countryCode, entries);
    const stops = stopRange(request.pace, nights, candidates.length);
    if (stops.max < 2) return { ok: false, error: "too-few-places" };
    if (!everyone("all")) return { ok: false, error: "busy" };

    const provider = getProvider();
    if (!provider) return { ok: false, error: "failed" };
    // Only our own place ids go back to the model, never anything else from the client.
    const known = new Set(candidates.map((c) => c.id));
    const avoid = (request.avoid ?? [])
      .map((route) => route.filter((id) => known.has(id)))
      .filter((route) => route.length > 0);
    let raw: unknown;
    try {
      raw = await provider.suggestRoutes({
        ...buildPrompt(request, nights, candidates, stops, avoid),
        responseSchema: responseSchema(stops),
      });
    } catch (error) {
      return { ok: false, error: error instanceof AiError && error.kind === "busy" ? "busy" : "failed" };
    }

    const { options, corrections } = validateSuggestions(raw, {
      candidates,
      nights,
      avoid,
      pickers: PICKER_REGIONS.filter((r) => getPlace(r.id)?.countryCode === request.countryCode),
    });
    if (corrections.length) console.info("Suggestions corrected", corrections);
    if (!options.length) return { ok: false, error: "no-options" };
    return {
      ok: true,
      generatedBy: provider.label,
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

  return async function suggest(request: SuggestRequest, clientKey: string, now = Date.now()) {
    if (!perMinute(clientKey, now) || !perDay(clientKey, now)) {
      return { ok: false, error: "busy" } as const;
    }
    const range = nightsBetween(request.startDate, request.endDate);
    if (!range.ok) return { ok: false, error: "failed" } as const;

    // A refresh counts against the limits above and the daily cap, like any request.
    if (request.refresh) return generate(request, range.nights);

    const key = cacheKey(request, range.nights);
    const cached = cache.get(key);
    if (cached && cached.expires > now) return cached.result;

    const result = generate(request, range.nights);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    // Kept while in flight, so the same request at once makes one AI call.
    cache.set(key, { result, expires: now + CACHE_MS });
    const settled = await result;
    // Only good answers are remembered; anything else may work next time.
    if (!settled.ok && settled.error !== "too-few-places") cache.delete(key);
    return settled;
  };
}
