// SERVER ONLY. Asks 12Go's official Timetable Service for a leg's typical timetable.
// This is the only 12Go address the app requests. A result is fresh for 24 hours, as in
// 12Go's own client library. 12Go takes 20 to 25 s to work out a route it hasn't been asked
// for lately, so for a week an older result is shown at once, while a new one is fetched.

import { createRateLimiter } from "../rate-limit";
import { createMemoryStore, type Store } from "../store";
import type { Place } from "../types";
import { type BlockGate, createBlockGate, isBlockResponse } from "./block-gate";
import type { NameStore } from "./name-store";
import {
  fetchTextWithin,
  isOwnSlug,
  looseName,
  nameCandidates,
  notFound,
  routeTimetableUrl,
  toSlug,
} from "./names.mjs";

export { notFound };
import { parseTimetable } from "./parse";
import type { Timetable } from "./types";

/** 12Go often takes 21 to 25 s for a route's first request; about 5 s once warm. */
export const TIMETABLE_TIMEOUT_MS = 30_000;
export const CACHE_MS = 24 * 60 * 60 * 1000;
/** The oldest result ever shown: they are 12Go's typical times and prices, and labelled so. */
export const KEEP_MS = 7 * CACHE_MS;
/** The cron run asks again once a result is this old, before it is dropped. */
export const WARM_AFTER_MS = 5 * CACHE_MS;
/** Legs in one cron run, so at most 96 a day: kept to one until 12Go says what it allows (docs/cloudflare-plan.md, section 10). */
export const WARM_PER_RUN = 1;
/**
 * The cron run's two 12Go jobs, TWELVE_GO_PREFETCH (timetables) and TWELVE_GO_RESOLVER
 * (place names), run only if their setting says "on": they wait for 12Go's answer
 * (docs/cloudflare-plan.md, section 10). Visitors' own requests don't depend on them.
 */
export const isTurnedOn = (setting: string | undefined) => /^(on|1|true|yes)$/i.test(setting?.trim() ?? "");
/** Until a cron run asks again about a leg that failed. */
export const WARM_RETRY_MS = CACHE_MS;
/** The most requests to 12Go for one leg while working out the names. */
export const MAX_REQUESTS_PER_LEG = 4;
/** Across the whole server, to stay polite whatever our visitors do. */
export const UPSTREAM_PER_MINUTE = 30;
const MAX_BYTES = 1_000_000;

export type TimetableOutcome =
  | {
      status: "ok";
      timetable: Timetable;
      names: [string, string];
      /** 12Go's slugs for both places, from the route's own link. */
      slugs: [string, string] | null;
    }
  | { status: "none"; reason: "cross-border" | "not-found" | "no-routes" }
  | { status: "error"; reason: "timeout" | "http" | "network" | "too-large" | "busy" | "blocked" };

export const timetableUrl = routeTimetableUrl;

