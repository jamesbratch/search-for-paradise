// Works out 12Go's name and URL slug for our places, using only 12Go's official
// Timetable Service (all routes from a place), and saves them to data/12go-names.json.
//
//   npm run build:12go-names               every place
//   npm run build:12go-names -- --first=150  full guides, areas and the 150 biggest Agoda places
//   npm run build:12go-names -- --traveller  only the traveller places (full guides, areas
//                                            and src/data/traveller-places.json), never-tried first
//   npm run build:12go-names -- --seeds-only adds the known seeds to the file, no requests
//
// Gentle: one request at a time with a 30-second pause between them, at most 3 names
// per place. It stops at the first 403, 429 or bot check, and after 3 errors or
// timeouts in a row; every error line gives the HTTP status. The file is saved after
// every place, so a stopped run carries on where it left off. Entries over 30 days old
// are checked again, except those marked "reviewed" (checked by hand).

import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { lookUpPlace, nameCandidates, SEEDS } from "../src/lib/timetable/names.mjs";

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
