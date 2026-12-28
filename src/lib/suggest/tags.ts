// What a place can be known for, and the everyday words for it. Safe for the browser.

/** The interests of "Describe your trip in words". The country form has its own (options.ts). */
export const TAGS = {
  beaches: "Beaches",
  surf: "Surf",
  "diving-snorkelling": "Diving & snorkelling",
  hiking: "Hiking",
  "quiet-beaches": "Quiet beaches",
  nightlife: "Nightlife",
  "culture-temples": "Culture & temples",
  food: "Food",
  "nature-waterfalls": "Nature & waterfalls",
  family: "Family",
} as const;
export type Tag = keyof typeof TAGS;
export const TAG_IDS = Object.keys(TAGS) as [Tag, ...Tag[]];

/** What to offer as a "close match" when too few places have the tag itself. */
export const RELATED: Record<Tag, readonly Tag[]> = {
  beaches: ["quiet-beaches"],
  surf: ["beaches"],
  "diving-snorkelling": ["beaches"],
  hiking: ["nature-waterfalls"],
  "quiet-beaches": ["beaches"],
  nightlife: ["food"],
  "culture-temples": ["food"],
  food: ["culture-temples", "nightlife"],
  "nature-waterfalls": ["hiking"],
  family: ["beaches"],
};

/** In order: a longer phrase comes before the words in it, and uses them up. */
const PHRASES: [words: string, tags: Tag[]][] = [
  ["quiet(?:er|est)? beach(?:es)?", ["quiet-beaches"]],
  ["busy|fun|part(?:y|ies|ying)|lively|bars?|night ?life|clubs?|clubbing", ["nightlife"]],
  ["relax(?:ing|ed|ation)?|chill(?:ed|ing)?|peace(?:ful)?|calm|quiet(?:er|est)?", ["quiet-beaches", "nature-waterfalls"]],
  ["beach(?:es)?", ["beaches"]],
  ["surf(?:ing|ers?)?", ["surf"]],
  ["div(?:e|es|ing|ers?)|scuba|snorkel(?:s|l?ing|l?ers?)?", ["diving-snorkelling"]],
  ["hik(?:e|es|ing|ers?)|trek(?:s|king|kers?)?|volcano(?:e?s)?", ["hiking"]],
  ["temples?|cultur(?:e|es|al)|histor(?:y|ic|ical)", ["culture-temples"]],
  ["(?:street ?)?food(?:s|ie|ies)?|eat(?:ing)?", ["food"]],
  ["waterfalls?|jungles?|nature", ["nature-waterfalls"]],
  ["kids?|famil(?:y|ies)|child(?:ren)?", ["family"]],
];
/** What a traveller means by them, though a place can be an island without being known for its beaches. */
const TRAVELLER_PHRASES: typeof PHRASES = [["beachy|tropical|palm ?trees?|islands?", ["beaches"]]];

const patternsFor = (phrases: typeof PHRASES) => phrases.map(([words, tags]) => ({ pattern: new RegExp(`\\b(?:${words})\\b`, "g"), tags }));
const PATTERNS = patternsFor(PHRASES);
const TRAVELLER_PATTERNS = [...PATTERNS, ...patternsFor(TRAVELLER_PHRASES)];

/** "Not too busy", "away from the bars": said, but not wanted. */
const UNWANTED = /\b(?:not|no|without|avoid|avoiding|less|isnt|arent|never|away from)(?: (?:too|so|very|that|really|a|an|the|any|much|overly))* $/;

/** Lower-case words with single spaces, without accents or punctuation. */
export const plainWords = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/['’‘`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Each phrase of the list found in the text, with what it stands for. */
export function phrasesIn(text: string, patterns = PATTERNS): Tag[][] {
  let rest = plainWords(text);
  const found: { words: string; tags: Tag[] }[] = [];
  for (const { pattern, tags } of patterns) {
    rest = rest.replace(pattern, (words, at: number, all: string) => {
      if (!UNWANTED.test(all.slice(0, at))) found.push({ words, tags });
      return "|";
    });
  }
  // "Fun for the kids" is no night out.
  const family = found.some((f) => f.tags.includes("family"));
  return found.filter((f) => !(family && f.words === "fun")).map((f) => f.tags);
}

/**
 * One thing the traveller asked for: a chip they added, or a phrase, which may stand for
 * several tags. "Relaxing" is one interest, met by quiet beaches or by nature.
 */
export type Interest = Tag[];

const uniqueInterests = (interests: Interest[]) => [...new Map(interests.map((i) => [i.join("+"), i])).values()];

/** The interests a traveller's text names, by the fixed list alone. */
export const interestsIn = (text: string): Interest[] => uniqueInterests(phrasesIn(text, TRAVELLER_PATTERNS));

/** Every tag among them, each once, in the order of TAGS: the chips. */
export const tagsAmong = (interests: Interest[]): Tag[] => TAG_IDS.filter((tag) => interests.some((i) => i.includes(tag)));

/** Without a tag, when its chip is taken away: what is left of a phrase still counts. */
export const withoutTag = (interests: Interest[], tag: Tag): Interest[] =>
  uniqueInterests(interests.map((i) => i.filter((t) => t !== tag)).filter((i) => i.length > 0));
