// The Searching Paradise brand colours, for code that can't read CSS (the maps, checks).
// Pages use the same colours as theme tokens (bg-brand, text-body…) from src/app/globals.css;
// brand.test.ts keeps the two the same, and checks every pair of colours that carries text.

export const BRAND = {
  /** Deep teal: buttons with white text, active states, link text. */
  brand: "#1f5f5b",
  /** Under the pointer, and around the map's route line. */
  brandDark: "#143f3c",
  brandSoft: "#e9f1f0",
  /** Sky blue, an accent only: too light for white text on it, or for its own text on white. */
  accent: "#13aff0",
  accentSoft: "#e3f5fd",
  heading: "#0a0a0a",
  body: "#4a4a4a",
  /** Disabled text and field borders. */
  muted: "#6b6b6b",
  line: "#d9d9d9",
  section: "#f6f6f6",
  warm: "#faf5f2",
  dark: "#222222",
} as const;

const WHITE = "#ffffff";

/** Every text colour on every background it is used on. */
export const TEXT_PAIRS: [what: string, text: string, background: string][] = [
  ["white on deep teal (main buttons)", WHITE, BRAND.brand],
  ["white on dark teal (main buttons, hover)", WHITE, BRAND.brandDark],
  ["white on dark (footer, hero)", WHITE, BRAND.dark],
  ["heading on sky blue (selected chips)", BRAND.heading, BRAND.accent],
  ["body on grey (disabled buttons)", BRAND.body, BRAND.line],
  ...(["white", "section", "warm", "brandSoft", "accentSoft"] as const).flatMap((name) => {
    const background = name === "white" ? WHITE : BRAND[name];
    return (["heading", "body", "brand", "muted"] as const).map(
      (text): [string, string, string] => [`${text} on ${name}`, BRAND[text], background],
    );
  }),
];

/** Asked about, below 4.5:1 and so never used: brand.test.ts looks for them in the pages. */
export const BANNED_PAIRS: [what: string, text: string, background: string][] = [
  ["white on sky blue", WHITE, BRAND.accent],
  ["sky blue text on white", BRAND.accent, WHITE],
  ["sky blue text on light sections", BRAND.accent, BRAND.section],
  ["sky blue text on warm", BRAND.accent, BRAND.warm],
];
