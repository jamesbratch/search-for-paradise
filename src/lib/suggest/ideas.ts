// SERVER ONLY. "Describe your trip in words": places from our list near the ones the
// traveller named. The AI chooses among them and says why; where they are and how to get
// there is our own data.

import { z } from "zod";
import { AiError, type AiProvider, type AiRequest } from "../ai";
import { buildLeg, isFlightLeg, type Leg, legHint, type PlaceTransport } from "../legs";
import { getPlace } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createMemoryStore, type Store } from "../store";
import { nearestPlaces } from "../suggest-places";
import type { Place } from "../types";
import { buildCandidates } from "./candidates";
import { countryName } from "./countries";
import { type Idea, type IdeasRequest, MAX_IDEAS, MIN_IDEAS, MONTHS, type Understood } from "./describe";
import type { SuggestError } from "./errors";
import { INTERESTS } from "./options";
import { createSuggestionLimits } from "./service";
import { buildUnderstandPrompt, createPlaceFinder, readUnderstanding } from "./understand";
import { clip, hasPriceOrDuration } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
export const MAX_IDEA_CANDIDATES = 24;
export const REASON_LIMIT = 110;

type Failure = { ok: false; error: SuggestError };
export type UnderstandResult = { ok: true; generatedBy: string; understood: Understood } | Failure;
export type IdeasResult = { ok: true; generatedBy: string; ideas: Idea[] } | Failure;

export type IdeaCandidate = { place: Place; from: Idea["from"] };
type TransportOf = (placeId: string) => PlaceTransport;

/** Both ends on 12Go, or a road or flights between them: easier to reach than its distance says. */
const isLinked = (leg: Leg) => (leg.slugs.from !== null && leg.slugs.to !== null) || leg.byLand || isFlightLeg(leg);

/**
 * The places the AI may choose from, best first. Near the named places: by distance, with
 * a place we know no link to, or outside the traveller list, counted as half as far again.
 * With only a country, the country flow's own order.
 */
