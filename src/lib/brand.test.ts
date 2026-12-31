import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { BANNED_PAIRS, BRAND, TEXT_PAIRS } from "./brand";
import { contrast } from "./map-style";

const css = readFileSync("src/app/globals.css", "utf8");
const pages = ["src/app", "src/components"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".tsx") && !f.name.includes(".test."))
    .map((f) => path.join(f.parentPath, f.name)),
);

it("the theme's tokens are the brand's colours", () => {
  const tokens = Object.fromEntries([...css.matchAll(/--color-([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex]));
  for (const [name, hex] of Object.entries(BRAND)) expect(tokens[name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)], name).toBe(hex);
});

it("all text has at least WCAG AA's 4.5:1", () => {
  for (const [what, text, background] of TEXT_PAIRS) expect(contrast(text, background), what).toBeGreaterThanOrEqual(4.5);
});

it("the pairs that fail are used nowhere", () => {
  for (const [what, text, background] of BANNED_PAIRS) expect(contrast(text, background), what).toBeLessThan(4.5);
  for (const file of pages) {
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/\btext-accent\b/);
    for (const [classes] of source.matchAll(/["'`][^"'`\n]*\bbg-accent(?![\w-])[^"'`\n]*["'`]/g)) expect(classes, file).not.toContain("text-white");
  }
});

it("no page goes round the tokens", () => {
  for (const file of pages) expect(readFileSync(file, "utf8"), file).not.toMatch(/-(teal|slate|sky|violet)-\d/);
});
