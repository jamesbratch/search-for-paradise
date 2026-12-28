import { z } from "zod";
import { MIN_QUERY_LENGTH, normalizeWords } from "../place-search";
import type { CountryCode, Place } from "../types";
import { countryCodeSchema, MAX_TRIP_NIGHTS } from "./options";
import { type Interest, TAG_IDS, type Tag } from "./tags";

// "Describe your trip in words": what the browser and the server both need.

/** The most the server accepts, and the search box takes. */
export const MAX_TEXT = 200;
export const MIN_TEXT = 3;
export const MAX_ANCHORS = 5;
/** Fewer than this are made up with close matches. */
export const MIN_IDEAS = 3;
export const MAX_IDEAS = 6;

/** Words of someone describing a trip, in no place's name (tested over the whole list). */
export const TRIP_WORDS = new Set(
  ("i im id ive ill we us our want would like love need trip holiday vacation honeymoon weekend day days night nights " +
    "week weeks month months suggest suggestions recommend ideas where what which how somewhere anywhere places near nearby " +
    "around with without for from after then visit travel travelling traveling going go looking best cheap quiet budget family kids").split(" "),
);

/** "Ho Chi Minh City" is a place; "quiet beaches near Siargao" describes a trip. */
export function looksLikeSentence(text: string): boolean {
  const words = normalizeWords(text);
  return words.length >= 7 || (words.length >= 2 && words.some((w) => TRIP_WORDS.has(w)));
}

/** Whether "Get ideas" is offered: for a sentence at once, else once nothing we know matches. */
export const offersIdeas = (text: string, matches: number | null) =>
  text.length >= Math.max(MIN_TEXT, MIN_QUERY_LENGTH) && (looksLikeSentence(text) || matches === 0);

/** POST /api/ideas with the traveller's words… */
export const describeRequestSchema = z.strictObject({ text: z.string().trim().min(MIN_TEXT).max(MAX_TEXT) });

/** …and then with what they agreed was meant. Our own ids and choices only, never the words. */
export const ideasRequestSchema = z
  .strictObject({
    anchorIds: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).max(MAX_ANCHORS),
    /** Null: the anchors' own countries. */
    countryCode: countryCodeSchema.nullable(),
    days: z.number().int().min(1).max(MAX_TRIP_NIGHTS).nullable(),
    month: z.number().int().min(1).max(12).nullable(),
    /** Each the tags that would meet it: see Interest. */
    interests: z
      .array(z.array(z.enum(TAG_IDS)).min(1).max(TAG_IDS.length))
      .max(2 * TAG_IDS.length)
      .refine((list) => new Set(list.map((i) => i.toSorted().join("+"))).size === list.length, "Duplicate interest"),
    /** The places at once, without waiting for the AI's words. */
    quick: z.literal(true).optional(),
  })
  .refine((r) => r.anchorIds.length > 0 || r.countryCode !== null, "Nothing to search near");
export type IdeasRequest = z.infer<typeof ideasRequestSchema>;

export type Understood = {
  anchors: Place[];
  /** Named, but it fits more than one place: the traveller says which. */
  unclear: { name: string; options: Place[] }[];
  /** In the traveller's own words. */
  notCovered: string[];
  countryCode: CountryCode | null;
  days: number | null;
  month: number | null;
  interests: Interest[];
};

export type Idea = {
  place: Place;
  /** The AI's few words; null when it gave none we could use. */
  reason: string | null;
  /** What it was chosen for, from its tags. */
  matches: Tag[];
  /** It has none of the interests, only something like one of them. */
  close?: true;
  /** From the nearest place the traveller named, in a straight line, with our rough guide or the flights found. */
  from: { name: string; km: number; how: string; /** Recent searches found direct flights. */ flight?: true } | null;
};

export const MONTHS = [
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December",
];