export function ideaCandidates(entries: SearchEntry[], request: IdeasRequest, transportOf: TransportOf): IdeaCandidate[] {
  const anchors = request.anchorIds.map((id) => getPlace(id)!);
  if (!anchors.length) {
    return buildCandidates(request.countryCode!, entries)
      .slice(0, MAX_IDEA_CANDIDATES)
      .map(({ id }) => ({ place: getPlace(id)!, from: null }));
  }
  return nearestPlaces(entries, anchors, { countryCode: request.countryCode ?? undefined })
    .map(({ place, km, nearest, traveller }) => {
      // The date only goes into links, and none is made here.
      const leg = buildLeg({ from: nearest, to: place, fromTransport: transportOf(nearest.id), toTransport: transportOf(place.id), date: "" });
      return {
        place,
        from: { name: nearest.name, km, how: legHint(leg) },
        rank: km * (isLinked(leg) ? 1 : 1.5) * (traveller ? 1 : 1.5),
      };
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_IDEA_CANDIDATES)
    .map(({ place, from }) => ({ place, from }));
}

/** Only our own names, ids and choices: the traveller's words never reach this prompt. */
export function buildIdeasPrompt(request: IdeasRequest, candidates: IdeaCandidate[]): AiRequest {
  const count = Math.min(MAX_IDEAS, candidates.length);
  return {
    instructions: [
      "You suggest places to add to a trip in Southeast Asia for a trip-planning app.",
      "Reply only with JSON that matches the response schema.",
      "Rules:",
      "- Use only placeId values from the candidate list, each once. Never invent places or ids.",
      `- Choose ${Math.min(MIN_IDEAS, count)} to ${count} places that suit the interests and go well with the places in goingTo. Candidates come nearest first: prefer nearer ones.`,
      `- reason: one sentence, at most ${REASON_LIMIT} characters, on what the place itself is known for and why it fits.`,
      "- Never mention prices, costs, currencies, distances, travel times, how to get there, schedules, opening times, availability, the weather, web addresses, or hotel or company names.",
    ].join("\n"),
    prompt: JSON.stringify({
      goingTo: request.anchorIds.map((id) => getPlace(id)!.name),
      country: request.countryCode && countryName(request.countryCode),
      days: request.days,
      month: request.month && MONTHS[request.month - 1],
      interests: request.interests.map((i) => INTERESTS[i]),
      candidates: candidates.map(({ place }) => ({ placeId: place.id, name: place.name, country: place.country })),
    }),
    responseSchema: {
      type: "object",
      properties: {
        ideas: {
          type: "array",
          minItems: Math.min(MIN_IDEAS, count),
          maxItems: count,
          items: {
            type: "object",
            properties: { placeId: { type: "string" }, reason: { type: "string", maxLength: REASON_LIMIT } },
            required: ["placeId", "reason"],
          },
        },
      },
      required: ["ideas"],
    },
  };
}

const NOT_FOR_AI = /https?:|www\.|\.(?:com|net|org)\b|\d\s*(?:km|kilomet|miles?\b)|\b(?:availab|sold out|discount|cheapest|free of charge|timetable|schedule|departs?|opens? at|book (?:now|at|with))/i;

/**
 * The AI's choices that are on our list, each once, nearest first; the nearest others
 * without a reason make up the four when it gave fewer. None when it gave none at all.
 */
export function readIdeas(raw: unknown, candidates: IdeaCandidate[]): { ideas: Idea[]; rejected: number } {
  const reply = z.object({ ideas: z.array(z.unknown()) }).safeParse(raw);
  if (!reply.success) return { ideas: [], rejected: 0 };
  const known = new Set(candidates.map((c) => c.place.id));
  const chosen = new Map<string, string | null>();
  let rejected = 0;
  for (const value of reply.data.ideas) {
    const idea = z.object({ placeId: z.string(), reason: z.string().catch("") }).safeParse(value);
    if (!idea.success || !known.has(idea.data.placeId) || chosen.has(idea.data.placeId)) {
      rejected++;
      continue;
    }
    const { placeId, reason } = idea.data;
    chosen.set(placeId, hasPriceOrDuration(reason) || NOT_FOR_AI.test(reason) ? null : clip(reason, REASON_LIMIT) || null);
    if (chosen.size === MAX_IDEAS) break;
  }
  if (!chosen.size) return { ideas: [], rejected };
  for (const { place } of candidates) {
    if (chosen.size >= MIN_IDEAS) break;
    if (!chosen.has(place.id)) chosen.set(place.id, null);
  }
  return {
    ideas: candidates.filter((c) => chosen.has(c.place.id)).map(({ place, from }) => ({ place, from, reason: chosen.get(place.id)! })),
    rejected,
  };
}

/** Same request, same key, whatever order things were picked in. */
export const ideasKey = (r: IdeasRequest) =>
  [r.anchorIds.toSorted().join("+"), r.countryCode ?? "", r.days ?? "", r.month ?? "", r.interests.toSorted().join("+")].join("|");

/** The words are kept only as a fingerprint, with what was understood. */
async function fingerprint(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.toLowerCase().replace(/\s+/g, " ").trim());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Both steps, within the country flow's limits: with the same `store` they share its 30
 * requests a day per visitor and its daily cap on AI calls. Good answers are kept 24 hours.
 */
export function createIdeasService({
  getProvider,
  entries,
  transportOf,
  dailyCap,
  store = createMemoryStore(),
}: {
  getProvider: () => AiProvider | null;
  entries: SearchEntry[];
  transportOf: TransportOf;
  dailyCap: number;
  store?: Store;
}) {
  const limits = createSuggestionLimits(store, dailyCap);
  const inFlight = new Map<string, Promise<{ ok: boolean }>>();
  let finder: ReturnType<typeof createPlaceFinder> | undefined;

  /** The answer kept under `key`, or `work`'s: once, however many ask at the same time. */
  async function once<T extends { ok: boolean }>(key: string, now: number, work: () => Promise<T>): Promise<T> {
    const cached = store.get<T>(key, now);
    if (cached) return cached;
    const pending = inFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const started = work();
    inFlight.set(key, started);
    try {
      const result = await started;
      if (result.ok) store.set(key, result, now + CACHE_MS);
      return result;
    } finally {
      inFlight.delete(key);
    }
  }

  async function ask(request: AiRequest, now: number): Promise<{ ok: true; raw: unknown; label: string } | Failure> {
    if (!limits.everyone("all", now)) return { ok: false, error: "busy" };
    const provider = getProvider();
    if (!provider) return { ok: false, error: "unavailable" };
    try {
      return { ok: true, raw: await provider.askForJson(request), label: provider.label };
    } catch (error) {
      const kind = error instanceof AiError ? error.kind : "failed";
      return { ok: false, error: kind === "rejected" ? "unavailable" : kind };
    }
  }

  return {
    async understand(text: string, visitor: string, now = Date.now()): Promise<UnderstandResult> {
      if (!limits.perVisitor(visitor, now)) return { ok: false, error: "busy" };
      return once<UnderstandResult>(`words:${await fingerprint(text)}`, now, async () => {
        const answer = await ask(buildUnderstandPrompt(text), now);
        if (!answer.ok) return answer;
        const understood = readUnderstanding(answer.raw, text, (finder ??= createPlaceFinder(entries)));
        return understood ? { ok: true, generatedBy: answer.label, understood } : { ok: false, error: "failed" };
      });
    },

    /** Every anchor must be a place we know. */
    async ideas(request: IdeasRequest, visitor: string, now = Date.now()): Promise<IdeasResult> {
      if (!limits.perVisitor(visitor, now)) return { ok: false, error: "busy" };
      return once<IdeasResult>(`near:${ideasKey(request)}`, now, async () => {
        const candidates = ideaCandidates(entries, request, transportOf);
        if (!candidates.length) return { ok: false, error: "too-few-places" };
        const answer = await ask(buildIdeasPrompt(request, candidates), now);
        if (!answer.ok) return answer;
        const { ideas, rejected } = readIdeas(answer.raw, candidates);
        if (rejected) console.info("Ideas rejected", { rejected });
        return ideas.length ? { ok: true, generatedBy: answer.label, ideas } : { ok: false, error: "no-options" };
      });
    },
  };
}
