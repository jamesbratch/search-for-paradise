// Once, before trying accounts under `npm run dev:cloudflare`: npm run accounts:setup
//
// Writes .env.development.local with a random BETTER_AUTH_SECRET (never printed) unless the
// file has one, then makes the tables in the local D1 database. Nothing here goes to
// Cloudflare. Safe to run again.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const FILE = ".env.development.local";
/** LOCAL_DATABASE in cloudflare.config.ts. */
const DATABASE = "00000000-0000-4000-8000-000000000001";

const text = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const has = parseEnv(text);
const missing = [
  !has.BETTER_AUTH_SECRET && `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64url")}`,
  !has.MAGIC_LINKS_TO_CONSOLE && "MAGIC_LINKS_TO_CONSOLE=1",
].filter(Boolean);
if (missing.length) appendFileSync(FILE, `${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`, { mode: 0o600 });
console.log(missing.length ? `Wrote ${missing.length} settings to ${FILE}` : `${FILE} is ready`);

execFileSync(process.execPath, ["node_modules/cf/bin/cf", "d1", "migrations", "apply", DATABASE, "--local"], { stdio: "inherit" });
