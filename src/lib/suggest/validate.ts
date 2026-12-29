import { z } from "zod";
import { normalizeWords } from "../place-search";
import { splitNightsByWeight } from "../trip-logic";
import type { Candidate } from "./candidates";
import { MAX_SUGGEST_STOPS } from "./options";
import { MAX_CHIPS, MAX_OPTIONS, TEXT_LIMITS } from "./prompt";

export type ValidStop = {
  placeId: string;
  nights: number;
  /** A region that is never a stop: the user is asked where in it they will stay. */
  picker?: true;
};

/** A region the model may name though it is not a candidate, e.g. Palawan. */
export type PickerRegion = { id: string; name: string; optionIds: string[] };
export type ValidOption = {
  /** The option's theme, e.g. "Island hopper". */
  title: string;
  /** 0–3 short theme tags. */
  chips: string[];
  /** One "why this fits" line. */
  summary: string;
  stops: ValidStop[];
  seasonNote: string | null;
};

/** What was changed or removed, for the server log. Holds no model text. */
export type Correction = { option: number; change: string };

const MIN_STOPS = 2;

/** A route's places, in any order: the same places reordered are the same idea. */
const placesKey = (placeIds: string[]) => placeIds.toSorted().join(",");

// Currency symbols and codes, and travel times. Codes are matched case-sensitively.
const CURRENCY = /[$£€฿₱₫¥₹]|\b(?:Rp|VND|THB|PHP|IDR|USD|MYR|SGD|KHR|LAK|MMK|EUR|GBP|AUD|BND)\b/;
const NUMBER =
  "(?:\\d+(?:[.,]\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|several|half an?|an?)";
const DURATION = new RegExp(
  `\\b${NUMBER}[\\s-]*(?:h|hrs?|hours?|mins?|minutes?)\\b|\\b${NUMBER}[\\s-]*(?:days?|nights?)\\s+by\\s+(?:ferry|bus|boat|train|car)\\b`,
  "i",
);

/** Text that says which stop comes first or next. */
const TELLS_ORDER = /\b(?:start|begin|finish|end|first|then|next|last|before|after|from .+ to)(?:s|ing|ning|ed|ly)?\b/i;

/** True if the text mentions a price or a travel time, which the app never shows. */
export const hasPriceOrDuration = (text: string) =>
  CURRENCY.test(text) || DURATION.test(text);

/** Cuts text at a word boundary, adding "…", when the model ignored a limit. */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

const looseOption = z.object({
  title: z.string().catch(""),
  chips: z.array(z.string().catch("")).catch([]),
  summary: z.string().catch(""),
  seasonNote: z.string().nullish().catch(null),
  stops: z
    .array(
      z.object({
        placeId: z.string().catch(""),
        placeName: z.string().catch(""),
        nights: z.number().catch(1),
      }).catch({ placeId: "", placeName: "", nights: 1 }),
    )
    .catch([]),
});

/** Names compared without case, accents or punctuation; "Ko" and "Koh" match. */
const nameKey = (name: string) => normalizeWords(name).join(" ");

/**
 * Turns whatever the model returned into routes we can show, never trusting it:
 * only known places, each once, never an area together with its own city, nights
 * adding up to the trip, no prices or travel times in any text, nowhere held back, and
 * in the order `arrange` gives, without any with a stop too far from the rest.
 */
