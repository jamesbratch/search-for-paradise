// Works out 12Go's name and URL slug for our places, using only 12Go's official
// Timetable Service (all routes from a place), and saves them to data/12go-names.json.
//
//   npm run build:12go-names               every place
//   npm run build:12go-names -- --first=150  full guides, areas and the 150 biggest Agoda places
//   npm run build:12go-names -- --traveller  only the traveller places (full guides, areas
//                                            and src/data/traveller-places.json), never-tried first
//   npm run build:12go-names -- --seeds-only adds the known seeds to the file, no requests
//   npm run build:12go-names -- --harvest    for each place with a confirmed slug (hubs
//                                            first), reads its page of all routes once and
//                                            learns the destinations that are our places
//   npm run build:12go-names -- --harvest --dry-run --cache=DIR
//                                            the same from pages saved in DIR only
//                                            ({CC}-{Name}.html), no requests, nothing saved
//   (--cache=DIR on a real harvest also saves each page there, for later dry runs)
//
// Gentle: one request at a time with a 30-second pause between them, at most 3 names
// per place. It stops at the first 403, 429 or bot check, and after 3 errors or
// timeouts in a row; every error line gives the HTTP status. The file is saved after
// every place, so a stopped run carries on where it left off. Entries over 30 days old
// are checked again, except those marked "reviewed" (checked by hand).

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchPlacePage,
  HARVEST_HUBS,
  harvestMatches,
  isOwnSlug,
  lookUpPlace,
  nameCandidates,
  sameName,
  SEEDS,
} from "../src/lib/timetable/names.mjs";

export const PAUSE_MS = 30_000;
export const MAX_AGE_DAYS = 30;
/** Errors or timeouts in a row that stop the run: 12Go is struggling, so back off. */
export const MAX_ERRORS_IN_A_ROW = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const OUT = fileURLToPath(new URL("../data/12go-names.json", import.meta.url));
const LEARNED = fileURLToPath(new URL("../data/12go-names-learned.json", import.meta.url));

const readJson = async (relative) =>
  JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));

/** Thai islands are shown as "Koh", as in src/lib/place-index.ts. */
const displayName = (name, countryCode) =>
  countryCode === "TH" ? name.replace(/^Ko /, "Koh ") : name;

/**
 * Every place, in the order to resolve them: full guides, areas, then Agoda places by
 * hotel count. `first` limits the Agoda places. An area is looked up under its own
 * name only, never its city's: a slug is never a parent region's.
 */
export function placesToResolve({ destinations, areas, agodaPlaces }, first = Infinity) {
  const guideCities = new Set(destinations.map((d) => d.agodaCityId));
  const agoda = agodaPlaces
    .filter((p) => !guideCities.has(p.agodaCityId))
    .toSorted((a, b) => b.hotelCount - a.hotelCount)
    .slice(0, first);
  return [
    ...destinations.map((d) => ({ id: d.id, name: d.name, countryCode: d.countryCode })),
    ...areas.map((a) => ({ id: a.id, name: a.name, countryCode: a.countryCode })),
    ...agoda.map((p) => ({ id: p.id, name: displayName(p.name, p.countryCode), countryCode: p.countryCode })),
  ];
}

/**
 * The traveller places: full guides, areas and every id in traveller-places.json,
 * once each. Places 12Go was never asked about come first, then the rest (old
 * entries to check again); each group biggest first, by hotel count. Ids found in no
 * place file are returned as `unknown`, never guessed.
 */
export function travellerPlacesToResolve({ traveller, destinations, areas, agodaPlaces }, tried) {
  const hotelsByCity = new Map(agodaPlaces.map((p) => [p.agodaCityId, p.hotelCount]));
  const byId = new Map([
    ...agodaPlaces.map((p) => [p.id, { id: p.id, name: displayName(p.name, p.countryCode), countryCode: p.countryCode, hotels: p.hotelCount }]),
    ...areas.map((a) => [a.id, { id: a.id, name: a.name, countryCode: a.countryCode, hotels: a.hotelCount ?? 0 }]),
    ...destinations.map((d) => [d.id, { id: d.id, name: d.name, countryCode: d.countryCode, hotels: hotelsByCity.get(d.agodaCityId) ?? 0 }]),
  ]);
  const ids = [...new Set([
    ...destinations.map((d) => d.id),
    ...areas.map((a) => a.id),
    ...Object.values(traveller).filter(Array.isArray).flat(),
  ])];
  const unknown = ids.filter((id) => !byId.has(id));
  const known = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)] : []));
  const ordered = known.toSorted(
    (a, b) => Number(tried.has(a.id)) - Number(tried.has(b.id)) || b.hotels - a.hotels,
  );
  return { places: ordered.map(({ id, name, countryCode }) => ({ id, name, countryCode })), unknown };
}

