// Builds src/data/places.json and src/data/areas.json from Agoda's hotel data CSV.
//
//   npm run build:places -- /path/to/agoda-hotels.csv
//
// The CSV is about 1.6 GB, so it is streamed, and it must stay outside this repo.

import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse";

const COUNTRIES = new Set(
  ["TH", "VN", "KH", "LA", "MM", "MY", "SG", "ID", "PH", "BN", "TL"],
);
const MIN_LISTINGS = 10;
const MIN_AREA_MATCHES = 5;
const MAX_AREA_SPREAD_KM = 15;

const REQUIRED_COLUMNS = [
  "hotel_name",
  "addressline1",
  "city",
  "country",
  "countryisocode",
  "latitude",
  "longitude",
  "city_id",
];

/** Popular areas that Agoda files under a bigger city. `parent: null` = any city. */
const AREAS = [
  { name: "Ubud", countryCode: "ID", terms: ["ubud"], parent: "Bali" },
  { name: "Canggu", countryCode: "ID", terms: ["canggu"], parent: "Bali" },
  { name: "Seminyak", countryCode: "ID", terms: ["seminyak"], parent: "Bali" },
  { name: "Uluwatu", countryCode: "ID", terms: ["uluwatu"], parent: "Bali" },
  { name: "Nusa Penida", countryCode: "ID", terms: ["nusa penida"], parent: "Bali" },
  { name: "Nusa Lembongan", countryCode: "ID", terms: ["lembongan"], parent: "Bali" },
  {
    name: "Gili Islands",
    countryCode: "ID",
    terms: ["gili trawangan", "gili air", "gili meno"],
    parent: "Lombok",
  },
  { name: "El Nido", countryCode: "PH", terms: ["el nido"], parent: "Palawan" },
  { name: "Coron", countryCode: "PH", terms: ["coron"], parent: "Palawan" },
  { name: "Port Barton", countryCode: "PH", terms: ["port barton"], parent: "Palawan" },
  { name: "Railay", countryCode: "TH", terms: ["railay", "railei"], parent: "Krabi" },
  {
    name: "Koh Yao Noi",
    countryCode: "TH",
    terms: ["koh yao noi", "ko yao noi"],
    parent: null,
  },
];

const round4 = (value) => Math.round(value * 10_000) / 10_000;

export function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

const percentile = (values, fraction) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Matches any of the terms as whole words, in any letter case, so "coron" matches
 * "Coron, Palawan" but not "Corong Corong". Terms must not contain regex syntax.
 */