export function validateSuggestions(
  raw: unknown,
  {
    candidates,
    nights,
    pickers = [],
    avoid = [],
    heldBack = [],
    arrange = (placeIds) => placeIds,
  }: {
    candidates: Pick<Candidate, "id" | "name" | "parentId">[];
    nights: number;
    /** Regions that become "where will you stay?" instead of a stop. */
    pickers?: PickerRegion[];
    /** Routes already shown (place ids): an option repeating one is dropped. */
    avoid?: string[][];
    /** Places held back for travel advice: never a stop, nor named in any text. */
    heldBack?: { id: string; name: string }[];
    /** Puts a route's stops in order; null where one of them is too far from the rest. */
    arrange?: (placeIds: string[]) => string[] | null;
  },
): { options: ValidOption[]; corrections: Correction[] } {
  const placeIds = new Set(candidates.map((c) => c.id));
  const pickerById = new Map(pickers.map((p) => [p.id, p]));
  const pickerByName = new Map(pickers.map((p) => [nameKey(p.name), p]));
  const idsByName = new Map<string, string[]>();
  for (const { id, name } of candidates) {
    const key = nameKey(name);
    idsByName.set(key, [...(idsByName.get(key) ?? []), id]);
  }
  const parentOf = new Map(
    candidates.flatMap((c) => (c.parentId ? [[c.id, c.parentId] as const] : [])),
  );
  const heldIds = new Set(heldBack.map((p) => p.id));
  const heldNames = heldBack.map((p) => nameKey(p.name.replace(/\(.*?\)/g, "")));
  const namesHeldBack = (text: string) => heldNames.some((name) => ` ${nameKey(text)} `.includes(` ${name} `));
  const corrections: Correction[] = [];
  const rawOptions = z.object({ options: z.array(z.unknown()) }).safeParse(raw);
  if (!rawOptions.success) {
    return { options: [], corrections: [{ option: 0, change: "response not in the expected shape" }] };
  }

  const options: ValidOption[] = [];
  const seenRoutes = new Set<string>();
  const avoided = new Set(avoid.map(placesKey));

  rawOptions.data.options.forEach((value, index) => {
    const number = index + 1;
    const note = (change: string) => corrections.push({ option: number, change });
    const parsed = looseOption.safeParse(value);
    if (!parsed.success) return note("dropped: not an option");
    const option = parsed.data;

    // An unknown id is recovered only when its name matches exactly one candidate.
    const known = option.stops.flatMap((stop): (typeof stop & { picker?: true })[] => {
      if (heldIds.has(stop.placeId) || heldNames.includes(nameKey(stop.placeName))) {
        note("dropped stop: held back for travel advice");
        return [];
      }
      if (placeIds.has(stop.placeId)) return [stop];
      // A region that is never a stop is kept, to be shown as its picker.
      const region = pickerById.get(stop.placeId) ?? pickerByName.get(nameKey(stop.placeName));
      if (region) {
        note(`stop ${region.id} is a region: shown as a picker`);
        return [{ ...stop, placeId: region.id, picker: true }];
      }
      const matches = idsByName.get(nameKey(stop.placeName)) ?? [];
      const shownId = `"${stop.placeId.slice(0, 40)}"`;
      if (matches.length === 1) {
        note(`recovered stop: unknown placeId ${shownId} matched by name to ${matches[0]}`);
        return [{ ...stop, placeId: matches[0] }];
      }
      note(
        `dropped stop: unknown placeId ${shownId}${matches.length > 1 ? `, name matches ${matches.length} places` : ""}`,
      );
      return [];
    });

    const seen = new Set<string>();
    const deduped = known.filter(({ placeId }) => {
      if (seen.has(placeId)) {
        note(`dropped stop: ${placeId} repeated`);
        return false;
      }
      seen.add(placeId);
      return true;
    });

    // An area is part of its city, so a route never has both: keep the area.
    const areaParents = new Set(
      deduped.flatMap(({ placeId }) => parentOf.get(placeId) ?? []),
    );
    let stops = deduped.filter(({ placeId }) => {
      if (!areaParents.has(placeId)) return true;
      const area = deduped.find((s) => parentOf.get(s.placeId) === placeId)!;
      note(`dropped stop: ${placeId} is the city of area ${area.placeId}`);
      return false;
    });
    // Likewise a region and one of its own towns: keep the town.
    const ids = new Set(stops.map((s) => s.placeId));
    stops = stops.filter(({ placeId }) => {
      const region = pickerById.get(placeId);
      if (!region?.optionIds.some((id) => ids.has(id))) return true;
      note(`dropped stop: ${placeId} is the region of another stop`);
      return false;
    });
    const cap = Math.min(MAX_SUGGEST_STOPS, nights);
    if (stops.length > cap) {
      note(`dropped ${stops.length - cap} stops over the limit of ${cap}`);
      stops = stops.slice(0, cap);
    }
    if (stops.length < MIN_STOPS) {
      return note(`dropped option: ${stops.length} valid stops`);
    }

    const asGiven = stops.map((s) => s.placeId);
    const order = arrange(asGiven);
    if (!order) return note("dropped option: a stop is too far from the rest");
    const reordered = order.some((id, i) => id !== asGiven[i]);
    if (reordered) {
      note("stops put in the shortest order");
      stops = order.map((id) => stops.find((s) => s.placeId === id)!);
    }

    const given = stops.map((s) => s.nights);
    const valid = given.every((n) => Number.isInteger(n) && n >= 1);
    let finalNights = given;
    if (!valid || given.reduce((a, b) => a + b, 0) !== nights) {
      const split = splitNightsByWeight(nights, given);
      if (!split.ok) return note("dropped option: nights could not be split");
      finalNights = split.nights;
      note(`nights rescaled from [${given.join(",")}] to [${finalNights.join(",")}]`);
    }

    const routeKey = placesKey(stops.map((s) => s.placeId));
    if (seenRoutes.has(routeKey)) return note("dropped option: same places as another");
    if (avoided.has(routeKey)) return note("dropped option: same places as one already shown");
    seenRoutes.add(routeKey);

    /** Clipped text, or the fallback if it mentions a price, a travel time, a held-back place or an order that has changed. */
    function safe<T>(text: string, max: number, field: string, fallback: T): string | T {
      if (hasPriceOrDuration(text)) {
        note(`${field} removed: price or travel time`);
        return fallback;
      }
      if (namesHeldBack(text)) {
        note(`${field} removed: names a place held back for travel advice`);
        return fallback;
      }
      if (reordered && (field === "title" || field === "summary") && TELLS_ORDER.test(text)) {
        note(`${field} removed: tells the old order`);
        return fallback;
      }
      const clipped = clip(text, max);
      if (clipped !== text.replace(/\s+/g, " ").trim()) note(`${field} shortened`);
      return clipped || fallback;
    }

    const chips: string[] = [];
    option.chips.forEach((chip, i) => {
      const clean = safe(chip, TEXT_LIMITS.chip, `chip ${i + 1}`, "");
      if (clean && !chips.some((c) => c.toLowerCase() === clean.toLowerCase())) chips.push(clean);
    });
    if (chips.length > MAX_CHIPS) note(`kept the first ${MAX_CHIPS} of ${chips.length} chips`);

    options.push({
      title: safe(option.title, TEXT_LIMITS.title, "title", `Route option ${options.length + 1}`),
      chips: chips.slice(0, MAX_CHIPS),
      summary: safe(option.summary, TEXT_LIMITS.summary, "summary", ""),
      seasonNote: option.seasonNote
        ? safe(option.seasonNote, TEXT_LIMITS.seasonNote, "seasonNote", null)
        : null,
      stops: stops.map((stop, i) => ({
        placeId: stop.placeId,
        nights: finalNights[i],
        ...("picker" in stop && stop.picker ? { picker: true as const } : {}),
      })),
    });
  });

  if (options.length > MAX_OPTIONS) {
    corrections.push({ option: 0, change: `kept the first ${MAX_OPTIONS} of ${options.length} options` });
  }
  return { options: options.slice(0, MAX_OPTIONS), corrections };
}