/** Reviewed entries were checked by hand and are never looked up again. */
export const isFresh = (entry, now) =>
  Boolean(entry) &&
  (entry.source === "reviewed" || now - Date.parse(entry.verifiedAt) <= MAX_AGE_DAYS * DAY_MS);

/** e.g. "HTTP 503", "timeout, no HTTP status", "network ECONNRESET, no HTTP status". */
export const describeError = (result) =>
  result.httpStatus != null
    ? `${result.reason}, HTTP ${result.httpStatus}`
    : `${result.reason}${result.detail ? ` ${result.detail}` : ""}, no HTTP status`;

/** The file's entries plus any seed it lacks, by place id. */
export function withSeeds(entries, today) {
  const byId = new Map(entries.map((e) => [e.placeId, e]));
  for (const seed of SEEDS) {
    if (!byId.has(seed.placeId)) {
      byId.set(seed.placeId, { ...seed, verifiedAt: today, status: "ok", source: "seed" });
    }
  }
  return byId;
}

async function save(byId) {
  const sorted = [...byId.values()].toSorted((a, b) => a.placeId.localeCompare(b.placeId));
  const text = `[\n${sorted.map((e) => ` ${JSON.stringify(e)}`).join(",\n")}\n]\n`;
  // Write then rename, so a stopped run never leaves half a file.
  await writeFile(`${OUT}.tmp`, text);
  await rename(`${OUT}.tmp`, OUT);
}

/**
 * Resolves each place that has no fresh entry. Returns counts and why it stopped
 * early, if it did: `blocked` (12Go's reason) or `tooManyErrors`.
 */
export async function resolveAll({
  places,
  byId,
  now = Date.now,
  fetchFn = fetch,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  onSave = async () => {},
  log = console.log,
}) {
  const counts = { ok: 0, not_found: 0, error: 0, skipped: 0, requests: 0 };
  let first = true;
  let errorsInARow = 0;
  for (const [index, place] of places.entries()) {
    if (isFresh(byId.get(place.id), now())) {
      counts.skipped++;
      continue;
    }
    const started = now();
    const result = await lookUpPlace({
      countryCode: place.countryCode,
      placeName: place.name,
      candidates: nameCandidates(place),
      fetchFn,
      beforeRequest: async () => {
        if (!first) await pause(PAUSE_MS);
        first = false;
        counts.requests++;
      },
    });
    const seconds = Math.round((now() - started) / 1000);
    const label = `${index + 1}/${places.length} ${place.id} (${place.name})`;
    if (result.status === "blocked") {
      log(`${label}: BLOCKED (${result.reason}). Stopping.`);
      return { counts, blocked: result.reason, tooManyErrors: false };
    }
    if (result.status === "error") {
      counts.error++;
      errorsInARow++;
      log(`${label}: error (${describeError(result)}) after ${seconds}s`);
      if (errorsInARow >= MAX_ERRORS_IN_A_ROW) {
        log(`${errorsInARow} errors in a row. Stopping: 12Go is struggling, try again later.`);
        return { counts, blocked: null, tooManyErrors: true };
      }
      continue;
    }
    errorsInARow = 0;
    counts[result.status]++;
    byId.set(place.id, {
      placeId: place.id,
      timetableName: result.status === "ok" ? result.timetableName : null,
      slug: result.status === "ok" ? result.slug : null,
      verifiedAt: new Date(now()).toISOString().slice(0, 10),
      status: result.status,
    });
    await onSave(byId);
    log(`${label}: ${result.status === "ok" ? `${result.timetableName} → ${result.slug}` : "not found"} (${seconds}s)`);
  }
  return { counts, blocked: null, tooManyErrors: false };
}

/** @type {(source: { countryCode: string; timetableName: string }, html: string) => Promise<void>} */
const ignorePage = async () => {};

/** A hub's page of routes is bigger than most: allow it longer than a lookup. */
export const HARVEST_TIMEOUT_MS = 240_000;

/**
 * The places to harvest from: every place with a confirmed slug and Timetable Service
 * name, the hubs first (in HARVEST_HUBS order), then the rest by id; each page once.
 */
