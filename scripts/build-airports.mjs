// Builds src/data/place-airports.json: each place's nearest airport with scheduled
// flights in the same country, if one is within 80 km. Uses OurAirports data (public domain).
// And src/data/other-airports.json: the others within 80 km, nearest first, for a city's
// second airport and for when the nearest has no flights (airportOptions, src/lib/transport.ts).
// And src/data/far-airports.json: for a place with none, those within 300 km, nearest first.
// Then run npm run build:landmasses, which says which of them a road leads to.
//
//   npm run build:airports                 # downloads airports.csv
//   npm run build:airports -- airports.csv # or reads a copy
//
// The CSV is not kept in this repo.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { COUNTRIES } from "./agoda-csv.mjs";

const SOURCE = "https://davidmegginson.github.io/ourairports-data/airports.csv";
export const MAX_AIRPORT_KM = 80;
/** For a place with none within that, on a leg over 500 km (src/lib/legs.ts). */
export const MAX_FAR_AIRPORT_KM = 300;

/** Great-circle distance in km, the same formula as src/lib/geo.ts. */
export function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Southeast Asian airports with scheduled flights and an IATA code. */
export function parseAirports(csvText) {
  return parse(csvText, { columns: true, bom: true })
    .filter(
      (row) =>
        COUNTRIES.has(row.iso_country) &&
        row.scheduled_service === "yes" &&
        /^[A-Z]{3}$/.test(row.iata_code.trim()),
    )
    .map((row) => ({
      iata: row.iata_code.trim(),
      name: row.name.trim(),
      countryCode: row.iso_country,
      lat: Number(row.latitude_deg),
      lng: Number(row.longitude_deg),
    }))
    .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
}

/** Every airport in the same country within 80 km, nearest first. */
export function airportsNear(place, airports) {
  return airports
    .filter((a) => a.countryCode === place.countryCode)
    .map((a) => ({ iata: a.iata, name: a.name, distanceKm: distanceKm(place, a) }))
    .filter((a) => a.distanceKm <= MAX_AIRPORT_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .map((a) => ({ ...a, distanceKm: Math.round(a.distanceKm) }));
}

/** For a place without an airport: every one in its country within 300 km, nearest first. */
export const farAirports = (place, airports) =>
  airports
    .filter((a) => a.countryCode === place.countryCode)
    .map(({ iata, name, lat, lng }) => ({ iata, name, distanceKm: Math.round(distanceKm(place, { lat, lng })), lat, lng }))
    .filter((a) => a.distanceKm <= MAX_FAR_AIRPORT_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

/**
 * The nearest airport in the same country within 80 km, or null. Koh Lipe's nearest,
 * Langkawi, is in Malaysia: a flight there is not a way to a Thai stop.
 */
export function nearestAirport(place, airports) {
  let best = null;
  for (const airport of airports) {
    if (airport.countryCode !== place.countryCode) continue;
    const km = distanceKm(place, airport);
    if (km <= MAX_AIRPORT_KM && (!best || km < best.distanceKm)) {
      best = { iata: airport.iata, name: airport.name, distanceKm: km };
    }
  }
  return best && { ...best, distanceKm: Math.round(best.distanceKm) };
}

/**
 * Applies src/data/airport-overrides.json: where the nearest airport in a straight
 * line is across the water (Moalboal's is on Bohol), the override names the one
 * travellers use. It wins over the nearest and may be over 80 km away. Its code
 * must be an airport in the data with scheduled flights in the place's country, and
 * its place must exist: anything else stops the build. One marked fallbackOnly doesn't
 * replace the nearest: it joins the place's other airports, for when the nearest has no flights.
 */
export function applyOverrides(result, places, airports, overrides, others = {}) {
  for (const { placeId, airport: iata, fallbackOnly } of overrides) {
    const place = places.find((p) => p.id === placeId);
    if (!place) throw new Error(`Airport override for unknown place ${placeId}`);
    const airport = airports.find((a) => a.iata === iata && a.countryCode === place.countryCode);
    if (!airport) throw new Error(`Airport override for ${placeId}: no airport ${iata} in the data`);
    const chosen = { iata, name: airport.name, distanceKm: Math.round(distanceKm(place, airport)) };
    if (fallbackOnly) others[placeId] = [...(others[placeId] ?? []), chosen];
    else result[placeId] = chosen;
  }
  return result;
}

const readJson = async (relative) =>
  JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));

async function main() {
  const source = process.argv[2];
  const csvText = source
    ? await readFile(source, "utf8")
    : await (await fetch(SOURCE)).text();
  const airports = parseAirports(csvText);

  const places = [
    ...(await readJson("../src/data/destinations.json")),
    ...(await readJson("../src/data/places.json")),
    ...(await readJson("../src/data/areas.json")),
  ];

  const result = {};
  const others = {};
  const summary = {};
  for (const place of places) {
    const totals = (summary[place.countryCode] ??= { places: 0, withAirport: 0 });
    totals.places++;
    const airport = nearestAirport(place, airports);
    if (airport) {
      totals.withAirport++;
      result[place.id] = airport;
      others[place.id] = airportsNear(place, airports);
    }
  }

  applyOverrides(result, places, airports, await readJson("../src/data/airport-overrides.json"), others);
  for (const [id, list] of Object.entries(others)) {
    others[id] = list.filter((a) => a.iata !== result[id].iata);
    if (others[id].length === 0) delete others[id];
  }

  const far = {};
  for (const place of places) {
    const list = result[place.id] ? [] : farAirports(place, airports);
    if (list.length) far[place.id] = list;
  }

  const sort = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));
  const save = (name, text) => writeFile(fileURLToPath(new URL(`../src/data/${name}`, import.meta.url)), `${text}\n`);
  const sorted = sort(result);
  await save("place-airports.json", JSON.stringify(sorted, null, 1));
  // One place a line.
  const byLine = (object) => `{\n${Object.entries(sort(object)).map(([id, list]) => ` ${JSON.stringify(id)}: ${JSON.stringify(list)}`).join(",\n")}\n}`;
  await save("other-airports.json", byLine(others));
  await save("far-airports.json", byLine(far));

  console.log(`${airports.length} airports with scheduled flights and an IATA code`);
  console.table(summary);
  console.log(`${Object.keys(sorted).length} of ${places.length} places have an airport (within ${MAX_AIRPORT_KM} km, or chosen by hand)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
