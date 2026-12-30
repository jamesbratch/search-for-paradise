import type { Place } from "./types";

export const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 8;

export type SearchEntry = {
  place: Place;
  /** Matched instead of place.name, which may be spelled differently for display. */
  searchName: string;
  /** Other names that find it too, e.g. "Gilis". */
  aliases?: string[];
  hotelCount: number;
};

/**
 * Lower-case words without accents or punctuation, so "Hội An" becomes
 * ["hoi", "an"]. Hyphens and apostrophes join ("Pha-ngan" becomes "phangan");
 * other punctuation separates. "Ko" and "Koh" both become "koh".
 */
export function normalizeWords(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d") // a separate letter, so NFD leaves it alone
    .replace(/['’‘`-]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word === "ko" ? "koh" : word));
}

/** 0 = name prefix, 1 = word prefix, 2 = contains, null = no match. */
export function matchQuality(name: string, query: string): 0 | 1 | 2 | null {
  // Compared without spaces, so "danang" finds "Da Nang" and "pha ngan" "Pha-ngan".
  const words = normalizeWords(name);
  const index = words.findIndex((_, i) =>
    words.slice(i).join("").startsWith(query),
  );
  if (index === 0) return 0;
  if (index > 0) return 1;
  return words.join("").includes(query) ? 2 : null;
}

/** Best match quality first, then full guides, then the most hotels. */
export function searchPlaces(query: string, entries: SearchEntry[]): Place[] {
  const compactQuery = normalizeWords(query).join("");
  if (compactQuery.length < MIN_QUERY_LENGTH) return [];

  const guideRank = (place: Place) => (place.coverage === "full-guide" ? 0 : 1);

  return entries
    .flatMap((entry) => {
      const qualities = [entry.searchName, ...(entry.aliases ?? [])]
        .map((name) => matchQuality(name, compactQuery))
        .filter((q) => q !== null);
      return qualities.length ? [{ ...entry, quality: Math.min(...qualities) }] : [];
    })
    .sort(
      (a, b) =>
        a.quality - b.quality ||
        guideRank(a.place) - guideRank(b.place) ||
        b.hotelCount - a.hotelCount,
    )
    .slice(0, MAX_RESULTS)
    .map(({ place }) => place);
}