export const wholeWords = (terms) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`, "iu");

/** The value that occurs most often. */
function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

const located = (hotels) => hotels.filter((h) => h.lat && h.lng);

const medianPosition = (hotels) => ({
  lat: round4(median(hotels.map((h) => h.lat))),
  lng: round4(median(hotels.map((h) => h.lng))),
});

/** Streams the CSV and returns the Southeast Asian hotels, trimmed to what we use. */
async function readHotels(csvPath) {
  const input = createReadStream(csvPath);
  const parser = parse({
    bom: true,
    columns: (header) => {
      const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
      if (missing.length) {
        throw new Error(`CSV is missing columns: ${missing.join(", ")}`);
      }
      return header;
    },
  });
  input.on("error", (error) => parser.destroy(error));

  const hotels = [];
  for await (const row of input.pipe(parser)) {
    if (!COUNTRIES.has(row.countryisocode)) continue;
    hotels.push({
      cityId: Number(row.city_id),
      city: row.city.replace(/\s+/g, " ").trim(),
      countryCode: row.countryisocode,
      country: row.country,
      // Blank coordinates become 0, which is ignored along with real zeros.
      lat: Number(row.latitude) || 0,
      lng: Number(row.longitude) || 0,
      searchText: `${row.addressline1}\n${row.hotel_name}`,
    });
  }
  return hotels;
}

function buildCityPlaces(hotels) {
  const summary = Object.fromEntries(
    [...COUNTRIES].map((code) => [code, { kept: 0, dropped: 0 }]),
  );
  const hotelsByCity = new Map();
  for (const hotel of hotels) {
    const group = hotelsByCity.get(hotel.cityId);
    if (group) group.push(hotel);
    else hotelsByCity.set(hotel.cityId, [hotel]);
  }

  const places = [];
  for (const [cityId, group] of hotelsByCity) {
    const countryCode = mostCommon(group.map((h) => h.countryCode));
    const name = mostCommon(group.map((h) => h.city));
    const positioned = located(group);
    if (group.length < MIN_LISTINGS || !positioned.length || !name) {
      summary[countryCode].dropped++;
      continue;
    }
    summary[countryCode].kept++;
    places.push({
      id: `agoda-${cityId}`,
      agodaCityId: cityId,
      name,
      countryCode,
      country: group.find((h) => h.countryCode === countryCode).country,
      ...medianPosition(positioned),
      hotelCount: group.length,
    });
  }
  places.sort(
    (a, b) => b.hotelCount - a.hotelCount || a.agodaCityId - b.agodaCityId,
  );
  return { places, summary };
}

function buildAreas(hotels, today) {
  const areas = [];
  const report = [];
  for (const { name, countryCode, terms, parent } of AREAS) {
    const pattern = wholeWords(terms);
    const matches = located(hotels).filter(
      (h) =>
        h.countryCode === countryCode &&
        (parent === null || h.city === parent) &&
        pattern.test(h.searchText),
    );
    if (!matches.length) {
      report.push({ name, matches: 0, spreadKm: null, warning: "no matches, left out" });
      continue;
    }
    const position = medianPosition(matches);
    const spreadKm = percentile(
      matches.map((h) => distanceKm(position, h)),
      0.9,
    );
    const warnings = [
      matches.length < MIN_AREA_MATCHES && `fewer than ${MIN_AREA_MATCHES} matches`,
      spreadKm > MAX_AREA_SPREAD_KM && `spread over ${MAX_AREA_SPREAD_KM} km`,
    ].filter(Boolean);
    report.push({
      name,
      matches: matches.length,
      spreadKm: Math.round(spreadKm * 10) / 10,
      warning: warnings.join("; "),
    });
    areas.push({
      id: `area-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      countryCode,
      country: matches[0].country,
      parentAgodaCityId: mostCommon(matches.map((h) => h.cityId)),
      ...position,
      hotelCount: matches.length,
      provenance: {
        source: "derived from Agoda hotel addresses",
        lastChecked: today,
        confidence: "indicative",
      },
    });
  }
  return { areas, report };
}

/** `today` is an ISO date (YYYY-MM-DD). */
export async function buildPlaces(csvPath, today) {
  const hotels = await readHotels(csvPath);
  return { ...buildCityPlaces(hotels), ...buildAreas(hotels, today) };
}

/** One entry per line keeps the file small and its diffs readable. */
const toJson = (entries) =>
  `[\n${entries.map((entry) => `  ${JSON.stringify(entry)}`).join(",\n")}\n]\n`;

async function main() {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error("Usage: npm run build:places -- /path/to/agoda-hotels.csv");
    process.exit(1);
  }
  const today = new Date().toISOString().slice(0, 10);
  const { places, summary, areas, report } = await buildPlaces(csvPath, today);

  const outDir = fileURLToPath(new URL("../src/data/", import.meta.url));
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "places.json"), toJson(places));
  await writeFile(path.join(outDir, "areas.json"), toJson(areas));

  console.log(`Places with at least ${MIN_LISTINGS} listings:`);
  console.table(summary);
  console.log(`${places.length} places and ${areas.length} areas written to ${outDir}`);
  console.table(report);
  for (const { name, warning } of report) {
    if (warning) console.warn(`WARNING ${name}: ${warning}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
