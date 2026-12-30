// SERVER ONLY. What each traveller place is known for: the approved list
// (scripts/build-place-tags.mjs). A place with no tags is never
// suggested. One held back for travel advice (held-back.ts) never has any here, and nor does
// a stop without hotels: those aren't suggested for now.

import { z } from "zod";
import rawTags from "../../data/place-tags.json";
import { isHeldBack } from "../held-back";
import { getPlace } from "../place-index";
import { TAG_IDS, type Tag } from "./tags";

const PLACE_TAGS: ReadonlyMap<string, readonly Tag[]> = new Map(
  Object.entries(z.record(z.string(), z.array(z.enum(TAG_IDS))).parse(rawTags)),
);

export const taggedPlaceIds = [...PLACE_TAGS.keys()];
const hasNoHotels = (placeId: string) => {
  const place = getPlace(placeId);
  return place?.kind === "area" && place.noHotels !== undefined;
};
export const tagsOf = (placeId: string): readonly Tag[] => (isHeldBack(placeId) || hasNoHotels(placeId) ? [] : (PLACE_TAGS.get(placeId) ?? []));
