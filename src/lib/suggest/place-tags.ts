// SERVER ONLY. What each traveller place is known for: the approved list
// (scripts/build-place-tags.mjs). A place with no tags is never
// suggested, and one held back for travel advice (held-back.ts) never has any here.

import { z } from "zod";
import rawTags from "../../data/place-tags.json";
import { isHeldBack } from "../held-back";
import { TAG_IDS, type Tag } from "./tags";

const PLACE_TAGS: ReadonlyMap<string, readonly Tag[]> = new Map(
  Object.entries(z.record(z.string(), z.array(z.enum(TAG_IDS))).parse(rawTags)),
);

export const taggedPlaceIds = [...PLACE_TAGS.keys()];
export const tagsOf = (placeId: string): readonly Tag[] => (isHeldBack(placeId) ? [] : (PLACE_TAGS.get(placeId) ?? []));
