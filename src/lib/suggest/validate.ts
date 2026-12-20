import { z } from "zod";
import { splitNightsByWeight } from "../trip-logic";
import { MAX_SUGGEST_STOPS } from "./options";
import { TEXT_LIMITS } from "./prompt";

export type ValidStop = { placeId: string; nights: number; reason: string };
export type ValidOption = {
  title: string;
  summary: string;
  stops: ValidStop[];
  seasonNote: string | null;
};

/** What was changed or removed, for the server log. Holds no model text. */
export type Correction = { option: number; change: string };

const MAX_OPTIONS = 3;
const MIN_STOPS = 2;

// Currency symbols and codes, and travel times. Codes are matched case-sensitively.
const CURRENCY = /[$£€฿₱₫¥₹]|\b(?:Rp|VND|THB|PHP|IDR|USD|MYR|SGD|KHR|LAK|MMK|EUR|GBP|AUD|BND)\b/;
const NUMBER =
  "(?:\\d+(?:[.,]\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|several|half an?|an?)";
const DURATION = new RegExp(
  `\\b${NUMBER}[\\s-]*(?:h|hrs?|hours?|mins?|minutes?)\\b|\\b${NUMBER}[\\s-]*(?:days?|nights?)\\s+by\\s+(?:ferry|bus|boat|train|car)\\b`,
  "i",
);

/** True if the text mentions a price or a travel time, which the app never shows. */
export const hasPriceOrDuration = (text: string) =>
  CURRENCY.test(text) || DURATION.test(text);

/** Cuts text at a word boundary, adding "…", when the model ignored a limit. */
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

const looseOption = z.object({
  title: z.string().catch(""),
  summary: z.string().catch(""),
  seasonNote: z.string().nullish().catch(null),
  stops: z
    .array(
      z.object({
        placeId: z.string().catch(""),
        nights: z.number().catch(1),
        reason: z.string().catch(""),
      }).catch({ placeId: "", nights: 1, reason: "" }),
    )
    .catch([]),
});

/**
 * Turns whatever the model returned into routes we can show, never trusting it:
 * only known places, each once, nights adding up to the trip, and no prices or
 * travel times in any text.
 */
export function validateSuggestions(
  raw: unknown,
  { placeIds, nights }: { placeIds: ReadonlySet<string>; nights: number },
): { options: ValidOption[]; corrections: Correction[] } {
  const corrections: Correction[] = [];
  const rawOptions = z.object({ options: z.array(z.unknown()) }).safeParse(raw);
  if (!rawOptions.success) {
    return { options: [], corrections: [{ option: 0, change: "response not in the expected shape" }] };
  }

  const options: ValidOption[] = [];
  const seenRoutes = new Set<string>();

  rawOptions.data.options.forEach((value, index) => {
    const number = index + 1;
    const note = (change: string) => corrections.push({ option: number, change });
    const parsed = looseOption.safeParse(value);
    if (!parsed.success) return note("dropped: not an option");
    const option = parsed.data;

    const seen = new Set<string>();
    let stops = option.stops.filter(({ placeId }) => {
      if (!placeIds.has(placeId)) {
        note(`dropped stop: unknown placeId "${placeId.slice(0, 40)}"`);
        return false;
      }
      if (seen.has(placeId)) {
        note(`dropped stop: ${placeId} repeated`);
        return false;
      }
      seen.add(placeId);
      return true;
    });
    const cap = Math.min(MAX_SUGGEST_STOPS, nights);
    if (stops.length > cap) {
      note(`dropped ${stops.length - cap} stops over the limit of ${cap}`);
      stops = stops.slice(0, cap);
    }
    if (stops.length < MIN_STOPS) {
      return note(`dropped option: ${stops.length} valid stops`);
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

    const routeKey = stops.map((s) => s.placeId).join(",");
    if (seenRoutes.has(routeKey)) return note("dropped option: same route as another");
    seenRoutes.add(routeKey);

    /** Clipped text, or the fallback if it mentions a price or travel time. */
    function safe<T>(text: string, max: number, field: string, fallback: T): string | T {
      if (hasPriceOrDuration(text)) {
        note(`${field} removed: price or travel time`);
        return fallback;
      }
      const clipped = clip(text, max);
      if (clipped !== text.replace(/\s+/g, " ").trim()) note(`${field} shortened`);
      return clipped || fallback;
    }

    options.push({
      title: safe(option.title, TEXT_LIMITS.title, "title", `Route option ${options.length + 1}`),
      summary: safe(option.summary, TEXT_LIMITS.summary, "summary", ""),
      seasonNote: option.seasonNote
        ? safe(option.seasonNote, TEXT_LIMITS.seasonNote, "seasonNote", null)
        : null,
      stops: stops.map((stop, i) => ({
        placeId: stop.placeId,
        nights: finalNights[i],
        reason: safe(stop.reason, TEXT_LIMITS.reason, `reason ${i + 1}`, ""),
      })),
    });
  });

  if (options.length > MAX_OPTIONS) {
    corrections.push({ option: 0, change: `kept the first ${MAX_OPTIONS} of ${options.length} options` });
  }
  return { options: options.slice(0, MAX_OPTIONS), corrections };
}
