// Builds src/data/12go-slugs.json: 12Go's name for each place, used in route links.
//
//   npm run build:12go-slugs
//
// Covers every full guide and area, and the 150 Agoda places with most hotels. A slug
// counts as verified only when 12Go itself has used it. Checking the others against
// 12go.asia is not possible from a script: in December 2026 every request to
// /en/travel/... got HTTP 202 with "x-amzn-waf-action: challenge" (a bot check). So
// unverified slugs are guesses, and the app gives those places no route link.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const TOP_AGODA_PLACES = 150;

/**
 * Slugs seen in links that 12Go's own Timetable Service returned on 2026-12-21
 * (e.g. https://12go.asia/en/travel/phuket/koh-phi-phi). Add more only from 12Go.
 */
export const CONFIRMED = {
  phuket: "phuket",
  "koh-phi-phi": "koh-phi-phi",
  "agoda-9395": "bangkok",
  "agoda-7401": "chiang-mai",
  "agoda-2758": "hanoi",
  "agoda-3738": "hue",
  "agoda-1622": "manila",
  "agoda-17193": "bali",
  "area-el-nido": "el-nido",
};

/** "Ko Phi Phi" → "koh-phi-phi", "Hội An" → "hoi-an", "Krabi (Ao Nang)" → "krabi-ao-nang". */
export function slugify(name, countryCode) {
  const display = countryCode === "TH" ? name.replace(/^Ko /, "Koh ") : name;
  return display
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Every place to cover, as { id, name, countryCode }. */
export function selectPlaces({ destinations, areas, agodaPlaces }) {
  const guideCities = new Set(destinations.map((d) => d.agodaCityId));
  const topAgoda = agodaPlaces
    .filter((p) => !guideCities.has(p.agodaCityId))
    .toSorted((a, b) => b.hotelCount - a.hotelCount)
    .slice(0, TOP_AGODA_PLACES);
  return [...destinations, ...areas, ...topAgoda];
}

/** @param {Record<string, string>} [confirmed] place id → slug seen on 12Go */
export function buildSlugs(places, confirmed = CONFIRMED) {
  return Object.fromEntries(
    places.map(({ id, name, countryCode }) => {
      const guess = slugify(name, countryCode);
      const slug = confirmed[id];
      return [
        id,
        slug
          ? { slug, verified: true, ...(slug !== guess && { guessed: guess }) }
          : { slug: guess, verified: false },
      ];
    }),
  );
}

const readJson = async (relative) =>
  JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));

async function main() {
  const places = selectPlaces({
    destinations: await readJson("../src/data/destinations.json"),
    areas: await readJson("../src/data/areas.json"),
    agodaPlaces: await readJson("../src/data/places.json"),
  });
  const slugs = buildSlugs(places);
  const out = fileURLToPath(new URL("../src/data/12go-slugs.json", import.meta.url));
  await writeFile(
    out,
    `{\n${Object.entries(slugs).map(([id, s]) => ` ${JSON.stringify(id)}: ${JSON.stringify(s)}`).join(",\n")}\n}\n`,
  );
  const verified = Object.values(slugs).filter((s) => s.verified).length;
  console.log(`${places.length} places: ${verified} verified, ${places.length - verified} unverified`);
  for (const [id, s] of Object.entries(slugs)) if (s.guessed) console.log(`  corrected ${id}: ${s.guessed} → ${s.slug}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
