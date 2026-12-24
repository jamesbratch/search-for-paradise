// Works out 12Go's name and URL slug for our places, using only 12Go's official
// Timetable Service (all routes from a place), and saves them to data/12go-names.json.
//
//   npm run build:12go-names               every place
//   npm run build:12go-names -- --first=150  full guides, areas and the 150 biggest Agoda places
//   npm run build:12go-names -- --traveller  only the traveller places (full guides, areas
//                                            and src/data/traveller-places.json), never-tried first,
//                                            by pair lookups: single-route timetables from the
//                                            nearest 1–3 places with a confirmed slug (same
//                                            country, within 300 km); a place with no such
//                                            neighbour falls back to its page of all routes
//   --pair / --all-routes                    choose the lookup method for any run
//   npm run build:12go-names -- --seeds-only adds the known seeds to the file, no requests
//   npm run build:12go-names -- --harvest    for each place with a confirmed slug (smaller
//                                            first, hubs last), reads its page of all routes
//                                            once and learns the destinations that are our
//                                            places. A 504 or timeout ("page too big") skips
//                                            that place for 7 days (data/12go-harvest-skips.json)
//                                            and waits 60 s; 5 in a row stop the run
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
  lookUpByPair,
  lookUpPlace,
  MAX_NEIGHBOURS,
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
const SKIPS = fileURLToPath(new URL("../data/12go-harvest-skips.json", import.meta.url));

/** A pair lookup asks only neighbours this close (same country). */
export const NEIGHBOUR_KM = 300;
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
 * Where each place is and how big (hotels): for neighbours and harvest order.
 * @returns {Map<string, { countryCode: string; lat: number; lng: number; hotels: number }>}
 */
export function placeFacts({ destinations, areas, agodaPlaces }) {
  const hotelsByCity = new Map(agodaPlaces.map((p) => [p.agodaCityId, p.hotelCount]));
  const facts = new Map();
  for (const p of agodaPlaces) facts.set(p.id, { countryCode: p.countryCode, lat: p.lat, lng: p.lng, hotels: p.hotelCount ?? 0 });
  for (const a of areas) facts.set(a.id, { countryCode: a.countryCode, lat: a.lat, lng: a.lng, hotels: a.hotelCount ?? 0 });
  for (const d of destinations) {
    facts.set(d.id, { countryCode: d.countryCode, lat: d.lat, lng: d.lng, hotels: hotelsByCity.get(d.agodaCityId) ?? 0 });
  }
  return facts;
}

