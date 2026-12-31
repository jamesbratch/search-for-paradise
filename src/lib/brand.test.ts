import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { BANNED_PAIRS, BRAND, TEXT_PAIRS } from "./brand";
import { contrast, TROPICAL } from "./map-style";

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
    for (const [classes] of source.matchAll(/["'`][^"'`\n]*\bbg-(accent|pink|pink-dark)(?![\w-])[^"'`\n]*["'`]/g)) {
      // "has-checked:bg-pink" needs "has-checked:text-heading" with it.
      for (const [, state = ""] of classes.matchAll(/([\w-]+:)?bg-(?:accent|pink|pink-dark)(?![\w-])/g)) {
        if (state || /\btext-(white|brand)\b/.test(classes)) expect(classes, file).toContain(`${state}text-heading`);
      }
    }
  }
});

it("no page goes round the tokens", () => {
  for (const file of pages) expect(readFileSync(file, "utf8"), file).not.toMatch(/-(teal|green|emerald|lime|cyan|slate|sky|blue|indigo|violet|pink|orange)-\d/);
});

it("nothing is green: not the brand, nor the map", () => {
  for (const [name, hex] of Object.entries({ ...BRAND, ...TROPICAL })) {
    if (typeof hex !== "string") continue;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(g > r && g > b, name).toBe(false);
  }
});
