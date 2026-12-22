// SERVER ONLY. 12Go's names for our places: data/12go-names.json (built by
// scripts/build-12go-names.mjs), topped up at runtime for places the file lacks.

import { z } from "zod";
import rawNames from "../../../data/12go-names.json";
import { createRateLimiter } from "../rate-limit";
import type { Place } from "../types";
import { isOwnSlug, lookUpPlace, nameCandidates } from "./names.mjs";

export type NameEntry = {
  placeId: string;
  /** The name the Timetable Service knows the place by, e.g. "Koh-Phi-Phi". */
  timetableName: string | null;
  /** 12Go's URL slug, from its own route links, e.g. "koh-phi-phi". */
  slug: string | null;
  /** ISO date of the last check. */
  verifiedAt: string;
  status: "ok" | "not_found";
  /**
   * "seed": known from 12Go's links before the resolver existed. "reviewed": checked
   * by hand (e.g. a slug taken away because it was a neighbouring place); never
   * looked up again.
   */
  source?: "seed" | "timetable" | "reviewed";
};

export const MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** After a server or network error: 12Go may be back soon. */
export const FAILURE_RETRY_MS = 10 * 60 * 1000;
/**
 * After a timeout: 12Go is slow for this place (often a real one with many routes),
 * so wait a day, unlike "not found", which waits 30 days.
 */
export const TIMEOUT_RETRY_MS = 24 * 60 * 60 * 1000;
export const LOOKUPS_PER_MINUTE = 30;
const MAX_CONCURRENT = 2;

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const nameEntries = z.array(
  z.strictObject({
    placeId: z.string().min(1),
    timetableName: z.string().regex(/^[A-Za-z0-9-]+$/).nullable(),
    slug: slug.nullable(),
    verifiedAt: z.iso.date(),
    status: z.enum(["ok", "not_found"]),
    source: z.enum(["seed", "timetable", "reviewed"]).optional(),
  }),
) satisfies z.ZodType<NameEntry[]>;

/** The file's entries by place id. */
export const fileNames: ReadonlyMap<string, NameEntry> = new Map(
  nameEntries.parse(rawNames).map((entry) => [entry.placeId, entry]),
);

export const isStale = (entry: NameEntry, now: number) =>
  entry.source !== "reviewed" && now - Date.parse(entry.verifiedAt) > MAX_AGE_DAYS * DAY_MS;

const isoDate = (now: number) => new Date(now).toISOString().slice(0, 10);

export type NameStore = ReturnType<typeof createNameStore>;

export function createNameStore({
  entries = fileNames,
  fetchFn = fetch,
  now = Date.now,
  lookupsPerMinute = LOOKUPS_PER_MINUTE,
  log = (line: string) => console.info(line),
}: {
  entries?: ReadonlyMap<string, NameEntry>;
  fetchFn?: typeof fetch;
  now?: () => number;
  lookupsPerMinute?: number;
  log?: (line: string) => void;
} = {}) {
  /** Found at runtime; wins over the file. */
  const found = new Map<string, NameEntry>();
  const inFlight = new Map<string, Promise<void>>();
  const failedUntil = new Map<string, number>();
  const allowed = createRateLimiter(lookupsPerMinute, 60_000);

  const get = (placeId: string): NameEntry | undefined => found.get(placeId) ?? entries.get(placeId);

  /** The place's 12Go slug, when one is known. Never a guess. */
  const slugOf = (placeId: string) => {
    const entry = get(placeId);
    return entry?.status === "ok" ? entry.slug : null;
  };

  /**
   * Records a name and slug seen in 12Go's own route links, if the slug is the
   * place's own (never a parent region or another place).
   */
  function learn(place: Pick<Place, "id" | "name">, timetableName: string, slug: string) {
    if (!isOwnSlug(place.name, slug)) return;
    const placeId = place.id;
    const current = get(placeId);
    if (current?.source === "reviewed") return;
    if (current?.status === "ok" && current.slug && !isStale(current, now())) return;
    found.set(placeId, {
      placeId,
      timetableName,
      slug,
      verifiedAt: isoDate(now()),
      status: "ok",
      source: "timetable",
    });
  }

  /**
   * Looks the place up in the background when it is missing or over 30 days old.
   * The caller does not wait: 12Go can take over a minute to answer.
   */
  function ensure(place: Place): Promise<void> | null {
    const entry = get(place.id);
    if (entry && !isStale(entry, now())) return null;
    if (inFlight.has(place.id)) return inFlight.get(place.id)!;
    if ((failedUntil.get(place.id) ?? 0) > now()) return null;
    if (inFlight.size >= MAX_CONCURRENT || !allowed("12go-names")) return null;

    const lookup = lookUpPlace({
      countryCode: place.countryCode,
      placeName: place.name,
      candidates: nameCandidates(place),
      fetchFn,
    })
      .then((result) => {
        const why =
          result.status === "error"
            ? ` (${result.reason}, ${result.httpStatus != null ? `HTTP ${result.httpStatus}` : "no HTTP status"})`
            : result.status === "blocked"
              ? ` (${result.reason})`
              : "";
        log(`[12go-names] ${place.id}: ${result.status}${why}`);
        if (result.status === "ok" || result.status === "not_found") {
          found.set(place.id, {
            placeId: place.id,
            timetableName: result.status === "ok" ? result.timetableName : null,
            slug: result.status === "ok" ? result.slug : null,
            verifiedAt: isoDate(now()),
            status: result.status,
          });
        } else {
          const wait = result.status === "error" && result.reason === "timeout" ? TIMEOUT_RETRY_MS : FAILURE_RETRY_MS;
          failedUntil.set(place.id, now() + wait);
        }
      })
      .finally(() => inFlight.delete(place.id));
    inFlight.set(place.id, lookup);
    return lookup;
  }

  return { get, slugOf, learn, ensure };
}