/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * The nearest 1–3 places with a confirmed slug and Timetable Service name, in the same
 * country and within 300 km, nearest first, one per slug. `entries` are looked at in
 * order (the file's, then slugs the app learned while running).
 */
export function nearestNeighbours(placeId, entries, facts, { maxKm = NEIGHBOUR_KM, count = MAX_NEIGHBOURS } = {}) {
  const here = facts.get(placeId);
  if (!here || !Number.isFinite(here.lat)) return [];
  const bySlug = new Map();
  for (const entry of entries) {
    if (entry.placeId === placeId || entry.status !== "ok" || !entry.slug || !entry.timetableName) continue;
    const there = facts.get(entry.placeId);
    if (!there || there.countryCode !== here.countryCode || !Number.isFinite(there.lat)) continue;
    const km = distanceKm(here, there);
    if (km > maxKm) continue;
    const current = bySlug.get(entry.slug);
    if (!current || km < current.km) {
      bySlug.set(entry.slug, {
        id: entry.placeId,
        countryCode: there.countryCode,
        timetableName: entry.timetableName,
        slug: entry.slug,
        km,
      });
    }
  }
  return [...bySlug.values()].toSorted((a, b) => a.km - b.km).slice(0, count);
}

/**
 * Resolves each place that has no fresh entry. Returns counts and why it stopped
 * early, if it did: `blocked` (12Go's reason) or `tooManyErrors`.
 *
 * method "pair" (the default for --traveller): single-route timetables from the
 * nearest places with a confirmed slug (lookUpByPair), falling back to the place's own
 * page of all routes only when no such place is within 300 km. "all-routes": the
 * place's own page of all routes, always.
 */
export async function resolveAll({
  places,
  byId,
  method = "all-routes",
  facts = new Map(),
  learned = [],
  now = Date.now,
  fetchFn = fetch,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  onSave = async () => {},
  log = console.log,
}) {
  const counts = { ok: 0, not_found: 0, no_route: 0, error: 0, skipped: 0, requests: 0 };
  let first = true;
  let errorsInARow = 0;
  const beforeRequest = async () => {
    if (!first) await pause(PAUSE_MS);
    first = false;
    counts.requests++;
  };
  for (const [index, place] of places.entries()) {
    if (isFresh(byId.get(place.id), now())) {
      counts.skipped++;
      continue;
    }
    const started = now();
    const neighbours =
      method === "pair" ? nearestNeighbours(place.id, [...byId.values(), ...learned], facts) : [];
    const candidates = nameCandidates(place);
    const result =
      neighbours.length > 0
        ? await lookUpByPair({ place, neighbours, candidates, fetchFn, beforeRequest })
        : await lookUpPlace({ countryCode: place.countryCode, placeName: place.name, candidates, fetchFn, beforeRequest });
    const seconds = Math.round((now() - started) / 1000);
    const how = neighbours.length > 0 ? `pair from ${neighbours.map((n) => n.timetableName).join("/")}` : "all routes";
    const label = `${index + 1}/${places.length} ${place.id} (${place.name}, ${how})`;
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
    if (result.status === "no_route") {
      // 12Go knows the name but no neighbour goes there: nothing to store; try again later.
      log(`${label}: no route from its neighbours (${seconds}s)`);
      continue;
    }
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
/** A page 12Go can't serve (504 or timeout) is not asked for again for this long. */
export const HEAVY_SKIP_DAYS = 7;
/** The wait after such a page, instead of the usual 30 s. */
export const HEAVY_PAUSE_MS = 60_000;
/** Heavy pages in a row that stop the run. */
export const MAX_HEAVY_IN_A_ROW = 5;

/** A 504 or a timeout: 12Go could not build the page in time ("page too big"). */
export const isHeavyPage = (page) =>
  page.status === "error" && (page.reason === "timeout" || page.httpStatus === 504);

/** The key a skipped page is kept under: "TH/Bangkok". */
export const skipKey = (source) => `${source.countryCode}/${source.timetableName}`;

const addDays = (isoDate, days) => new Date(Date.parse(isoDate) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The places to harvest from: every place with a confirmed slug and Timetable Service
 * name, each page once. Smaller places first (by hotels: their pages are small enough
 * for 12Go to serve), the hubs last, as their pages are the biggest.
 */
export function harvestSources(byId, places, facts = new Map()) {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const confirmed = [...byId.values()]
    .filter((e) => e.status === "ok" && e.slug && e.timetableName && placeById.has(e.placeId))
    .map((e) => ({ ...placeById.get(e.placeId), slug: e.slug, timetableName: e.timetableName }));
  const isHub = (source) => HARVEST_HUBS.some((hub) => sameName(hub, source.name) || isOwnSlug(hub, source.slug));
  const hotels = (source) => facts.get(source.id)?.hotels ?? 0;
  const ordered = confirmed.toSorted(
    (a, b) => Number(isHub(a)) - Number(isHub(b)) || hotels(a) - hotels(b) || a.id.localeCompare(b.id),
  );
  const seen = new Set();
  return ordered
    .filter((source) => {
      const key = `${source.countryCode}/${source.slug}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((source) => ({ ...source, hub: isHub(source) }));
}

/** The cached page's file name: "TH-Koh-Samui.html". */
export const cacheFile = (dir, source) => path.join(dir, `${source.countryCode}-${source.timetableName}.html`);

/**
 * Reads each source's page of routes (fetched, or from `readCached` in a dry run) and
 * learns the destinations that are our places: only when the route link's slug is the
 * place's own (see harvestMatches). Never replaces a reviewed entry or a fresh
 * confirmed slug.
 *
 * Gentle: 30 s between requests; stops at the first block. A 504 or timeout means the
 * page is too big for 12Go to serve: that place is skipped for 7 days (`skips`, saved
 * with `onSkips`), the next request waits 60 s, and it does not count toward the stop
 * after 3 other errors in a row; 5 such pages in a row stop the run. `onSave` after
 * every page.
 */
export async function harvestAll({
  sources,
  byId,
  places,
  skips = new Map(),
  now = Date.now,
  fetchFn = fetch,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  readCached = /** @type {null | ((source: { countryCode: string; timetableName: string }) => Promise<string | null>)} */ (null),
  onPage = ignorePage,
  onSave = async () => {},
  onSkips = async () => {},
  log = console.log,
}) {
  const today = new Date(now()).toISOString().slice(0, 10);
  const perHub = [];
  const heavy = [];
  let requests = 0;
  let errorsInARow = 0;
  let heavyInARow = 0;
  let nextPause = PAUSE_MS;
  const stop = (extra) => ({ perHub, heavy, requests, blocked: null, tooManyErrors: false, tooManyHeavy: false, ...extra });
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
      const skippedUntil = skips.get(skipKey(source));
      if (skippedUntil && skippedUntil > today) {
        log(`${label}: page too big for 12Go last time; skipped until ${skippedUntil}`);
        continue;
      }
      if (requests > 0) await pause(nextPause);
      nextPause = PAUSE_MS;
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
        return stop({ blocked: page.reason });
      }
      if (isHeavyPage(page)) {
        heavyInARow++;
        heavy.push(source);
        skips.set(skipKey(source), addDays(today, HEAVY_SKIP_DAYS));
        await onSkips(skips);
        nextPause = HEAVY_PAUSE_MS;
        log(`${label}: page too big for 12Go (${describeError(page)}) after ${seconds}s; skipped for ${HEAVY_SKIP_DAYS} days`);
        if (heavyInARow >= MAX_HEAVY_IN_A_ROW) {
          log(`${heavyInARow} pages too big in a row. Stopping: try again later.`);
          return stop({ tooManyHeavy: true });
        }
        continue;
      }
      heavyInARow = 0;
      if (page.status !== "ok") {
        if (page.status === "error") errorsInARow++;
        else errorsInARow = 0;
        log(`${label}: ${page.status === "error" ? `error (${describeError(page)})` : "not found"} after ${seconds}s`);
        if (errorsInARow >= MAX_ERRORS_IN_A_ROW) {
          log(`${errorsInARow} errors in a row. Stopping: 12Go is struggling, try again later.`);
          return stop({ tooManyErrors: true });
        }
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
    await onSave(byId);
    log(
      `${label}: ${routes} routes; learned ${learned.length}` +
        (learned.length ? ` (${learned.map((m) => `${m.placeId}→${m.slug}`).join(", ")})` : "") +
        `; already known ${known}` +
        (ambiguous.length ? `; skipped, two places of that name: ${ambiguous.join(", ")}` : ""),
    );
  }
  return stop({});
}

async function readSkips() {
  const raw = await readFile(SKIPS, "utf8").then(JSON.parse, () => ({}));
  return new Map(Object.entries(raw).filter(([, until]) => typeof until === "string"));
}

async function saveSkips(skips) {
  const today = new Date().toISOString().slice(0, 10);
  const live = Object.fromEntries([...skips].filter(([, until]) => until > today).toSorted());
  await writeFile(`${SKIPS}.tmp`, `${JSON.stringify(live, null, 2)}\n`);
  await rename(`${SKIPS}.tmp`, SKIPS);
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
  const sources = harvestSources(sourcesById, places, placeFacts(data));
  const skips = await readSkips();
  const hubs = sources.filter((s) => s.hub).length;
  const missingHubs = HARVEST_HUBS.filter((hub) => !sources.some((s) => s.hub && (sameName(hub, s.name) || isOwnSlug(hub, s.slug))));
  console.log(
    `${sources.length} places with a confirmed slug, smaller first, ${hubs} hubs last` +
      `${dryRun ? "; dry run from saved pages" : ""}.`,
  );
  if (missingHubs.length) console.log(`Hubs with no confirmed slug yet, so not harvested: ${missingHubs.join(", ")}`);
  const result = await harvestAll({
    sources,
    byId,
    places,
    skips,
    readCached: dryRun ? (source) => readFile(cacheFile(cacheDir, source), "utf8").catch(() => null) : null,
    onPage: cacheDir && !dryRun
      ? async (source, html) => {
          await mkdir(cacheDir, { recursive: true });
          await writeFile(cacheFile(cacheDir, source), html);
        }
      : async () => {},
    onSave: dryRun ? async () => {} : save,
    onSkips: dryRun ? async () => {} : saveSkips,
  });
  const total = result.perHub.reduce((n, h) => n + h.learned.length, 0);
  console.log(
    `\nLearned ${total} names from ${result.perHub.length} pages; ` +
      `${result.heavy.length} pages too big (skipped for ${HEAVY_SKIP_DAYS} days); ${result.requests} requests to 12Go.`,
  );
  if (result.blocked) {
    console.log(`Stopped: 12Go blocked the requests (${result.blocked}). Run again later to carry on.`);
    process.exitCode = 2;
  } else if (result.tooManyErrors) {
    console.log(`Stopped after ${MAX_ERRORS_IN_A_ROW} errors in a row. Run again later to carry on.`);
    process.exitCode = 3;
  } else if (result.tooManyHeavy) {
    console.log(`Stopped after ${MAX_HEAVY_IN_A_ROW} pages too big in a row. Run again later to carry on.`);
    process.exitCode = 4;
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

  // Pair lookups (single-route timetables from nearby known places) by default for
  // --traveller or with --pair; --all-routes forces each place's own page of all routes.
  const method = args.includes("--all-routes")
    ? "all-routes"
    : args.includes("--traveller") || args.includes("--pair")
      ? "pair"
      : "all-routes";
  console.log(`${places.length} places; ${byId.size} already in the file; method ${method}.`);
  const { counts, blocked, tooManyErrors } = await resolveAll({
    places,
    byId,
    method,
    facts: placeFacts(data),
    learned: learned.filter((e) => isFresh(e, Date.now())),
    onSave: save,
  });
  console.log(
    `\nResolved ${counts.ok}, not found ${counts.not_found}, no route from neighbours ${counts.no_route}, ` +
      `errors ${counts.error}, already fresh ${counts.skipped}; ${counts.requests} requests to 12Go.`,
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
