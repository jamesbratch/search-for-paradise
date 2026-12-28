// SERVER ONLY. "Describe your trip in words": places from our list for what the traveller
// asked. Which places is decided by their tags (select.ts), and how to get there is our
// own data; the AI only writes a few words on each.

import { z } from "zod";
import type { AiProvider, AiRequest } from "../ai";
import type { Far, FlightAirport, FlightEnd } from "../flights/airports";
import { buildLeg, directFlightText, legHint, type PlaceTransport, SHORT_LEG_KM } from "../legs";
import { getPlace } from "../place-index";
import type { SearchEntry } from "../place-search";
import { createMemoryStore, type Store } from "../store";
import { NEARBY_KM } from "../suggest-places";
import type { Place } from "../types";
import type { Idea, IdeasRequest, Understood } from "./describe";
import type { SuggestError } from "./errors";
import { tagsOf } from "./place-tags";
import { createTextReader } from "./read-text";
import { type Selected, selectPlaces } from "./select";
import { createAiGate } from "./service";
import { phrasesIn, type Tag, TAGS, tagsAmong } from "./tags";
import { buildUnderstandPrompt, createInterestReader, createPlaceFinder, readUnderstanding } from "./understand";
import { hasPriceOrDuration } from "./validate";

const CACHE_MS = 24 * 60 * 60 * 1000;
const INCOMPLETE_CACHE_MS = 10 * 60 * 1000;
/** The places are on screen already: words that take longer than this aren't worth waiting for. */
export const REASONS_TIMEOUT_MS = 10_000;
/** Short and general, so there is little to get wrong: we can't check what a place is like. */
export const REASON_WORDS = 12;
/** A word or two over is let through. */
const MAX_REASON_WORDS = REASON_WORDS + 2;
export const REASON_LIMIT = 90;

type Failure = { ok: false; error: SuggestError };
/** `generatedBy`: null when no AI had a part in it. */
export type UnderstandResult = { ok: true; generatedBy: string | null; understood: Understood } | Failure;
export type IdeasResult = { ok: true; generatedBy: string | null; ideas: Idea[]; /** Quick answers only: asked for in full, there may be the AI's words and flights too. */ more?: true } | Failure;

/** A place chosen for the traveller, before the AI's words on it. */
export type ChosenPlace = Omit<Selected, "nearest"> & Pick<Idea, "from">;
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

/** How far direct flights are looked for. */
export const FLIGHT_KM = 1000;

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

