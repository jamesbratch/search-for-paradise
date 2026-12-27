// SERVER ONLY. "Describe your trip in words": places from our list near the ones the
// traveller named. The AI chooses among them and says why; where they are and how to get
// there is our own data.

import { z } from "zod";
import { AiError, type AiProvider, type AiRequest } from "../ai";
import type { Far, FlightAirport, FlightEnd } from "../flights/airports";
import { distanceKm } from "../geo";
import { buildLeg, directFlightText, legHint, type PlaceTransport, SHORT_LEG_KM } from "../legs";
import { getPlace } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createMemoryStore, type Store } from "../store";
import { NEARBY_KM, nearestPlaces, TRAVELLER_PLACE_IDS } from "../suggest-places";
import type { Place } from "../types";
import { buildCandidates } from "./candidates";
import { countryName } from "./countries";
import { type Idea, type IdeasRequest, MAX_IDEAS, MIN_IDEAS, MONTHS, type Understood } from "./describe";
import type { SuggestError } from "./errors";
import { INTERESTS, type Interest } from "./options";
import { createSuggestionLimits } from "./service";
import { buildUnderstandPrompt, createPlaceFinder, readUnderstanding } from "./understand";
import { clip, hasPriceOrDuration } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
const INCOMPLETE_CACHE_MS = 10 * 60 * 1000;
export const MAX_IDEA_CANDIDATES = 24;
export const REASON_LIMIT = 110;

type Failure = { ok: false; error: SuggestError };
export type UnderstandResult = { ok: true; generatedBy: string; understood: Understood } | Failure;
export type IdeasResult = { ok: true; generatedBy: string; ideas: Idea[] } | Failure;

export type IdeaCandidate = { place: Place; from: Idea["from"] };
/** Airports with direct flights from an anchor's airport, in recent searches: our own flight data. */
export type DirectFlights = { from: FlightAirport; to: ReadonlySet<string> };
export type IdeaData = {
  transportOf: (placeId: string) => PlaceTransport;
  /** Where to search flights for a place, best first. */
  flightEndsOf: (placeId: string) => FlightEnd[];
  airportsOf: (placeId: string, maxKm: number) => (FlightAirport & { onward?: Far })[];
  /** Null when it couldn't be asked. */
  directAirports: (from: FlightEnd, market: string) => Promise<string[] | null>;
};

/** How far a direct flight makes a place worth adding. */
export const FLIGHT_KM = 1000;
/** What a boat or a long road after the flight counts for, when choosing. */
const ONWARD_KM = 150;
/** One big airport shouldn't fill the list with its own surroundings. */
const PER_AIRPORT = 4;

/** The direct flights from each anchor's own airport; `complete` false when some couldn't be asked. */
export async function directFlightsFor(anchors: Place[], data: IdeaData) {
  const flights = new Map<string, DirectFlights>();
  let complete = true;
  await Promise.all(
    anchors.map(async ({ id, countryCode }) => {
      // The next airport only when the first has no direct flights in the data.
      for (const end of data.flightEndsOf(id).filter((e) => !e.far).slice(0, 2)) {
        const to = await data.directAirports(end, countryCode.toLowerCase()).catch(() => null);
        if (!to) complete = false;
        if (!to?.length) continue;
        flights.set(id, { from: end.airports[0], to: new Set(to) });
        return;
      }
    }),
  );
  return { flights, complete };
}

/**
 * The places the AI may choose from, best first: those near the named places by road or
 * boat, then those with direct flights from them. Traveller places only, unless fewer
 * than four fit; then the nearest others make up the four, and after those, traveller
 * places further away. With only a country, the country flow's own order.
 */
