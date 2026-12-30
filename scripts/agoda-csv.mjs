// Shared by the build scripts that read Agoda's hotel data CSV.

import { createReadStream } from "node:fs";
import { parse } from "csv-parse";

/** Southeast Asian countries covered by the app. */
export const COUNTRIES = new Set(
  ["TH", "VN", "KH", "LA", "MM", "MY", "SG", "ID", "PH", "BN", "TL"],
);

/**
 * Streams the Southeast Asian rows as objects keyed by column name. The file is
 * about 1.6 GB, so it is never held in memory, and it must stay outside this repo.
 */
export async function* readHotelRows(csvPath, requiredColumns) {
  const input = createReadStream(csvPath);
  const parser = parse({
    bom: true,
    columns: (header) => {
      const missing = requiredColumns.filter((c) => !header.includes(c));
      if (missing.length) {
        throw new Error(`CSV is missing columns: ${missing.join(", ")}`);
      }
      return header;
    },
  });
  input.on("error", (error) => parser.destroy(error));

  for await (const row of input.pipe(parser)) {
    if (COUNTRIES.has(row.countryisocode)) yield row;
  }
}

/**
 * Agoda files hotels from elsewhere under these cities: only those within `withinKm` of the
 * village count. Six of Cunca Wulang's ten (Flores) are around Makassar, on Sulawesi. By city id.
 */
export const MISFILED = new Map([[737559, { village: { lat: -8.558, lng: 120.0035 }, withinKm: 40 }]]);

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Whether a hotel is one of those Agoda put under the wrong city. */
export function isMisfiled(cityId, position) {
  const city = MISFILED.get(cityId);
  return city !== undefined && distanceKm(city.village, position) > city.withinKm;
}

/** Exits with a usage message when the CSV path is missing. */
export function csvPathFromArgs(script) {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error(`Usage: npm run ${script} -- /path/to/agoda-hotels.csv`);
    process.exit(1);
  }
  return csvPath;
}
