// SERVER ONLY. How far each place's 12Go name has got: shared by the resolver
// (resolver.ts) and the audit (scripts/audit-12go.mjs). No requests.

import { z } from "zod";
import rawLookups from "../../../data/12go-lookups.json";
import rawTraveller from "../../data/traveller-places.json";
import { distanceKm } from "../geo";
import { placeEntries } from "../place-index";
import { currentPlaceId } from "../regions";
import type { Place } from "../types";
import type { NameEntry } from "./name-store";
import { nameCandidates, placeKey } from "./names.mjs";

/** The last lookup that gave a place no slug. */
export type Lookup = {
  placeId: string;
  /** "no_route": 12Go knows the name, but none of the places asked from goes there. */
  outcome: "not_found" | "no_route" | "failed";
  /** ISO date. */
  date: string;
  /** For "failed", e.g. "timeout, no HTTP status". */
  detail?: string;
};

export const lookupsSchema = z.array(
  z.strictObject({
    placeId: z.string().min(1),
    outcome: z.enum(["not_found", "no_route", "failed"]),
    date: z.iso.date(),
    detail: z.string().max(100).optional(),
  }),
) satisfies z.ZodType<Lookup[]>;

/** data/12go-lookups.json by place id. */
export const fileLookups: ReadonlyMap<string, Lookup> = new Map(
  lookupsSchema.parse(rawLookups).map((lookup) => [lookup.placeId, lookup]),
);

export type CoveragePlace = { place: Place; hotels: number; traveller: boolean };

const travellerIds = new Set([
  ...placeEntries.filter(({ place }) => place.kind !== "agoda").map(({ place }) => place.id),
  ...Object.values(rawTraveller).filter(Array.isArray).flat().map(currentPlaceId),
]);
/** Kept only so that older trip links open (the Gili Islands). */
const RETIRED = new Set(["area-gili-islands"]);

/** Every place; `traveller`: full guides, areas and src/data/traveller-places.json. */
export const coveragePlaces: CoveragePlace[] = placeEntries.map(({ place, hotelCount }) => ({
  place,
  hotels: hotelCount,
  traveller: travellerIds.has(place.id) && !RETIRED.has(place.id),
}));

export type CoverageStatus =
  | "confirmed"
  | "reviewed_no_slug"
  | "not_found"
  | "no_route_from_neighbours"
  | "timed_out"
  | "never_tried";

export function statusOf(entry: NameEntry | undefined, lookup: Lookup | undefined): CoverageStatus {
  if (entry?.status === "ok" && entry.slug) return "confirmed";
  if (entry?.source === "reviewed") return "reviewed_no_slug";
  if (entry?.status === "not_found" || lookup?.outcome === "not_found") return "not_found";
  if (lookup?.outcome === "no_route") return "no_route_from_neighbours";
  return lookup ? "timed_out" : "never_tried";
}

/** The biggest transport hubs: a lookup always asks from the nearest one too. */
export const MAJOR_HUBS = [
  "agoda-9395", // Bangkok
  "phuket",
  "agoda-7401", // Chiang Mai
  "agoda-2758", // Hanoi
  "agoda-13170", // Ho Chi Minh City
  "agoda-16440", // Da Nang
  "agoda-1622", // Manila
  "area-cebu-city",
  "area-puerto-princesa",
  "agoda-17193", // Bali
  "agoda-8691", // Jakarta: reviewed without a slug, so not asked from until it has one
  "agoda-14524", // Kuala Lumpur
  "agoda-16087", // Penang
  "agoda-4064", // Singapore
  "agoda-4816", // Phnom Penh
  "agoda-16917", // Siem Reap
  "agoda-10871", // Vientiane
  "agoda-16919", // Luang Prabang
];

/**
 * Reviewed without a slug, because 12Go's page for them pointed at another place (Bali,
 * Tangerang), but asked about again, before any other place: a slug of their
 * own, by the usual rule, is used; anything else leaves the review as it is.
 */
export const RECHECK: ReadonlySet<string> = new Set([
  "area-canggu",
  "area-uluwatu",
  "agoda-8691", // Jakarta
]);

/** The latest added to the traveller places by hand, from 28 Dec 2026: before even the others below. */
export const LATEST_PLACES: readonly string[] = [
  "area-selong-belanak",
  "area-gerupuk",
  "area-ekas",
  "area-sembalun",
  "area-senaru",
  "area-pacifico",
  "area-munduk",
  // 30 Dec 2026
  "area-koh-ngai",
  "area-koh-libong",
  "area-krui-tanjung-setia",
];