/** The same, but never later than the AI's words. */
async function flightsInTime(anchors: Place[], data: IdeaData): ReturnType<typeof directFlightsFor> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<Awaited<ReturnType<typeof directFlightsFor>>>((resolve) => {
    timer = setTimeout(() => resolve({ flights: new Map(), complete: false }), REASONS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([directFlightsFor(anchors, data), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

/** The places to suggest, best first, each with our rough guide to getting there. */
export function choosePlaces(
  entries: SearchEntry[],
  request: IdeasRequest,
  { transportOf, airportsOf }: Pick<IdeaData, "transportOf" | "airportsOf">,
  flights: ReadonlyMap<string, DirectFlights> = new Map(),
): ChosenPlace[] {
  const anchors = request.anchorIds.map((id) => getPlace(id)!);

  function howFrom(place: Place, { place: nearest, km }: NonNullable<Selected["nearest"]>): Idea["from"] {
    // The date only goes into links, and none is made here.
    const leg = buildLeg({ from: nearest, to: place, fromTransport: transportOf(nearest.id), toTransport: transportOf(place.id), date: "" });
    const direct = flights.get(nearest.id);
    // Close by, or a bus ride away, nobody flies.
    if (direct && nearest.countryCode === place.countryCode && km >= (leg.byLand ? SHORT_LEG_KM : NEARBY_KM) && km <= FLIGHT_KM) {
      const to = airportsOf(place.id, NEARBY_KM).find((a) => direct.to.has(a.iata));
      if (to) return { name: nearest.name, km, how: directFlightText(direct.from, to), flight: true };
    }
    return { name: nearest.name, km, how: legHint(leg) };
  }

  return selectPlaces(entries, anchors, request, transportOf).map(({ nearest, ...chosen }) => ({
    ...chosen,
    from: nearest && howFrom(chosen.place, nearest),
  }));
}

/** A tag may mean only half of its label: a place tagged "Nature & waterfalls" may have no waterfall. */
const toldAs = (tag: Tag) => (tag === "nature-waterfalls" ? "Nature and scenery" : TAGS[tag]);

/** Only our own names, ids and tags: the traveller's words never reach this prompt. */
export function buildReasonsPrompt(request: IdeasRequest, chosen: ChosenPlace[]): AiRequest {
  return {
    timeoutMs: REASONS_TIMEOUT_MS,
    instructions: [
      "You write a few words on each place that a trip-planning app for Southeast Asia has chosen for a traveller.",
      "Reply only with JSON that matches the response schema.",
      "Rules:",
      "- Write one reason for every place in the list, with its placeId. Never add, leave out or replace a place.",
      `- reason: a few general words on why the place fits, at most ${REASON_WORDS} words, not a full sentence. For example "quiet beaches and island scenery", "laid-back surf town" or "temples and old streets".`,
      "- knownFor is all that has been checked about the place. Keep the reason to that, and first of all to what is in fits. Never say it is good for anything that is not in knownFor.",
      "- Never state details that may be wrong: the colour of sand or water, how good or reliable the surf is or whom it suits, kinds of waves, animals, coral, numbers or names of sights. No superlatives or sales talk, such as best, famous, pristine, perfect or world-class. If you are not sure, be more general. Use British spelling.",
      "- Never mention prices, costs, currencies, distances, travel times, how to get there, flights, airports, ferries, being a gateway or hub, schedules, opening times, availability, the weather, web addresses, or hotel or company names.",
    ].join("\n"),
    prompt: JSON.stringify({
      interests: tagsAmong(request.interests).map(toldAs),
      places: chosen.map(({ place, matches }) => ({
        placeId: place.id,
        name: place.name,
        country: place.country,
        fits: matches.map(toldAs),
        knownFor: tagsOf(place.id).map(toldAs),
      })),
    }),
    responseSchema: {
      type: "object",
      properties: {
        reasons: {
          type: "array",
          minItems: chosen.length,
          maxItems: chosen.length,
          items: {
            type: "object",
            properties: { placeId: { type: "string", enum: chosen.map((c) => c.place.id) }, reason: { type: "string", maxLength: REASON_LIMIT } },
            required: ["placeId", "reason"],
          },
        },
      },
      required: ["reasons"],
    },
  };
}

const NOT_FOR_AI = /https?:|www\.|\.(?:com|net|org)\b|\d\s*(?:km|kilomet|miles?\b)|\b(?:availab|sold out|discount|cheapest|free of charge|timetable|schedule|departs?|opens? at|flights?\b|fly(?:ing)?\b|airports?|ferr(?:y|ies)|gateway|transport hub|book (?:now|at|with))/i;

/** Details nobody has checked, and sales talk. */
const TOO_SPECIFIC =
  /\d|\b(?:white|golden|pink|black|powdery?|turquoise|crystal|emerald|azure)\b|\b(?:whale|shark|turtle|dolphin|manta|monkey|tarsier|dragon|coral|wildlife|marine life)s?\b|\b(?:reliable|consistent|gentle|mellow|(?:reef|point|beach) breaks?|beginners?|experienced|all levels)\b|\b(?:best|finest|famous|famed|legendary|iconic|pristine|perfect|stunning|breathtaking|unspoilt|untouched|world[\s-]class|renowned|must[\s-]see)\b/i;

/** The AI's few words, or null when they say more than they should. */
export function readReason(text: string): string | null {
  const reason = text.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  if (!reason || reason.length > REASON_LIMIT || reason.split(" ").length > MAX_REASON_WORDS) return null;
  if (hasPriceOrDuration(reason) || NOT_FOR_AI.test(reason) || TOO_SPECIFIC.test(reason)) return null;
  return reason[0].toUpperCase() + reason.slice(1);
}

/** Whether each thing it says the place is good for is among the place's tags: "surf town" needs surf. */
const keepsToTags = (reason: string, placeId: string) =>
  phrasesIn(reason).every((tags) => tags.some((t) => tagsOf(placeId).includes(t)));

/**
 * The chosen places, in our order, with the AI's words where they pass. It can't add,
 * drop or move one: words for any other place are thrown away.
 */
export function addReasons(raw: unknown, chosen: ChosenPlace[]): { ideas: Idea[]; rejected: number } {
  const reply = z.object({ reasons: z.array(z.unknown()) }).safeParse(raw);
  const reasons = new Map<string, string>();
  let rejected = 0;
  for (const value of reply.success ? reply.data.reasons : []) {
    const { data } = z.object({ placeId: z.string(), reason: z.string() }).safeParse(value);
    const reason = data && readReason(data.reason);
    if (!reason || reasons.has(data.placeId) || !chosen.some((c) => c.place.id === data.placeId) || !keepsToTags(reason, data.placeId)) rejected++;
    else reasons.set(data.placeId, reason);
  }
  return {
    ideas: chosen.map(({ place, from, matches, close }) => ({ place, from, matches, reason: reasons.get(place.id) ?? null, ...(close && { close }) })),
    rejected,
  };
}

/** Same request, same key, whatever order things were picked in, quick or not. */
export const ideasKey = (r: IdeasRequest) =>
  [r.anchorIds.toSorted().join("+"), r.countryCode ?? "", r.days ?? "", r.month ?? "", r.interests.map((i) => i.toSorted().join("/")).toSorted().join("+")].join("|");

/** The words are kept only as a fingerprint, with what was understood. */
async function fingerprint(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.toLowerCase().replace(/\s+/g, " ").trim());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Both steps. With the same `store` they share the AI's limits with the country flow. Good
 * answers are kept 24 hours.
 *
 * Neither needs the AI. Past a limit, when it is resting or when it fails, places are
 * still chosen, without its words on them.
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
  const askAi = createAiGate({ getProvider, dailyCap, store });
  const inFlight = new Map<string, Promise<{ ok: boolean }>>();
  let finder: ReturnType<typeof createPlaceFinder> | undefined;
  let interests: ReturnType<typeof createInterestReader> | undefined;
  let reader: ReturnType<typeof createTextReader> | undefined;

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
      const ms = result.ok ? keepMs() : 0;
      if (ms) store.set(key, result, now + ms);
      return result;
    } finally {
      inFlight.delete(key);
    }
  }

  return {
    async understand(text: string, visitor: string, now = Date.now()): Promise<UnderstandResult> {
      const find = (finder ??= createPlaceFinder(entries));
      const said = (interests ??= createInterestReader(entries))(text);
      const own = readUnderstanding((reader ??= createTextReader(entries, find))(text), text, find, said)!;
      if (own.anchors.length || own.unclear.length || own.notCovered.length || own.countryCode || said.length) {
        return { ok: true, generatedBy: null, understood: own };
      }
      // Our lists found nothing at all: only now is the AI any help.
      return once<UnderstandResult>(`words5:${await fingerprint(text)}`, now, async () => {
        const answer = await askAi(buildUnderstandPrompt(text), visitor, now);
        if (!answer.ok) return { ok: false, error: answer.error };
        const understood = readUnderstanding(answer.raw, text, find);
        return understood ? { ok: true, generatedBy: answer.label, understood } : { ok: false, error: "failed" };
      });
    },

    /**
     * Every anchor must be a place we know. `quick` answers at once, from our own data
     * alone unless there is a full answer already; asked again without it, the same
     * places come with the AI's words and the flights found.
     */
    async ideas(request: IdeasRequest, visitor: string, now = Date.now()): Promise<IdeasResult> {
      const key = `near7:${ideasKey(request)}`;
      const cached = store.get<IdeasResult>(key, now);
      if (cached) return cached;
      const chosen = choosePlaces(entries, request, data);
      if (!chosen.length) return { ok: false, error: request.interests.length ? "no-options" : "too-few-places" };
      if (request.quick) return { ok: true, generatedBy: null, ideas: addReasons(null, chosen).ideas, more: true };

      let keepMs = CACHE_MS;
      return once<IdeasResult>(key, now, async () => {
        const [direct, answer] = await Promise.all([
          flightsInTime(request.anchorIds.map((id) => getPlace(id)!), data),
          askAi(buildReasonsPrompt(request, chosen), visitor, now),
        ]);
        if (!answer.ok) console.info("Ideas without the AI", { error: answer.error });
        // Flights change how to get there, never which places or their order.
        const { ideas, rejected } = addReasons(answer.ok ? answer.raw : null, choosePlaces(entries, request, data, direct.flights));
        if (answer.ok && rejected) console.info("Reasons rejected", { rejected });
        const worded = ideas.some((i) => i.reason);
        // Without the flight data, or any words from the AI, asked again sooner. Not kept at
        // all when the AI was never asked: the next visitor may be within the limits.
        if (!answer.ok && !answer.asked) keepMs = 0;
        else if (!direct.complete || !worded) keepMs = INCOMPLETE_CACHE_MS;
        return { ok: true, generatedBy: answer.ok && worded ? answer.label : null, ideas };
      }, () => keepMs);
    },
  };
}
