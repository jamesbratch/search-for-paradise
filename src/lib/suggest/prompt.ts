import { countryName } from "./countries";
import type { Candidate } from "./candidates";
import { INTERESTS, maxNightsAStop, PACES, type SuggestRequest } from "./options";

/** title is the option's theme ("Island hopper"); summary is one "why this fits" line. */
export const TEXT_LIMITS = { title: 30, summary: 120, chip: 20 };
export const MIN_OPTIONS = 3;
export const MAX_OPTIONS = 4;
export const MIN_CHIPS = 2;
export const MAX_CHIPS = 3;

/** The JSON schema the model must follow. Lengths are checked again on our side. */
export function responseSchema(stops: { min: number; max: number }) {
  const text = (maxLength: number) => ({ type: "string", maxLength });
  return {
    type: "object",
    properties: {
      options: {
        type: "array",
        minItems: MIN_OPTIONS,
        maxItems: MAX_OPTIONS,
        items: {
          type: "object",
          properties: {
            title: text(TEXT_LIMITS.title),
            chips: { type: "array", minItems: MIN_CHIPS, maxItems: MAX_CHIPS, items: text(TEXT_LIMITS.chip) },
            summary: text(TEXT_LIMITS.summary),
            stops: {
              type: "array",
              minItems: stops.min,
              maxItems: stops.max,
              items: {
                type: "object",
                properties: {
                  placeId: { type: "string" },
                  placeName: { type: "string" },
                  nights: { type: "integer", minimum: 1 },
                },
                required: ["placeId", "placeName", "nights"],
              },
            },
          },
          required: ["title", "chips", "summary", "stops"],
        },
      },
    },
    required: ["options"],
  };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December",
];

/**
 * The instructions and the request. Only the country, month, length, interests
 * and pace are sent: nothing about the traveller. `avoid` lists routes already shown
 * (place ids only), for "Show different ideas".
 */
export function buildPrompt(
  request: SuggestRequest,
  nights: number,
  candidates: Candidate[],
  stops: { min: number; max: number },
  avoid: string[][] = [],
) {
  const [year, month] = request.startDate.split("-").map(Number);
  const pace = PACES[request.pace];
  const instructions = [
    "You suggest travel routes within one Southeast Asian country for a trip-planning app.",
    "Reply only with JSON that matches the response schema.",
    "Rules:",
    "- Use only placeId values from the candidate list. Never invent places or ids.",
    "- For every stop, also give placeName: the candidate's name exactly as listed.",
    `- Every option's nights must add up to exactly ${nights}.`,
    `- Every option has ${stops.min} to ${stops.max} stops, in a sensible travel order, each with at least 1 night and each place only once.`,
    `- Give ${MIN_OPTIONS} or ${MAX_OPTIONS} distinct options: each a different theme and a different set of places, not the same places reordered.`,
    ...(avoid.length
      ? ["- The traveller has seen the routes in avoidRoutes. Suggest new ideas: never repeat one of those routes, and prefer places they don't use."]
      : []),
    '- A candidate whose region is "area within X" is part of X: never use both it and X in one option.',
    '- A title or summary may only name regions, coasts, seas or islands that the option\'s stops are actually in. For example, never say "Gulf" for a route that only visits the Andaman coast.',
    "- Never mention prices, costs, currencies, travel times, durations, distances, ferry, boat or bus schedules, availability, or specific hotels.",
    `- title: a short theme name for the option, at most ${TEXT_LIMITS.title} characters, e.g. "Island hopper", "Beaches & diving", "Slow and easy".`,
    `- chips: ${MIN_CHIPS} or ${MAX_CHIPS} short theme tags, at most ${TEXT_LIMITS.chip} characters each, e.g. "Snorkelling", "Quiet beaches".`,
    `- summary: one sentence, at most ${TEXT_LIMITS.summary} characters, saying why this route fits the traveller's interests and pace.`,
    "- title and summary: never say where the route starts or ends, or which place comes next. The app may change the order.",
    "- Never mention the weather, seasons, temperatures or sea conditions.",
    `- No stop has more than ${maxNightsAStop(nights)} nights.`,
    "- Never use a place with fewer than 50 hotels in one option with another place within about 20 km of it, unless a boat is needed between them.",
  ].join("\n");

  const prompt = JSON.stringify({
    country: countryName(request.countryCode),
    month: `${MONTHS[month - 1]} ${year}`,
    nights,
    interests: request.interests.map((i) => INTERESTS[i]),
    pace: pace.hint ? `${pace.label} (${pace.hint})` : pace.label,
    candidates: candidates.map(({ id, name, region, hotelCount }) => ({
      placeId: id,
      name,
      region,
      hotels: hotelCount,
    })),
    ...(avoid.length ? { avoidRoutes: avoid } : {}),
  });
  return { instructions, prompt };
}