export function ideaCandidates(
  entries: SearchEntry[],
  request: IdeasRequest,
  data: Pick<IdeaData, "transportOf" | "airportsOf">,
  flights: ReadonlyMap<string, DirectFlights> = new Map(),
): IdeaCandidate[] {
  const anchors = request.anchorIds.map((id) => getPlace(id)!);
  if (!anchors.length) {
    const all = buildCandidates(request.countryCode!, entries).map(({ id }) => ({ place: getPlace(id)!, from: null }));
    const travellers = all.filter((c) => TRAVELLER_PLACE_IDS.has(c.place.id));
    const others = all.filter((c) => !TRAVELLER_PLACE_IDS.has(c.place.id));
    return [...travellers, ...others.slice(0, Math.max(0, MIN_IDEAS - travellers.length))].slice(0, MAX_IDEA_CANDIDATES);
  }

  const { transportOf, airportsOf } = data;
  const found = nearestPlaces(entries, anchors, { countryCode: request.countryCode ?? undefined }).map(({ place, km, nearest, traveller }) => {
    // The date only goes into links, and none is made here.
    const leg = buildLeg({ from: nearest, to: place, fromTransport: transportOf(nearest.id), toTransport: transportOf(place.id), date: "" });
    const linked = (leg.slugs.from !== null && leg.slugs.to !== null) || leg.byLand;
    const base = { place, traveller, airport: "" };
    // Close by, or a bus ride away, nobody flies.
    if (km >= (leg.byLand ? SHORT_LEG_KM : NEARBY_KM)) {
      const airports = airportsOf(place.id, NEARBY_KM);
      const direct = anchors
        .filter((a) => a.countryCode === place.countryCode && flights.has(a.id))
        .map((anchor) => ({ anchor, km: Math.round(distanceKm(anchor, place)), from: flights.get(anchor.id)!.from, to: airports.find((a) => flights.get(anchor.id)!.to.has(a.iata)) }))
        .filter((d) => d.to && d.km <= FLIGHT_KM)
        .sort((a, b) => a.km - b.km)[0];
      if (direct) {
        const how = directFlightText(direct.from, direct.to!);
        return { ...base, kind: "flight" as const, airport: direct.to!.iata, rank: direct.km + (direct.to!.onward ? ONWARD_KM : 0), from: { name: direct.anchor.name, km: direct.km, how, flight: true as const } };
      }
    }
    return {
      ...base,
      kind: km < SHORT_LEG_KM ? ("near" as const) : ("far" as const),
      rank: km * (linked ? 1 : 1.5),
      from: { name: nearest.name, km, how: legHint(leg) },
    };
  });
  type Found = (typeof found)[number];
  const byRank = (list: Found[]) => list.sort((a, b) => a.rank - b.rank);
  const fits = (c: Found) => c.kind !== "far";

  const near = byRank(found.filter((c) => c.traveller && c.kind === "near"));
  const perAirport = new Map<string, number>();
  const flown = byRank(found.filter((c) => c.traveller && c.kind === "flight")).filter(({ airport }) => {
    perAirport.set(airport, (perAirport.get(airport) ?? 0) + 1);
    return perAirport.get(airport)! <= PER_AIRPORT;
  });
  const half = MAX_IDEA_CANDIDATES / 2;
  const picked = [
    ...near.slice(0, Math.max(half, MAX_IDEA_CANDIDATES - flown.length)),
    ...flown.slice(0, Math.max(half, MAX_IDEA_CANDIDATES - near.length)),
  ];
  const fill = (list: Found[], to: number) => picked.push(...list.slice(0, Math.max(0, to - picked.length)));
  fill(byRank(found.filter((c) => !c.traveller && fits(c))), MIN_IDEAS);
  if (picked.length < MIN_IDEAS) fill(byRank(found.filter((c) => c.traveller && !fits(c))), MAX_IDEA_CANDIDATES);
  fill(byRank(found.filter((c) => !c.traveller && !fits(c))), MIN_IDEAS);
  // Nearest first, those with flights after those without.
  const order = { near: 0, flight: 1, far: 2 };
  return picked
    .sort((a, b) => order[a.kind] - order[b.kind] || a.from.km - b.from.km)
    .map(({ place, from }) => ({ place, from }));
}