export function harvestSources(byId, places) {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const confirmed = [...byId.values()]
    .filter((e) => e.status === "ok" && e.slug && e.timetableName && placeById.has(e.placeId))
    .map((e) => ({ ...placeById.get(e.placeId), slug: e.slug, timetableName: e.timetableName }));
  const hubRank = (source) => {
    const index = HARVEST_HUBS.findIndex((hub) => sameName(hub, source.name) || isOwnSlug(hub, source.slug));
    return index === -1 ? HARVEST_HUBS.length : index;
  };
  const ordered = confirmed.toSorted((a, b) => hubRank(a) - hubRank(b) || a.id.localeCompare(b.id));
  const seen = new Set();
  return ordered
    .filter((source) => {
      const key = `${source.countryCode}/${source.slug}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((source) => ({ ...source, hub: hubRank(source) < HARVEST_HUBS.length }));
}

/** The cached page's file name: "TH-Koh-Samui.html". */
export const cacheFile = (dir, source) => path.join(dir, `${source.countryCode}-${source.timetableName}.html`);

/**
 * Reads each source's page of routes (fetched, or from `readCached` in a dry run) and
 * learns the destinations that are our places: only when the route link's slug is the
 * place's own (see harvestMatches). Never replaces a reviewed entry or a fresh
 * confirmed slug. Gentle: 30 s between requests, stops at the first block and after 3
 * errors in a row; `onSave` after every page.
 */
export async function harvestAll({
  sources,
  byId,
  places,
  now = Date.now,
  fetchFn = fetch,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  readCached = /** @type {null | ((source: { countryCode: string; timetableName: string }) => Promise<string | null>)} */ (null),
  onPage = ignorePage,
  onSave = async () => {},
  log = console.log,
}) {
  const today = new Date(now()).toISOString().slice(0, 10);
  const perHub = [];
  let requests = 0;
  let errorsInARow = 0;
  for (const [index, source] of sources.entries()) {
    const label = `${index + 1}/${sources.length} ${source.name} (${source.countryCode}/${source.timetableName})`;
    let html;
    if (readCached) {
      html = await readCached(source);
      if (html === null) {
        if (source.hub) log(`${label}: no cached page`);
        continue;
      }
    } else {
      if (requests > 0) await pause(PAUSE_MS);
      requests++;
      const started = now();
      const page = await fetchPlacePage({
        countryCode: source.countryCode,
        name: source.timetableName,
        fetchFn,
        timeoutMs: HARVEST_TIMEOUT_MS,
      });
      const seconds = Math.round((now() - started) / 1000);
      if (page.status === "blocked") {
        log(`${label}: BLOCKED (${page.reason}). Stopping.`);
        return { perHub, requests, blocked: page.reason, tooManyErrors: false };
      }
      if (page.status !== "ok") {
        errorsInARow++;
        log(`${label}: ${page.status === "error" ? `error (${describeError(page)})` : "not found"} after ${seconds}s`);
        if (page.status === "error" && errorsInARow >= MAX_ERRORS_IN_A_ROW) {
          log(`${errorsInARow} errors in a row. Stopping: 12Go is struggling, try again later.`);
          return { perHub, requests, blocked: null, tooManyErrors: true };
        }
        if (page.status !== "error") errorsInARow = 0;
        continue;
      }
      errorsInARow = 0;
      html = page.html;
      await onPage(source, html);
    }
    const { pageIsHub, routes, matches, ambiguous } = harvestMatches({ hub: source, html, places });
    if (!pageIsHub) {
      log(`${label}: the page's routes start from another place; skipped`);
      continue;
    }
    const learned = [];
    let known = 0;
    for (const match of matches) {
      const current = byId.get(match.placeId);
      if (current?.source === "reviewed") continue;
      if (current?.status === "ok" && current.slug && isFresh(current, now())) {
        known++;
        continue;
      }
      byId.set(match.placeId, { ...match, verifiedAt: today, status: "ok", source: "timetable" });
      learned.push(match);
    }
    perHub.push({ source, routes, learned, known, ambiguous });
    if (learned.length) await onSave(byId);
    log(
      `${label}: ${routes} routes; learned ${learned.length}` +
        (learned.length ? ` (${learned.map((m) => `${m.placeId}→${m.slug}`).join(", ")})` : "") +
        `; already known ${known}` +
        (ambiguous.length ? `; skipped, two places of that name: ${ambiguous.join(", ")}` : ""),
    );
  }
  return { perHub, requests, blocked: null, tooManyErrors: false };
}