/** Added to the traveller places by hand: first in line for 12Go names and roads, the latest first. */
export const NEW_PLACES: readonly string[] = [
  ...LATEST_PLACES,
  // 26 Dec 2026
  "agoda-102326", // Siquijor Island
  "agoda-18874", // Puerto Galera
  "agoda-175256", // La Union
  "agoda-19476", // Banaue
  "agoda-688616", // Sagada
  "agoda-716194", // Bromo
  "agoda-106065", // Banyuwangi
  "agoda-512968", // Samosir
  "agoda-21676", // Koh Kood
  "agoda-17005", // Khao Yai
  "agoda-17243", // Cat Ba Island
  "agoda-228387", // Phong Nha
  "agoda-105652", // Côn Đảo Islands
  "agoda-106021", // Semporna
  "agoda-710566", // Koh Rong Sanloem
];

/**
 * Asked for by hand, to be looked up before any other place. `since`: a lookup from before
 * then doesn't make it wait. `askFrom`: a place 12Go links it from that isn't among its
 * neighbours, asked first. `first`: before the others here. The own-name rule is the same.
 */
export type Priority = { since: number; askFrom?: string; first?: true };
export const PRIORITY: ReadonlyMap<string, Priority> = new Map([
  ...NEW_PLACES.map((id): [string, Priority] => [id, { since: Date.parse("2026-12-26T21:00:00Z") }]),
  ...LATEST_PLACES.map((id): [string, Priority] => [id, { since: Date.parse("2026-12-28T12:00:00Z"), first: true }]),
  ["agoda-688616", { since: Date.parse("2026-12-26T21:00:00Z"), askFrom: "agoda-179122" }], // Sagada, from Quezon City
  ["agoda-18868", { since: Date.parse("2026-12-26T09:00:00Z") }], // Bataan
]);

export const NEAREST = 5;

export type Neighbour = { id: string; countryCode: string; timetableName: string; slug: string; km: number };

/**
 * Where to look a place up from: the 5 nearest places in its country with a confirmed
 * slug, one per slug, and the country's nearest major hub if it isn't one of them.
 * Nearest first, after `first`, a place to ask from whatever its distance.
 */
export function neighboursOf(
  place: Place,
  places: readonly CoveragePlace[],
  entryOf: (placeId: string) => NameEntry | undefined,
  first?: string,
): Neighbour[] {
  const bySlug = new Map<string, Neighbour & { hub: boolean }>();
  for (const { place: other } of places) {
    if (other.id === place.id || other.countryCode !== place.countryCode) continue;
    const entry = entryOf(other.id);
    if (entry?.status !== "ok" || !entry.slug || !entry.timetableName) continue;
    const { slug, timetableName } = entry;
    const km = distanceKm(place, other);
    const current = bySlug.get(slug);
    const hub = MAJOR_HUBS.includes(other.id) || current?.hub === true;
    if (current && current.km <= km) current.hub = hub;
    else bySlug.set(slug, { id: other.id, countryCode: other.countryCode, timetableName, slug, km, hub });
  }
  const sorted = [...bySlug.values()].sort((a, b) => a.km - b.km);
  const nearestHub = sorted.find((n) => n.hub);
  return sorted
    .filter((n, index) => index < NEAREST || n === nearestHub || n.id === first)
    .sort((a, b) => Number(b.id === first) - Number(a.id === first))
    .map(({ id, countryCode, timetableName, slug, km }) => ({ id, countryCode, timetableName, slug, km }));
}

/**
 * Places the name rule can't tell apart (San Jose in Nueva Ecija and in Mindoro): a
 * name tried for one is also a name of the other, so a slug could be either's. Only a
 * person can match these; one already reviewed no longer counts.
 */
export function sameNamePlaces(
  places: readonly CoveragePlace[],
  entries: ReadonlyMap<string, NameEntry>,
): Set<string> {
  const byName = new Map<string, Set<string>>();
  for (const { place } of places) {
    if (entries.get(place.id)?.source === "reviewed") continue;
    for (const name of nameCandidates(place)) {
      const key = `${place.countryCode}/${placeKey(name)}`;
      byName.set(key, (byName.get(key) ?? new Set()).add(place.id));
    }
  }
  return new Set([...byName.values()].filter((ids) => ids.size > 1).flatMap((ids) => [...ids]));
}
