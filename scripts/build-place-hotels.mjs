// Writes one ready-made /api/hotels answer per place, from data/hotels/, for the private
// R2 bucket the Cloudflare Worker reads:
//   .cloudflare/hotels/places/<place id>.json   the files (never committed or published)
//   .cloudflare/hotels/list.json                for `wrangler r2 bulk put --filename`
// With --local they also go into the local copy of the bucket, for `npm run dev:cloudflare`.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { runnerImport } from "vite";

const BUCKET = "search-for-paradise-hotels";
const OUT = path.resolve(".cloudflare/hotels");

const load = async (file) =>
  (await runnerImport(path.resolve(file), { configFile: false, resolve: { tsconfigPaths: true } })).module;
const { placeEntries } = await load("src/lib/place-index.ts");
const { getHotels } = await load("src/lib/hotels.ts");

await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, "places"), { recursive: true });

const list = [];
let bytes = 0;
const missing = [];
for (const { place, hotelCount } of placeEntries) {
  const hotels = await getHotels(place);
  if (hotels.length === 0 && hotelCount > 0) missing.push(place.id);
  const json = JSON.stringify({ hotels });
  const file = path.join(OUT, "places", `${place.id}.json`);
  await writeFile(file, json);
  bytes += Buffer.byteLength(json);
  list.push({ key: `places/${place.id}.json`, file });
}
// A few small places have no hotel with enough reviews. Many would mean data/hotels/ is missing.
if (missing.length > list.length / 10) throw new Error(`${missing.length} places have no hotels: is data/hotels/ complete?`);
await writeFile(path.join(OUT, "list.json"), JSON.stringify(list));
console.log(`${list.length} places, ${(bytes / 1e6).toFixed(1)} MB, in ${path.relative(".", OUT)} (${missing.length} with no hotel with enough reviews)`);

if (process.argv.includes("--local")) {
  const { convertV4MiniflareOptions, Miniflare } = await import("miniflare");
  const local = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default {}",
      r2Buckets: { HOTELS: BUCKET },
      // Where the Cloudflare Vite plugin keeps local data.
      resourcePersistencePath: path.resolve(".cloudflare/state/v3"),
    }),
  );
  try {
    const bucket = await local.getR2Bucket("HOTELS");
    for (const { key, file } of list) await bucket.put(key, await readFile(file));
    console.log(`Loaded into the local bucket ${BUCKET}`);
  } finally {
    await local.dispose();
  }
}
