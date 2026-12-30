// Builds data/hotels/<agodaCityId>.json from Agoda's hotel data CSV.
//
//   npm run build:hotels -- /path/to/agoda-hotels.csv
//
// Only the server reads these files (see src/lib/hotels.ts).

import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { csvPathFromArgs, isMisfiled, readHotelRows } from "./agoda-csv.mjs";

const MIN_REVIEWS = 20;

const REQUIRED_COLUMNS = [
  "hotel_id",
  "hotel_name",
  "city_id",
  "countryisocode",
  "latitude",
  "longitude",
  "star_rating",
  "rating_average",
  "number_of_reviews",
  "accommodation_type",
  "photo1",
];

const round5 = (value) => Math.round(value * 100_000) / 100_000;

/** Agoda repeats itself: "Homestay, Homestay, Hotel" becomes "Homestay, Hotel". */
const uniqueTypes = (types) =>
  [...new Set(types.split(",").map((type) => type.trim()))].join(", ");

const hasCoordinates = (lat, lng) =>
  lat !== 0 && lng !== 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Returns the hotels by Agoda city id, and the totals per country. */
export async function buildHotels(csvPath) {
  const cities = new Map();
  const summary = {};

  for await (const row of readHotelRows(csvPath, REQUIRED_COLUMNS)) {
    const totals = (summary[row.countryisocode] ??= { kept: 0, dropped: 0 });
    const cityId = Number(row.city_id);
    const reviewCount = Number(row.number_of_reviews) || 0;
    const lat = Number(row.latitude) || 0;
    const lng = Number(row.longitude) || 0;
    const name = row.hotel_name.replace(/\s+/g, " ").trim();
    if (reviewCount < MIN_REVIEWS || !hasCoordinates(lat, lng) || !name || isMisfiled(cityId, { lat, lng })) {
      totals.dropped++;
      continue;
    }
    totals.kept++;

    if (!cities.has(cityId)) cities.set(cityId, []);
    cities.get(cityId).push({
      agodaHotelId: Number(row.hotel_id),
      name,
      lat: round5(lat),
      lng: round5(lng),
      starRating: Number(row.star_rating) || 0,
      reviewScore: Number(row.rating_average) || null,
      reviewCount,
      accommodationType: uniqueTypes(row.accommodation_type),
      // The CSV has http:// links, but the same photos are served over https.
      photoUrl: row.photo1.trim().replace(/^http:/, "https:") || null,
    });
  }

  for (const hotels of cities.values()) {
    hotels.sort(
      (a, b) =>
        b.reviewCount - a.reviewCount || a.agodaHotelId - b.agodaHotelId,
    );
  }
  return { cities, summary };
}

const megabytes = (bytes) => `${(bytes / 1_000_000).toFixed(2)} MB`;

async function main() {
  const { cities, summary } = await buildHotels(csvPathFromArgs("build:hotels"));

  // Start clean, so that a city no longer in the CSV does not leave a stale file.
  const outDir = fileURLToPath(new URL("../data/hotels/", import.meta.url));
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const files = [];
  for (const [cityId, hotels] of cities) {
    const lines = hotels.map((hotel) => JSON.stringify(hotel));
    const json = `[\n${lines.join(",\n")}\n]\n`;
    await writeFile(path.join(outDir, `${cityId}.json`), json);
    files.push({ cityId, hotels: hotels.length, bytes: Buffer.byteLength(json) });
  }

  console.log(`Hotels with at least ${MIN_REVIEWS} reviews and coordinates:`);
  console.table(summary);
  console.log("Largest files:");
  console.table(
    files
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 10)
      .map(({ bytes, ...file }) => ({ ...file, size: megabytes(bytes) })),
  );
  const hotelTotal = files.reduce((sum, f) => sum + f.hotels, 0);
  const byteTotal = files.reduce((sum, f) => sum + f.bytes, 0);
  console.log(
    `${hotelTotal} hotels in ${files.length} files, ${megabytes(byteTotal)} in total`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
