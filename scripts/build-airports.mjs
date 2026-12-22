// Builds src/data/place-airports.json: each place's nearest airport with scheduled
// flights in the same country, if one is within 80 km. Uses OurAirports data (public domain).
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
 * its place must exist: anything else stops the build.
 */
export function applyOverrides(result, places, airports, overrides) {
  for (const { placeId, airport: iata } of overrides) {
    const place = places.find((p) => p.id === placeId);
    if (!place) throw new Error(`Airport override for unknown place ${placeId}`);
    const airport = airports.find((a) => a.iata === iata && a.countryCode === place.countryCode);
    if (!airport) throw new Error(`Airport override for ${placeId}: no airport ${iata} in the data`);
    result[placeId] = {
      iata,
      name: airport.name,
      distanceKm: Math.round(distanceKm(place, airport)),
    };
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
  const summary = {};
  for (const place of places) {
    const totals = (summary[place.countryCode] ??= { places: 0, withAirport: 0 });
    totals.places++;
    const airport = nearestAirport(place, airports);
    if (airport) {
      totals.withAirport++;
      result[place.id] = airport;
    }
  }

  applyOverrides(result, places, airports, await readJson("../src/data/airport-overrides.json"));

  const sorted = Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => a.localeCompare(b)),
  );
  const out = fileURLToPath(new URL("../src/data/place-airports.json", import.meta.url));
  await writeFile(out, `${JSON.stringify(sorted, null, 1)}\n`);

  console.log(`${airports.length} airports with scheduled flights and an IATA code`);
  console.table(summary);
  console.log(`${Object.keys(sorted).length} of ${places.length} places have an airport (within ${MAX_AIRPORT_KM} km, or chosen by hand)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
