import { countryName } from "./countries";
import type { Candidate } from "./candidates";
import { INTERESTS, PACES, type SuggestRequest } from "./options";

export const TEXT_LIMITS = { title: 60, summary: 200, reason: 120, seasonNote: 160 };

/** The JSON schema the model must follow. Lengths are checked again on our side. */
export function responseSchema(stops: { min: number; max: number }) {
  const text = (maxLength: number) => ({ type: "string", maxLength });
  return {
    type: "object",
    properties: {
      options: {
        type: "array",
        minItems: 2,
        maxItems: 3,
        items: {
          type: "object",
          properties: {
            title: text(TEXT_LIMITS.title),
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
                  reason: text(TEXT_LIMITS.reason),
                },
                required: ["placeId", "placeName", "nights", "reason"],
              },
            },
            seasonNote: {
              type: ["string", "null"],
              maxLength: TEXT_LIMITS.seasonNote,
            },
          },
          required: ["title", "summary", "stops", "seasonNote"],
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
 * and pace are sent: nothing about the traveller.
 */
export function buildPrompt(
  request: SuggestRequest,
  nights: number,
  candidates: Candidate[],
  stops: { min: number; max: number },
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
    "- Give 2 or 3 options that differ from each other.",
    '- A candidate whose region is "area within X" is part of X: never use both it and X in one option.',
    '- A title or summary may only name regions, coasts, seas or islands that the option\'s stops are actually in. For example, never say "Gulf" for a route that only visits the Andaman coast.',
    "- Never mention prices, costs, currencies, travel times, durations, distances, ferry, boat or bus schedules, availability, or specific hotels.",
    `- title: at most ${TEXT_LIMITS.title} characters. summary: at most ${TEXT_LIMITS.summary}. reason: at most ${TEXT_LIMITS.reason}, saying why the stop suits these interests.`,
    `- seasonNote: at most ${TEXT_LIMITS.seasonNote} characters of general weather guidance for those places in that month, or null if unsure.`,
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
  });
  return { instructions, prompt };
}