const isFlown = (c: IdeaCandidate) => c.from?.flight === true;
/** By road or boat: under the distance where the leg card starts to say "by flight". */
const isNear = (c: IdeaCandidate) => c.from !== null && !isFlown(c) && c.from.km < SHORT_LEG_KM;

/** Only our own names, ids and choices: the traveller's words never reach this prompt. */
export function buildIdeasPrompt(request: IdeasRequest, candidates: IdeaCandidate[]): AiRequest {
  const count = Math.min(MAX_IDEAS, candidates.length);
  const interests = request.interests.map((i) => INTERESTS[i]);
  return {
    instructions: [
      "You suggest places to add to a trip in Southeast Asia for a trip-planning app.",
      "Reply only with JSON that matches the response schema.",
      "Rules:",
      "- Use only placeId values from the candidate list, each once. Never invent places or ids.",
      `- Choose ${Math.min(MIN_IDEAS, count)} to ${count} places that go well with the places in goingTo. Candidates come nearest first: prefer nearer ones.`,
      ...(interests.length
        ? [
            "- Each place must itself be well known for at least one of the interests. Choose fewer places rather than one that is not.",
            "- matches: which of the interests the place itself is well known for. Be strict: a surf trip is not suited by a city of temples.",
            '- reachedBy, where given, is "land or sea" or "flight". Choose one reached by flight only if it suits the interests as well as the others do.',
          ]
        : ['- reachedBy, where given, is "land or sea" or "flight": choose at least one of each kind that is there.']),
      `- reason: one sentence, at most ${REASON_LIMIT} characters, on what the place itself is known for and why it fits.`,
      "- Never mention prices, costs, currencies, distances, travel times, how to get there, flights, airports, ferries, being a gateway or hub, schedules, opening times, availability, the weather, web addresses, or hotel or company names.",
    ].join("\n"),
    prompt: JSON.stringify({
      goingTo: request.anchorIds.map((id) => getPlace(id)!.name),
      country: request.countryCode && countryName(request.countryCode),
      days: request.days,
      month: request.month && MONTHS[request.month - 1],
      interests,
      candidates: candidates.map((c) => ({
        placeId: c.place.id,
        name: c.place.name,
        country: c.place.country,
        ...(isFlown(c) ? { reachedBy: "flight" } : isNear(c) && { reachedBy: "land or sea" }),
      })),
    }),
    responseSchema: {
      type: "object",
      properties: {
        ideas: {
          type: "array",
          minItems: interests.length ? 1 : Math.min(MIN_IDEAS, count),
          maxItems: count,
          items: {
            type: "object",
            properties: {
              placeId: { type: "string" },
              ...(interests.length && { matches: { type: "array", items: { type: "string", enum: interests } } }),
              reason: { type: "string", maxLength: REASON_LIMIT },
            },
            required: ["placeId", ...(interests.length ? ["matches"] : []), "reason"],
          },
        },
      },
      required: ["ideas"],
    },
  };
}

const NOT_FOR_AI = /https?:|www\.|\.(?:com|net|org)\b|\d\s*(?:km|kilomet|miles?\b)|\b(?:availab|sold out|discount|cheapest|free of charge|timetable|schedule|departs?|opens? at|flights?\b|fly(?:ing)?\b|airports?|ferr(?:y|ies)|gateway|transport hub|book (?:now|at|with))/i;

/**
 * The AI's choices that are on our list, each once, in our order; our own first ones
 * without a reason make up the four when it gave fewer, and make sure of one place by
 * land or sea and one by direct flight where we have both. With interests, only choices
 * the AI says match one count, nothing is added for the mix, and only places near the
 * named ones make up the four. None when it gave none at all.
 */
