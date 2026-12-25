// How many places have a 12Go name, and which legs can show a timetable. Reads files
// only, never 12Go:
//
//   npm run audit:12go
//
// Writes reports/12go-coverage.csv (every place), reports/12go-pairs.csv (every pair of
// traveller places in one country within 300 km) and reports/12go-summary.md. For the
// background resolver's latest results, save its export into data/ first
// (docs/cloudflare-deploy.md).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

export const PAIR_KM = 300;
export const TOP_MISSING = 30;

/** Quoted where needed; a leading = + - @ would be a formula in a spreadsheet. */
export const csv = (rows) =>
  rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell ?? "").replace(/^(?=[=+@-]\D)/, "'");
          return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
        })
        .join(","),
    )
    .join("\n") + "\n";

export function audit({ places, entries, lookups, statusOf, neighboursOf, sameNamePlaces, distanceKm }) {
  const sameName = sameNamePlaces(places, entries);
  const rows = places.map(({ place, hotels, traveller }) => {
    const entry = entries.get(place.id);
    const lookup = lookups.get(place.id);
    const status = statusOf(entry, lookup);
    const usesLookup = !entry && lookup;
    const notes = [];
    if (status !== "confirmed" && status !== "reviewed_no_slug") {
      if (sameName.has(place.id)) notes.push("another place has this name: match by hand");
      if (neighboursOf(place, places, (id) => entries.get(id)).length === 0) notes.push("no confirmed place in its country to ask from");
    }
    if (usesLookup && lookup.detail) notes.push(lookup.detail);
    return {
      place,
      hotels,
      traveller,
      status,
      slug: entry?.slug ?? null,
      timetableName: entry?.timetableName ?? null,
      // The build script's own lookups carry no source.
      source: entry ? (entry.source ?? "lookup") : usesLookup ? "lookup" : null,
      date: entry?.verifiedAt ?? lookup?.date ?? null,
      note: notes.join("; "),
    };
  });

  const stops = rows.filter((r) => r.traveller);
  const pairs = [];
  for (const [i, a] of stops.entries()) {
    for (const b of stops.slice(i + 1)) {
      if (a.place.countryCode !== b.place.countryCode) continue;
      const km = distanceKm(a.place, b.place);
      if (km > PAIR_KM) continue;
      const known = Number(a.slug !== null) + Number(b.slug !== null);
      pairs.push({ a, b, km, timetable: ["neither", "one end", "both"][known] });
    }
  }
  const missing = rows.filter((r) => r.status !== "confirmed").toSorted((a, b) => b.hotels - a.hotels).slice(0, TOP_MISSING);
  return { rows, pairs, missing };
}

const STATUSES = ["confirmed", "reviewed_no_slug", "not_found", "no_route_from_neighbours", "timed_out", "never_tried"];

export function summary({ rows, pairs, missing }, date) {
  const count = (list, test) => list.filter(test).length;
  const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : "0%");
  const travellers = rows.filter((r) => r.traveller);
  const countries = [...new Set(rows.map((r) => r.place.country))].toSorted();
  const table = (head, body) => [head, head.map(() => "---"), ...body].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
  return `# 12Go coverage, ${date}

## Places

${table(["Status", "Traveller places", "All places"], [
  ...STATUSES.map((s) => [s.replaceAll("_", " "), count(travellers, (r) => r.status === s), count(rows, (r) => r.status === s)]),
  ["total", travellers.length, rows.length],
])}

${table(["Country", "Confirmed", "Places"], countries.map((c) => {
  const here = rows.filter((r) => r.place.country === c);
  return [c, count(here, (r) => r.status === "confirmed"), here.length];
}))}

## Pairs of traveller places, same country, within ${PAIR_KM} km

${table(["Timetable possible", "Pairs", "Share"], [
  ["yes: both slugs", "both"],
  ["no: one end only", "one end"],
  ["no: neither end", "neither"],
].map(([label, key]) => {
  const n = count(pairs, (p) => p.timetable === key);
  return [label, n, percent(n, pairs.length)];
}))}

${pairs.length} pairs.

## Biggest ${missing.length} places without a slug

${table(["", "Place", "Country", "Hotels", "Status", "Note"], missing.map((r, i) => [i + 1, `${r.place.name} (${r.place.id})`, r.place.country, r.hotels, r.status.replaceAll("_", " "), r.note]))}
`;
}

async function main() {
  const load = async (file) => (await runnerImport(path.resolve(file), { configFile: false })).module;
  const coverage = await load("src/lib/timetable/coverage.ts");
  const { getPlace } = await load("src/lib/place-index.ts");
  const { fileNames } = await load("src/lib/timetable/name-store.ts");
  const { mergeLearnedNames, readLearnedNames } = await load("src/lib/timetable/learned-names.ts");
  const { distanceKm } = await load("src/lib/geo.ts");

  const result = audit({
    ...coverage,
    distanceKm,
    places: coverage.coveragePlaces,
    entries: mergeLearnedNames(fileNames, readLearnedNames((id) => getPlace(id)?.name)),
    lookups: coverage.fileLookups,
  });
  const text = summary(result, new Date().toISOString().slice(0, 10));
  await mkdir("reports", { recursive: true });
  await writeFile("reports/12go-coverage.csv", csv([
    ["place_id", "name", "country", "kind", "traveller_place", "hotels", "status", "slug", "timetable_name", "source", "date", "note"],
    ...result.rows.map((r) => [r.place.id, r.place.name, r.place.countryCode, r.place.kind, r.traveller ? "yes" : "no", r.hotels, r.status, r.slug, r.timetableName, r.source, r.date, r.note]),
  ]));
  await writeFile("reports/12go-pairs.csv", csv([
    ["from_id", "from", "to_id", "to", "country", "km", "slugs"],
    ...result.pairs.map(({ a, b, km, timetable }) => [a.place.id, a.place.name, b.place.id, b.place.name, a.place.countryCode, Math.round(km), timetable]),
  ]));
  await writeFile("reports/12go-summary.md", text);
  console.log(text);
  console.log("Saved in reports/: 12go-coverage.csv, 12go-pairs.csv, 12go-summary.md");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
