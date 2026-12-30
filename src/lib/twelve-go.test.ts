import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// 12Go's terms for us (30 Dec 2026): only the tools of their affiliate dashboard, no requests
// of our own to their Timetable Service, and none of their data stored.

const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(tsx?|mjs|json)$/.test(f.name) && !/\.test\.tsx?$/.test(f.name))
    .map((f) => path.join(f.parentPath, f.name));

it("nothing of ours names a 12Go address but the affiliate link, or keeps a file of 12Go's data", () => {
  const files = ["src", "worker", "scripts"].flatMap(filesIn);
  expect(files.length).toBeGreaterThan(100);
  const addresses = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/https?:\/\/[\w.-]*(?:12go|trainbusferry)\.[^\s"'`]*/gi)].map(([url]) => `${file}: ${url}`),
  );
  expect(addresses).toEqual([
    "src/lib/legs.ts: https://12go.asia/?z=${TWELVE_GO_AFFILIATE_ID}&sub_id=${DEEPLINK_SUB_ID}",
    "scripts/mobile-checks.mjs: https://12go.asia/?z=17995494&sub_id=sfp-deeplink",
  ]);
  expect(readdirSync("data").filter((name) => /12go/i.test(name))).toEqual([]);
});
