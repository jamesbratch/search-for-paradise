// Builds src/data/place-tags.json from the approved tag list, a CSV with the columns
// id, country, place, one per tag (TRUE or FALSE), and note:
//
//   npm run build:place-tags -- reports/place-tags-final.csv
//
// Stops, writing nothing, if an id isn't one of our traveller places or its row doesn't
// add up. The notes are for us only and are left out.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";

/** The tag columns: the same names as TAGS in src/lib/suggest/tags.ts. */
export const TAG_COLUMNS = [
  "beaches", "surf", "diving-snorkelling", "hiking", "quiet-beaches", "nightlife", "culture-temples", "food", "nature-waterfalls", "family",
];

/**
 * Approved outside the CSV: Munduk (28 Dec 2026), and three surf places that aren't on the
 * traveller list (30 Dec 2026). Only the tags given here were checked.
 * @type {Record<string, string[]>}
 */
export const ALSO = {
  "area-munduk": ["hiking", "nature-waterfalls"],
  "agoda-671651": ["surf"], // Baler
  "agoda-688629": ["surf"], // Catanduanes: Puraran Beach
  "agoda-512984": ["surf"], // Mentawai Island
};

/** Tags by place id, and what is wrong with the list, if anything. */
export function readTags(csvText, knownIds, also = ALSO) {
  const tags = {};
  const problems = [];
  const rows = parse(csvText, { columns: true, bom: true });
  const missing = ["id", ...TAG_COLUMNS].filter((c) => !Object.hasOwn(rows[0] ?? {}, c));
  if (missing.length) return { tags, problems: [`missing columns: ${missing.join(", ")}`] };
  for (const row of rows) {
    if (!knownIds.has(row.id)) problems.push(`${row.id} (${row.place}): not one of our traveller places`);
    if (Object.hasOwn(tags, row.id)) problems.push(`${row.id} (${row.place}): listed twice`);
    const odd = TAG_COLUMNS.filter((c) => !["TRUE", "FALSE"].includes(row[c]));
    if (odd.length) problems.push(`${row.id} (${row.place}): not TRUE or FALSE in ${odd.join(", ")}`);
    tags[row.id] = TAG_COLUMNS.filter((c) => row[c] === "TRUE");
  }
  for (const [id, list] of Object.entries(also)) {
    tags[id] ??= list;
  }
  for (const id of knownIds) if (!Object.hasOwn(tags, id)) problems.push(`${id}: not in the list`);
  return { tags, problems };
}

async function main() {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error("Usage: npm run build:place-tags -- reports/place-tags-final.csv");
    process.exit(1);
  }
  const travellers = JSON.parse(await readFile(new URL("../src/data/traveller-places.json", import.meta.url), "utf8"));
  const known = new Set([...travellers.fullGuides, ...travellers.areas, ...travellers.popular]);
  const { tags, problems } = readTags(await readFile(csvPath, "utf8"), known);
  if (problems.length) {
    console.error(`Nothing written:\n${problems.join("\n")}`);
    process.exit(1);
  }
  const lines = Object.entries(tags)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, list]) => `  ${JSON.stringify(id)}: ${JSON.stringify(list)}`);
  await writeFile(fileURLToPath(new URL("../src/data/place-tags.json", import.meta.url)), `{\n${lines.join(",\n")}\n}\n`);
  console.log(`${lines.length} places, ${Object.values(tags).filter((l) => l.length === 0).length} without tags`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