async function harvest(args, data, byId, learned) {
  const cacheDir = args.map((a) => /^--cache=(.+)$/.exec(a)?.[1]).find(Boolean) ?? null;
  const dryRun = args.includes("--dry-run");
  if (dryRun && !cacheDir) {
    console.log("--dry-run reads saved pages only: give --cache=DIR.");
    process.exitCode = 1;
    return;
  }
  const places = placesToResolve(data);
  // Slugs the app confirmed while running are sources too (not written back here).
  const sourcesById = new Map(byId);
  for (const entry of learned) if (!sourcesById.get(entry.placeId)?.slug) sourcesById.set(entry.placeId, entry);
  const sources = harvestSources(sourcesById, places);
  const hubs = sources.filter((s) => s.hub).length;
  const missingHubs = HARVEST_HUBS.filter((hub) => !sources.some((s) => s.hub && (sameName(hub, s.name) || isOwnSlug(hub, s.slug))));
  console.log(`${sources.length} places with a confirmed slug (${hubs} hubs first)${dryRun ? ", dry run from saved pages" : ""}.`);
  if (missingHubs.length) console.log(`Hubs with no confirmed slug yet, so not harvested: ${missingHubs.join(", ")}`);
  const result = await harvestAll({
    sources,
    byId,
    places,
    readCached: dryRun ? (source) => readFile(cacheFile(cacheDir, source), "utf8").catch(() => null) : null,
    onPage: cacheDir && !dryRun
      ? async (source, html) => {
          await mkdir(cacheDir, { recursive: true });
          await writeFile(cacheFile(cacheDir, source), html);
        }
      : async () => {},
    onSave: dryRun ? async () => {} : save,
  });
  const total = result.perHub.reduce((n, h) => n + h.learned.length, 0);
  console.log(`\nLearned ${total} names from ${result.perHub.length} pages; ${result.requests} requests to 12Go.`);
  if (result.blocked) {
    console.log(`Stopped: 12Go blocked the requests (${result.blocked}). Run again later to carry on.`);
    process.exitCode = 2;
  } else if (result.tooManyErrors) {
    console.log(`Stopped after ${MAX_ERRORS_IN_A_ROW} errors in a row. Run again later to carry on.`);
    process.exitCode = 3;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const first = Number(args.map((a) => /^--first=(\d+)$/.exec(a)?.[1]).find(Boolean) ?? Infinity);
  const data = {
    destinations: await readJson("../src/data/destinations.json"),
    areas: await readJson("../src/data/areas.json"),
    agodaPlaces: await readJson("../src/data/places.json"),
  };
  const existing = await readFile(OUT, "utf8").then(JSON.parse, () => []);
  const byId = withSeeds(existing, new Date().toISOString().slice(0, 10));
  // Slugs the app confirmed while running count as checked, so they aren't asked again.
  const learned = await readFile(LEARNED, "utf8").then(JSON.parse, () => []);
  const learnedFresh = new Set(learned.filter((e) => isFresh(e, Date.now())).map((e) => e.placeId));

  if (args.includes("--harvest")) {
    await harvest(args, data, byId, learned);
    return;
  }

  let places = placesToResolve(data, first);
  if (args.includes("--traveller")) {
    const tried = new Set([...byId.keys(), ...learned.map((e) => e.placeId)]);
    const result = travellerPlacesToResolve(
      { ...data, traveller: await readJson("../src/data/traveller-places.json") },
      tried,
    );
    if (result.unknown.length) console.log(`Skipped, in no place file: ${result.unknown.join(", ")}`);
    places = result.places.filter((p) => !learnedFresh.has(p.id));
    const neverTried = places.filter((p) => !tried.has(p.id)).length;
    console.log(`Traveller places: ${places.length} (${neverTried} never tried, asked first).`);
  }
  await save(byId);
  if (args.includes("--seeds-only")) {
    console.log(`Saved ${byId.size} entries (seeds added where missing).`);
    return;
  }

  console.log(`${places.length} places; ${byId.size} already in the file.`);
  const { counts, blocked, tooManyErrors } = await resolveAll({ places, byId, onSave: save });
  console.log(
    `\nResolved ${counts.ok}, not found ${counts.not_found}, errors ${counts.error}, ` +
      `already fresh ${counts.skipped}; ${counts.requests} requests to 12Go.`,
  );
  if (blocked) {
    console.log(`Stopped: 12Go blocked the requests (${blocked}). Run again later to carry on.`);
    process.exitCode = 2;
  } else if (tooManyErrors) {
    console.log(`Stopped after ${MAX_ERRORS_IN_A_ROW} errors in a row. Run again later to carry on.`);
    process.exitCode = 3;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
