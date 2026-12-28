import { describe, expect, it } from "vitest";
import { TAG_COLUMNS } from "../../../scripts/build-place-tags.mjs";
import { TRAVELLER_PLACE_IDS } from "../suggest-places";
import { taggedPlaceIds, tagsOf } from "./place-tags";
import { interestsIn, TAG_IDS } from "./tags";

describe("everyday words", () => {
  it.each([
    ["busy fun", ["nightlife"]], ["party", ["nightlife"]], ["lively bars", ["nightlife"]], ["Nightlife!", ["nightlife"]],
    ["relaxing", ["quiet-beaches", "nature-waterfalls"]], ["somewhere chill", ["quiet-beaches", "nature-waterfalls"]],
    ["peaceful", ["quiet-beaches", "nature-waterfalls"]], ["calm", ["quiet-beaches", "nature-waterfalls"]], ["quiet", ["quiet-beaches", "nature-waterfalls"]],
    ["quiet beach", ["quiet-beaches"]], ["Quiet beaches near Krabi", ["quiet-beaches"]],
    ["beach", ["beaches"]], ["surf", ["surf"]], ["learn surfing", ["surf"]],
    ["dive", ["diving-snorkelling"]], ["scuba diving", ["diving-snorkelling"]], ["snorkeling", ["diving-snorkelling"]],
    ["hike", ["hiking"]], ["trekking", ["hiking"]], ["a volcano", ["hiking"]],
    ["temples", ["culture-temples"]], ["culture and history", ["culture-temples"]],
    ["street food", ["food"]], ["what to eat", ["food"]],
    ["waterfalls", ["nature-waterfalls"]], ["jungle", ["nature-waterfalls"]], ["nature", ["nature-waterfalls"]],
    ["with the kids", ["family"]], ["family trip", ["family"]], ["two children", ["family"]],
    ["beach, surf & food", ["beaches", "surf", "food"]],
  ])("%s", (text, tags) => expect(interestsIn(text)).toEqual(tags));

  it("only as whole words, and not when unwanted", () => {
    for (const text of ["Barcelona", "season", "Surfers’", "seat", "department", "not too busy", "away from the bars", "without kids", ""]) {
      expect(interestsIn(text), text).toEqual(text === "Surfers’" ? ["surf"] : []);
    }
    expect(interestsIn("not busy, but near a beach")).toEqual(["beaches"]);
    expect(interestsIn("fun for the kids")).toEqual(["family"]);
  });
});

describe("the approved tags", () => {
  it("cover each traveller place once, in our own tags", () => {
    expect(taggedPlaceIds.toSorted()).toEqual([...TRAVELLER_PLACE_IDS].toSorted());
    expect(TAG_COLUMNS).toEqual(TAG_IDS);
    expect(tagsOf("area-munduk")).toEqual(["hiking", "nature-waterfalls"]);
    expect(tagsOf("agoda-15903")).toEqual(["beaches", "nightlife", "family"]);
    expect(tagsOf("nowhere")).toEqual([]);
  });
});
