import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { TWELVE_GO_FORM } from "./twelve-go-form";

// 12Go's terms for us (30 Dec 2026): only the tools of their affiliate dashboard, as provided,
// no requests of our own to their Timetable Service, and none of their data stored.

const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(tsx?|mjs|json)$/.test(f.name) && !/\.test\.tsx?$/.test(f.name))
    .map((f) => path.join(f.parentPath, f.name));

it("nothing of ours names a 12Go address but the affiliate link, their form and the dashboard's links, or keeps a file of 12Go's data", () => {
  const files = ["src", "worker", "scripts"].flatMap(filesIn).filter((file) => file !== "src/data/leg-links.json");
  expect(files.length).toBeGreaterThan(100);
  const addresses = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\/\/[\w.-]*(?:12go|trainbusferry)\.[^\s"'`]*/gi)].map(([url]) => `${file}: ${url}`),
  );
  expect(addresses.toSorted()).toEqual([
    "scripts/chrome.mjs: //cdn0.trainbusferry.com/tools/form/*",
    "scripts/mobile-checks.mjs: //12go.asia/?z=17995494&sub_id=sfp-deeplink",
    "scripts/mobile-checks.mjs: //12go.asia/?z=17995494&sub_id=sfp-form",
    "src/lib/leg-links.ts: //12go.asia/en/travel/…",
    "src/lib/legs.ts: //12go.asia/?z=${TWELVE_GO_AFFILIATE_ID}&sub_id=${DEEPLINK_SUB_ID}",
    "src/lib/twelve-go-form.ts: //12go.asia/?z=17995494&sub_id=sfp-form",
    "src/lib/twelve-go-form.ts: //cdn0.trainbusferry.com/tools/form/en/?id=17995494&domain=12go.asia",
  ]);
  expect(readdirSync("data").filter((name) => /12go/i.test(name))).toEqual([]);
});

it("the search form is the dashboard's code to the letter", () => {
  const [, code] = /## 2\. Search form[\s\S]*?```html\n([\s\S]*?)\n```/.exec(readFileSync("docs/12go-official-widgets.md", "utf8"))!;
  expect(TWELVE_GO_FORM).toBe(code);
});
