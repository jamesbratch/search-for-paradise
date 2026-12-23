// SERVER ONLY. Asks 12Go's official Timetable Service for a leg's typical timetable.
// This is the only 12Go address the app requests. Results are kept for 24 hours, as
// 12Go's own client library does, so each leg is asked for at most once a day.

import { createRateLimiter } from "../rate-limit";
import type { Place } from "../types";
import { type BlockGate, createBlockGate, isBlockResponse } from "./block-gate";
import type { NameStore } from "./name-store";
import { fetchTextWithin, isOwnSlug, nameCandidates, toSlug, TWELVE_GO_AFFILIATE_ID } from "./names.mjs";
import { parseTimetable } from "./parse";
import type { Timetable } from "./types";

/** 12Go can take over 8 s for a route's first request; about 4 s once warm. */
export const TIMETABLE_TIMEOUT_MS = 20_000;
export const CACHE_MS = 24 * 60 * 60 * 1000;
/** Failures are kept briefly, so a slow or broken service is not asked again at once. */
export const FAILURE_CACHE_MS = 10 * 60 * 1000;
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

export const timetableUrl = (countryCode: string, from: string, to: string) =>
  `https://12go.asia/en/timetable/${countryCode}/${encodeURIComponent(from)}/${encodeURIComponent(to)}` +
  `?embedded&css=yes&z=${TWELVE_GO_AFFILIATE_ID}&lang=en&currency=USD`;

type Cached<T> = { value: T; expires: number };

export function createTimetableService({
  fetchFn = fetch,
  now = Date.now,
  log = (line: string) => console.info(line),
  upstreamPerMinute = UPSTREAM_PER_MINUTE,
  timeoutMs = TIMETABLE_TIMEOUT_MS,
  names,
  gate = createBlockGate({ now, log }),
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
} = {}) {
  const legs = new Map<string, Cached<TimetableOutcome>>();
  const inFlight = new Map<string, Promise<TimetableOutcome>>();
  /** The name that worked for each place, tried first next time. */
  const workingName = new Map<string, Cached<string>>();
  /** "TH/Nowhere": names the service said it does not know. */
  const unknownName = new Map<string, Cached<true>>();
  const upstreamAllowed = createRateLimiter(upstreamPerMinute, 60_000);

  const fresh = <T>(entry: Cached<T> | undefined) =>
    entry && entry.expires > now() ? entry.value : undefined;

  /** Names to try for a place: the resolved one when known, none when 12Go has none. */
  function candidates(place: Place): string[] {
    const entry = names?.get(place.id);
    if (entry?.status === "ok" && entry.timetableName) return [entry.timetableName];
    if (entry?.status === "not_found") return [];
    const guesses = nameCandidates(place);
    const known = fresh(workingName.get(place.id));
    const ordered = known ? [known, ...guesses.filter((n) => n !== known)] : guesses;
    return ordered.filter((n) => !fresh(unknownName.get(`${place.countryCode}/${n}`)));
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
    const isUnknown = (name: string) => fresh(unknownName.get(`${country}/${name}`)) === true;
    let requests = 0;
    let sawRoutesPage = false;

    for (const fromName of fromNames) {
      for (const toName of toNames) {
        if (isUnknown(fromName)) break;
        if (isUnknown(toName) || fromName === toName) continue;
        if (requests === MAX_REQUESTS_PER_LEG) break;
        requests++;
        const attempt = await request(country, fromName, toName);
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
          unknownName.set(`${country}/${missing}`, { value: true, expires: now() + CACHE_MS });
          continue;
        }
        sawRoutesPage = true;
        const timetable = parseTimetable(attempt.html, wanted);
        if (timetable) {
          workingName.set(from.id, { value: fromName, expires: now() + CACHE_MS });
          workingName.set(to.id, { value: toName, expires: now() + CACHE_MS });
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

  /** The typical timetable for a leg, from the cache when it is there. */
  async function getTimetable(from: Place, to: Place): Promise<TimetableOutcome> {
    const key = `${from.id}>${to.id}`;
    const cached = fresh(legs.get(key));
    if (cached) return cached;
    const pending = inFlight.get(key);
    if (pending) return pending;

    const promise = lookUp(from, to).then((outcome) => {
      // Busy and blocked are about us, not the leg: ask again once they're over.
      if (!(outcome.status === "error" && (outcome.reason === "busy" || outcome.reason === "blocked"))) {
        const ttl = outcome.status === "error" ? FAILURE_CACHE_MS : CACHE_MS;
        legs.set(key, { value: outcome, expires: now() + ttl });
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

  return { getTimetable };
}

/** "Koh-Pha-ngan", "koh pha ngan" → "kohphangan": letters and digits only. */
const looseName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The name in 12Go's 404 and which end it is: "Destination 'koh pha ngan' not found"
 * → the "to" end; "Origin '…'" → "from"; "Province '…'" → either.
 */
export function notFound(text: string): { name: string | null; end: "from" | "to" | null } {
  const match = /(?:\b(origin|destination|province)\s+)?'([^']{1,80})' not found/i.exec(text);
  if (!match) return { name: null, end: null };
  const word = match[1]?.toLowerCase();
  return { name: match[2], end: word === "origin" ? "from" : word === "destination" ? "to" : null };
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
