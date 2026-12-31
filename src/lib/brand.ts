// The Searching Paradise brand colours, for code that can't read CSS (the maps, checks).
// Pages use the same colours as theme tokens (bg-brand, text-body…) from src/app/globals.css;
// brand.test.ts keeps the two the same, and checks every pair of colours that carries text.

export const BRAND = {
  /** Deep blue: buttons with white text, link text. */
  brand: "#1a73b8",
  /** Under the pointer. */
  brandDark: "#145a91",
  /** Tints of the light blue. Deep blue text doesn't pass on anything darker. */
  brandSoft: "#f1f8fd",
  accentSoft: "#eaf5fd",
  /** Light blue: the route line, places on offer, links' underlines. Never under white text, never text. */
  accent: "#51acea",
  /** Pink: what the traveller chose (stops, selected chips). Dark text on it, never white. */
  pink: "#eaa9e2",
  pinkDark: "#cf96c8",
  pinkSoft: "#fcf0fa",
  /** On maps only: round the route line and the pins, which are too light to stand out alone. */
  navy: "#0b3556",
  heading: "#0a0a0a",
  body: "#4a4a4a",
  /** Disabled text and field borders. */
  muted: "#6b6b6b",
  line: "#d9d9d9",
  section: "#f6f6f6",
} as const;

const WHITE = "#ffffff";

/** Every text colour on every background it is used on. */
export const TEXT_PAIRS: [what: string, text: string, background: string][] = [
  ["white on deep blue (main buttons)", WHITE, BRAND.brand],
  ["white on dark blue (main buttons, hover)", WHITE, BRAND.brandDark],
  ["heading on light blue (places on offer, hotel pins)", BRAND.heading, BRAND.accent],
  ["heading on pink (stops, selected chips)", BRAND.heading, BRAND.pink],
  ["heading on dark pink (the stop tapped last)", BRAND.heading, BRAND.pinkDark],
  ["body on pink (top of the account pages)", BRAND.body, BRAND.pink],
  ["body on grey (disabled buttons)", BRAND.body, BRAND.line],
  ...(["white", "section", "brandSoft", "accentSoft", "pinkSoft"] as const).flatMap((name) => {
    const background = name === "white" ? WHITE : BRAND[name];
    return (["heading", "body", "brand", "brandDark", "muted"] as const).map(
      (text): [string, string, string] => [`${text} on ${name}`, BRAND[text], background],
    );
  }),
];

/** Below 4.5:1 and so never used: brand.test.ts looks for them in the pages. */
export const BANNED_PAIRS: [what: string, text: string, background: string][] = [
  ["white on light blue", WHITE, BRAND.accent],
  ["white on pink", WHITE, BRAND.pink],
  ["white on dark pink", WHITE, BRAND.pinkDark],
  ["light blue text on white", BRAND.accent, WHITE],
  ["light blue text on light sections", BRAND.accent, BRAND.section],
  ["deep blue text on pink", BRAND.brand, BRAND.pink],
  ["deep blue text on light blue", BRAND.brand, BRAND.accent],
];
