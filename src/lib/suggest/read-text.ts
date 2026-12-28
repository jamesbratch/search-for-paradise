// SERVER ONLY: built from the full place list. Reads a traveller's words without the AI:
// our places by name, countries, trip length and month. What it finds goes through the
// same checks as an AI's reading (readUnderstanding).

import { normalizeWords, type SearchEntry } from "../place-search";
import { TRAVELLER_PLACE_IDS } from "../suggest-places";
import type { CountryCode, Place } from "../types";
import { countriesNamedIn } from "./countries";
import { MONTHS, TRIP_WORDS } from "./describe";
import { interestsIn, plainWords } from "./tags";
import { bare, compact, isMisspelling } from "./understand";

export type Reading = {
  mentions: { written: string; name: string }[];
  country: CountryCode | null;
  days: number | null;
  month: number | null;
  interests: [];
};

/** The longest name, in words, that is looked for. */
const MAX_NAME_WORDS = 5;
/** What comes before a place: "near Bay", but not "a quiet bay". */
const BEFORE_PLACE = new Set("near in at from around to visit visiting starting via".split(" "));
/** Everyday words that are also places of ours: only after one of the above. */
const EVERYDAY_NAMES = new Set(["bay", "real", "naval", "malay", "babe", "fang", "long beach"]);
/** Never a name's first or last word: "Ubud and" isn't Ubud's name. Not "an", as in Hoi An. "Long" alone would be Long Beach. */
const JOINING = new Set(["the", "a", "and", "or", "of", ...BEFORE_PLACE]);
/** Words that look like a slip in one of our names, but aren't. */
const NOT_SLIPS = new Set(["amend", "broom", "change", "corona", "loving", "pacific", "railway"]);

const ADJECTIVES: Record<string, CountryCode> = {
  thai: "TH", vietnamese: "VN", cambodian: "KH", khmer: "KH", lao: "LA", laotian: "LA", burmese: "MM", malaysian: "MY", malay: "MY",
  singaporean: "SG", indonesian: "ID", philippine: "PH", filipino: "PH", bruneian: "BN", timorese: "TL",
};
const NUMBERS: Record<string, number> = Object.fromEntries(
  "a one two three four five six seven eight nine ten eleven twelve thirteen fourteen".split(" ").map((word, i) => [word, Math.max(1, i)]),
);
const UNIT_DAYS: Record<string, number> = { day: 1, night: 1, week: 7, fortnight: 14, month: 30 };

function daysIn(words: string): number | null {
  const found = new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBERS).join("|")}) (day|night|week|fortnight|month)s?\\b`).exec(words);
  return found ? (NUMBERS[found[1]] ?? Number(found[1])) * UNIT_DAYS[found[2]] : null;
}

function monthIn(words: string): number | null {
  // "May" is also "we may go".
  const names = MONTHS.map((m) => (m === "May" ? "(?<=\\b(?:in|during|early|mid|late|this|next) )may" : m.toLowerCase()));
  const at = names.findIndex((name) => new RegExp(`\\b${name}\\b`).test(words));
  return at < 0 ? null : at + 1;
}

export function createTextReader(entries: SearchEntry[], find: (name: string) => Place[]) {
  const travellers = entries.map((e) => e.place).filter((p) => TRAVELLER_PLACE_IDS.has(p.id));

  /** The one traveller place this is a slip of the pen from; none when it could be two. */
  function meant(written: string): Place | null {
    const close = travellers.filter((p) =>
      [compact, bare].some((form) => form(written)[0] === form(p.name)[0] && isMisspelling(form(written), form(p.name))),
    );
    return close.length === 1 ? close[0] : null;
  }

  return function read(text: string): Reading {
    const tokens = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’‘`-]*/gu)].flatMap((m) => {
      const word = normalizeWords(m[0]).join("");
      return word ? [{ word, start: m.index, end: m.index + m[0].length }] : [];
    });
    const words = tokens.map((t) => t.word);
    const writtenAt = (i: number, n: number) => text.slice(tokens[i].start, tokens[i + n - 1].end);

    const mentions: Reading["mentions"] = [];
    for (let i = 0; i < words.length; i++) {
      for (let n = Math.min(MAX_NAME_WORDS, words.length - i); n > 0; n--) {
        const name = words.slice(i, i + n).join(" ");
        if (JOINING.has(words[i]) || JOINING.has(words[i + n - 1]) || name === "long") continue;
        if (EVERYDAY_NAMES.has(name) && !BEFORE_PLACE.has(words[i - 1])) continue;
        if (!find(name).length) continue;
        const written = writtenAt(i, n);
        mentions.push({ written, name: written });
        i += n - 1;
        break;
      }
    }
    if (!mentions.length) {
      const everyday = (word: string) => TRIP_WORDS.has(word) || JOINING.has(word) || NOT_SLIPS.has(word) || interestsIn(word).length > 0;
      for (let i = 0; i < words.length; i++) {
        if (i > 0 && !BEFORE_PLACE.has(words[i - 1])) continue;
        for (let n = Math.min(3, words.length - i); n > 0; n--) {
          const written = writtenAt(i, n);
          if (words.slice(i, i + n).some(everyday) || countriesNamedIn(written).length) continue;
          const place = meant(written);
          if (!place) continue;
          mentions.push({ written, name: place.name });
          break;
        }
      }
    }

    const plain = plainWords(text);
    const adjective = words.find((word) => Object.hasOwn(ADJECTIVES, word));
    return { mentions, country: adjective ? ADJECTIVES[adjective] : null, days: daysIn(plain), month: monthIn(plain), interests: [] };
  };
}