export function createTimetableService({
  fetchFn = fetch,
  now = Date.now,
  log = (line: string) => console.info(line),
  upstreamPerMinute = UPSTREAM_PER_MINUTE,
  timeoutMs = TIMETABLE_TIMEOUT_MS,
  names,
  gate = createBlockGate({ now, log }),
  store = createMemoryStore(),
}: {
  fetchFn?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  upstreamPerMinute?: number;
  timeoutMs?: number;
  /** 12Go's names for places (data/12go-names.json and runtime lookups). */
  names?: NameStore;
  /** Shared with the name store: a block stops every request to 12Go. */
  gate?: BlockGate;
  /**
   * `leg:`: finished lookups; `leg-at:`: when. `leg-wait:`: failed in a cron run. `works:`: the name that worked for each place, tried
   * first next time. `leg-named:`: the leg was asked for by both places' confirmed
   * names. `unknown:TH/Nowhere`: names the service said it does not know.
   */
  store?: Store;
} = {}) {
  /** Requests in progress, shared between visitors: on Cloudflare only inside the Durable Object. */
  const inFlight = new Map<string, Promise<TimetableOutcome>>();
  const upstreamAllowed = createRateLimiter(upstreamPerMinute, 60_000);

  const isUnknownName = (country: string, name: string) => store.get<true>(`unknown:${country}/${name}`, now()) === true;

  /** Names to try for a place: the resolved one when known, none when 12Go has none. */
  function candidates(place: Place): string[] {
    const entry = names?.get(place.id);
    if (entry?.status === "ok" && entry.timetableName) return [entry.timetableName];
    if (entry?.status === "not_found") return [];
    const guesses = nameCandidates(place);
    const known = store.get<string>(`works:${place.id}`, now());
    const ordered = known ? [known, ...guesses.filter((n) => n !== known)] : guesses;
    return ordered.filter((n) => !isUnknownName(place.countryCode, n));
  }

  type Attempt =
    | { kind: "html"; html: string }
    | { kind: "unknown-name"; name: string | null; end: "from" | "to" | null }
    | { kind: "error"; reason: "timeout" | "http" | "network" | "too-large" | "busy" | "blocked" };

  async function request(countryCode: string, from: string, to: string): Promise<Attempt> {
    if (!gate.isOpen()) return { kind: "error", reason: "blocked" };
    if (!upstreamAllowed("12go")) return { kind: "error", reason: "busy" };
    try {
      const { response, text } = await fetchTextWithin(
        fetchFn,
        timetableUrl(countryCode, from, to),
        { headers: { Accept: "text/html", "Accept-Language": "en" }, cache: "no-store" },
        timeoutMs,
      );
      if (isBlockResponse(response.status, response.headers, text)) {
        const waf = response.headers.get("x-amzn-waf-action");
        gate.block(`HTTP ${response.status}${waf ? `, waf ${waf}` : ""}`);
        return { kind: "error", reason: "blocked" };
      }
      if (response.ok || response.status === 404) gate.answered();
      if (text.length > MAX_BYTES) return { kind: "error", reason: "too-large" };
      if (response.status === 404) return { kind: "unknown-name", ...notFound(text) };
      if (!response.ok) return { kind: "error", reason: "http" };
      return { kind: "html", html: text };
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      return { kind: "error", reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
    }
  }

  async function lookUp(from: Place, to: Place): Promise<TimetableOutcome> {
    // The service takes one country per route.
    if (from.countryCode !== to.countryCode) return { status: "none", reason: "cross-border" };
    const country = from.countryCode;
    const fromNames = candidates(from);
    const toNames = candidates(to);
    if (fromNames.length === 0 || toNames.length === 0) return { status: "none", reason: "not-found" };
    const knownSlug = (place: Place) => names?.slugOf(place.id) ?? [];
    // A route link is the leg's when its slugs are the names asked for, the known
    // slugs, or spellings of the places' own names (koh-phangan for Koh Pha-ngan).
    const wanted = {
      fromSlugs: [...fromNames.map(toSlug), ...[knownSlug(from)].flat()],
      toSlugs: [...toNames.map(toSlug), ...[knownSlug(to)].flat()],
      fromMatches: (slug: string) => isOwnSlug(from.name, slug),
      toMatches: (slug: string) => isOwnSlug(to.name, slug),
    };
    const isUnknown = (name: string) => isUnknownName(country, name);
    let requests = 0;
    let retried = false;
    let sawRoutesPage = false;

    for (const fromName of fromNames) {
      for (const toName of toNames) {
        if (isUnknown(fromName)) break;
        if (isUnknown(toName) || fromName === toName) continue;
        if (requests === MAX_REQUESTS_PER_LEG) break;
        requests++;
        let attempt = await request(country, fromName, toName);
        // Once more: 12Go goes on working on a slow route, and is then quick to answer.
        // request() checks the block gate and the rate limit again.
        if (attempt.kind === "error" && attempt.reason === "timeout" && !retried && requests < MAX_REQUESTS_PER_LEG) {
          retried = true;
          requests++;
          attempt = await request(country, fromName, toName);
        }
        if (attempt.kind === "error") return { status: "error", reason: attempt.reason };
        if (attempt.kind === "unknown-name") {
          // 12Go names the place its own way: "Destination 'koh pha ngan' not found"
          // for Koh-Pha-ngan. Compare letters and digits only.
          const said = attempt.name === null ? null : looseName(attempt.name);
          const isFrom = attempt.end !== "to" && said === looseName(fromName);
          const isTo = attempt.end !== "from" && said === looseName(toName);
          const missing = isFrom ? fromName : isTo ? toName : null;
          // A 404 that names neither place is not understood: stop rather than guess.
          if (!missing) return { status: "none", reason: "not-found" };
          store.set(`unknown:${country}/${missing}`, true, now() + CACHE_MS);
          continue;
        }
        sawRoutesPage = true;
        const timetable = parseTimetable(attempt.html, wanted);
        if (timetable) {
          store.set(`works:${from.id}`, fromName, now() + CACHE_MS);
          store.set(`works:${to.id}`, toName, now() + CACHE_MS);
          const slugs = routeSlugs(timetable.routes[0].link);
          if (slugs) {
            names?.learn(from, fromName, slugs[0]);
            names?.learn(to, toName, slugs[1]);
          }
          return { status: "ok", timetable, names: [fromName, toName], slugs };
        }
      }
    }
    return { status: "none", reason: sawRoutesPage ? "no-routes" : "not-found" };
  }

  /** The typical timetable for a leg, from the cache when it is there; an old one is then replaced in the background. */
  async function getTimetable(from: Place, to: Place): Promise<TimetableOutcome> {
    const key = `${from.id}>${to.id}`;
    const cached = store.get<TimetableOutcome>(`leg:${key}`, now());
    // "Not found" from before both names were learned: ask once more, now by those names.
    const namesKnown = Boolean(names?.slugOf(from.id) && names.slugOf(to.id));
    const outOfDate =
      cached?.status === "none" && cached.reason === "not-found" && namesKnown && !store.get(`leg-named:${key}`, now());
    if (!cached || outOfDate) return ask(from, to);
    const at = store.get<number>(`leg-at:${key}`, now());
    // The request goes on after this answer: on Cloudflare it keeps the Durable Object alive.
    if (at === undefined || now() - at >= CACHE_MS) void ask(from, to).catch(() => {});
    return cached;
  }

  /** Asks 12Go, whatever is stored. Visitors and the cron run share a request in progress. */
  async function ask(from: Place, to: Place): Promise<TimetableOutcome> {
    const key = `${from.id}>${to.id}`;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const namesKnown = Boolean(names?.slugOf(from.id) && names.slugOf(to.id));

    const promise = lookUp(from, to).then((outcome) => {
      // An error is about now, not the leg: never kept. "No routes" is an answer, and is.
      if (outcome.status !== "error") {
        store.set(`leg:${key}`, outcome, now() + KEEP_MS);
        store.set(`leg-at:${key}`, now(), now() + KEEP_MS);
        if (namesKnown) store.set(`leg-named:${key}`, true, now() + KEEP_MS);
      }
      log(describe(from, to, outcome));
      return outcome;
    });
    inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      inFlight.delete(key);
    }
  }

  /**
   * One cron run: asks about the first legs with no result, or one soon to be dropped, one
   * at a time. Stops at a failure, as 12Go may be struggling.
   */
  async function warm(legs: readonly { from: Place; to: Place }[]): Promise<void> {
    let asked = 0;
    for (const { from, to } of legs) {
      if (asked === WARM_PER_RUN || !gate.isOpen()) return;
      const key = `${from.id}>${to.id}`;
      const at = store.get<number>(`leg-at:${key}`, now());
      if ((at !== undefined && now() - at < WARM_AFTER_MS) || store.get(`leg-wait:${key}`, now())) continue;
      asked++;
      if ((await ask(from, to)).status === "error") {
        store.set(`leg-wait:${key}`, true, now() + WARM_RETRY_MS);
        return;
      }
    }
  }

  return { getTimetable, warm };
}

/** "/en/travel/{from}/{to}" in a checked 12Go link → [from, to]. */
function routeSlugs(link: string | null): [string, string] | null {
  if (!link) return null;
  const match = /^\/[a-z]{2}\/travel\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(
    new URL(link).pathname,
  );
  return match ? [match[1], match[2]] : null;
}

/** One log line per lookup: place ids and the outcome, nothing else. */
function describe(from: Place, to: Place, outcome: TimetableOutcome): string {
  const leg = `[timetable] ${from.id} → ${to.id}:`;
  if (outcome.status !== "ok") return `${leg} ${outcome.status} (${outcome.reason})`;
  const link = outcome.timetable.routes[0].link ? "route link" : "no route link";
  return `${leg} ok as ${outcome.names.join("/")}, ${link}`;
}
