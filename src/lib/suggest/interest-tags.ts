// SERVER ONLY. Which of our tags meet an interest, and whether a route may claim one.

import type { Place } from "../types";
import { type Interest, INTERESTS } from "./options";
import { tagsOf } from "./place-tags";
import { islandOf } from "./route-order";
import { phrasesIn, type Tag } from "./tags";

/** The form's interests as our tags: any one of them meets the interest. */
const TAGS_FOR: Partial<Record<Interest, readonly Tag[]>> = {
  beaches: ["beaches", "quiet-beaches"],
  diving: ["diving-snorkelling"],
  nightlife: ["nightlife"],
  food: ["food"],
  culture: ["culture-temples"],
  nature: ["nature-waterfalls", "hiking"],
  surf: ["surf"],
  relaxing: ["quiet-beaches", "nature-waterfalls"],
};

/** The interests a place's tags meet, each once. */
export const meets = (placeId: string, interests: Interest[]) =>
  interests.filter((i) => TAGS_FOR[i]?.some((tag) => tagsOf(placeId).includes(tag)));

/** Known from the map, not from tags: met by a route with stops on two islands or more. */
export const HOPPING: Interest = "island-hopping";
export const islandsIn = (placeIds: string[]) => new Set(placeIds.flatMap((id) => islandOf(id) ?? []));
const isHopping = (placeIds: string[]) => islandsIn(placeIds).size >= 2;

/** The chosen interests a route meets, in the form's order. */
export const coveredBy = (places: Place[], interests: Interest[]) => {
  const ids = places.map((p) => p.id);
  return (Object.keys(INTERESTS) as Interest[]).filter(
    (i) => interests.includes(i) && (i === HOPPING ? isHopping(ids) : ids.some((id) => meets(id, [i]).length)),
  );
};

const listOf = (words: string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** Only what our tags and the map say: which stops are on our list for which interest. */
export function summaryOf(places: Place[], interests: Interest[]): string {
  const covered = coveredBy(places, interests);
  const says = covered.map((i) => {
    if (i === HOPPING) return `${INTERESTS[i]}: stops on ${islandsIn(places.map((p) => p.id)).size} islands.`;
    const at = places.filter((p) => meets(p.id, [i]).length);
    return `${INTERESTS[i]}: ${at.length === places.length ? "every stop" : listOf(at.map((p) => p.name))}.`;
  });
  if (!covered.length) says.push("Places on our list that are near each other.");
  const missed = interests.filter((i) => !covered.includes(i)).map((i) => INTERESTS[i]);
  if (missed.length) says.push(`Not matched: ${listOf(missed)}.`);
  return says.join(" ");
}

const SAYS_HOPPING = /\bisland(?:s|er)?[\s\u2011-]*hop/i;
const SAYS_ISLAND = /\bislands?\b/i;

/** Each interest the text names, and whether one of the stops has a tag for it. */
function claimsIn(text: string, placeIds: string[]): boolean[] {
  const tags = new Set(placeIds.flatMap((id) => tagsOf(id)));
  return phrasesIn(text).map((phrase) => phrase.some((tag) => tags.has(tag)));
}

/** A chip is shown only when it names an interest, and every one it names is borne out by a stop's tags. */
export function isChipTrue(chip: string, placeIds: string[]): boolean {
  const claims = claimsIn(chip, placeIds);
  if (SAYS_HOPPING.test(chip)) claims.push(isHopping(placeIds));
  else if (SAYS_ISLAND.test(chip)) claims.push(islandsIn(placeIds).size > 0);
  return claims.length > 0 && claims.every(Boolean);
}

/** A title or summary may say things we don't know of, but name no interest that the stops' tags don't bear out. */
export const isTextTrue = (text: string, placeIds: string[]) =>
  // Here these are about the pace, not a kind of place.
  claimsIn(text.replace(/\b(?:relax|calm|peace|quiet|busy|fun|lively|chill)\w*/gi, ""), placeIds).every(Boolean);
