// Once, from your own computer, before the first deploy (and again after build:hotels):
// makes the private R2 bucket and uploads the hotel files the Worker reads.
//
//   npx cf auth login && npm run cf:setup
//
// It 1. checks you are signed in, 2. builds one file per place from data/hotels/,
// 3. creates the bucket if it isn't there, 4. stops if the bucket has a public address,
// 5. uploads the files that are missing or have changed, 6. checks they all arrived.
// It deletes nothing, deploys nothing and never reads .env.local. Safe to run again: it
// carries on where it stopped. --local tries steps 2, 5 and 6 on the local bucket.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const BUCKET = "search-for-paradise-hotels";
const LIST = ".cloudflare/hotels/list.json";
const LOCAL = process.argv.includes("--local");
/** Cloudflare allows an account 1,200 of these requests in 5 minutes. */
const MS_BETWEEN_UPLOADS = LOCAL ? 0 : 300;
const AT_ONCE = 6;
const TRIES = 3;

const run = promisify(execFile);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stop = (message) => {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
};

/** Runs the project's own `cf`; its answers are JSON. */
async function cf(...args) {
  try {
    const { stdout } = await run(process.execPath, ["node_modules/cf/bin/cf", ...args, ...(LOCAL ? ["--local"] : [])], {
      maxBuffer: 50_000_000,
    });
    return stdout.trim() ? JSON.parse(stdout) : null;
  } catch (error) {
    throw new Error((error.stderr || error.stdout || error.message).trim().split("\n").slice(-12).join("\n"));
  }
}
const rows = (answer, name) => (Array.isArray(answer) ? answer : (answer?.[name] ?? []));

/** What the bucket holds: key → MD5, which is R2's etag for a file sent in one piece. */
async function stored() {
  const found = new Map();
  for (let after; ; ) {
    const page = rows(
      await cf("r2", "objects", "list", "--bucket-name", BUCKET, "--prefix", "places/", "--per-page", "1000", ...(after ? ["--start-after", after] : [])),
      "objects",
    );
    for (const { key, etag } of page) found.set(key, String(etag).replaceAll('"', ""));
    if (page.length < 1000) return found;
    after = page.at(-1).key;
  }
}

if (!LOCAL) {
  console.log("1. Checking that you are signed in to Cloudflare");
  await cf("auth", "whoami").catch((error) => stop(`sign in first with: npx cf auth login\n${error.message}`));
}

console.log("2. Building the hotel files");
const built = await run(process.execPath, ["scripts/build-place-hotels.mjs"]).catch((error) => stop(error.stderr || error.message));
console.log(`   ${built.stdout.trim()}`);
const files = await Promise.all(
  JSON.parse(await readFile(LIST, "utf8")).map(async ({ key, file }) => ({
    key,
    file,
    md5: createHash("md5").update(await readFile(file)).digest("hex"),
  })),
);

if (!LOCAL) {
  console.log(`3. The bucket ${BUCKET}`);
  const buckets = await cf("r2", "buckets", "list", "--name-contains", BUCKET).catch((error) =>
    stop(`can't list R2 buckets. Is R2 turned on for the account (dashboard > R2)?\n${error.message}`),
  );
  if (rows(buckets, "buckets").some(({ name }) => name === BUCKET)) console.log("   It is there already");
  else {
    await cf("r2", "buckets", "create", "--name", BUCKET).catch((error) => stop(`can't create the bucket\n${error.message}`));
    console.log("   Created");
  }

  // Agoda's licence: the hotel files must never have a public address.
  console.log("4. Checking that the bucket is private");
  const [managed, custom] = await Promise.all([
    cf("r2", "buckets", "domains", "managed", "get", BUCKET),
    cf("r2", "buckets", "domains", "custom", "list", BUCKET),
  ]).catch((error) => stop(`can't tell whether the bucket is private, so nothing was uploaded\n${error.message}`));
  if (managed?.enabled !== false) stop("the bucket's public r2.dev address is on. Turn it off in the dashboard, then run this again.");
  if (rows(custom, "domains").length) stop("the bucket has a custom domain. Remove it in the dashboard, then run this again.");
  console.log("   Private");
}

const before = await stored();
const todo = files.filter(({ key, md5 }) => before.get(key) !== md5);
const minutes = Math.ceil((todo.length * MS_BETWEEN_UPLOADS) / 60_000);
console.log(`5. Uploading ${todo.length} of ${files.length} files${todo.length && !LOCAL ? ` (about ${minutes} min)` : ""}`);

let next = 0;
let sent = 0;
let slot = Date.now();
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (next < todo.length) {
      const { key, file } = todo[next++];
      for (let attempt = 1; ; attempt++) {
        slot = Math.max(slot + MS_BETWEEN_UPLOADS, Date.now());
        await wait(Math.max(0, slot - Date.now()));
        try {
          await cf("r2", "objects", "put", key, "--bucket-name", BUCKET, "--file", path.resolve(file), "--content-type", "application/json");
          break;
        } catch (error) {
          if (attempt === TRIES) stop(`${key} would not upload. Run this again to carry on from here.\n${error.message}`);
          await wait(attempt * 5_000);
        }
      }
      if (++sent % 100 === 0) console.log(`   ${sent} of ${todo.length}`);
    }
  }),
);

console.log("6. Checking the bucket");
const after = await stored();
const wrong = files.filter(({ key, md5 }) => after.get(key) !== md5);
if (wrong.length) stop(`${wrong.length} files are missing or different, e.g. ${wrong[0].key}. Run this again.`);
console.log(`\nDone: all ${files.length} files are in ${LOCAL ? "the local" : "the private"} bucket ${BUCKET}.`);