export function readIdeas(raw: unknown, candidates: IdeaCandidate[], interests: Interest[] = []): { ideas: Idea[]; rejected: number } {
  const reply = z.object({ ideas: z.array(z.unknown()) }).safeParse(raw);
  if (!reply.success) return { ideas: [], rejected: 0 };
  const known = new Set(candidates.map((c) => c.place.id));
  const chosen = new Map<string, string | null>();
  const wanted = new Set<string>(interests.map((i) => INTERESTS[i]));
  let rejected = 0;
  let answered = false;
  for (const value of reply.data.ideas) {
    const idea = z.object({ placeId: z.string(), reason: z.string().catch(""), matches: z.array(z.unknown()).catch([]) }).safeParse(value);
    if (!idea.success || !known.has(idea.data.placeId) || chosen.has(idea.data.placeId)) {
      rejected++;
      continue;
    }
    answered = true;
    const { placeId, reason, matches } = idea.data;
    if (wanted.size && !matches.some((m) => typeof m === "string" && wanted.has(m))) {
      rejected++;
      continue;
    }
    chosen.set(placeId, hasPriceOrDuration(reason) || NOT_FOR_AI.test(reason) ? null : clip(reason, REASON_LIMIT) || null);
    if (chosen.size === MAX_IDEAS) break;
  }
  if (!answered) return { ideas: [], rejected };
  for (const [isKind, isOther] of wanted.size ? [] : [[isNear, isFlown], [isFlown, isNear]]) {
    const first = candidates.find(isKind);
    if (!first || candidates.some((c) => isKind(c) && chosen.has(c.place.id))) continue;
    // Full: the last of the other kind gives way.
    const last = candidates.findLast((c) => isOther(c) && chosen.has(c.place.id));
    if (chosen.size >= MAX_IDEAS && last) chosen.delete(last.place.id);
    chosen.set(first.place.id, null);
  }
  for (const { place } of wanted.size ? candidates.filter(isNear) : candidates) {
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
  data,
  dailyCap,
  store = createMemoryStore(),
}: {
  getProvider: () => AiProvider | null;
  entries: SearchEntry[];
  data: IdeaData;
  dailyCap: number;
  store?: Store;
}) {
  const limits = createSuggestionLimits(store, dailyCap);
  const inFlight = new Map<string, Promise<{ ok: boolean }>>();
  let finder: ReturnType<typeof createPlaceFinder> | undefined;

  /** The answer kept under `key`, or `work`'s: once, however many ask at the same time. */
  async function once<T extends { ok: boolean }>(key: string, now: number, work: () => Promise<T>, keepMs = () => CACHE_MS): Promise<T> {
    const cached = store.get<T>(key, now);
    if (cached) return cached;
    const pending = inFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const started = work();
    inFlight.set(key, started);
    try {
      const result = await started;
      if (result.ok) store.set(key, result, now + keepMs());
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
      return once<UnderstandResult>(`words2:${await fingerprint(text)}`, now, async () => {
        const answer = await ask(buildUnderstandPrompt(text), now);
        if (!answer.ok) return answer;
        const understood = readUnderstanding(answer.raw, text, (finder ??= createPlaceFinder(entries)));
        return understood ? { ok: true, generatedBy: answer.label, understood } : { ok: false, error: "failed" };
      });
    },

    /** Every anchor must be a place we know. */
    async ideas(request: IdeasRequest, visitor: string, now = Date.now()): Promise<IdeasResult> {
      if (!limits.perVisitor(visitor, now)) return { ok: false, error: "busy" };
      let complete = true;
      return once<IdeasResult>(`near3:${ideasKey(request)}`, now, async () => {
        const direct = await directFlightsFor(request.anchorIds.map((id) => getPlace(id)!), data);
        complete = direct.complete;
        const candidates = ideaCandidates(entries, request, data, direct.flights);
        if (!candidates.length) return { ok: false, error: "too-few-places" };
        const answer = await ask(buildIdeasPrompt(request, candidates), now);
        if (!answer.ok) return answer;
        const { ideas, rejected } = readIdeas(answer.raw, candidates, request.interests);
        if (rejected) console.info("Ideas rejected", { rejected });
        return ideas.length ? { ok: true, generatedBy: answer.label, ideas } : { ok: false, error: "no-options" };
        // Without the flight data, asked again sooner.
      }, () => (complete ? CACHE_MS : INCOMPLETE_CACHE_MS));
    },
  };
}
